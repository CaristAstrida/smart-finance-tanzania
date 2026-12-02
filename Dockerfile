FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
ENV PORT=3000
ENV DB_FILE=/var/data/smart-finance.db
RUN mkdir -p /var/data
EXPOSE 3000
CMD ["npm", "start"]
