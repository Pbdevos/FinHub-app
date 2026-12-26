FROM node:22-alpine

WORKDIR /app

COPY server.js push.js pots.js auth.js planner.js mijlpalen.js config.default.json demo.default.json ./
COPY public/ ./public/

ENV PORT=8322
ENV HOST=0.0.0.0

EXPOSE 8322

CMD ["node", "server.js"]
