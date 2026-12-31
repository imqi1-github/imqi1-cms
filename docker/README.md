# Docker 部署

本目录提供一份 `Dockerfile` 与两套编排（带 / 不带 Redis）；`docker-compose.noredis.yml` 通过 `extends` 继承 `docker-compose.yml`，只用 `REDIS_ENABLED=false` 关掉 Redis。

部署步骤与运维细节见文档站：https://docs.qi1.website/deployment/docker
