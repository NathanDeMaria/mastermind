FROM node:22-alpine
WORKDIR /app
COPY package.json config.js ./
COPY src ./src
COPY public ./public
COPY tools ./tools
# The saved game lives here; docker-compose.yml puts it on a volume.
RUN mkdir data && chown node:node data
ENV IN_DOCKER=1
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/state').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "src/main.js"]
