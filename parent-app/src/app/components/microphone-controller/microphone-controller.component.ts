import { Component, OnInit, OnDestroy, ViewChild, ElementRef, AfterViewInit, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { SocketService } from '../../services/socket.service';
import { PostMessageService } from '../../services/postmessage.service';

@Component({
  selector: 'app-microphone-controller',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './microphone-controller.component.html',
  styleUrl: './microphone-controller.component.scss'
})
export class MicrophoneControllerComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild('visualizer') visualizerCanvas!: ElementRef<HTMLCanvasElement>;

  isStreaming = false;
  message = '';
  messageClass = '';
  totalEchoBytes = 0;
  origin = '...';
  windowSize = '...';

  private ctx: CanvasRenderingContext2D | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private dataArray: Uint8Array | null = null;
  private stream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private animationId: number | null = null;
  private subscriptions: Subscription[] = [];

  constructor(
    private socketService: SocketService,
    private postMessageService: PostMessageService
  ) {}

  ngOnInit(): void {
    this.origin = window.location.hostname || 'localhost';
    this.updateWindowSize();

    this.socketService.connect();

    // Listen for audio packet echoes from backend
    this.subscriptions.push(
      this.socketService.onAudioPacketEcho().subscribe(data => {
        const len = (data as any).byteLength || (data as any).buffer?.byteLength || (data as any).length || 0;
        if (len > 0) {
          this.totalEchoBytes += len;

          // Report echo stats back to Parent
          this.postMessageService.sendToParent({
            type: 'IFRAME_ECHO',
            length: len
          });
        }
      })
    );

    // Listen for stop message from parent
    this.subscriptions.push(
      this.postMessageService.onMessage('STOP_STREAM').subscribe(() => {
        if (this.isStreaming) {
          this.stopCapturing();
        }
      })
    );
  }

  ngAfterViewInit(): void {
    this.ctx = this.visualizerCanvas.nativeElement.getContext('2d');
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(sub => sub.unsubscribe());
    this.socketService.disconnect();
    this.stopCapturing();

    // Notify parent/opener when closing
    this.postMessageService.sendToParent({ type: 'WINDOW_CLOSING' });
  }

  @HostListener('window:resize')
  onResize(): void {
    this.updateWindowSize();
    if (this.visualizerCanvas) {
      const canvas = this.visualizerCanvas.nativeElement;
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
    }
  }

  @HostListener('window:beforeunload')
  onBeforeUnload(): void {
    this.postMessageService.sendToParent({ type: 'WINDOW_CLOSING' });
  }

  get echoCountKB(): string {
    return (this.totalEchoBytes / 1024).toFixed(2);
  }

  private updateWindowSize(): void {
    this.windowSize = `${window.innerWidth}x${window.innerHeight}`;
  }

  async startCapturing(): Promise<void> {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();

      // Visualizer setup
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.source = this.audioContext.createMediaStreamSource(this.stream);
      this.source.connect(this.analyser);

      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      const canvas = this.visualizerCanvas.nativeElement;
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
      this.draw();

      // Processor for sending data
      this.processor = this.audioContext.createScriptProcessor(4096, 1, 1);
      this.source.connect(this.processor);
      this.processor.connect(this.audioContext.destination);

      this.processor.onaudioprocess = (e) => {
        const inputData = e.inputBuffer.getChannelData(0);
        const bufferCopy = inputData.buffer.slice(0);

        // 1. Send to Parent (postMessage)
        this.postMessageService.sendToParent({
          type: 'AUDIO_PACKET',
          payload: bufferCopy
        });

        // 2. Send to Backend (Socket.io)
        this.socketService.sendAudioPacket(bufferCopy);
      };

      this.isStreaming = true;
      this.message = '';
      this.messageClass = 'success';

    } catch (err: any) {
      this.postMessageService.sendToParent({ type: 'ERROR', error: err.message });
      this.message = 'Error: ' + err.message;
      this.messageClass = 'error';
    }
  }

  stopCapturing(): void {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }

    // Clear canvas
    if (this.ctx && this.visualizerCanvas) {
      const canvas = this.visualizerCanvas.nativeElement;
      this.ctx.fillStyle = 'rgba(15, 23, 42, 1)';
      this.ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    this.isStreaming = false;
    this.message = 'Streaming stopped.';
    this.messageClass = 'dim';

    this.postMessageService.sendToParent({ type: 'STREAM_STOPPED' });
  }

  private draw(): void {
    if (!this.analyser || !this.ctx || !this.dataArray) return;

    this.animationId = requestAnimationFrame(() => this.draw());

    this.analyser.getByteTimeDomainData(this.dataArray);

    const canvas = this.visualizerCanvas.nativeElement;
    this.ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
    this.ctx.fillRect(0, 0, canvas.width, canvas.height);

    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = '#6366f1';
    this.ctx.beginPath();

    const sliceWidth = canvas.width * 1.0 / this.dataArray.length;
    let x = 0;

    for (let i = 0; i < this.dataArray.length; i++) {
      const v = this.dataArray[i] / 128.0;
      const y = v * canvas.height / 2;

      if (i === 0) {
        this.ctx.moveTo(x, y);
      } else {
        this.ctx.lineTo(x, y);
      }
      x += sliceWidth;
    }

    this.ctx.lineTo(canvas.width, canvas.height / 2);
    this.ctx.stroke();
  }
}
