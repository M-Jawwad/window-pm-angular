import { Component, OnInit, OnDestroy, ViewChild, ElementRef, AfterViewInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { SocketService } from '../../services/socket.service';
import { PostMessageService, PostMessageData } from '../../services/postmessage.service';

@Component({
  selector: 'app-audio-processor',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './audio-processor.component.html',
  styleUrl: './audio-processor.component.scss'
})
export class AudioProcessorComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild('audioFrame') audioFrame!: ElementRef<HTMLIFrameElement>;
  @ViewChild('moveableWindow') moveableWindow!: ElementRef<HTMLDivElement>;
  @ViewChild('windowHeader') windowHeader!: ElementRef<HTMLDivElement>;

  totalBytes = 0;
  totalEchoBytes = 0;
  totalIframeEchoBytes = 0;
  sessionDuration = '00:00';
  statusText = 'Idle';
  statusClass = 'waiting';
  progressWidth = 0;
  errorLog = '';
  isBridgeActive = false;
  showIframe = false;
  iframeSrc: SafeResourceUrl = '';

  private subscriptions: Subscription[] = [];
  private stopwatchInterval: ReturnType<typeof setInterval> | null = null;
  private startTime: Date | null = null;
  private popup: Window | null = null;
  private popupCheckInterval: ReturnType<typeof setInterval> | null = null;
  private bridgeStartTime: number = 0; // Track when bridge was started to ignore stale messages

  // Drag state
  private isDragging = false;
  private initialX = 0;
  private initialY = 0;
  private xOffset = 0;
  private yOffset = 0;

  constructor(
    private socketService: SocketService,
    private postMessageService: PostMessageService,
    private sanitizer: DomSanitizer
  ) {}

  ngOnInit(): void {
    this.socketService.connect();

    // Listen for audio packet echoes from backend
    this.subscriptions.push(
      this.socketService.onAudioPacketEcho().subscribe(data => {
        const byteLength = (data as any).byteLength || 0;
        this.totalEchoBytes += byteLength;
      })
    );

    // Listen for messages from iframe
    this.subscriptions.push(
      this.postMessageService.onMessage().subscribe(data => {
        this.handlePostMessage(data);
      })
    );
  }

  ngAfterViewInit(): void {
    this.setupDragListeners();
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(sub => sub.unsubscribe());
    this.socketService.disconnect();
    if (this.stopwatchInterval) {
      clearInterval(this.stopwatchInterval);
    }
    if (this.popupCheckInterval) {
      clearInterval(this.popupCheckInterval);
    }
  }

  private handlePostMessage(data: PostMessageData): void {
    switch (data.type) {
      case 'AUDIO_PACKET':
        this.totalBytes += (data.payload as ArrayBuffer)?.byteLength || 0;
        this.statusText = 'Receiving';
        this.statusClass = '';
        this.progressWidth = (this.totalBytes % 10240) / 102.4;
        break;

      case 'IFRAME_ECHO':
        this.totalIframeEchoBytes += data.length || 0;
        break;

      case 'STREAM_STOPPED':
        // Just update status, don't close the bridge
        this.statusText = 'Stopped';
        this.statusClass = 'waiting';
        break;

      case 'WINDOW_CLOSING':
        // Ignore WINDOW_CLOSING messages within 1 second of starting bridge
        // This prevents stale messages from previous iframe instances
        if (Date.now() - this.bridgeStartTime > 1000) {
          this.handleWindowClosed();
        }
        break;

      case 'ERROR':
        this.errorLog = `Iframe Error: ${data.error}`;
        this.statusText = 'Error';
        this.statusClass = 'error';
        break;
    }
  }

  get byteCountKB(): string {
    return (this.totalBytes / 1024).toFixed(2);
  }

  get echoCountKB(): string {
    return (this.totalEchoBytes / 1024).toFixed(2);
  }

  get iframeEchoCountKB(): string {
    return (this.totalIframeEchoBytes / 1024).toFixed(2);
  }

  toggleBridge(): void {
    if (this.isBridgeActive) {
      this.stopBridge();
    } else {
      this.startBridge();
    }
  }

  private startBridge(): void {
    this.isBridgeActive = true;
    this.showIframe = true;
    this.bridgeStartTime = Date.now(); // Track when bridge started
    // Add timestamp to force iframe reload on each open
    this.iframeSrc = this.sanitizer.bypassSecurityTrustResourceUrl(`/iframe?t=${this.bridgeStartTime}`);

    // Start stopwatch
    this.startTime = new Date();
    this.stopwatchInterval = setInterval(() => this.updateStopwatch(), 1000);
    this.updateStopwatch();
  }

  stopBridge(): void {
    // Prevent multiple calls
    if (!this.isBridgeActive && !this.showIframe) {
      return;
    }

    // Signal the iframe to stop
    if (this.audioFrame?.nativeElement?.contentWindow) {
      this.postMessageService.sendToIframe(this.audioFrame.nativeElement, { type: 'STOP_STREAM' });
    }

    // Close popup if it exists
    if (this.popup && !this.popup.closed) {
      this.popup.close();
    }
    this.popup = null;

    this.showIframe = false;
    this.iframeSrc = ''; // Clear iframe src
    this.statusText = 'Idle';
    this.statusClass = 'waiting';
    this.progressWidth = 0;
    this.isBridgeActive = false;

    // Stop and reset stopwatch
    if (this.stopwatchInterval) {
      clearInterval(this.stopwatchInterval);
      this.stopwatchInterval = null;
    }
    this.sessionDuration = '00:00';

    // Reset counters
    this.totalBytes = 0;
    this.totalEchoBytes = 0;
    this.totalIframeEchoBytes = 0;
  }

  closeWindow(): void {
    this.stopBridge();
  }

  popoutWindow(): void {
    const width = 500;
    const height = 650;
    const left = (window.screen.width / 2) - (width / 2);
    const top = (window.screen.height / 2) - (height / 2);

    this.popup = window.open(
      '/iframe',
      'MicrophoneController',
      `width=${width},height=${height},left=${left},top=${top},menubar=no,status=no,toolbar=no`
    );

    if (this.popup) {
      this.showIframe = false;

      // Fallback polling for window closure
      if (this.popupCheckInterval) clearInterval(this.popupCheckInterval);
      this.popupCheckInterval = setInterval(() => {
        if (this.popup && this.popup.closed) {
          this.handleWindowClosed();
        }
      }, 1000);
    }
  }

  private handleWindowClosed(): void {
    if (this.popupCheckInterval) {
      clearInterval(this.popupCheckInterval);
      this.popupCheckInterval = null;
    }
    console.log('Bridge window closed');
    this.popup = null;
    this.stopBridge();
  }

  private updateStopwatch(): void {
    if (!this.startTime) return;
    const now = new Date();
    const diff = Math.floor((now.getTime() - this.startTime.getTime()) / 1000);
    const mins = Math.floor(diff / 60).toString().padStart(2, '0');
    const secs = (diff % 60).toString().padStart(2, '0');
    this.sessionDuration = `${mins}:${secs}`;
  }

  // Drag functionality
  private setupDragListeners(): void {
    document.addEventListener('mousemove', (e) => this.onDrag(e));
    document.addEventListener('mouseup', () => this.onDragEnd());
  }

  onDragStart(event: MouseEvent): void {
    this.initialX = event.clientX - this.xOffset;
    this.initialY = event.clientY - this.yOffset;
    this.isDragging = true;
  }

  private onDrag(event: MouseEvent): void {
    if (!this.isDragging || !this.moveableWindow) return;

    event.preventDefault();
    const currentX = event.clientX - this.initialX;
    const currentY = event.clientY - this.initialY;

    this.xOffset = currentX;
    this.yOffset = currentY;

    this.moveableWindow.nativeElement.style.transform = `translate3d(${currentX}px, ${currentY}px, 0)`;
  }

  private onDragEnd(): void {
    this.isDragging = false;
  }
}
