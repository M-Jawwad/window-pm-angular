import {
  Component,
  inject,
  input,
  output,
  signal,
  computed,
} from '@angular/core';
import {
  ParentCommsService,
  TranscriptionState,
} from '../../../../core/services/parent-comms.service';
import { AuthService } from '../../../../core/services/auth.service';
import { ChimeApiService } from '../../../../core/services/chime-api.service';

@Component({
  selector: 'app-meeting-header',
  standalone: true,
  templateUrl: './meeting-header.component.html',
  styleUrl: './meeting-header.component.scss',
})
export class MeetingHeaderComponent {
  readonly parentComms = inject(ParentCommsService);
  readonly auth = inject(AuthService);
  readonly chimeApi = inject(ChimeApiService);

  // Inputs
  meetingDuration = input('00:00');
  transcriptionStatus = input<TranscriptionState>('idle');
  isHost = input(false);
  canManageMeeting = input(false); // Nurse or doctor can manage share/transcription

  // Local state
  showShareMenu = signal(false);

  // Computed
  readonly isTranscribing = computed(
    () => this.transcriptionStatus() === 'active',
  );
  readonly isDenied = computed(() => this.transcriptionStatus() === 'denied');
  readonly transcriptionMessage = computed(() => this.parentComms.transcriptionStatusMessage() || 'Already in progress');
  readonly isNotRecording = computed(() => {
    const status = this.transcriptionStatus();
    return status === 'idle' || status === 'stopping' || status === 'denied';
  });

  toggleShareMenu(): void {
    this.showShareMenu.update((v) => !v);
  }

  closeShareMenu(): void {
    this.showShareMenu.set(false);
  }

  copyLink(): void {
    this.chimeApi.copyLink();
    this.closeShareMenu();
  }

  sendEmail(): void {
    this.chimeApi.sendEmail();
    this.closeShareMenu();
  }

  sendSms(): void {
    this.chimeApi.sendSms();
    this.closeShareMenu();
  }
}
