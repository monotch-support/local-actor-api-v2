# Introduction

The main.js Node.js script is a working example for setting up a "Local Actor v2 Delivery" on an interchange supporting the "Local Actor API v2". The script contains all the functions required for the API and AMQP connectivity. The script is not intended for production use.

# Prerequisites
  
 - Node.js 16 or later
 - npm packages: rhea

# Adjust this according your information

 - ACTOR_API_HOST=
 - ACTOR_API_PORT=
 - ACTOR_API_DELIVERY_SELECTOR= *Such as "messageType = 'denm'"*
 - ACTOR_COMMON_NAME= *your complete actor name*
 - ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM= *your complete crt chain*
 - CA_CERTIFICATE_PEM= *your full chain root.crt*
 - MESSAGE_APPLICATION_PROPERTIES_JSON= *the AMQP message application properties in JSON*

# Howto run

 1. Install dependencies: `npm install`
 2. Set the ENV variables 
 3. Execute script with `npm start` or `node main.js`

# Example 

In the example below the script is executed in a docker container based on a Node.js Alpine image.

The script uses the following fake configuration values:

- API hostname: `my-interchange`
- API port: `443`
- Delivery selector: `messageType = 'DENM'`
- Actor common name: `actor.my-interchange`
- Actor certificate chain and key file: `chain_and_key.pem`
- Certificate Authority certificate file: `ca.pem`

```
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
```

# Common mistakes

## Certificate related

 - Not sending a full certificate chain (must include the client certificate, all intermediate certificates and the root certificate)
 - Not configuring the custom truststore (must include the root certificate)
 - Incorrect file permissions on certificate files

## Node.js specific

 - Using incompatible Node.js version (requires Node.js 16+)
 - Missing npm dependencies (run `npm install` before starting)
 - Environment variables not properly set or exported