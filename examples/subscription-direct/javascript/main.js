const rhea = require('rhea');
const fs = require('fs');

// Configuration by environment variables
const ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM = process.env.ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM || 'pem_with_x509_certificate_chain_and_private_key';
const CA_CERTIFICATE_PEM = process.env.CA_CERTIFICATE_PEM || 'pem_with_x509_certificate';

// Pre-known endpoint information
const ENDPOINT_HOST = process.env.ENDPOINT_HOST || 'amqp_endpoint_host';
const ENDPOINT_PORT = process.env.ENDPOINT_PORT || 'amqp_endpoint_port';
const ENDPOINT_SOURCE = process.env.ENDPOINT_SOURCE || 'amqp_endpoint_source_address';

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
        idle_time_out: 0,
        container_id: 'javascript-subscription-direct-example',
        // Enable SASL EXTERNAL for client certificate authentication
        enable_sasl_external: true
    };
    
    let receiver = null;
    
    container.on('connection_open', function (context) {
        console.log(`${new Date().toISOString()} DEBUG Connection opened`);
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
    console.log(`${new Date().toISOString()} INFO Connecting to ${endpoint.host}:${endpoint.port}`);
    container.connect(connectionOptions);
}

// ======== DIRECT SUBSCRIBE WITH KNOWN ENDPOINT ========
function directSubscribe() {
    try {
        // Create endpoint from environment variables
        const endpoint = {
            host: ENDPOINT_HOST,
            port: ENDPOINT_PORT,
            source: ENDPOINT_SOURCE
        };
        
        console.log(`${new Date().toISOString()} INFO Using pre-known endpoint ${JSON.stringify(endpoint)}`);
        amqpConnectAndListen(endpoint);
        
    } catch (error) {
        console.log(`${new Date().toISOString()} WARNING An exception occurred while running direct_subscribe: ${error.message}`);
    }
}

// ======== STARTUP AND RUN LOOP ========
function dumpConfig() {
    console.log(`${new Date().toISOString()} INFO ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM: '${ACTOR_CERTIFICATE_CHAIN_AND_KEY_PEM}'`);
    console.log(`${new Date().toISOString()} INFO CA_CERTIFICATE_PEM: '${CA_CERTIFICATE_PEM}'`);
    console.log(`${new Date().toISOString()} INFO ENDPOINT_HOST: '${ENDPOINT_HOST}'`);
    console.log(`${new Date().toISOString()} INFO ENDPOINT_PORT: '${ENDPOINT_PORT}'`);
    console.log(`${new Date().toISOString()} INFO ENDPOINT_SOURCE: '${ENDPOINT_SOURCE}'`);
}

function main() {
    console.log(`${new Date().toISOString()} INFO Starting application`);
    dumpConfig();
    
    try {
        directSubscribe();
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