const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const PORT = process.env.PORT || 3001;

// Check if Angular build exists
const angularDistPath = path.join(__dirname, 'angular-app', 'dist', 'angular-postmessage-app', 'browser');
const useAngular = fs.existsSync(angularDistPath);

if (useAngular) {
    console.log('Serving Angular application from:', angularDistPath);
    // Serve Angular build
    app.use(express.static(angularDistPath));
    
    // Handle Angular routing - serve index.html for any non-API routes
    app.get('*', (req, res, next) => {
        // Skip socket.io requests
        if (req.path.startsWith('/socket.io')) {
            return next();
        }
        res.sendFile(path.join(angularDistPath, 'index.html'));
    });
} else {
    console.log('Angular build not found, serving static HTML files');
    // Serve static files from the current directory (legacy mode)
    app.use(express.static(__dirname));
    
    // Explicit route for index.html
    app.get('/', (req, res) => {
        res.sendFile(path.join(__dirname, 'index.html'));
    });
}

const http = require('http');
const { Server } = require('socket.io');

const server = http.createServer(app);
const io = new Server(server);

io.on('connection', (socket) => {
    console.log('Client connected to WebSocket:', socket.id);
    let bytesEchoedSinceLastLog = 0;
    let lastLogTime = Date.now();

    socket.on('AUDIO_PACKET', (data) => {
        // Echo the audio packet to all connected clients (including index.html)
        io.emit('AUDIO_PACKET_ECHO', data);
        
        bytesEchoedSinceLastLog += (data.byteLength || data.length || 0);
        
        const now = Date.now();
        if (now - lastLogTime >= 5000) {
            console.log(`[${new Date().toLocaleTimeString()}] Echoed ${(bytesEchoedSinceLastLog / 1024).toFixed(2)} KB to client ${socket.id} in the last 5s`);
            bytesEchoedSinceLastLog = 0;
            lastLogTime = now;
        }
    });

    socket.on('disconnect', () => {
        console.log('Client disconnected from WebSocket:', socket.id);
    });
});

server.listen(PORT, () => {
    console.log(`Server is running at http://localhost:${PORT}`);
    console.log('Press Ctrl+C to stop the server.');
});

// Handle graceful shutdown
let isShuttingDown = false;
function gracefulShutdown() {
    if (isShuttingDown) {
        console.log('Forcing immediate exit...');
        process.exit(1);
    }
    isShuttingDown = true;
    console.log('\nReceived kill signal, shutting down gracefully...');
    
    // Close the server
    server.close(() => {
        console.log('Closed out remaining connections.');
        process.exit(0);
    });

    // Force close if it takes too long
    setTimeout(() => {
        console.error('Could not close connections in time, forcefully shutting down');
        process.exit(1);
    }, 2000); // Reduced to 2 seconds for snappier exit
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

// Windows workaround for Ctrl+C
if (process.platform === 'win32') {
    const rl = require('readline').createInterface({
        input: process.stdin,
        output: process.stdout
    });

    rl.on('SIGINT', () => {
        process.emit('SIGINT');
    });
}
