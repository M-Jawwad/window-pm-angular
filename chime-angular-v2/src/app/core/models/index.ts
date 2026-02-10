/**
 * Video SDK Models
 * Shared types used across all SDK implementations
 */

export interface Attendee {
    id: string;
    name: string;
    isMuted: boolean;
    hasVideo: boolean;
    isLocal: boolean;
    volume?: number;
    signalStrength?: number;
}

export interface VideoTile {
    tileId: number;
    attendeeId: string;
    attendeeName: string;
    hasVideo: boolean;
    isLocal: boolean;
    isContent?: boolean;
}

export interface ScreenShare {
    active: boolean;
    tileId: number | null;
    attendeeId: string;
}

export interface JoinResult {
    meetingId: string;
    attendeeId: string;
    patientJoinUrl?: string;
}

export interface VideoSdkConfig {
    backendUrl: string;
    parentOrigin: string;
}

export type MeetingState = 'idle' | 'connecting' | 'connected';
export type ConnectionQuality = 'good' | 'poor';
