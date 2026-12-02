# HORSE, deployable on its own. Build from the ai-applications folder:
#   docker build -f horse/Dockerfile -t horizon-horse .
#   docker run -p 8003:8003 -v horse-data:/data --env-file horse/.env horizon-horse
FROM python:3.13-slim
COPY shared /src/shared
COPY horse /src/horse
RUN pip install --no-cache-dir /src/shared /src/horse && rm -rf /src \
 && useradd --uid 10001 --create-home app && mkdir -p /data && chown app:app /data
ENV DATA_DIR=/data PORT=8003
# Runs as a non-root user (Kubernetes: runAsNonRoot); /data is the only writable place it needs.
USER 10001
VOLUME /data
EXPOSE 8003
CMD ["horse"]
