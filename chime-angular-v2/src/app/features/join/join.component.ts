import { Component, inject, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MeetingService } from '../../core/services/meeting.service';
import { AuthService } from '../../core/services/auth.service';
import { ParentCommsService } from '../../core/services/parent-comms.service';
import { ChimeApiService } from '../../core/services/chime-api.service';

@Component({
  selector: 'app-join',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './join.component.html',
})
export class JoinComponent {
  readonly meeting = inject(MeetingService);
  readonly auth = inject(AuthService);
  readonly parentComms = inject(ParentCommsService);
  private readonly chimeApi = inject(ChimeApiService);

  readonly isFromParent = computed(() => !!window.opener);
  readonly isNameReadonly = computed(() => this.auth.isPatientFlow());
  readonly displayName = computed(() => this.auth.displayName());

  // Loading: patient fetching info OR doctor waiting for parent auth
  readonly loading = computed(() => {
    if (this.auth.isPatientFlow()) return !this.auth.patientName();
    if (this.isFromParent()) return !this.parentComms.authReceived();
    return false;
  });

  readonly canJoin = computed(() => {
    if (this.meeting.state() === 'connecting' || this.loading()) return false;
    return !!this.displayName().trim();
  });

  constructor() {
    // Fetch patient info for patient flow
    if (this.auth.isPatientFlow()) this.fetchPatientInfo();
  }

  private async fetchPatientInfo(): Promise<void> {
    const token = this.auth.patientToken();
    if (!token || this.auth.patientName()) return;

    const info = await this.chimeApi.fetchPatientInfo(token);
    if (info?.userName) this.auth.patientName.set(info.userName);
  }

  onNameChange(name: string): void {
    if (!this.isNameReadonly()) {
      this.auth.userName.set(name);
    }
  }

  join(): void {
    this.meeting.joinAsync();
  }
}
