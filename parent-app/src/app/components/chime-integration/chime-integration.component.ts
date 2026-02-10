import { Component, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { PostMessageService, PostMessageData } from '../../services/postmessage.service';

@Component({
    selector: 'app-chime-integration',
    standalone: true,
    imports: [CommonModule],
    template: `
    <div class="chime-integration-container">
      <h2>Chime Integration</h2>
      
      <div class="actions">
        <button (click)="openChimeWindow()" [disabled]="chimeWindowOpen">
          {{ chimeWindowOpen ? 'Chime Window Open' : 'Open Chime Window' }}
        </button>
        
        <button *ngIf="chimeWindowOpen" (click)="closeChimeWindow()" class="secondary">
          Close Window
        </button>
      </div>

      <div class="status-panel" *ngIf="lastEvent">
        <h3>Last Event Received</h3>
        <pre>{{ lastEvent | json }}</pre>
      </div>
    </div>
  `,
    styles: [`
    .chime-integration-container {
      padding: 20px;
      max-width: 800px;
      margin: 0 auto;
    }
    
    .actions {
      display: flex;
      gap: 10px;
      margin-bottom: 20px;
    }

    button {
      padding: 10px 20px;
      background: #0056b3;
      color: white;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 16px;
    }

    button:disabled {
      background: #ccc;
      cursor: not-allowed;
    }

    button.secondary {
      background: #6c757d;
    }

    .status-panel {
      background: #f8f9fa;
      color: #111f2f;
      padding: 15px;
      border-radius: 4px;
      border: 1px solid #dee2e6;
    }

    pre {
      background: #e9ecef;
      padding: 10px;
      border-radius: 4px;
      overflow-x: auto;
    }
  `]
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

        const width = 800;
        const height = 600;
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

    private handleMessage(msg: PostMessageData) {
        // Filter out Angular DevTools messages
        if (msg['source'] === 'angular-devtools-backend' || msg['type'] === undefined) {
            return;
        }

        // Log all messages from Chime
        console.log('[ParentApp] Received message:', msg);
        const { type, timestamp } = msg;
        this.lastEvent = { type, timestamp: new Date(timestamp) };

        switch (msg.type) {
            case 'CHIME_WINDOW_READY':
                this.initializeChimeAuth();
                break;

            case 'HEARTBEAT_PING':
                this.sendHeartbeatPong();
                break;

            case 'AUDIO_STREAM_STARTED':
            case 'AUDIO_Chunk':
            case 'TRANSCRIPTION_STATUS':
                // Just verify we received them (logging is already done)
                break;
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
        // Optional: close window when component is destroyed
        // this.closeChimeWindow(); 
    }
}
