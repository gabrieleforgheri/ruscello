# yG Music, il player nel browser e sul telefono (app/, Svelte): si compila
# qui e nell'immagine finale va solo dist/, servita da src/app.ts su /app/.
# Fino al 24/09/2026 qui c'era anche Feishin, preso dalla sua immagine.
FROM node:26-alpine AS app
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app ./
RUN npm run build

# blowfish-cbc (decifratura degli stream Deezer) e' un modulo nativo: si compila
# in uno stage a parte, cosi' l'immagine finale resta senza toolchain.
FROM node:26-alpine AS deps
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=4533
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY --from=app /app/dist ./app/dist
COPY brand ./brand
VOLUME /data
EXPOSE 4533
# Node esegue i .ts direttamente: nessuno stage di build da mantenere.
CMD ["node", "src/index.ts"]
