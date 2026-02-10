import { InjectionToken } from '@angular/core';
import {
    Attendee,
    VideoTile,
    ScreenShare,
    JoinResult,
    VideoSdkConfig,
    ConnectionQuality,
} from '../models';

/**
 * Abstract Video SDK Adapter
 * 
 * All video SDKs (Chime, Zoom, etc.) must implement this interface.
 * This allows swapping SDKs without changing the rest of the application.
 */
export abstract class VideoSdkAdapter {
    // ─────────────────────────────────────────────────────────────
    // Lifecycle
    // ─────────────────────────────────────────────────────────────
    abstract initialize(config: VideoSdkConfig): Promise<void>;
    abstract dispose(): Promise<void>;

    // ─────────────────────────────────────────────────────────────
    // Meeting Management
    // ─────────────────────────────────────────────────────────────
    abstract joinAsDoctorAsync(
        userId: string,
        patientId?: string,
        soapNoteId?: string,
        displayName?: string
    ): Promise<JoinResult>;

    abstract joinAsPatientAsync(token: string): Promise<JoinResult>;

    abstract leaveAsync(): Promise<void>;

    abstract endMeetingAsync(): Promise<void>;

    // ─────────────────────────────────────────────────────────────
    // Audio/Video Controls
    // ─────────────────────────────────────────────────────────────
    abstract toggleMute(): boolean;

    abstract toggleVideo(): Promise<boolean>;

    abstract toggleScreenShareAsync(): Promise<boolean>;

    // ─────────────────────────────────────────────────────────────
    // Recording (bot-based for transcription)
    // ─────────────────────────────────────────────────────────────
    abstract startRecordingAsync(): Promise<void>;

    abstract stopRecordingAsync(): Promise<void>;

    // ─────────────────────────────────────────────────────────────
    // Media Element Binding
    // ─────────────────────────────────────────────────────────────
    abstract bindVideoElement(tileId: number, element: HTMLVideoElement): void;

    abstract bindAudioElement(element: HTMLAudioElement): void;

    abstract unbindVideoElement(tileId: number): void;

    // ─────────────────────────────────────────────────────────────
    // Callbacks (set by MeetingService)
    // ─────────────────────────────────────────────────────────────
    onAttendeeJoined?: (attendee: Attendee) => void;
    onAttendeeLeft?: (attendeeId: string) => void;
    onAttendeeUpdated?: (attendee: Attendee) => void;
    onVideoTileAdded?: (tile: VideoTile) => void;
    onVideoTileRemoved?: (tileId: number) => void;
    onVideoTileUpdated?: (tile: VideoTile) => void;
    onScreenShareChanged?: (screenShare: ScreenShare) => void;
    onMeetingEnded?: () => void;
    onConnectionQualityChanged?: (quality: ConnectionQuality) => void;
    onAudioChunk?: (data: ArrayBuffer, sampleRate: number) => void;
    onBotConnectionRestored?: () => void;
}

/**
 * Injection token for the video SDK adapter
 */
export const VIDEO_SDK_ADAPTER = new InjectionToken<VideoSdkAdapter>(
    'VideoSdkAdapter'
);
