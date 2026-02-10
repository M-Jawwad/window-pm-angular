import { Injectable } from '@angular/core';
import {
    DefaultMeetingSession,
    ConsoleLogger,
    DefaultDeviceController,
    MeetingSessionConfiguration,
    LogLevel,
    AudioVideoObserver,
    VideoTileState,
    ContentShareObserver,
} from 'amazon-chime-sdk-js';
import { VideoSdkAdapter } from '../video-sdk.interface';
import {
    Attendee,
    VideoTile,
    ScreenShare,
    JoinResult,
    VideoSdkConfig,
} from '../../models';

// Polyfill globals for Chime SDK
function polyfillChimeGlobals(): void {
    if (typeof window === 'undefined') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    if (!w.global) w.global = w;
    if (!w.process) w.process = { env: { NODE_ENV: 'production' } };
}

@Injectable()
export class ChimeAdapter extends VideoSdkAdapter {
    private config!: VideoSdkConfig;
    private session: DefaultMeetingSession | null = null;
    private botSession: DefaultMeetingSession | null = null;
    private logger: ConsoleLogger | null = null;
    private currentMeetingId: string | null = null;
    private currentAttendeeId: string | null = null;
    private isMuted = true;
    private isVideoOn = false;
    private isScreenSharing = false;
    private attendeeNameMap = new Map<string, string>();
    private volumeSubscriptions = new Set<string>();
    private activeContentTileId: number | null = null;
    private audioInputStarted = false; // Track if mic has been started

    // Audio streaming resources (for proper cleanup)
    private audioStreamingContext: AudioContext | null = null;
    private audioStreamingSource: MediaStreamAudioSourceNode | null = null;
    private audioStreamingWorklet: AudioWorkletNode | null = null;
    private botAudioElement: HTMLAudioElement | null = null;

    // ─────────────────────────────────────────────────────────────
    // Lifecycle
    // ─────────────────────────────────────────────────────────────
    async initialize(config: VideoSdkConfig): Promise<void> {
        this.config = config;
        polyfillChimeGlobals();
        this.logger = new ConsoleLogger('ChimeSDK', LogLevel.WARN);
    }

    async dispose(): Promise<void> {
        await this.leaveAsync();
        if (this.botSession) {
            this.botSession.audioVideo.stop();
            this.botSession = null;
        }
        this.session = null;
        this.logger = null;
    }

    // ─────────────────────────────────────────────────────────────
    // Meeting Management
    // ─────────────────────────────────────────────────────────────
    async joinAsDoctorAsync(
        userId: string,
        patientId?: string,
        soapNoteId?: string,
        displayName?: string
    ): Promise<JoinResult> {
        const body: Record<string, string> = { userId, mediaRegion: 'us-east-1' };
        if (patientId) body['patientId'] = patientId;
        if (soapNoteId) body['soapNoteId'] = soapNoteId;

        const response = await this.authenticatedFetch('/chime/join', {
            method: 'POST',
            body: JSON.stringify(body),
        });

        if (!response.ok) throw new Error('Failed to create meeting');

        const data = await response.json();
        await this.initializeSession(data.meeting, data.attendee, displayName || data.userName || userId);

        return {
            meetingId: data.meeting.MeetingId,
            attendeeId: data.attendee.AttendeeId,
            patientJoinUrl: data.patientJoinUrl,
        };
    }

    async joinAsPatientAsync(token: string): Promise<JoinResult> {
        const response = await fetch(`${this.config.backendUrl}/chime/join-public-uuid`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
        });

        if (!response.ok) {
            const text = await response.text();
            let msg = 'Failed to join meeting';
            try {
                const err = JSON.parse(text);
                msg = err.message || msg;
            } catch { /* ignore */ }
            throw new Error(msg);
        }

        const data = await response.json();
        await this.initializeSession(data.meeting, data.attendee, data.userName || 'Patient');

        return {
            meetingId: data.meeting.MeetingId,
            attendeeId: data.attendee.AttendeeId,
        };
    }

    async leaveAsync(): Promise<void> {
        if (!this.session) return;

        try {
            // Stop media
            this.session.audioVideo.stopLocalVideoTile();
            await this.session.audioVideo.stopVideoInput();
            await this.session.audioVideo.stopAudioInput();

            try {
                await this.session.audioVideo.stopContentShare();
            } catch { /* may not be sharing */ }

            this.session.audioVideo.stop();
        } catch (err) {
            console.error('[ChimeAdapter] Error during leave:', err);
        }

        this.cleanup();
        this.onMeetingEnded?.();
    }

    async endMeetingAsync(): Promise<void> {
        if (!this.currentMeetingId) return;

        await this.authenticatedFetch(`/chime/meeting/${this.currentMeetingId}`, {
            method: 'DELETE',
        });

        await this.leaveAsync();
    }

    // ─────────────────────────────────────────────────────────────
    // Audio/Video Controls
    // ─────────────────────────────────────────────────────────────
    toggleMute(): boolean {
        if (!this.session) return this.isMuted;

        const av = this.session.audioVideo;

        if (this.isMuted) {
            // Start mic on first unmute, then unmute
            (async () => {
                if (!this.audioInputStarted) {
                    const devices = await av.listAudioInputDevices();
                    if (devices.length > 0) {
                        await av.startAudioInput(devices[0].deviceId);
                        this.audioInputStarted = true;
                    }
                }
                av.realtimeUnmuteLocalAudio();
            })();
            this.isMuted = false;
        } else {
            av.realtimeMuteLocalAudio();
            // Release mic when muting
            if (this.audioInputStarted) {
                av.stopAudioInput();
                this.audioInputStarted = false;
            }
            this.isMuted = true;
        }

        return this.isMuted;
    }

    async toggleVideo(): Promise<boolean> {
        if (!this.session) return this.isVideoOn;

        try {
            if (this.isVideoOn) {
                this.session.audioVideo.stopLocalVideoTile();
                await this.session.audioVideo.stopVideoInput();
                this.isVideoOn = false;
            } else {
                const devices = await this.session.audioVideo.listVideoInputDevices();
                if (devices.length > 0) {
                    await this.session.audioVideo.startVideoInput(devices[0].deviceId);
                    this.session.audioVideo.startLocalVideoTile();
                    this.isVideoOn = true;
                } else {
                    console.warn('[ChimeAdapter] No video devices available');
                }
            }
        } catch (err) {
            console.error('[ChimeAdapter] toggleVideo error:', err);
        }

        return this.isVideoOn;
    }

    async toggleScreenShareAsync(): Promise<boolean> {
        if (!this.session) return this.isScreenSharing;

        if (this.isScreenSharing) {
            await this.session.audioVideo.stopContentShare();
            this.isScreenSharing = false;
        } else {
            await this.session.audioVideo.startContentShareFromScreenCapture();
            this.isScreenSharing = true;
        }

        return this.isScreenSharing;
    }

    // ─────────────────────────────────────────────────────────────
    // Recording
    // ─────────────────────────────────────────────────────────────
    async startRecordingAsync(): Promise<void> {
        if (!this.currentMeetingId) throw new Error('No active meeting');

        const response = await this.authenticatedFetch('/chime/attendee', {
            method: 'POST',
            body: JSON.stringify({
                meetingId: this.currentMeetingId,
                externalUserId: `RecordingBot-${Date.now()}`,
            }),
        });

        if (!response.ok) throw new Error('Failed to start recording');

        const data = await response.json();
        const botLogger = new ConsoleLogger('Bot', LogLevel.OFF);
        const botController = new DefaultDeviceController(botLogger);
        const config = new MeetingSessionConfiguration(data.meeting, data.attendee);

        this.botSession = new DefaultMeetingSession(config, botLogger, botController);

        // Track if this is the initial connection or a reconnection
        let isReconnection = false;

        this.botSession.audioVideo.addObserver({
            audioVideoDidStart: async () => {
                // Create fresh audio element - old captureStream() returns ended tracks after reconnection
                this.botAudioElement = document.createElement('audio');
                this.botAudioElement.autoplay = true;
                this.botAudioElement.muted = true;

                await this.botSession!.audioVideo.bindAudioElement(this.botAudioElement);
                await this.setupAudioStreaming(this.botAudioElement);

                if (isReconnection) {
                    console.info('[ChimeAdapter] Bot reconnected - audio stream re-established');
                    this.onBotConnectionRestored?.();
                }
            },
            audioVideoDidStartConnecting: (reconnecting: boolean) => {
                if (reconnecting) {
                    console.info('[ChimeAdapter] Bot session reconnecting...');
                    isReconnection = true;
                }
            },
        });

        await this.botSession.audioVideo.start();
    }

    async stopRecordingAsync(): Promise<void> {
        // Clean up audio streaming resources first
        this.cleanupAudioStreaming();
        this.botAudioElement = null;

        if (this.botSession) {
            this.botSession.audioVideo.stop();
            this.botSession = null;
        }
    }

    /**
     * Clean up audio streaming resources to prevent memory leaks
     */
    private cleanupAudioStreaming(): void {
        console.info('[ChimeAdapter] 🧹 Cleaning up audio streaming resources');

        if (this.audioStreamingWorklet) {
            try {
                this.audioStreamingWorklet.disconnect();
                this.audioStreamingWorklet.port.close();
            } catch (e) {
                console.warn('[ChimeAdapter] Error disconnecting worklet:', e);
            }
            this.audioStreamingWorklet = null;
        }

        if (this.audioStreamingSource) {
            try {
                this.audioStreamingSource.disconnect();
            } catch (e) {
                console.warn('[ChimeAdapter] Error disconnecting source:', e);
            }
            this.audioStreamingSource = null;
        }

        if (this.audioStreamingContext) {
            try {
                this.audioStreamingContext.close();
            } catch (e) {
                console.warn('[ChimeAdapter] Error closing AudioContext:', e);
            }
            this.audioStreamingContext = null;
        }

        console.info('[ChimeAdapter] ✅ Audio streaming resources cleaned up');
    }

    // ─────────────────────────────────────────────────────────────
    // Media Element Binding
    // ─────────────────────────────────────────────────────────────
    bindVideoElement(tileId: number, element: HTMLVideoElement): void {
        if (!this.session) return;
        this.session.audioVideo.bindVideoElement(tileId, element);
    }

    bindAudioElement(element: HTMLAudioElement): void {
        if (!this.session) return;
        this.session.audioVideo.bindAudioElement(element);
    }

    unbindVideoElement(tileId: number): void {
        if (!this.session) return;
        this.session.audioVideo.unbindVideoElement(tileId);
    }

    // ─────────────────────────────────────────────────────────────
    // Private Helpers
    // ─────────────────────────────────────────────────────────────
    private async initializeSession(
        meetingData: unknown,
        attendeeData: unknown,
        userName: string
    ): Promise<void> {
        const deviceController = new DefaultDeviceController(this.logger!);
        const config = new MeetingSessionConfiguration(meetingData, attendeeData);

        this.session = new DefaultMeetingSession(config, this.logger!, deviceController);
        this.currentMeetingId = (meetingData as { MeetingId: string }).MeetingId;
        this.currentAttendeeId = (attendeeData as { AttendeeId: string }).AttendeeId;
        this.attendeeNameMap.set(this.currentAttendeeId, userName);

        await this.configureDevices();
        this.setupObservers();
        await this.session.audioVideo.start();

        // Audio will be started and unmuted in audioVideoDidStart observer
        // Keep isMuted = true initially, will be updated when session is ready
        this.isMuted = true;
    }

    private async configureDevices(): Promise<void> {
        if (!this.session) return;
        const av = this.session.audioVideo;

        // NOTE: Audio input is NOT started here - it will be started automatically
        // when the session is ready (in audioVideoDidStart observer)

        // Audio output only
        const audioOutputs = await av.listAudioOutputDevices();
        if (audioOutputs.length > 0) {
            await av.chooseAudioOutput(audioOutputs[0].deviceId);
        }

        // Video quality (but don't start video - OFF by default)
        av.chooseVideoInputQuality(1280, 720, 30);
    }

    private setupObservers(): void {
        if (!this.session) return;
        const av = this.session.audioVideo;

        // Audio/Video observer
        const avObserver: AudioVideoObserver = {
            audioVideoDidStart: async () => { 
                console.log('[ChimeAdapter] Session started, starting audio input by default');
                
                // Start audio input when session is ready
                if (!this.audioInputStarted) {
                    try {
                        const devices = await av.listAudioInputDevices();
                        if (devices.length > 0) {
                            await av.startAudioInput(devices[0].deviceId);
                            this.audioInputStarted = true;
                            
                            // Unmute the audio
                            av.realtimeUnmuteLocalAudio();
                            this.isMuted = false;
                            
                            // Notify the service about the state change
                            this.onAttendeeUpdated?.({
                                id: this.currentAttendeeId!,
                                name: this.attendeeNameMap.get(this.currentAttendeeId!) || 'You',
                                isMuted: false,
                                hasVideo: this.isVideoOn,
                                isLocal: true,
                                volume: 0,
                                signalStrength: 1,
                            });
                            
                            console.log('[ChimeAdapter] ✅ Audio input started and unmuted by default');
                        }
                    } catch (err) {
                        console.error('[ChimeAdapter] Failed to start audio input by default:', err);
                    }
                }
            },
            audioVideoDidStop: async () => {
                if (this.audioInputStarted) {
                    await av.stopAudioInput();
                    this.audioInputStarted = false;
                }

                if (this.isVideoOn) {
                    await av.stopVideoInput();
                    this.isVideoOn = false;
                }
                this.cleanup();
                this.onMeetingEnded?.();
            },
            videoTileDidUpdate: (state: VideoTileState) => {
                if (state.isContent) {
                    this.activeContentTileId = state.tileId!;
                    this.onScreenShareChanged?.({
                        active: true,
                        tileId: state.tileId!,
                        attendeeId: state.boundAttendeeId || '',
                    });
                } else {
                    const name = state.localTile
                        ? 'You'
                        : this.attendeeNameMap.get(state.boundAttendeeId || '') || 'Unknown';

                    const tile: VideoTile = {
                        tileId: state.tileId!,
                        attendeeId: state.boundAttendeeId || '',
                        attendeeName: name,
                        hasVideo: state.active || false,
                        isLocal: state.localTile || false,
                    };

                    this.onVideoTileAdded?.(tile);
                }
            },
            videoTileWasRemoved: (tileId: number) => {
                if (tileId === this.activeContentTileId) {
                    this.activeContentTileId = null;
                    this.onScreenShareChanged?.({ active: false, tileId: null, attendeeId: '' });
                }
                this.onVideoTileRemoved?.(tileId);
            },
            connectionDidBecomePoor: () => {
                this.onConnectionQualityChanged?.('poor');
            },
            connectionDidBecomeGood: () => {
                this.onConnectionQualityChanged?.('good');
            },
        };

        av.addObserver(avObserver);

        // Content share observer
        const csObserver: ContentShareObserver = {
            contentShareDidStart: () => {
                this.isScreenSharing = true;
            },
            contentShareDidStop: () => {
                this.isScreenSharing = false;
                this.onScreenShareChanged?.({ active: false, tileId: null, attendeeId: '' });
            },
        };
        av.addContentShareObserver(csObserver);

        // Attendee presence
        av.realtimeSubscribeToAttendeeIdPresence(
            (attendeeId: string, present: boolean, externalUserId?: string) => {
                if (externalUserId && externalUserId.startsWith('RecordingBot')) return;
                if (attendeeId.includes('#content')) return;

                if (present) {
                    if (externalUserId) this.attendeeNameMap.set(attendeeId, externalUserId);

                    // Subscribe to volume
                    av.realtimeSubscribeToVolumeIndicator(
                        attendeeId,
                        (id, volume, muted, signal) => {
                            const isLocal = id === this.currentAttendeeId;
                            this.onAttendeeUpdated?.({
                                id,
                                name: this.attendeeNameMap.get(id) || 'Unknown',
                                isMuted: isLocal ? this.isMuted : (muted ?? false),
                                hasVideo: false, // Updated via tile
                                isLocal,
                                volume: volume ?? 0,
                                signalStrength: signal ?? 1,
                            });
                        }
                    );
                    this.volumeSubscriptions.add(attendeeId);

                    this.onAttendeeJoined?.({
                        id: attendeeId,
                        name: externalUserId || attendeeId.split('#')[0] || 'Unknown',
                        isMuted: true,
                        hasVideo: false,
                        isLocal: attendeeId === this.currentAttendeeId,
                    });
                } else {
                    av.realtimeUnsubscribeFromVolumeIndicator(attendeeId);
                    this.volumeSubscriptions.delete(attendeeId);
                    this.onAttendeeLeft?.(attendeeId);
                }
            }
        );
    }

    private async setupAudioStreaming(audioElement: HTMLAudioElement): Promise<void> {
        try {
            this.cleanupAudioStreaming();

            // Small delay to allow audio element to stabilize after binding
            await new Promise(resolve => setTimeout(resolve, 500));

            this.audioStreamingContext = new AudioContext({ sampleRate: 16000 });
            let mediaStream: MediaStream | null = null;

            if ((audioElement as any).captureStream) {
                mediaStream = (audioElement as any).captureStream();
            } else if ((audioElement as any).mozCaptureStream) {
                mediaStream = (audioElement as any).mozCaptureStream();
            }

            if (!mediaStream) {
                console.warn('[ChimeAdapter] captureStream returned null');
                return;
            }

            const tracks = mediaStream.getAudioTracks();
            const liveTracks = tracks.filter(t => t.readyState === 'live');

            if (liveTracks.length === 0) {
                console.warn('[ChimeAdapter] No live audio tracks available');
                return;
            }

            await this.audioStreamingContext.audioWorklet.addModule('audio-processor.worklet.js');
            this.audioStreamingSource = this.audioStreamingContext.createMediaStreamSource(mediaStream);
            this.audioStreamingWorklet = new AudioWorkletNode(this.audioStreamingContext, 'audio-processor');

            this.audioStreamingWorklet.port.onmessage = (event) => {
                if (event.data?.audioData) {
                    this.onAudioChunk?.(event.data.audioData, this.audioStreamingContext!.sampleRate);
                }
            };

            this.audioStreamingSource.connect(this.audioStreamingWorklet);
            this.audioStreamingWorklet.connect(this.audioStreamingContext.destination);
        } catch (err) {
            console.error('[ChimeAdapter] Audio streaming setup failed:', err);
        }
    }

    private cleanup(): void {
        this.session = null;
        this.currentMeetingId = null;
        this.currentAttendeeId = null;
        this.isMuted = true; // Reset to muted
        this.isVideoOn = false;
        this.isScreenSharing = false;
        this.audioInputStarted = false; // Reset audio input state
        this.attendeeNameMap.clear();
        this.volumeSubscriptions.clear();
    }

    private async authenticatedFetch(
        path: string,
        options: RequestInit = {}
    ): Promise<Response> {
        const token = this.getAuthToken();

        return fetch(`${this.config.backendUrl}${path}`, {
            ...options,
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...options.headers,
            },
        });
    }

    private getAuthToken(): string | null {
        try {
            const data = localStorage.getItem('tokenData');
            if (data) {
                const parsed = JSON.parse(data);
                return parsed.accessToken || null;
            }
        } catch { /* ignore */ }
        return null;
    }
}
