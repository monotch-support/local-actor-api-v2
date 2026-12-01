const rhea = require('rhea');
const fs = require('fs');

// Configuration by environment variables
const ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM = process.env.ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM || 'pem_with_x509_certificate_chain_and_private_key';
const CA_CERTIFICATE_PEM = process.env.CA_CERTIFICATE_PEM || 'pem_with_x509_certificate';
const MESSAGE_APPLICATION_PROPERTIES_JSON = process.env.MESSAGE_APPLICATION_PROPERTIES_JSON || 'message_application_properties_json';

// Pre-known endpoint information
const ENDPOINT_HOST = process.env.ENDPOINT_HOST || 'amqp_endpoint_host';
const ENDPOINT_PORT = process.env.ENDPOINT_PORT || 'amqp_endpoint_port';
const ENDPOINT_TARGET = process.env.ENDPOINT_TARGET || 'amqp_endpoint_target_address';

// Message counter
let messageCount = 0;

// ======== AMQP 1.0 CLIENT ========
// No separate SSL config function needed - rhea expects these in connection options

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
        idle_time_out: 0,
        container_id: 'javascript-delivery-direct-example',
        // Enable SASL EXTERNAL for client certificate authentication
        enable_sasl_external: true
    };
    
    let sender = null;
    let sendTimer = null;
    
    container.on('connection_open', function (context) {
        console.log(`${new Date().toISOString()} DEBUG Connection opened`);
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
        // Send first message immediately
        sendMessage(context.sender);
        
        // Schedule subsequent messages every 1 second
        sendTimer = setInterval(() => {
            if (context.sender.sendable()) {
                sendMessage(context.sender);
            }
        }, 1000);
    });
    
    container.on('accepted', function (context) {
        // Message was accepted by the broker
    });
    
    container.on('rejected', function (context) {
        console.log(`${new Date().toISOString()} WARNING Message rejected:`, context.delivery.remote.error);
    });
    
    container.on('connection_close', function (context) {
        console.log(`${new Date().toISOString()} INFO Connection closed`);
        if (context.connection && context.connection.error) {
            console.log(`${new Date().toISOString()} SEVERE Connection close error:`, context.connection.error);
        }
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
        if (context.connection && context.connection.error) {
            console.log(`${new Date().toISOString()} SEVERE Disconnection details:`, context.connection.error);
        }
    });
    
    // Connect
    console.log(`${new Date().toISOString()} INFO Connecting to ${endpoint.host}:${endpoint.port}`);
    container.connect(connectionOptions);
}

// ======== DIRECT PUBLISH WITH KNOWN ENDPOINT ========
function directPublish() {
    try {
        // Create endpoint from environment variables
        const endpoint = {
            host: ENDPOINT_HOST,
            port: ENDPOINT_PORT,
            target: ENDPOINT_TARGET
        };
        
        console.log(`${new Date().toISOString()} INFO Using pre-known endpoint ${JSON.stringify(endpoint)}`);
        amqpConnectAndPublish(endpoint);
        
    } catch (error) {
        console.log(`${new Date().toISOString()} WARNING An exception occurred while running direct_publish: ${error.message}`);
    }
}

// ======== STARTUP AND RUN LOOP ========
function dumpConfig() {
    console.log(`${new Date().toISOString()} INFO ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM: '${ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM}'`);
    console.log(`${new Date().toISOString()} INFO CA_CERTIFICATE_PEM: '${CA_CERTIFICATE_PEM}'`);
    console.log(`${new Date().toISOString()} INFO MESSAGE_APPLICATION_PROPERTIES_JSON: '${MESSAGE_APPLICATION_PROPERTIES_JSON}'`);
    console.log(`${new Date().toISOString()} INFO ENDPOINT_HOST: '${ENDPOINT_HOST}'`);
    console.log(`${new Date().toISOString()} INFO ENDPOINT_PORT: '${ENDPOINT_PORT}'`);
    console.log(`${new Date().toISOString()} INFO ENDPOINT_TARGET: '${ENDPOINT_TARGET}'`);
}

function main() {
    console.log(`${new Date().toISOString()} INFO Starting application`);
    dumpConfig();
    
    try {
        directPublish();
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