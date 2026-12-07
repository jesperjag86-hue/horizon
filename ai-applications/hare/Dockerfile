# HARE, deployable on its own. Build from the ai-applications folder:
#   docker build -f hare/Dockerfile -t horizon-hare .
#   docker run -p 8005:8005 -v hare-data:/data --env-file hare/.env horizon-hare
FROM python:3.13-slim
COPY shared /src/shared
COPY hare /src/hare
RUN pip install --no-cache-dir /src/shared /src/hare && rm -rf /src \
 && useradd --uid 10001 --create-home app && mkdir -p /data && chown app:app /data
ENV DATA_DIR=/data PORT=8005
# Runs as a non-root user (Kubernetes: runAsNonRoot); /data is the only writable place it needs.
USER 10001
VOLUME /data
EXPOSE 8005
CMD ["hare"]
