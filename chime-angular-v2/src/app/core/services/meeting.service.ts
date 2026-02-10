import {
  Injectable,
  inject,
  signal,
  computed,
  effect,
  untracked,
} from '@angular/core';
import { VideoSdkAdapter } from '../video-sdk/video-sdk.interface';
import { AuthService } from './auth.service';
import { ParentCommsService } from './parent-comms.service';
import { ToastService } from './toast.service';
import { ChimeApiService } from './chime-api.service';
import {
  Attendee,
  VideoTile,
  ScreenShare,
  MeetingState,
  ConnectionQuality,
} from '../models';
import { environment } from '../../../environments/environment';

/**
 * MeetingService - Main orchestrator for meeting state and actions
 *
 * This is the single source of truth for all meeting-related state.
 * Components should only interact with this service, not the SDK directly.
 */
@Injectable({ providedIn: 'root' })
export class MeetingService {
  private readonly sdk = inject(VideoSdkAdapter);
  private readonly auth = inject(AuthService);
  private readonly parentComms = inject(ParentCommsService);
  private readonly toast = inject(ToastService);
  private readonly chimeApi = inject(ChimeApiService);

  // ─────────────────────────────────────────────────────────────
  // State Signals
  // ─────────────────────────────────────────────────────────────
  readonly state = signal<MeetingState>('idle');
  readonly meetingId = signal<string | null>(null);
  readonly patientJoinUrl = signal<string | null>(null);
  readonly isMuted = signal(false);
  readonly isVideoOn = signal(false);
  readonly isScreenSharing = signal(false);
  readonly isRecording = signal(false);
  readonly connectionQuality = signal<ConnectionQuality>('good');
  readonly error = signal<string | null>(null);

  // Collections
  readonly attendees = signal<Attendee[]>([]);
  readonly videoTiles = signal<VideoTile[]>([]);
  readonly screenShare = signal<ScreenShare | null>(null);

  // Timer
  readonly meetingStartTime = signal<number | null>(null);
  readonly meetingDuration = signal(0);
  private durationInterval: number | null = null;

  // State polling for pre-consult mode
  private statePollingInterval: number | null = null;

  // ─────────────────────────────────────────────────────────────
  // Computed
  // ─────────────────────────────────────────────────────────────
  readonly attendeeCount = computed(() => this.attendees().length);
  readonly isConnected = computed(() => this.state() === 'connected');
  readonly isHost = computed(() => this.auth.isDoctor()); // Only doctors (consult mode) can end meeting
  // Authenticated non-patient users (both nurses and doctors) can manage transcription and share
  readonly canManageMeeting = computed(
    () => this.auth.isAuthenticated() && !this.auth.isPatientFlow(),
  );
  readonly formattedDuration = computed(() => {
    const s = this.meetingDuration();
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  });

  constructor() {
    this.initializeSdk();
    this.setupSdkCallbacks();
    this.setupParentCommsEffects();
  }

  // ─────────────────────────────────────────────────────────────
  // Initialization
  // ─────────────────────────────────────────────────────────────
  private async initializeSdk(): Promise<void> {
    await this.sdk.initialize({
      backendUrl: environment.backendUrl,
      parentOrigin: environment.parentOrigin,
    });
  }

  private setupSdkCallbacks(): void {
    // Attendee events
    this.sdk.onAttendeeJoined = (attendee) => {
      this.attendees.update((list) => {
        // Avoid duplicates
        if (list.some((a) => a.id === attendee.id)) return list;
        return [...list, attendee];
      });
    };

    this.sdk.onAttendeeLeft = (id) => {
      this.attendees.update((list) => list.filter((a) => a.id !== id));
    };

    this.sdk.onAttendeeUpdated = (attendee) => {
      this.attendees.update((list) =>
        list.map((a) => (a.id === attendee.id ? { ...a, ...attendee } : a)),
      );
    };

    // Video tile events
    this.sdk.onVideoTileAdded = (tile) => {
      this.videoTiles.update((list) => {
        const existing = list.findIndex((t) => t.tileId === tile.tileId);
        if (existing >= 0) {
          return list.map((t, i) => (i === existing ? tile : t));
        }
        return [...list, tile];
      });
    };

    this.sdk.onVideoTileRemoved = (tileId) => {
      this.videoTiles.update((list) => list.filter((t) => t.tileId !== tileId));
    };

    this.sdk.onVideoTileUpdated = (tile) => {
      this.videoTiles.update((list) =>
        list.map((t) => (t.tileId === tile.tileId ? tile : t)),
      );
    };

    // Screen share
    this.sdk.onScreenShareChanged = (ss) => {
      this.screenShare.set(ss.active ? ss : null);
    };

    // Meeting ended
    this.sdk.onMeetingEnded = () => {
      this.handleMeetingEnded();
    };

    // Audio streaming for transcription
    this.sdk.onAudioChunk = (data, sampleRate) => {
      this.parentComms.sendAudioChunk(data, sampleRate);
    };

    // Connection quality changes
    this.sdk.onConnectionQualityChanged = (quality) => {
      this.connectionQuality.set(quality);
      if (quality === 'poor') {
        this.toast.warning(
          'Poor connection detected. Audio/Video quality may be affected.',
        );
      } else {
        this.toast.success('Connection quality restored');
      }
    };

    // Bot connection restored after network interruption
    this.sdk.onBotConnectionRestored = () => {
      if (this.isRecording()) {
        console.log(
          '[MeetingService] Bot connection restored, notifying parent',
        );
        this.parentComms.sendStreamStarted(16000);
        this.toast.success('Audio stream re-established');
      }
    };
  }

  private setupParentCommsEffects(): void {
    // React to backend reconnection
    effect(() => {
      const reconnectCount = this.parentComms.backendReconnected();
      if (reconnectCount === 0) return; // Skip initial value

      // Use untracked to avoid tracking state() in the effect
      untracked(() => {
        if (this.state() === 'connected') {
          this.parentComms.sendStreamStarted(16000);
          this.toast.success('Audio stream re-established');
        }
      });
    });

    // React to transcription errors
    effect(() => {
      const error = this.parentComms.transcriptionError();
      if (!error) return;

      untracked(() => {
        this.toast.error(error);
        
        // If we have a recording in progress, stop it to clean up resources
        if (this.isRecording()) {
          console.log('[MeetingService] Stopping recording due to transcription error');
          this.sdk.stopRecordingAsync().then(() => {
            this.parentComms.sendStreamStopped();
          }).catch(err => {
            console.warn('[MeetingService] Error stopping recording after transcription error:', err);
          });
        }
        this.isRecording.set(false);
      });
    });

    // Sync isRecording with transcriptionStatus from parent
    // This ensures button state matches actual transcription state
    effect(() => {
      const status = this.parentComms.transcriptionStatus();

      untracked(() => {
        // Update isRecording based on transcription status
        if (status === 'active') {
          this.isRecording.set(true);
        } else if (status === 'idle' || status === 'denied') {
          this.isRecording.set(false);
          
          if (status === 'denied') {
            const msg = this.parentComms.transcriptionStatusMessage() || 'Transcription already in progress';
            this.toast.error(msg);
          }
        }
        // For loading/starting/stopping, keep the current isRecording value
        // as the transition is in progress
      });
    });

    // Show toast on transcription state changes
    let prevStatus: string | null = null;
    effect(() => {
      const status = this.parentComms.transcriptionStatus();
      if (prevStatus === status) return;

      const prev = prevStatus;
      prevStatus = status;

      // Skip initial state
      if (prev === null) return;

      untracked(() => {
        switch (status) {
          case 'loading':
            this.toast.info('Initializing transcription...');
            break;
          case 'starting':
            this.toast.info('Connecting to transcription service...');
            break;
          case 'active':
            this.toast.success('Transcription started');
            break;
          case 'stopping':
            this.toast.info('Stopping transcription...');
            if (this.isRecording()) {
              console.log('[MeetingService] Stopping transcription during recording, stopping SDK recorder');
              this.sdk.stopRecordingAsync().then(() => {
                this.parentComms.sendStreamStopped();
              });
            }
            this.isRecording.set(false);
            break;
          case 'idle':
            if (prev === 'active' || prev === 'stopping') {
              this.toast.info('Transcription stopped');
            }
            break;
        }
      });
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Public Actions
  // ─────────────────────────────────────────────────────────────
  async joinAsync(): Promise<void> {
    if (this.state() !== 'idle') return;

    this.state.set('connecting');
    this.error.set(null);

    try {
      let result;

      if (this.auth.isPatientFlow()) {
        const token = this.auth.patientToken();
        if (!token) throw new Error('No patient token');
        result = await this.sdk.joinAsPatientAsync(token);
      } else {
        const userId = this.auth.userId();
        if (!userId) throw new Error('Not authenticated');
        result = await this.sdk.joinAsDoctorAsync(
          userId,
          this.auth.patientId() ?? undefined,
          this.auth.soapNoteId() ?? undefined,
          this.auth.displayName(),
        );
      }

      this.meetingId.set(result.meetingId);
      this.patientJoinUrl.set(result.patientJoinUrl ?? null);

      // Store patient join URL
      if (result.patientJoinUrl) {
        sessionStorage.setItem('patientJoinUrl', result.patientJoinUrl);
      }

      this.state.set('connected');
      this.startTimer();

      // Start state polling for pre-consult mode
      if (this.auth.mode() === 'preconsult') {
        this.startStatePolling();
      }
    } catch (err) {
      console.error('[MeetingService] Join failed:', err);
      const message = err instanceof Error ? err.message : 'Failed to join';
      this.error.set(message);
      this.toast.error(message);
      this.state.set('idle');
      throw err;
    }
  }

  async leaveAsync(): Promise<void> {
    await this.sdk.leaveAsync();
    this.handleMeetingEnded();
  }

  async endMeetingAsync(): Promise<void> {
    await this.sdk.endMeetingAsync();
    this.handleMeetingEnded();
  }

  toggleMute(): void {
    const muted = this.sdk.toggleMute();
    this.isMuted.set(muted);
  }

  async toggleVideoAsync(): Promise<void> {
    const videoOn = await this.sdk.toggleVideo();
    this.isVideoOn.set(videoOn);
  }

  async toggleScreenShareAsync(): Promise<void> {
    const sharing = await this.sdk.toggleScreenShareAsync();
    this.isScreenSharing.set(sharing);
  }

  async toggleRecordingAsync(): Promise<void> {
    if (this.isRecording()) {
      // Set stopping status immediately for UI feedback
      this.parentComms.setLocalTranscriptionStatus('stopping');
      try {
        await this.sdk.stopRecordingAsync();
        this.isRecording.set(false);
        this.parentComms.sendStreamStopped();
      } catch (err) {
        console.error('[MeetingService] Stop recording failed:', err);
        this.parentComms.setLocalTranscriptionStatus('active');
        this.toast.error('Failed to stop transcription');
      }
    } else {
      // Set loading status immediately for UI feedback
      this.parentComms.setLocalTranscriptionStatus('loading');
      try {
        await this.sdk.startRecordingAsync();
        this.isRecording.set(true);
        this.parentComms.sendStreamStarted(16000);
      } catch (err) {
        console.error('[MeetingService] Start recording failed:', err);
        // Ensure any partially started audio streaming is fully cleaned up
        try {
          await this.sdk.stopRecordingAsync();
        } catch (stopErr) {
          // Ignore cleanup errors - the recording may not have started
          console.debug('[MeetingService] Cleanup after start failure:', stopErr);
        }
        this.parentComms.setLocalTranscriptionStatus('idle');
        this.toast.error('Failed to start transcription');
      }
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Media Binding (for components)
  // ─────────────────────────────────────────────────────────────
  bindVideoElement(tileId: number, element: HTMLVideoElement): void {
    this.sdk.bindVideoElement(tileId, element);
  }

  bindAudioElement(element: HTMLAudioElement): void {
    this.sdk.bindAudioElement(element);
  }

  unbindVideoElement(tileId: number): void {
    this.sdk.unbindVideoElement(tileId);
  }

  // ─────────────────────────────────────────────────────────────
  // Private Helpers
  // ─────────────────────────────────────────────────────────────
  private handleMeetingEnded(): void {
    if (this.isRecording()) {
      console.log('[MeetingService] Meeting ended during recording, stopping SDK recorder');
      this.sdk.stopRecordingAsync().then(() => {
        this.parentComms.sendStreamStopped();
      });
    }
    this.parentComms.sendMeetingEnded();
    this.stopTimer();
    this.stopStatePolling();
    this.state.set('idle');
    this.meetingId.set(null);
    this.patientJoinUrl.set(null);
    this.isMuted.set(false); // Keep it unmuted after meeting ends
    this.isVideoOn.set(false);
    this.isScreenSharing.set(false);
    this.isRecording.set(false);
    this.parentComms.setLocalTranscriptionStatus('idle');
    this.attendees.set([]);
    this.videoTiles.set([]);
    this.screenShare.set(null);
  }

  private startTimer(): void {
    this.meetingStartTime.set(Date.now());
    this.meetingDuration.set(0);
    this.durationInterval = window.setInterval(() => {
      const start = this.meetingStartTime();
      if (start) {
        this.meetingDuration.set(Math.floor((Date.now() - start) / 1000));
      }
    }, 1000);
  }

  private stopTimer(): void {
    if (this.durationInterval !== null) {
      clearInterval(this.durationInterval);
      this.durationInterval = null;
    }
    this.meetingStartTime.set(null);
    this.meetingDuration.set(0);
  }

  /**
   * Start polling SOAP note state for pre-consult mode.
   * If state advances to consult, nurse is auto-disconnected.
   */
  private startStatePolling(): void {
    if (this.statePollingInterval) return;

    const soapNoteId = this.auth.soapNoteId();
    if (!soapNoteId) return;

    console.log('[MeetingService] Starting state polling for pre-consult mode');
    this.statePollingInterval = window.setInterval(async () => {
      try {
        const result = await this.chimeApi.checkMeetingAccess(soapNoteId);
        if (result && result.reason != 'Network error') {
          if (!result.allowed) {
            console.log(
              '[MeetingService] Access revoked (state advanced), leaving meeting',
            );
            this.toast.warning(result.reason || 'Meeting access revoked');
            this.stopStatePolling();
            await this.leaveAsync();
  
            this.autoAlert(result.reason || 'You have been disconnected from the meeting as the consultation phase has changed.', 3000);
          }
        }
      } catch (error) {
        // Ignore errors during polling (network glitches)
      }
    }, 5000);
  }

  /**
   * Stop state polling.
   */
  private stopStatePolling(): void {
    if (this.statePollingInterval !== null) {
      clearInterval(this.statePollingInterval);
      this.statePollingInterval = null;
    }
  }

  private autoAlert(message: string, duration: number): void {
    // Create the "alert" element
    let el = document.createElement("div");
    el.style.cssText = "position:fixed; top:20px; left:50%; transform:translateX(-50%); " +
               "background:#333; color:white; padding:15px; border-radius:5px; z-index:9999;";
    el.innerHTML = message;
    
    document.body.appendChild(el);
  
    // Dismiss after X seconds
    setTimeout(() => {
      el.remove();
    }, duration);
  }
}
