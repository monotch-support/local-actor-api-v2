const rhea = require('rhea');
const fs = require('fs');
const https = require('https');

// Configuration by environment variables
const ACTOR_API_HOST = process.env.ACTOR_API_HOST || 'hostname_of_the_actor_api';
const ACTOR_API_PORT = process.env.ACTOR_API_PORT || 'port_of_the_actor_api';
const ACTOR_API_SUBSCRIPTION_SELECTOR = process.env.ACTOR_API_SUBSCRIPTION_SELECTOR || 'selector_of_the_subscription';
const ACTOR_COMMON_NAME = process.env.ACTOR_COMMON_NAME || 'cn_of_the_actor_client_certificate';
const ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM = process.env.ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM || 'pem_with_x509_certificate_chain_and_private_key';
const CA_CERTIFICATE_PEM = process.env.CA_CERTIFICATE_PEM || 'pem_with_x509_certificate';

// ======== ACTOR API FUNCTIONS ========
function apiUrl(endpoint) {
    return `https://${ACTOR_API_HOST}:${ACTOR_API_PORT}/${ACTOR_COMMON_NAME}/${endpoint}`;
}

function createHttpsAgent() {
    return new https.Agent({
        cert: fs.readFileSync(ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM),
        key: fs.readFileSync(ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM),
        ca: [fs.readFileSync(CA_CERTIFICATE_PEM)],
        rejectUnauthorized: true
    });
}

function apiRequest(method, endpoint, data = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(apiUrl(endpoint));
        const agent = createHttpsAgent();
        
        const options = {
            hostname: url.hostname,
            port: url.port,
            path: url.pathname,
            method: method,
            agent: agent,
            headers: {
                'Content-Type': 'application/json'
            }
        };

        const req = https.request(options, (res) => {
            let responseData = '';
            
            res.on('data', (chunk) => {
                responseData += chunk;
            });
            
            res.on('end', () => {
                const response = {
                    statusCode: res.statusCode,
                    ok: res.statusCode >= 200 && res.statusCode < 300,
                    data: responseData,
                    json: () => JSON.parse(responseData)
                };
                resolve(response);
            });
        });

        req.on('error', (error) => {
            reject(error);
        });

        if (data) {
            req.write(JSON.stringify(data));
        }
        
        req.end();
    });
}

function apiGet(endpoint) {
    return apiRequest('GET', endpoint);
}

function apiPost(endpoint, jsonData) {
    return apiRequest('POST', endpoint, jsonData);
}

function apiDelete(endpoint) {
    return apiRequest('DELETE', endpoint);
}

function apiGetSubscription(id) {
    return apiGet(`subscriptions/${id}`);
}

function apiDeleteSubscription(id) {
    return apiDelete(`subscriptions/${id}`);
}

function apiCreateSubscription() {
    const jsonData = {
        selector: ACTOR_API_SUBSCRIPTION_SELECTOR
    };
    return apiPost('subscriptions', jsonData);
}

// ======== AMQP 1.0 CLIENT ========
function amqpConnectAndListen(endpoint) {
    const container = rhea.create_container();
    
    // Connection options with TLS configuration
    const connectionOptions = {
        host: endpoint.host,
        port: parseInt(endpoint.port),
        transport: 'tls',
        // Client certificate authentication
        key: fs.readFileSync(ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM),
        cert: fs.readFileSync(ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM),
        // CA certificate
        ca: [fs.readFileSync(CA_CERTIFICATE_PEM)],
        // Connection settings
        reconnect: false,
        initial_reconnect_delay: 0,
        max_reconnect_delay: 0,
        idle_time_out: 5000, // 5 second heartbeat
        container_id: 'javascript-subscription-example',
        // Enable SASL EXTERNAL for client certificate authentication
        enable_sasl_external: true
    };
    
    let receiver = null;
    
    container.on('connection_open', function (context) {
        console.log(`${new Date().toISOString()} DEBUG Container reactor started`);
        console.log(`${new Date().toISOString()} DEBUG Creating receiver for source: ${endpoint.source}`);
        // Create receiver
        receiver = context.connection.open_receiver({
            source: {
                address: endpoint.source
            }
        });
    });
    
    container.on('receiver_open', function (context) {
        console.log(`${new Date().toISOString()} DEBUG Receiver link opened, ready to receive messages`);
    });
    
    container.on('message', function (context) {
        // Decode binary body as UTF-8
        let bodyText = '';
        if (context.message.body !== undefined) {
            if (Buffer.isBuffer(context.message.body)) {
                // Direct buffer case
                bodyText = context.message.body.toString('utf8');
            } else if (Array.isArray(context.message.body)) {
                // Array of data sections - concatenate all buffers
                for (const section of context.message.body) {
                    if (Buffer.isBuffer(section)) {
                        bodyText += section.toString('utf8');
                    }
                }
            } else if (typeof context.message.body === 'object' && context.message.body.constructor && context.message.body.constructor.name === 'Section') {
                // AMQP Section object with content buffer
                if (Buffer.isBuffer(context.message.body.content)) {
                    bodyText = context.message.body.content.toString('utf8');
                } else {
                    bodyText = String(context.message.body.content);
                }
            } else if (typeof context.message.body === 'object' && context.message.body.constructor && context.message.body.constructor.name === 'Buffer') {
                // Sometimes Buffer objects appear as generic objects
                bodyText = Buffer.from(context.message.body).toString('utf8');
            } else {
                // Fallback to string conversion
                bodyText = String(context.message.body);
            }
        }
        
        // Format application properties in sorted order
        let appProps = {};
        if (context.message.application_properties) {
            appProps = context.message.application_properties;
        }
        const sortedPropsJson = JSON.stringify(appProps, Object.keys(appProps).sort());
        
        console.log(`${new Date().toISOString()} INFO Message received: body='${bodyText}', properties=${sortedPropsJson}`);
        
        // Accept the message
        context.delivery.accept();
    });
    
    container.on('connection_close', function (context) {
        console.log(`${new Date().toISOString()} INFO Connection closed`);
        if (context.connection && context.connection.error) {
            console.log(`${new Date().toISOString()} SEVERE Connection close error:`, context.connection.error);
        }
    });
    
    container.on('connection_error', function (context) {
        const error = context.connection.error || context.error;
        console.log(`${new Date().toISOString()} SEVERE Connection error:`, error);
    });
    
    container.on('error', function (context) {
        console.log(`${new Date().toISOString()} SEVERE Error:`, context.error);
    });
    
    container.on('disconnected', function (context) {
        console.log(`${new Date().toISOString()} SEVERE Disconnected:`, context.error || 'Unknown error');
        if (context.connection && context.connection.error) {
            console.log(`${new Date().toISOString()} SEVERE Disconnection details:`, context.connection.error);
        }
    });
    
    // Connect
    console.log(`${new Date().toISOString()} INFO Connecting to amqps://${endpoint.host}:${endpoint.port}`);
    container.connect(connectionOptions);
    
    // Return a promise that runs indefinitely (like Python while thread.is_alive())
    return new Promise(() => {
        // This promise never resolves, keeping the connection alive
    });
}

// ======== CREATE AND CONSUME A SUBSCRIPTION ========
function logJson(message, jsonDict) {
    console.log(`${new Date().toISOString()} INFO ${message}: ${JSON.stringify(jsonDict, null, 2)}`);
}

async function subscribeAndReceive() {
    try {
        // Step 1: create a subscription using the actor API
        const subscriptionCreateResponse = await apiCreateSubscription();
        const subscriptionCreateResponseJson = subscriptionCreateResponse.json();
        logJson('Subscription create response', subscriptionCreateResponseJson);

        if (subscriptionCreateResponse.ok) {
            // Step 2: get the subscription status
            const subscriptionId = subscriptionCreateResponseJson.id;
            let subscriptionStatusResponse = await apiGetSubscription(subscriptionId);
            let subscriptionStatusResponseJson = subscriptionStatusResponse.json();
            logJson(`Subscription ${subscriptionId} status response`, subscriptionStatusResponseJson);
            let subscriptionStatus = subscriptionStatusResponseJson.status;

            // Step 3: while the subscription status is "REQUESTED", keep getting the status
            while (subscriptionStatus === 'REQUESTED') {
                await new Promise(resolve => setTimeout(resolve, 2000)); // Sleep 2 seconds
                subscriptionStatusResponse = await apiGetSubscription(subscriptionId);
                subscriptionStatusResponseJson = subscriptionStatusResponse.json();
                subscriptionStatus = subscriptionStatusResponseJson.status;
            }

            logJson(`Subscription ${subscriptionId} status response`, subscriptionStatusResponseJson);
            
            // Step 4a: if the status is "CREATED", connect to the endpoint and start the AMQP receiver
            if (subscriptionStatus === 'CREATED') {
                // NOTE to keep things simple, this code assumes that this response contains exactly one endpoint!
                const endpoint = subscriptionStatusResponseJson.endpoints[0];
                console.log(`${new Date().toISOString()} INFO Using endpoint ${JSON.stringify(endpoint)}`);
                await amqpConnectAndListen(endpoint);
            } else {
                // Step 4b: if the status is not "CREATED" warn log and do nothing
                console.log(`${new Date().toISOString()} WARNING Unable to use subscription ${subscriptionId}`);
            }

        }
    } catch (error) {
        console.log(`${new Date().toISOString()} WARNING An exception occurred while running subscribe_and_receive: ${error.message}`);
    }
}

// ======== STARTUP AND RUN LOOP ========
function dumpConfig() {
    console.log(`${new Date().toISOString()} INFO ACTOR_API_HOST: '${ACTOR_API_HOST}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_API_PORT: '${ACTOR_API_PORT}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_API_SUBSCRIPTION_SELECTOR: '${ACTOR_API_SUBSCRIPTION_SELECTOR}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_COMMON_NAME: '${ACTOR_COMMON_NAME}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM: '${ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM}'`);
    console.log(`${new Date().toISOString()} INFO CA_CERTIFICATE_PEM: '${CA_CERTIFICATE_PEM}'`);
}

async function main() {
    console.log(`${new Date().toISOString()} INFO Starting application`);
    dumpConfig();
    
    try {
        await subscribeAndReceive();
    } catch (error) {
        console.log(`${new Date().toISOString()} SEVERE Application error: ${error.message}`);
        console.error(error);
        process.exit(1);
    }
    
    // Handle graceful shutdown
    process.on('SIGINT', () => {
        console.log(`${new Date().toISOString()} INFO Application stopped`);
        process.exit(0);
    });
}

main();