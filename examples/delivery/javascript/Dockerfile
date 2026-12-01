FROM node:18-alpine

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Add certificates and script
COPY chain_and_key.pem .
COPY ca.pem .
COPY main.js .

# Execute script 
CMD ["npm", "start"]