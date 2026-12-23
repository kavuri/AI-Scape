# syntax=docker/dockerfile:1

# --- Stage 1: Install dependencies & build Next.js production bundle ---
FROM node:22-slim AS builder

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

# Optional build-time public configuration (never pass private secrets as build args)
ARG NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=""
ARG VITE_GOOGLE_MAPS_API_KEY=""
ARG APP_URL=""

ENV NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=${NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}
ENV VITE_GOOGLE_MAPS_API_KEY=${VITE_GOOGLE_MAPS_API_KEY}
ENV APP_URL=${APP_URL}

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .

RUN NODE_ENV=production npm run build

# --- Stage 2: Minimal Cloud Run production runtime ---
FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=8080

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/firebase-applet-config.json ./firebase-applet-config.json
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder --chown=node:node /app/node_modules ./node_modules

USER node

EXPOSE 8080

CMD ["node", "server.ts"]
