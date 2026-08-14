# Juliet core agent — Amazon Bedrock AgentCore Runtime container.
#
# AgentCore Runtime requires linux/arm64 and a server on :8080 answering GET /ping
# and POST /invocations. NO secrets are baked in — SUPABASE_URL / SERVICE_ROLE_KEY /
# model config are read from AWS Secrets Manager at startup (SECRET_ID env var),
# using the runtime's IAM role.
#
# Build from the repo root:
#   docker buildx build --platform linux/arm64 -f deploy/agentcore/Dockerfile -t juliet-agentcore:latest .
FROM --platform=linux/arm64 node:22-slim

WORKDIR /app

# Install deps (tsx is used to run the TS entrypoint directly — no build step).
COPY package.json package-lock.json ./
RUN npm ci --include=dev

# Application source only. .dockerignore keeps .env and node_modules out.
COPY tsconfig.json ./
COPY src ./src

# CALL-E's browser-login CLI does NOT travel to the container; place_call degrades
# gracefully. Make that explicit + fast (skip the auth probe).
ENV CALLE_DISABLED=1
ENV PORT=8080
ENV NODE_ENV=production
EXPOSE 8080

# AgentCore invokes GET /ping and POST /invocations on :8080.
CMD ["npx", "tsx", "src/agentcore.ts"]
