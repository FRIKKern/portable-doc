FROM node:20-alpine
ARG NPM_TOKEN=@@github-token@@
ARG AWS_ACCESS_KEY_ID=@@aws-key@@
ENV API_KEY=@@api-key@@ \
    DB_PASSWORD=@@password@@
ENV DATABASE_URL=postgres://app:@@dsn-password@@@db.example.com:5432/app
LABEL org.example.client-secret="@@client-secret@@"
EXPOSE 8080
CMD ["node", "server.js"]
ENV JDBC_URL=jdbc:sqlserver://db.example.com;user=app;password=@@quoted-secret@@;db=app
