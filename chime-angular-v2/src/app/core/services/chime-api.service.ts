import { Injectable, inject } from '@angular/core';
import { ToastService } from './toast.service';
import { environment } from '../../../environments/environment';

/**
 * ChimeApiService - Handles all Chime-related backend API calls and patient link sharing
 */
@Injectable({ providedIn: 'root' })
export class ChimeApiService {
  private readonly toast = inject(ToastService);

  // ─────────────────────────────────────────────────────────────
  // Patient Info
  // ─────────────────────────────────────────────────────────────
  async fetchPatientInfo(
    token: string,
  ): Promise<{ userName: string; meetingId: string } | null> {
    try {
      const res = await fetch(
        `${environment.backendUrl}/chime/patient-info-uuid`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        },
      );
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Patient Link Sharing
  // ─────────────────────────────────────────────────────────────
  async copyLink(): Promise<void> {
    const url = sessionStorage.getItem('patientJoinUrl');
    if (!url) {
      this.toast.error('No patient link available');
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      this.toast.success('Patient link copied');
    } catch {
      this.toast.error('Failed to copy link');
    }
  }

  async sendEmail(): Promise<void> {
    await this.sendLink(true, false);
  }

  async sendSms(): Promise<void> {
    await this.sendLink(false, true);
  }

  private async sendLink(isEmail: boolean, isSms: boolean): Promise<void> {
    const soapNoteId = localStorage.getItem('soapNoteId');
    const token = this.getToken();

    if (!soapNoteId) {
      this.toast.error('No SOAP note ID found');
      return;
    }

    if (!token) {
      this.toast.error('Not authenticated');
      return;
    }

    try {
      const res = await fetch(
        `${environment.backendUrl}/soap-note/${soapNoteId}/send-patient-meeting-link`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ isEmail, isSms }),
        },
      );

      if (res.ok) {
        this.toast.success(`Link sent via ${isEmail ? 'email' : 'SMS'}`);
      } else {
        const data = await res.json().catch(() => ({}));
        this.toast.error(data.message || 'Failed to send');
      }
    } catch {
      this.toast.error('Failed to send');
    }
  }

  private getToken(): string | null {
    try {
      const data = localStorage.getItem('tokenData');
      return data ? JSON.parse(data).accessToken : null;
    } catch {
      return null;
      }
    }
  // ─────────────────────────────────────────────────────────────
  // Access Check
  // ─────────────────────────────────────────────────────────────
  async checkMeetingAccess(
    soapNoteId: string,
  ): Promise<{ allowed: boolean; reason?: string; role?: string }> {
    const token = this.getToken();
    if (!token) return { allowed: false, reason: 'Not authenticated' };

    try {
      const res = await fetch(
        `${environment.backendUrl}/chime/access-status/${soapNoteId}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (res.ok) {
        return await res.json();
      } else {
        return { allowed: false, reason: 'Failed to check access' };
      }
    } catch {
      return { allowed: false, reason: 'Network error' };
    }
  }
}
