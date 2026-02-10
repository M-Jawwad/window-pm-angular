import {
  Component,
  inject,
  OnInit,
  ViewChild,
  ElementRef,
  effect,
  HostListener,
} from '@angular/core';
import { MeetingService } from './core/services/meeting.service';
import { AuthService } from './core/services/auth.service';
import { ParentCommsService } from './core/services/parent-comms.service';
import { ToastService } from './core/services/toast.service';
import { JoinComponent } from './features/join/join.component';
import { MeetingComponent } from './features/meeting/meeting.component';
import { ToastContainerComponent } from './shared/components/toast-container.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [JoinComponent, MeetingComponent, ToastContainerComponent],
  templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {
  @ViewChild('meetingAudio') meetingAudioRef!: ElementRef<HTMLAudioElement>;

  private audioBound = false;

  constructor(
    public meeting: MeetingService,
    private auth: AuthService,
    private parentComms: ParentCommsService,
    private toast: ToastService
  ) {
    // Bind audio when meeting becomes connected
    effect(() => {
      const state = this.meeting.state();
      if (
        state === 'connected' &&
        !this.audioBound &&
        this.meetingAudioRef?.nativeElement
      ) {
        this.meeting.bindAudioElement(this.meetingAudioRef.nativeElement);
        this.audioBound = true;
      }
      if (state === 'idle') {
        this.audioBound = false; // Reset for next meeting
      }
    });
  }

  ngOnInit(): void {
    this.auth.initFromUrl();
    this.auth.restoreFromStorage();
    this.parentComms.initialize();

    // Subscribe to parent disconnection events
    this.parentComms.parentDisconnected$.subscribe(() => {
      this.handleParentDisconnected();
    });
  }

  /**
   * Handle parent window disconnection
   * Show user-friendly message and close window after 3 seconds
   */
  private handleParentDisconnected(): void {
    console.log('[AppComponent] Parent window disconnected, closing meeting window...');
    
    // Show toast notification
    this.toast.warning('Parent window closed. Closing meeting in 3 seconds...');

    // Close the window after 3 seconds to give user time to see the message
    setTimeout(() => {
      window.close();
    }, 3000);
  }

  @HostListener('window:beforeunload')
  onBeforeUnload(): void {
    // Notify parent that meeting window is closing
    if (this.meeting.state() === 'connected') {
      this.parentComms.sendMeetingEnded();
    }
  }
}
