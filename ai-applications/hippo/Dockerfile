# HIPPO, deployable on its own. Build from the ai-applications folder:
#   docker build -f hippo/Dockerfile -t horizon-hippo .
#   docker run -p 8002:8002 -v hippo-data:/data --env-file hippo/.env horizon-hippo
FROM python:3.13-slim
COPY shared /src/shared
COPY hippo /src/hippo
RUN pip install --no-cache-dir /src/shared /src/hippo && rm -rf /src \
 && useradd --uid 10001 --create-home app && mkdir -p /data && chown app:app /data
ENV DATA_DIR=/data PORT=8002
# Runs as a non-root user (Kubernetes: runAsNonRoot); /data is the only writable place it needs.
USER 10001
VOLUME /data
EXPOSE 8002
CMD ["hippo"]
