FROM node:20-alpine

# Install prerequisites
RUN apk add --no-cache openssl

# Create app directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Add certificates and script
ADD chain_and_key.pem .
ADD ca.pem .
ADD main.js .

# Execute script
CMD ["node", "main.js"]