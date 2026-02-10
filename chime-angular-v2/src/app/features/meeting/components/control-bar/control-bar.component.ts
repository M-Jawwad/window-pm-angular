import { Component, input, output, signal, computed } from '@angular/core';
import { TranscriptionState } from '../../../../core/services/parent-comms.service';

@Component({
  selector: 'app-control-bar',
  standalone: true,
  templateUrl: './control-bar.component.html',
  styleUrl: './control-bar.component.scss',
})
export class ControlBarComponent {
  // Inputs
  isMuted = input(true);
  isVideoOn = input(false);
  isScreenSharing = input(false);
  transcriptionStatus = input<TranscriptionState>('idle');
  isHost = input(false); // Only doctor can end meeting
  canManageMeeting = input(false); // Nurse or doctor can manage transcription

  // Outputs
  muteClick = output<void>();
  videoClick = output<void>();
  screenShareClick = output<void>();
  recordClick = output<void>();
  leaveClick = output<void>();
  endMeetingClick = output<void>();

  // Local state
  showMoreMenu = signal(false);

  // Computed for transcription button states
  readonly isTranscribing = computed(
    () => this.transcriptionStatus() === 'active',
  );
  readonly isLoading = computed(() => {
    const status = this.transcriptionStatus();
    return (
      status === 'loading' || status === 'starting' || status === 'stopping'
    );
  });

  toggleMoreMenu(): void {
    this.showMoreMenu.update((v) => !v);
  }

  closeMoreMenu(): void {
    this.showMoreMenu.set(false);
  }

  onVideoClick(): void {
    this.videoClick.emit();
    this.closeMoreMenu();
  }

  onScreenShareClick(): void {
    this.screenShareClick.emit();
    this.closeMoreMenu();
  }
}
