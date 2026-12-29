FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs ./
COPY evolution.mjs ./
COPY certs/prod-ca-2021.crt ./certs/prod-ca-2021.crt

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001

USER node
EXPOSE 3001
CMD ["node", "server.mjs"]
