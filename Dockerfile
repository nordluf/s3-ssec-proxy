# docker build . -t hlpr/s3-ssec-proxy
FROM oven/bun:1.3.13 AS base
ENV NODE_ENV=production
COPY index.mjs /
RUN bun build --compile --bytecode --format=esm --minify --sourcemap /index.mjs --outfile=/s3-ssec-proxy

FROM gcr.io/distroless/base-debian13

ENV NODE_ENV=production
ENTRYPOINT ["/s3-ssec-proxy"]

COPY --from=base /s3-ssec-proxy /
