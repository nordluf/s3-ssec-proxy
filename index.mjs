import { hash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { Resolver } from 'node:dns/promises';

if (!process.env.S3_ENDPOINT || !process.env.S3_SSE_KEY) {
  console.error('Error: S3_ENDPOINT and S3_SSE_KEY environment variables are required.');
  process.exit(1);
}

process.title = 's3-ssec-proxy';
const S3_ENDPOINT = process.env.S3_ENDPOINT;
const SSE_KEY = Buffer.from(process.env.S3_SSE_KEY).toString('base64');
const SSE_KEY_MD5 = hash('md5', process.env.S3_SSE_KEY, 'base64');

let ipPosition = 0;
let resolveErrors = 0;
let targetIps = [];

const resolver = new Resolver();
resolver.setServers(['1.1.1.1', '8.8.8.8']);
await resolveEndpoint();
setInterval(resolveEndpoint, 5 * 60 * 1000);

const server = http.createServer((req, res) => {
  req.headers.host = S3_ENDPOINT;
  req.headers['x-amz-server-side-encryption-customer-algorithm'] = 'AES256';
  req.headers['x-amz-server-side-encryption-customer-key'] = SSE_KEY;
  req.headers['x-amz-server-side-encryption-customer-key-MD5'] = SSE_KEY_MD5;

  const options = {
    hostname: targetIps[ipPosition > 0 ? --ipPosition : ipPosition = targetIps.length - 1],
    port: 443,
    path: req.url,
    method: req.method,
    headers: req.headers,
    servername: S3_ENDPOINT
  };

  const proxyReq = https.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Bad Gateway');
    } else {
      console.error('Proxy request error after headers sent:', err);
      res.destroy();
      proxyReq.destroy();
    }
  });

  req.pipe(proxyReq, { end: true });
  req.on('error', (err) => {
    console.error('Request error:', err);
    res.destroy();
    proxyReq.destroy();
  });
});

server.listen(80, () => console.log('Proxying ...'));

async function resolveEndpoint () {
  try {
    const newIps = (await resolver.resolve4(S3_ENDPOINT)).sort((a, b) => a > b ? 1 : -1);
    if (targetIps.length !== newIps.length || targetIps.some((ip, i) => ip !== newIps[i])) {
      console.log(`Resolved ${S3_ENDPOINT} to ${newIps}`);
      targetIps = newIps;
      ipPosition = 0;
    }
    resolveErrors = 0;
  } catch (err) {
    console.error('DNS resolution failed:', err);
    if (++resolveErrors >= 3) {
      console.error('Exceeded maximum DNS resolution errors. Exiting.');
      process.exit(2);
    }
  }
}