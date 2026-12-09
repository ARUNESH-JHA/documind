# ─── Stage 1: Development ────────────────────────
FROM node:20-alpine AS development

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .

EXPOSE 5000
CMD ["npm", "run", "dev"]

# ─── Stage 2: Builder ────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .

# ─── Stage 3: Production ─────────────────────────
FROM node:20-alpine AS production

ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodeuser -u 1001 -G nodejs

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/src ./src
COPY --from=builder /app/package.json ./

# The app writes uploads/ and logs/ at runtime, so the non-root user must own them.
RUN mkdir -p uploads logs && chown -R nodeuser:nodejs uploads logs
USER nodeuser

EXPOSE 5000
CMD ["node", "src/index.js"]
