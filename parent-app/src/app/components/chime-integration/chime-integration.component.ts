import { Component, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { PostMessageService, PostMessageData } from '../../services/postmessage.service';

@Component({
    selector: 'app-chime-integration',
    standalone: true,
    imports: [CommonModule],
    templateUrl: './chime-integration.component.html',
    styleUrls: ['./chime-integration.component.scss']
})
export class ChimeIntegrationComponent implements OnDestroy {
    private chimeWindow: Window | null = null;
    private messageSubscription: Subscription;
    private checkWindowInterval: any;

    chimeWindowOpen = false;
    lastEvent: any = null;

    // URL for the Chime application
    private readonly chimeAppUrl = 'http://localhost:4201';

    constructor(private postMessageService: PostMessageService) {
        this.messageSubscription = this.postMessageService.onMessage().subscribe(msg => {
            this.handleMessage(msg);
        });
    }

    openChimeWindow() {
        if (this.chimeWindow && !this.chimeWindow.closed) {
            this.chimeWindow.focus();
            return;
        }

        const width = 650;
        const height = 450;
        const left = (screen.width - width) / 2;
        const top = (screen.height - height) / 2;

        this.chimeWindow = window.open(
            this.chimeAppUrl,
            'ChimeWindow',
            `width=${width},height=${height},left=${left},top=${top}`
        );

        if (this.chimeWindow) {
            this.chimeWindowOpen = true;
            this.startWindowCheck();
        }
    }

    closeChimeWindow() {
        if (this.chimeWindow) {
            this.chimeWindow.close();
            this.chimeWindow = null;
            this.chimeWindowOpen = false;
            this.stopWindowCheck();
        }
    }

    private startWindowCheck() {
        this.stopWindowCheck();
        this.checkWindowInterval = setInterval(() => {
            if (this.chimeWindow && this.chimeWindow.closed) {
                this.chimeWindow = null;
                this.chimeWindowOpen = false;
                this.stopWindowCheck();
                console.log('[ParentApp] Chime window detected closed');
            }
        }, 1000);
    }

    private stopWindowCheck() {
        if (this.checkWindowInterval) {
            clearInterval(this.checkWindowInterval);
            this.checkWindowInterval = null;
        }
    }

    // State tracking
    transcriptionStatus: 'idle' | 'active' = 'idle';
    audioChunkCount = 0;
    lastHeartbeatTime: number = 0;
    connectionStatus: 'connected' | 'disconnected' | 'unknown' = 'unknown';
    connectionBreakTime: Date | null = null;

    private heartbeatCheckInterval: any;
    private readonly HEARTBEAT_TIMEOUT_MS = 10000; // 10s timeout

    private handleMessage(msg: PostMessageData) {
        // Filter out Angular DevTools messages
        if (msg['source'] === 'angular-devtools-backend' || msg['type'] === undefined) {
            return;
        }

        // Log all messages from Chime (optional, can be noisy for chunks)
        if (msg.type !== 'AUDIO_CHUNK') {
            console.log('[ParentApp] Received message:', msg);
        }

        const { type, timestamp } = msg;
        this.lastEvent = { type, timestamp: new Date(timestamp || Date.now()) };

        switch (msg.type) {
            case 'CHIME_WINDOW_READY':
                this.connectionStatus = 'connected';
                this.initializeChimeAuth();
                this.startHeartbeatMonitoring();
                break;

            case 'HEARTBEAT_PING':
                this.lastHeartbeatTime = Date.now();
                this.connectionStatus = 'connected';
                this.sendHeartbeatPong();
                break;

            case 'AUDIO_STREAM_STARTED':
                this.transcriptionStatus = 'active';
                this.sendTranscriptionStatus('active', 'Transcription started by parent');
                break;

            case 'AUDIO_STREAM_STOPPED':
                this.transcriptionStatus = 'idle';
                this.sendTranscriptionStatus('idle', 'Transcription stopped by parent');
                break;

            case 'AUDIO_CHUNK':
                this.audioChunkCount++;
                break;

            case 'TRANSCRIPTION_STATUS':
            case 'MEETING_ENDED':
                // Just logging for now
                break;
        }
    }

    private startHeartbeatMonitoring() {
        this.stopHeartbeatMonitoring();
        this.lastHeartbeatTime = Date.now(); // Reset

        this.heartbeatCheckInterval = setInterval(() => {
            const now = Date.now();
            if (now - this.lastHeartbeatTime > this.HEARTBEAT_TIMEOUT_MS) {
                if (this.connectionStatus === 'connected') {
                    this.connectionStatus = 'disconnected';
                    this.connectionBreakTime = new Date();
                    console.warn('[ParentApp] Connection broken at', this.connectionBreakTime);
                }
            }
        }, 1000);
    }

    private stopHeartbeatMonitoring() {
        if (this.heartbeatCheckInterval) {
            clearInterval(this.heartbeatCheckInterval);
            this.heartbeatCheckInterval = null;
        }
    }

    private sendTranscriptionStatus(status: 'idle' | 'active', message?: string) {
        if (this.chimeWindow) {
            this.postMessageService.sendToWindow(
                this.chimeWindow,
                {
                    type: 'TRANSCRIPTION_STATUS',
                    status,
                    message
                },
                this.chimeAppUrl
            );
        }
    }

    private initializeChimeAuth() {
        // Prepare auth data required by Chime app
        // In a real app, this would come from a service/store
        const authData = {
            authToken: 'mock-auth-token-' + Date.now(),
            userId: 'doctor-123',
            userName: 'Dr. Parent User',
            mode: 'consult',
            autoJoin: true,
            sender: 'parent-app' // custom field if needed
        };

        console.log('[ParentApp] Sending INIT_AUTH to Chime window');

        if (this.chimeWindow) {
            this.postMessageService.sendToWindow(
                this.chimeWindow,
                {
                    type: 'INIT_AUTH',
                    data: authData
                },
                this.chimeAppUrl
            );
        }
    }

    private sendHeartbeatPong() {
        if (this.chimeWindow) {
            this.postMessageService.sendToWindow(
                this.chimeWindow,
                {
                    type: 'HEARTBEAT_PONG',
                    timestamp: Date.now()
                },
                this.chimeAppUrl
            );
        }
    }

    ngOnDestroy() {
        this.messageSubscription.unsubscribe();
        this.stopWindowCheck();
        this.stopHeartbeatMonitoring();
    }
}
