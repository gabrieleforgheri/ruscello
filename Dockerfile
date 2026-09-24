# Interfaccia web: Feishin, preso dall'immagine ufficiale con la versione
# fissata. Si tengono i file statici e il template di settings.js, che
# Ruscello riempie da se'; le mappe di debug (meta' del peso) restano fuori.
ARG FEISHIN_VERSION=1.17.0
FROM ghcr.io/jeffvli/feishin:${FEISHIN_VERSION} AS web
# l'immagine gira con un utente senza privilegi; questo stage serve solo a
# preparare i file e non finisce nell'immagine finale
USER root
# la versione serve a web.ts per spegnere la finestra "nuova versione"
ARG FEISHIN_VERSION
# In Ruscello non c'e' differenza fra artista di un album e artista di un
# brano: la traduzione italiana diventa semplicemente "Artista"/"Artisti"
# (quelle stringhe compaiono solo nella traduzione italiana).
RUN find /usr/share/nginx/html -name '*.map' -delete \
	&& cp /etc/nginx/templates/settings.js.template /usr/share/nginx/html/ \
	&& echo "$FEISHIN_VERSION" > /usr/share/nginx/html/feishin-version \
	&& sed -i -e 's/"Artista album"/"Artista"/g' -e 's/"Artisti album"/"Artisti"/g' \
		-e 's/"Artista Album"/"Artista"/g' -e 's/"Artisti Album"/"Artisti"/g' \
		/usr/share/nginx/html/assets/index-*.js

# yG Music, la web app per il telefono (app/, Svelte): si compila qui e
# nell'immagine finale va solo dist/, servita da src/app.ts su /app/.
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
COPY --from=web /usr/share/nginx/html ./web
COPY --from=app /app/dist ./app/dist
COPY brand ./brand
VOLUME /data
EXPOSE 4533
# Node esegue i .ts direttamente: nessuno stage di build da mantenere.
CMD ["node", "src/index.ts"]
