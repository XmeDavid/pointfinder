# Build context is the REPOSITORY ROOT (web depends on workspace packages):
#   docker build -f web/Dockerfile .
# Stage 1: install the Bun workspace and build the Vite app
FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS build
WORKDIR /repo

# Workspace manifests first so dependency installs cache well
COPY package.json bun.lock ./
COPY web/package.json web/
COPY packages/api/package.json packages/api/
COPY packages/game-core/package.json packages/game-core/
COPY packages/i18n/package.json packages/i18n/
COPY packages/tauri-plugin-pointfinder-nfc/package.json packages/tauri-plugin-pointfinder-nfc/
COPY packages/tauri-plugin-pointfinder-push/package.json packages/tauri-plugin-pointfinder-push/
COPY packages/tauri-plugin-pointfinder-secure-store/package.json packages/tauri-plugin-pointfinder-secure-store/
COPY mobile/package.json mobile/
RUN bun install --frozen-lockfile

COPY packages ./packages
COPY web ./web
ARG VITE_API_URL=/api
ARG VITE_WS_URL=/ws-native
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
RUN cd web && bun run build

# Stage 2: serve the built app
FROM nginx:1.27-alpine
COPY nginx/access-format.conf /etc/nginx/access-format.conf
COPY web/security-headers.conf /etc/nginx/security-headers.conf
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/web/dist /usr/share/nginx/html
# The release checks this file to see that the new website is the one answering
ARG REVISION=unknown
RUN echo "$REVISION" > /usr/share/nginx/html/version.txt
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
