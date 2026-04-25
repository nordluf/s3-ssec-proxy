import { hash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { Resolver } from 'node:dns/promises';

if (!process.env.S3_SSE_KEY) {
  console.error('Error: S3_SSE_KEY environment variable is required.');
  process.exit(1);
}

process.title = 's3-ssec-proxy';
const SSE_KEY = Buffer.from(process.env.S3_SSE_KEY).toString('base64');
const SSE_KEY_MD5 = hash('md5', process.env.S3_SSE_KEY, 'base64');
const DEBUG = process.env.DEBUG && process.env.DEBUG !== 'false';
const HTTP_PORT = Number(process.env.HTTP_PORT) || 80;

const resolver = new Resolver();
resolver.setServers(['1.1.1.1', '8.8.8.8']);

const hostCache = new Map();

const server = http.createServer(async (req, res) => {
  const hostname = req.headers.host;
  if (!hostname) {
    console.error('Request missing Host header');
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Missing Host header');
    return;
  }

  if (!hostCache.has(hostname)) {
    await resolveHostname(hostname);
  }
  const record = hostCache.get(hostname);
  if (!record) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Bad Gateway: DNS resolution failed');
    return;
  }

  record.used = true;
  const ip = record.ips[record.position];
  record.position = (record.position++) % record.ips.length;

  req.headers['x-amz-server-side-encryption-customer-algorithm'] = 'AES256';
  req.headers['x-amz-server-side-encryption-customer-key'] = SSE_KEY;
  req.headers['x-amz-server-side-encryption-customer-key-MD5'] = SSE_KEY_MD5;

  const options = {
    hostname: ip,
    port: 443,
    path: req.url,
    method: req.method,
    headers: req.headers,
    servername: hostname
  };

  const proxyReq = https.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.on('error', (err) => {
    console.error(`Proxy request error for ${hostname}:`, err);
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Bad Gateway');
    } else {
      res.end();
      proxyReq.end();
    }
  });

  req.pipe(proxyReq, { end: true });
  req.on('error', (err) => {
    console.error('Request error:', err);
    res.end();
    proxyReq.end();
  });
});

server.listen(HTTP_PORT, () => console.log('Proxying ...'));

async function resolveHostname (hostname) {
  try {
    const newIps = (await resolver.resolve4(hostname)).sort((a, b) => a > b ? 1 : -1);
    if (newIps.length === 0) {
      console.error(`No A records found for ${hostname}`);
      return null;
    }
    DEBUG && console.log(`Resolved ${hostname} to IPs: ${newIps.join(', ')}`);

    const record = hostCache.get(hostname);
    if (!record) {
      hostCache.set(hostname, {
        ips: newIps,
        position: 0,
        lastUsed: Date.now(),
        used: true,
        hostname
      });
    } else {
      record.ips = newIps;
      record.position = 0;
      if (record.used) {
        record.lastUsed = Date.now();
      }
      record.used = false;
    }
  } catch (err) {
    console.error(`DNS resolution failed for ${hostname}:`, err);
    return null;
  }
}

setInterval(async () => {
  const oneHourAgo = Date.now() - (60 * 60 * 1000);
  for (const record of hostCache.values()) {
    if (record.lastUsed < oneHourAgo) {
      DEBUG && console.log(`Removing expired host from cache: ${record.hostname}`);
      hostCache.delete(record.hostname);
    } else {
      await resolveHostname(record.hostname);
    }
  }
}, 5 * 60 * 1000);
