# Deployment configuration

| Build context | Configuration |
| --- | --- |
| Repository root | [Dockerfile](../Dockerfile), [railway.json](../railway.json), [.dockerignore](../.dockerignore) |
| Agent root | [Dockerfile](../agent/Dockerfile), [railway.json](../agent/railway.json), [.dockerignore](../agent/.dockerignore), [docker-compose.yml](../agent/docker-compose.yml) |
| Reverse proxy | [Caddyfile.example](Caddyfile.example) |

The two Dockerfiles support different build contexts and COPY paths. The two Railway configuration files currently have matching content but resolve relative to their selected root. Do not remove either pair as duplicates without confirming the actual deployment settings.

Read [deployment guide](../docs/external-alpha-deployment.md), [Railway guide](../docs/railway-deployment.md), and [deployment checklist](../docs/public-deployment-checklist.md). Actual deployment and Finch activation require separate authorization and acceptance. Repository commits alone are not deployment evidence.
