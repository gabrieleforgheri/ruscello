# Interfaccia web: Feishin, preso dall'immagine ufficiale con la versione
# fissata. Si tengono i file statici e il template di settings.js, che
# Ruscello riempie da se'; le mappe di debug (meta' del peso) restano fuori.
ARG FEISHIN_VERSION=1.17.0
FROM ghcr.io/jeffvli/feishin:${FEISHIN_VERSION} AS web
# l'immagine gira con un utente senza privilegi; questo stage serve solo a
# preparare i file e non finisce nell'immagine finale
USER root
RUN find /usr/share/nginx/html -name '*.map' -delete \
	&& cp /etc/nginx/templates/settings.js.template /usr/share/nginx/html/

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
COPY --from=web /usr/share/nginx/html ./web
COPY brand ./brand
VOLUME /data
EXPOSE 4533
# Node esegue i .ts direttamente: nessuno stage di build da mantenere.
CMD ["node", "src/index.ts"]
