# Card Agent console: static build served by Node (serve). The browser calls the card-agent API directly,
# so the API must allow the console's origin in api.cors_origins.
#   docker build -f deploy/Dockerfile -t card-agent-console --build-arg VITE_API_BASE=http://<api-server>:8080 .
#   docker run -p 8081:8080 card-agent-console
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_API_BASE
RUN test -n "$VITE_API_BASE" || (echo "Set --build-arg VITE_API_BASE=http://<api-server>:8080" && exit 1)
ENV VITE_API_BASE=$VITE_API_BASE
RUN npm run build

FROM node:22-alpine
WORKDIR /app
RUN npm install -g serve@14 --no-audit --no-fund
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ || exit 1
CMD ["serve", "-s", "dist", "-l", "tcp://0.0.0.0:8080", "--no-clipboard", "--no-port-switching"]
