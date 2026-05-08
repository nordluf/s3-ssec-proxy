# S3 SSE-C Proxy

## Overview
The **S3 SSE-C Proxy** is a specialized HTTP proxy designed to simplify the use of Server-Side Encryption with Customer-Provided Keys (SSE-C) for AWS S3-compatible storage. 

It acts as middleware that injects the required customer-provided encryption keys into S3 requests. This allows you to use server-side encryption even with clients that do not natively support this feature.

The primary goal of this project is to allow clients like **ownCloud Infinite Scale** - which lack native SSE-C support - to securely store data in S3-compatible storage such as **Hetzner Object Storage**.

## How to Use

The proxy requires a single environment variable containing your custom encryption secret key: `S3_SSE_KEY`.

To use the proxy:
1.  Configure your S3 client (e.g., ownCloud) to use the proxy's address as its endpoint.
2.  Use **HTTP** (not HTTPS) for the connection to the proxy.
3.  Ensure both the client and the proxy are on the same Docker network.
4.  Set the S3 endpoint hostname as an alias for the proxy.

The proxy will automatically handle the secure HTTPS connection to the final S3 destination.

### Example with **ownCloud Infinite Scale**:

```yaml
services:
  s3proxy:
    image: hlpr/s3-ssec-proxy
    environment:
      - S3_SSE_KEY=your_very_secret_key_here
    networks:
      shared-network:
        aliases:
          - s3.storage.hostname # Alias to match your S3 endpoint

  ocis:
    image: owncloud/ocis:latest
    environment:
      - STORAGE_USERS_DRIVER=s3ng
      - STORAGE_SYSTEM_DRIVER=ocis
      - STORAGE_USERS_S3NG_ENDPOINT=http://s3.storage.hostname/with/extra/url/parts
      - STORAGE_USERS_S3NG_REGION=eu-central
      - STORAGE_USERS_S3NG_ACCESS_KEY=key
      - STORAGE_USERS_S3NG_SECRET_KEY=secret
      - STORAGE_USERS_S3NG_BUCKET=your-bucket
    networks:
      shared-network:

networks:
  shared-network:
```

The proxy will detect the `Host: s3.storage.hostname` header, resolve it, inject the encryption headers, and forward the request to `https://s3.storage.hostname/with/extra/url/parts`.
