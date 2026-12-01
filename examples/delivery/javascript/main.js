const rhea = require('rhea');
const fs = require('fs');
const https = require('https');

// Configuration by environment variables
const ACTOR_API_HOST = process.env.ACTOR_API_HOST || 'hostname_of_the_actor_api';
const ACTOR_API_PORT = process.env.ACTOR_API_PORT || 'port_of_the_actor_api';
const ACTOR_API_DELIVERY_SELECTOR = process.env.ACTOR_API_DELIVERY_SELECTOR || 'selector_of_the_delivery';
const ACTOR_COMMON_NAME = process.env.ACTOR_COMMON_NAME || 'cn_of_the_actor_client_certificate';
const ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM = process.env.ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM || 'pem_with_x509_certificate_chain_and_private_key';
const CA_CERTIFICATE_PEM = process.env.CA_CERTIFICATE_PEM || 'pem_with_x509_certificate';
const MESSAGE_APPLICATION_PROPERTIES_JSON = process.env.MESSAGE_APPLICATION_PROPERTIES_JSON || 'message_application_properties_json';

// Message counter
let messageCount = 0;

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

function apiGetDelivery(id) {
    return apiGet(`deliveries/${id}`);
}

function apiDeleteDelivery(id) {
    return apiDelete(`deliveries/${id}`);
}

function apiCreateDelivery() {
    const jsonData = {
        selector: ACTOR_API_DELIVERY_SELECTOR
    };
    return apiPost('deliveries', jsonData);
}

// ======== AMQP 1.0 CLIENT ========
function sendMessage(sender) {
    // Increment message counter
    messageCount++;
    // Create dynamic message content with counter and timestamp
    const now = new Date();
    const timeString = now.toTimeString().split(' ')[0]; // HH:MM:SS format
    const bodyText = `Hello World! Message #${messageCount} at ${timeString}`;
    const bodyBinary = Buffer.from(bodyText, 'utf8');
    
    // Parse application properties
    const properties = JSON.parse(MESSAGE_APPLICATION_PROPERTIES_JSON);
    
    // Create message with explicit data section for binary body
    const message = {
        // Use data_section to ensure body is sent as AMQP Data type (binary)
        body: rhea.message.data_section(bodyBinary),
        application_properties: properties
    };
    
    // Format properties in sorted order for consistent logging
    const sortedProperties = JSON.stringify(properties, Object.keys(properties).sort());
    console.log(`${new Date().toISOString()} INFO Sending message: body='${bodyText}', properties=${sortedProperties}`);
    
    sender.send(message);
}

function amqpConnectAndPublish(endpoint) {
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
        container_id: 'javascript-delivery-example',
        // Enable SASL EXTERNAL for client certificate authentication
        enable_sasl_external: true
    };
    
    let sender = null;
    let sendTimer = null;
    
    container.on('connection_open', function (context) {
        console.log(`${new Date().toISOString()} DEBUG Container reactor started`);
        console.log(`${new Date().toISOString()} DEBUG Creating sender for target: ${endpoint.target}`);
        // Create sender
        sender = context.connection.open_sender({
            target: {
                address: endpoint.target
            }
        });
    });
    
    container.on('sendable', function (context) {
        console.log(`${new Date().toISOString()} DEBUG Sender link opened, ready to send messages`);
        // Send first message immediately (like Java onLinkRemoteOpen)
        sendMessage(context.sender);
        
        // Schedule subsequent messages every 1 second
        sendTimer = setInterval(() => {
            if (context.sender.sendable()) {
                sendMessage(context.sender);
            }
        }, 1000);
    });
    
    container.on('accepted', function (context) {
        // Message was accepted by the broker - schedule next message (like Python on_settled)
    });
    
    container.on('rejected', function (context) {
        console.log(`${new Date().toISOString()} WARNING Message rejected:`, context.delivery.remote.error);
    });
    
    container.on('connection_close', function (context) {
        console.log(`${new Date().toISOString()} INFO Connection closed`);
        if (sendTimer) {
            clearInterval(sendTimer);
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
    });
    
    // Connect
    console.log(`${new Date().toISOString()} INFO Connecting to amqps://${endpoint.host}:${endpoint.port}`);
    container.connect(connectionOptions);
    
    // Return a promise that runs indefinitely (like Python while thread.is_alive())
    return new Promise(() => {
        // This promise never resolves, keeping the connection alive
    });
}

// ======== CREATE AND PUBLISH INTO A DELIVERY ========
function logJson(message, jsonDict) {
    console.log(`${new Date().toISOString()} INFO ${message}: ${JSON.stringify(jsonDict, null, 2)}`);
}

async function createAndPublish() {
    try {
        // Step 1: create a delivery using the actor API
        const deliveryCreateResponse = await apiCreateDelivery();
        const deliveryCreateResponseJson = deliveryCreateResponse.json();
        logJson('Delivery create response', deliveryCreateResponseJson);

        if (deliveryCreateResponse.ok) {
            // Step 2: get the delivery status
            const deliveryId = deliveryCreateResponseJson.id;
            let deliveryStatusResponse = await apiGetDelivery(deliveryId);
            let deliveryStatusResponseJson = deliveryStatusResponse.json();
            logJson(`Delivery ${deliveryId} status response`, deliveryStatusResponseJson);
            let deliveryStatus = deliveryStatusResponseJson.status;

            // Step 3: while the delivery status is "REQUESTED", keep getting the status
            while (deliveryStatus === 'REQUESTED') {
                await new Promise(resolve => setTimeout(resolve, 2000)); // Sleep 2 seconds
                deliveryStatusResponse = await apiGetDelivery(deliveryId);
                deliveryStatusResponseJson = deliveryStatusResponse.json();
                deliveryStatus = deliveryStatusResponseJson.status;
            }

            logJson(`Delivery ${deliveryId} status response`, deliveryStatusResponseJson);
            
            // Step 4a: if the status is "CREATED", get the endpoint information from the status response and use the endpoint with the AMQP 1.0 client
            if (deliveryStatus === 'CREATED') {
                // NOTE to keep things simple, this code assumes that this response contains exactly one endpoint!
                const endpoint = deliveryStatusResponseJson.endpoints[0];
                console.log(`${new Date().toISOString()} INFO Using endpoint ${JSON.stringify(endpoint)}`);
                await amqpConnectAndPublish(endpoint);
            } else {
                // Step 4b: if the status is not "CREATED" warn log and do nothing
                console.log(`${new Date().toISOString()} WARNING Unable to use delivery ${deliveryId}`);
            }

        }
    } catch (error) {
        console.log(`${new Date().toISOString()} WARNING An exception occurred while running create_and_publish: ${error.message}`);
    }
}

// ======== STARTUP AND RUN LOOP ========
function dumpConfig() {
    console.log(`${new Date().toISOString()} INFO ACTOR_API_HOST: '${ACTOR_API_HOST}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_API_PORT: '${ACTOR_API_PORT}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_API_DELIVERY_SELECTOR: '${ACTOR_API_DELIVERY_SELECTOR}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_COMMON_NAME: '${ACTOR_COMMON_NAME}'`);
    console.log(`${new Date().toISOString()} INFO ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM: '${ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM}'`);
    console.log(`${new Date().toISOString()} INFO CA_CERTIFICATE_PEM: '${CA_CERTIFICATE_PEM}'`);
    console.log(`${new Date().toISOString()} INFO MESSAGE_APPLICATION_PROPERTIES_JSON: '${MESSAGE_APPLICATION_PROPERTIES_JSON}'`);
}

async function main() {
    console.log(`${new Date().toISOString()} INFO Starting application`);
    dumpConfig();
    
    try {
        await createAndPublish();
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