import { Component, input, inject, ViewChild, ElementRef, AfterViewChecked, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { VideoTile, ScreenShare, Attendee } from '../../../../core/models';
import { MeetingService } from '../../../../core/services/meeting.service';

interface DisplayTile {
    id: string;
    name: string;
    isLocal: boolean;
    shouldShowVideo: boolean; // Whether to render video element (for binding)
    hasActiveVideo: boolean;  // Whether video is actually streaming (for overlay)
    tileId: number | null;
    isMuted: boolean;
    volume: number; // 0-1, for speaking indicator
}

@Component({
    selector: 'app-main-video',
    standalone: true,
    imports: [CommonModule],
    templateUrl: './main-video.component.html',
})
export class MainVideoComponent implements AfterViewChecked {
    private readonly meeting = inject(MeetingService);

    @ViewChild('screenShareVideo') screenShareRef?: ElementRef<HTMLVideoElement>;

    screenShare = input<ScreenShare | null>(null);
    tiles = input<VideoTile[]>([]);
    attendees = input<Attendee[]>([]);

    private boundElements = new Map<number, HTMLVideoElement>();
    private boundScreenShareId: number | null = null;

    displayTiles = computed<DisplayTile[]>(() => {
        const attendees = this.attendees();
        const videoTiles = this.tiles();

        return attendees.map(att => {
            const tile = videoTiles.find(t => t.attendeeId === att.id || (att.isLocal && t.isLocal));
            return {
                id: att.id,
                name: att.name,
                isLocal: att.isLocal,
                shouldShowVideo: !!tile,
                hasActiveVideo: !!tile && tile.hasVideo,
                tileId: tile?.tileId ?? null,
                isMuted: att.isMuted,
                volume: att.volume ?? 0
            };
        });
    });

    ngAfterViewChecked(): void {
        this.bindTiles();
    }

    private bindTiles(): void {
        const ss = this.screenShare();

        // Bind screen share
        if (ss?.active && ss.tileId && this.screenShareRef?.nativeElement) {
            if (this.boundScreenShareId !== ss.tileId) {
                this.meeting.bindVideoElement(ss.tileId, this.screenShareRef.nativeElement);
                this.boundScreenShareId = ss.tileId;
            }
        }

        // Bind participant videos
        for (const dt of this.displayTiles()) {
            if (dt.tileId && dt.shouldShowVideo) {
                const el = document.querySelector(`video[data-attendee-id="${dt.id}"]`) as HTMLVideoElement;
                if (el && this.boundElements.get(dt.tileId) !== el) {
                    this.meeting.bindVideoElement(dt.tileId, el);
                    this.boundElements.set(dt.tileId, el);
                }
            }
        }
    }

    getGridClass(): string {
        const n = this.displayTiles().length;
        if (n <= 1) return 'grid-cols-1';
        if (n === 2) return 'grid-cols-1 md:grid-cols-2'; // Stack on mobile, side-by-side on desktop
        if (n === 3) return 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'; // Stack on mobile, 2+1 on tablet, 3 on desktop
        if (n === 4) return 'grid-cols-2 md:grid-cols-2'; // Equal 2x2 grid on mobile and desktop
        if (n <= 6) return 'grid-cols-2 md:grid-cols-3'; // 2 cols on mobile, 3 cols on desktop
        return 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4'; // More tiles: 2 on mobile, 3 on tablet, 4 on desktop
    }

    getSpeakingGlow(tile: DisplayTile): string {
        if (tile.isMuted || tile.volume < 0.01) {
            return 'none';
        }
        const intensity = Math.min(tile.volume * 2, 1);
        const spread = Math.round(4 + intensity * 12);
        const opacity = 0.3 + intensity * 0.5;
        return `0 0 ${spread}px ${spread / 2}px rgba(0, 172, 193, ${opacity.toFixed(2)})`;
    }
}
