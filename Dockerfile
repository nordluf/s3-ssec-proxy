# docker build . -t hlpr/s3-ssec-proxy
FROM gcr.io/distroless/nodejs24-debian13:nonroot-amd64

COPY index.mjs /

ENV NODE_ENV=production
CMD ["/index.mjs"]
