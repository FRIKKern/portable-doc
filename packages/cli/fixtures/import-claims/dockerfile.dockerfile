# Build the app.
FROM node:22 AS build
RUN npm ci

FROM node:22-slim
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
