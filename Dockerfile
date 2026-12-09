# Markavi (Next.js) for Google Cloud Run, or any Docker host.
#   docker build -t markavi-next .
#   docker run -p 8080:8080 --env-file .env.production markavi-next
# Keys are never built into the image: they are passed in when it runs
# (on Cloud Run, from Secret Manager).

# 1. Packages, installed on Linux so native ones (SQLite) fit the image.
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# 2. The production build: a self-contained server in .next/standalone.
FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# 3. What runs: the server, its static files and the evaluation results, nothing else.
FROM node:24-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Run progress (LangGraph checkpoints) is written to data/ on the instance's own disk.
# Accounts, runs and reports are in the hosted database (DATABASE_URL), so they survive restarts.
RUN mkdir -p data && chown node:node data
# The app does not need to be root.
USER node
EXPOSE 8080
# Cloud Run tells the app which port to listen on through PORT.
CMD ["node", "server.js"]
