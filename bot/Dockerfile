FROM node:18-slim

ARG DEBIAN_FRONTEND=noninteractive

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN apt update \
 && apt install -y chromium fonts-liberation \
 && rm -rf /var/lib/apt/lists/*
 
COPY . /app

WORKDIR /app

RUN npm install

EXPOSE 8000

CMD ["node","bot.js"]