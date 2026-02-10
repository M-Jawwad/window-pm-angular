require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { Server } = require('socket.io');
const { ChimeSDKMeetings } = require('@aws-sdk/client-chime-sdk-meetings');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Initialize Chime SDK Client
// AWS Credentials should be provided via environment variables:
// AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN (optional)
const chime = new ChimeSDKMeetings({ region: process.env.AWS_REGION || 'us-east-1' });

// Store active meetings in memory for demonstration purposes
// In a real app, use a database (DynamoDB, Redis, etc.)
const meetingCache = {};

// ----------------------------------------------------------------------
// Chime API Routes
// ----------------------------------------------------------------------

const apiRouter = express.Router();

// Helper to Create/Get Meeting
const getOrCreateMeeting = async (meetingId) => {
    // If meeting exists in cache, return it
    if (meetingId && meetingCache[meetingId]) {
        return meetingCache[meetingId];
    }

    // Generate new ID if not provided
    const newMeetingId = meetingId || uuidv4();

    try {
        const response = await chime.createMeeting({
            ClientRequestToken: uuidv4(),
            MediaRegion: 'us-east-1',
            ExternalMeetingId: newMeetingId.substring(0, 64),
        });

        meetingCache[response.Meeting.MeetingId] = response.Meeting;
        return response.Meeting;
    } catch (err) {
        console.error('Error creating meeting:', err);
        throw err;
    }
};

// POST /chime/join - For authenticated users (Doctors/Staff)
apiRouter.post('/chime/join', async (req, res) => {
    try {
        const { userId, soapNoteId, patientId, displayName } = req.body;

        // Use soapNoteId or patientId as a basis for the meeting ID ensures persistence
        // Or generate a new one if not provided
        const meetingReferenceId = soapNoteId || patientId || uuidv4();

        const meeting = await getOrCreateMeeting(meetingReferenceId);

        // Create Attendee
        const attendeeResponse = await chime.createAttendee({
            MeetingId: meeting.MeetingId,
            ExternalUserId: `${userId ? userId : uuidv4()}`.substring(0, 64),
        });

        res.json({
            meeting: meeting,
            attendee: attendeeResponse.Attendee,
            userName: displayName || 'Doctor',
            patientJoinUrl: `http://localhost:4200/join/${meetingReferenceId}` // Example URL
        });
    } catch (err) {
        console.error('Failed to join meeting:', err);
        res.status(500).json({ error: 'Failed to join meeting' });
    }
});

// POST /chime/join-public-uuid - For Patients (Token-based)
apiRouter.post('/chime/join-public-uuid', async (req, res) => {
    try {
        const { token } = req.body;

        // In a real app, decode token to get meeting ID.
        // For demo, we assume token IS the meeting ID or a mapping to it.
        const meetingId = token;

        const meeting = await getOrCreateMeeting(meetingId);

        const attendeeResponse = await chime.createAttendee({
            MeetingId: meeting.MeetingId,
            ExternalUserId: `patient-${uuidv4()}`.substring(0, 64),
        });

        res.json({
            meeting: meeting,
            attendee: attendeeResponse.Attendee,
            userName: 'Patient'
        });
    } catch (err) {
        console.error('Failed to join public meeting:', err);
        res.status(500).json({ error: 'Failed to join meeting' });
    }
});

// POST /chime/patient-info-uuid - Get patient info from token
apiRouter.post('/chime/patient-info-uuid', (req, res) => {
    const { token } = req.body;
    // Mock response
    res.json({
        userName: 'John Doe (Patient)',
        meetingId: token
    });
});

// GET /chime/access-status/:soapNoteId - Check if meeting is active/allowed
apiRouter.get('/chime/access-status/:soapNoteId', (req, res) => {
    res.json({ allowed: true });
});

// DELETE /chime/meeting/:meetingId - End the meeting
apiRouter.delete('/chime/meeting/:meetingId', async (req, res) => {
    try {
        const { meetingId } = req.params;
        await chime.deleteMeeting({ MeetingId: meetingId });
        delete meetingCache[meetingId];
        res.sendStatus(204);
    } catch (err) {
        console.error('Failed to delete meeting:', err);
        res.status(500).json({ error: 'Failed to delete meeting' });
    }
});

// POST /chime/attendee - Create an attendee (e.g. for Recording Bot)
apiRouter.post('/chime/attendee', async (req, res) => {
    try {
        const { meetingId, externalUserId } = req.body;

        const attendeeResponse = await chime.createAttendee({
            MeetingId: meetingId,
            ExternalUserId: externalUserId,
        });

        // We need to fetch the meeting info as well to return it to the bot
        // In a real app, you might need to look it up or pass it in
        const meeting = meetingCache[meetingId];

        res.json({
            attendee: attendeeResponse.Attendee,
            meeting: meeting
        });
    } catch (err) {
        console.error('Failed to create attendee:', err);
        res.status(500).json({ error: 'Failed to create attendee' });
    }
});

app.use('/apis/v1', apiRouter);

// ----------------------------------------------------------------------
// Existing Static File & Socket.IO Logic
// ----------------------------------------------------------------------

// Check if Angular build exists
const angularDistPath = path.join(__dirname, 'angular-app', 'dist', 'angular-postmessage-app', 'browser');
const useAngular = fs.existsSync(angularDistPath);

if (useAngular) {
    console.log('Serving Angular application from:', angularDistPath);
    // Serve Angular build
    // Handle Angular routing - serve index.html for any non-API routes
    app.use(express.static(angularDistPath));

    app.get('*', (req, res, next) => {
        // Skip socket.io requests and API requests
        if (req.path.startsWith('/socket.io') || req.path.startsWith('/apis/v1')) {
            return next();
        }
        res.sendFile(path.join(angularDistPath, 'index.html'));
    });
} else {
    // Serve static files from the current directory (legacy mode)
    app.use(express.static(__dirname));

    // Explicit route for index.html
    app.get('/', (req, res) => {
        res.sendFile(path.join(__dirname, 'index.html'));
    });
}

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
