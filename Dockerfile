FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_FILE=/app/data/smart-finance.db

RUN mkdir -p /app/data
EXPOSE 3000
CMD ["npm", "start"]
