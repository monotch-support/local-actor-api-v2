# Introduction

The main.js JavaScript (Node.js) script is a working example for directly connecting to a known AMQP endpoint for data subscription without using the Actor API to create a subscription. This is useful when you already have the endpoint information from a previous subscription creation or when working with persistent subscription endpoints. The script is not intended for production use.


# Prerequisites
  
 - Node.js version 14 or higher
 - npm (Node Package Manager)
 - Node packages: rhea (AMQP 1.0 client library)


# Adjust this according your information

 - ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM= *your complete crt chain*
 - CA_CERTIFICATE_PEM= *your full chain root.crt*
 - ENDPOINT_HOST= *AMQP endpoint hostname*
 - ENDPOINT_PORT= *AMQP endpoint port*
 - ENDPOINT_SOURCE= *AMQP source address for subscription*


# Howto run

 1. Set the ENV variables 
 2. Install dependencies with npm install
 3. Execute script with node main.js


# Example 

In the example below the script is executed in a docker container based on a Node.js Alpine image.

The script uses the following fake configuration values:

- AMQP endpoint hostname: `amqp.my-interchange`
- AMQP endpoint port: `5671`
- AMQP source address: `subscription-source-address`
- Actor certificate chain and key file: `chain_and_key.pem`
- Certificate Authority certificate file: `ca.pem`

```
FROM node:20-alpine

# install prerequisites
RUN apk add --no-cache openssl

# create app directory
WORKDIR /app

# copy package files
COPY package*.json ./

# install dependencies
RUN npm install

# add certificates and script
ADD chain_and_key.pem .
ADD ca.pem .
ADD main.js .

# execute script 
CMD ["node", "main.js"]
```


# Common mistakes

## Certificate related

 - Not sending a full certificate chain (must include the client certificate, all intermediate certificates and the root certificate)
 - Not configuring the custom truststore (must include the root certificate)
 - Certificate files must be readable by the Node.js process


## AMQP connection

 - Wrong SASL mechanism - the example uses EXTERNAL mechanism which requires client certificate authentication
 - Not setting the correct source address for the AMQP receiver link
 - Using wrong port (typically 5671 for TLS/SSL, not 5672)