import { Component, inject, ViewChild, ElementRef, AfterViewChecked, computed } from '@angular/core';
import { MeetingService } from '../../core/services/meeting.service';
import { AuthService } from '../../core/services/auth.service';
import { ParentCommsService } from '../../core/services/parent-comms.service';
import { MeetingHeaderComponent } from './components/meeting-header/meeting-header.component';
import { MainVideoComponent } from './components/main-video/main-video.component';
import { ControlBarComponent } from './components/control-bar/control-bar.component';
import { VideoTile, Attendee } from '../../core/models';

@Component({
  selector: 'app-meeting',
  standalone: true,
  imports: [MeetingHeaderComponent, MainVideoComponent, ControlBarComponent],
  templateUrl: './meeting.component.html',
})
export class MeetingComponent implements AfterViewChecked {
  readonly meeting = inject(MeetingService);
  readonly auth = inject(AuthService);
  readonly parentComms = inject(ParentCommsService);

  @ViewChild('screenShareVideo') screenShareRef?: ElementRef<HTMLVideoElement>;
  private boundScreenShareId: number | null = null;
  private boundMobileTiles = new Map<number, HTMLVideoElement>();

  // Helper method to find matching tile for an attendee
  findTileForAttendee(attendee: Attendee): VideoTile | undefined {
    return this.meeting.videoTiles().find(t => {
      if (attendee.isLocal && t.isLocal) return true;
      return t.attendeeId === attendee.id;
    });
  }

  ngAfterViewChecked(): void {
    // Bind screen share video for mobile
    const ss = this.meeting.screenShare();
    if (ss?.active && ss.tileId && this.screenShareRef?.nativeElement) {
      if (this.boundScreenShareId !== ss.tileId) {
        this.meeting.bindVideoElement(ss.tileId, this.screenShareRef.nativeElement);
        this.boundScreenShareId = ss.tileId;
      }
    }

    // Bind mobile video tiles
    const attendees = this.meeting.attendees();
    const videoTiles = this.meeting.videoTiles();
    
    for (const attendee of attendees) {
      const tile = videoTiles.find(t => t.attendeeId === attendee.id || (attendee.isLocal && t.isLocal));
      if (tile?.tileId) {
        const el = document.querySelector(`video[data-attendee-id="${attendee.id}"]`) as HTMLVideoElement;
        if (el && this.boundMobileTiles.get(tile.tileId) !== el) {
          this.meeting.bindVideoElement(tile.tileId, el);
          this.boundMobileTiles.set(tile.tileId, el);
        }
      }
    }
  }

  async onLeave(): Promise<void> {
    if (confirm('Leave the meeting?')) {
      await this.meeting.leaveAsync();
    }
  }

  async onEndMeeting(): Promise<void> {
    if (confirm('End meeting for all participants?')) {
      await this.meeting.endMeetingAsync();
    }
  }
}
