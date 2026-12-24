FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
RUN mkdir /daten && chown node:node /daten
USER node
ENV DATEN=/daten PORT=3000
VOLUME /daten
EXPOSE 3000
CMD ["node", "src/node.js"]
