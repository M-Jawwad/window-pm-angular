import { Injectable, inject, signal, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, filter, interval, Subject } from 'rxjs';
import { AuthService, AuthMessage } from './auth.service';
import { environment } from '../../../environments/environment';

export interface ParentMessage {
  type: string;
  data?: unknown;
}

export type TranscriptionState =
  | 'idle'
  | 'loading'
  | 'starting'
  | 'active'
  | 'stopping'
  | 'denied';

export interface TranscriptionStatusMessage {
  type: 'TRANSCRIPTION_STATUS';
  status: TranscriptionState;
  message?: string;
}

export interface TranscriptionErrorMessage {
  type: 'TRANSCRIPTION_ERROR';
  error: string;
  errorType?: string;
}

/**
 * ParentCommsService - Handles postMessage communication with parent window
 *
 * The teleconsult app runs in a popup window opened by the main application.
 * This service manages the secure communication channel between them.
 */
@Injectable({ providedIn: 'root' })
export class ParentCommsService {
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly parentOrigin = environment.parentOrigin;

  readonly authReceived = signal(false);
  readonly isReady = signal(false);
  readonly transcriptionStatus = signal<TranscriptionState>('idle');
  readonly transcriptionStatusMessage = signal<string | null>(null);
  readonly backendReconnected = signal(0);
  readonly transcriptionError = signal<string | null>(null);

  // Heartbeat configuration and state
  private readonly HEARTBEAT_PING_INTERVAL = 3000; // 3 seconds
  private readonly HEARTBEAT_TIMEOUT = 10000; // 10 seconds
  private lastParentPongTimestamp = 0;
  private heartbeatActive = false;
  
  // Subject to emit when parent disconnects
  private parentDisconnectedSubject = new Subject<void>();
  readonly parentDisconnected$ = this.parentDisconnectedSubject.asObservable();

  /**
   * Initialize the postMessage listener
   */
  initialize(): void {
    // Listen for messages from parent
    fromEvent<MessageEvent>(window, 'message')
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        filter((event) => this.isAllowedOrigin(event.origin))
      )
      .subscribe((event) => this.handleMessage(event));

    // Notify parent we're ready
    this.sendReady();
    this.isReady.set(true);

    // Start heartbeat after initialization
    this.startChildHeartbeat();
  }

  /**
   * Handle incoming messages from parent
   */
  private handleMessage(event: MessageEvent): void {
    const { type, data } = event.data || {};

    switch (type) {
      case 'INIT_AUTH':
        console.log('[ParentComms] INIT_AUTH', data);
        this.auth.initFromParentMessage(data as AuthMessage);
        this.authReceived.set(true);
        break;

      case 'TRANSCRIPTION_STATUS':
        const statusData = event.data as TranscriptionStatusMessage;
        this.transcriptionStatus.set(statusData.status);
        this.transcriptionStatusMessage.set(statusData.message || null);
        break;

      case 'TRANSCRIPTION_ERROR':
        const errorData = event.data as TranscriptionErrorMessage;
        console.error('[ParentComms] Transcription error:', errorData.error);
        this.transcriptionError.set(errorData.error);
        this.transcriptionStatus.set('idle');
        break;

      case 'BACKEND_RECONNECTED':
        console.log('[ParentComms] Backend reconnected');
        this.backendReconnected.update((n) => n + 1);
        break;

      case 'HEARTBEAT_PING':
        // Parent sent PING, respond with PONG
        this.handleParentPing();
        break;

      case 'HEARTBEAT_PONG':
        // Parent responded to our PING
        this.handleParentPong();
        break;

      default:
        // Ignore unknown messages
        break;
    }
  }

  /**
   * Check if origin is allowed
   */
  private isAllowedOrigin(origin: string): boolean {
    const allowed = [
      window.location.origin,
      this.parentOrigin,
      environment.backendUrl.replace('/apis/v1', ''),
    ].filter(Boolean);

    return allowed.includes(origin);
  }

  /**
   * Send ready signal to parent
   */
  sendReady(): void {
    this.postToParent({ type: 'CHIME_WINDOW_READY' });
  }

  /**
   * Send audio stream started notification
   */
  sendStreamStarted(sampleRate: number): void {
    this.postToParent({
      type: 'AUDIO_STREAM_STARTED',
      sampleRate,
      channels: 1,
      timestamp: Date.now(),
    });
  }

  /**
   * Send audio chunk to parent for transcription
   */
  sendAudioChunk(audioData: ArrayBuffer, sampleRate: number): void {
    this.postToParent(
      {
        type: 'AUDIO_CHUNK',
        audioData,
        sampleRate,
        channels: 1,
        timestamp: Date.now(),
      },
      [audioData]
    );
  }

  /**
   * Send audio stream stopped notification
   */
  sendStreamStopped(): void {
    this.postToParent({
      type: 'AUDIO_STREAM_STOPPED',
      timestamp: Date.now(),
    });
  }

  /**
   * Notify parent that meeting has ended - parent should stop transcription
   */
  sendMeetingEnded(): void {
    this.postToParent({
      type: 'MEETING_ENDED',
      timestamp: Date.now(),
    });
  }

  /**
   * Set local transcription status immediately for UI feedback
   * This is used when the user clicks the record button to show loading state
   * before the parent responds
   */
  setLocalTranscriptionStatus(status: TranscriptionState): void {
    if (status === 'loading' || status === 'starting') {
      this.transcriptionStatusMessage.set(null);
    }
    this.transcriptionStatus.set(status);
  }

  private hasLoggedAudioChunk = false;

  /**
   * Send message to parent window
   */
  private postToParent(message: any, transfer?: Transferable[]): void {
    if (!window.opener) return;

    try {
      if (message.type !== 'AUDIO_CHUNK') {
        console.log('[ParentComms] Posting message to parent:', message);
      } else if (!this.hasLoggedAudioChunk) {
        console.log('[ParentComms] Posting first AUDIO_CHUNK to parent:', message);
        this.hasLoggedAudioChunk = true;
      }
      window.opener.postMessage(message, this.parentOrigin, transfer);
    } catch (err) {
      console.error('[ParentComms] Error posting to parent:', err);
    }
  }

  /**
   * Start child-side heartbeat mechanism
   * Sends PING every 3 seconds and checks for parent timeout
   */
  private startChildHeartbeat(): void {
    if (this.heartbeatActive) {
      return; // Already running
    }

    // Check if window.opener exists
    if (!window.opener) {
      console.warn('[ParentComms] No window.opener, cannot start heartbeat');
      return;
    }

    console.log('[ParentComms] Starting child heartbeat');
    this.heartbeatActive = true;
    this.lastParentPongTimestamp = Date.now();

    // Send PING to parent every 3 seconds
    interval(this.HEARTBEAT_PING_INTERVAL)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (window.opener && !window.opener.closed) {
          this.sendPing();
        } else {
          // Parent window is closed, emit disconnection
          this.stopChildHeartbeat();
          this.parentDisconnectedSubject.next();
        }
      });

    // Check for parent timeout every 1 second
    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.checkParentTimeout();
      });
  }

  /**
   * Stop child-side heartbeat mechanism
   */
  private stopChildHeartbeat(): void {
    if (!this.heartbeatActive) {
      return; // Already stopped
    }

    console.log('[ParentComms] Stopping child heartbeat');
    this.heartbeatActive = false;
  }

  /**
   * Send HEARTBEAT_PING to parent window
   */
  private sendPing(): void {
    if (!window.opener) {
      return;
    }

    try {
      window.opener.postMessage(
        { type: 'HEARTBEAT_PING', timestamp: Date.now() },
        this.parentOrigin
      );
    } catch (error) {
      console.warn('[ParentComms] Error sending heartbeat ping:', error);
    }
  }

  /**
   * Handle HEARTBEAT_PING received from parent window
   */
  private handleParentPing(): void {
    // Parent sent PING, respond with PONG
    if (!window.opener) {
      return;
    }

    try {
      window.opener.postMessage(
        { type: 'HEARTBEAT_PONG', timestamp: Date.now() },
        this.parentOrigin
      );
    } catch (error) {
      console.warn('[ParentComms] Error sending heartbeat pong:', error);
    }
  }

  /**
   * Handle HEARTBEAT_PONG received from parent window
   */
  private handleParentPong(): void {
    this.lastParentPongTimestamp = Date.now();
  }

  /**
   * Check if parent window has timed out (no PONG received in 10 seconds)
   */
  private checkParentTimeout(): void {
    if (!this.heartbeatActive) {
      return;
    }

    const now = Date.now();
    const timeSinceLastPong = now - this.lastParentPongTimestamp;

    if (timeSinceLastPong > this.HEARTBEAT_TIMEOUT) {
      console.warn(
        '[ParentComms] Parent window timeout detected - no PONG received in',
        timeSinceLastPong,
        'ms'
      );

      // Parent window is not responding, emit disconnection event
      this.stopChildHeartbeat();
      this.parentDisconnectedSubject.next();
    }
  }
}
