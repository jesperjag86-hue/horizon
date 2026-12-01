# HIRO, deployable on its own. Build from the ai-applications folder:
#   docker build -f hiro/Dockerfile -t horizon-hiro .
#   docker run -p 8001:8001 -v hiro-data:/data --env-file hiro/.env horizon-hiro
FROM python:3.13-slim
COPY shared /src/shared
COPY hiro /src/hiro
RUN pip install --no-cache-dir /src/shared /src/hiro && rm -rf /src
ENV DATA_DIR=/data PORT=8001
VOLUME /data
EXPOSE 8001
CMD ["hiro"]
