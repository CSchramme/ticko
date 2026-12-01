FROM node:22-alpine
RUN apk add --no-cache su-exec
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
# Bind-mounted ./data is created as root on the host; fix ownership, then drop to the node user
CMD ["sh", "-c", "mkdir -p /app/data && chown -R node:node /app/data && exec su-exec node node src/index.js"]
