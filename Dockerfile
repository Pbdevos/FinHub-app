FROM node:22-alpine

WORKDIR /app

COPY server.js push.js pots.js planner.js mijlpalen.js releases.js tailscale-auth.js config.default.json ./
COPY public/ ./public/

ENV PORT=8322
ENV HOST=0.0.0.0

EXPOSE 8322

CMD ["node", "server.js"]
