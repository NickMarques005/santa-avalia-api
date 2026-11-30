# ---- build: compila o TypeScript ----
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- runtime: só o JS compilado e as dependências de produção ----
FROM node:22-alpine
WORKDIR /app

ENV NODE_ENV=production \
    PORT=5000 \
    # o tsconfig aponta os aliases (@config/*, @domains/*...) para ./src; em produção eles vivem em ./dist
    TS_NODE_BASEURL=./dist

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY tsconfig.json ./
COPY --from=build /app/dist ./dist

USER node
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/" > /dev/null || exit 1

CMD ["node", "-r", "tsconfig-paths/register", "dist/server.js"]
