# Railway / repository-root Dockerfile
# Use this when Railway's Root Directory is the repository root (the default).
# agent/Dockerfile remains for deployments whose Root Directory is `agent`.
FROM node:22.19.0-bookworm-slim@sha256:4a4884e8a44826194dff92ba316264f392056cbe243dcc9fd3551e71cea02b90

ARG FLOWCREDIT_RELEASE_VERSION=external-alpha-v0.2.3
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.title="FlowCredit Agent Sidecar" \
      org.opencontainers.image.version="${FLOWCREDIT_RELEASE_VERSION}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.description="FlowCredit External Alpha risk intelligence API"

WORKDIR /app
COPY agent/package.json agent/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY agent/contracts ./contracts
COPY agent/scripts ./scripts
COPY --chown=node:node agent/core ./core
COPY agent/src ./src
COPY --chown=node:node agent/research ./research
COPY --chown=node:node agent/knowledge ./knowledge
COPY agent/console/chat.html ./console/chat.html
COPY agent/console/finch-chat.html ./console/finch-chat.html

RUN mkdir -p /runtime/logs /runtime/workspace /runtime/audit /runtime/cases /runtime/research /site \
    && chown -R node:node /runtime /site \
    && chmod 700 /runtime/logs /runtime/workspace
COPY --chown=node:node agent/console/finch-chat.html /site/index.html

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    FLOWCREDIT_RELEASE_VERSION=${FLOWCREDIT_RELEASE_VERSION} \
    FC_SITE_ROOT=/site \
    FC_RUNTIME_ROOT=/runtime \
    FC_AGENT_AUDIT_DIR=/runtime/audit \
    FC_ASSESSMENT_CASE_DIR=/runtime/cases \
    FC_RESEARCH_HISTORY_DIR=/runtime/research \
    FC_MODEL=deepseek-v4-flash

EXPOSE 8787
USER node
CMD ["node", "src/server.js"]