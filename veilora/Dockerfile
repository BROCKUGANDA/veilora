# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app
ARG NEXT_PUBLIC_VEILORA_MODE=live
ARG NEXT_PUBLIC_BSC_TESTNET_RPC_URL=https://bsc-testnet.bnbchain.org
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_VEILORA_MODE=${NEXT_PUBLIC_VEILORA_MODE} \
    NEXT_PUBLIC_BSC_TESTNET_RPC_URL=${NEXT_PUBLIC_BSC_TESTNET_RPC_URL}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    VEILORA_DB_PATH=/data/veilora.db
RUN useradd --create-home --uid 1001 veilora && mkdir -p /data && chown -R veilora:veilora /data
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/package-lock.json ./package-lock.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.mjs ./next.config.mjs
COPY --from=builder /app/contracts/contracts ./contracts/contracts
COPY --from=builder /app/contracts/deployments ./contracts/deployments
COPY --from=builder /app/contracts/README.md ./contracts/README.md
COPY --from=builder /app/contracts/hardhat.config.ts ./contracts/hardhat.config.ts
COPY --from=builder /app/contracts/package.json ./contracts/package.json
COPY --from=builder /app/contracts/scripts/export-abis.ts ./contracts/scripts/export-abis.ts
COPY --from=builder /app/contracts/scripts/write-deployment.ts ./contracts/scripts/write-deployment.ts
COPY --from=builder /app/contracts/test ./contracts/test
USER veilora
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start"]
