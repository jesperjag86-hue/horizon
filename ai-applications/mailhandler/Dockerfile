# The mail handler, deployable on its own. Build from the ai-applications folder:
#   docker build -f mailhandler/Dockerfile -t horizon-mailhandler .
# It needs the AI apps' inbox folders mounted (HIRO_INBOX, HIPPO_INBOX, HORSE_INBOX).
FROM python:3.13-slim
COPY shared /src/shared
COPY mailhandler /src/mailhandler
RUN pip install --no-cache-dir /src/shared /src/mailhandler \
 && mkdir -p /app && cp /src/mailhandler/routing.toml /app/routing.toml \
 && rm -rf /src
WORKDIR /app
ENV PORT=8004 \
    ROUTING_FILE=/app/routing.toml \
    MAILBOX_DIR=/data/mailbox \
    DB_PATH=/data/mailhandler.db
VOLUME /data
EXPOSE 8004
CMD ["mailhandler"]
