# The mail handler, deployable on its own. Build from the ai-applications folder:
#   docker build -f mailhandler/Dockerfile -t horizon-mailhandler .
# HIRO_INBOX, HIPPO_INBOX, HORSE_INBOX: each app's inbox folder, or the http address of its
# POST /inbox (Kubernetes; then INBOX_TOKEN must match the apps').
FROM python:3.13-slim
COPY shared /src/shared
COPY mailhandler /src/mailhandler
RUN pip install --no-cache-dir /src/shared /src/mailhandler \
 && mkdir -p /app && cp /src/mailhandler/routing.toml /app/routing.toml \
 && rm -rf /src \
 && useradd --uid 10001 --create-home app && mkdir -p /data && chown app:app /data
WORKDIR /app
ENV PORT=8004 \
    ROUTING_FILE=/app/routing.toml \
    MAILBOX_DIR=/data/mailbox \
    DB_PATH=/data/mailhandler.db
# Runs as a non-root user (Kubernetes: runAsNonRoot); /data is the only writable place it needs.
USER 10001
VOLUME /data
EXPOSE 8004
CMD ["mailhandler"]
