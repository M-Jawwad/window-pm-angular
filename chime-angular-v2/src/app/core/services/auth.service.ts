import { Injectable, signal, computed } from '@angular/core';

export interface AuthMessage {
    authToken: string;
    userId: string;
    userName: string;
    patientId?: string;
    patientName?: string;
    soapNoteId?: string;
    autoJoin?: boolean;
  mode?: 'preconsult' | 'consult'; //preconsult = nurse, consult = doctor
}

/**
 * AuthService - Manages authentication state
 *
 * Receives auth data from parent window via postMessage
 * or from URL params for patient flow
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  // Core auth state
  private readonly _accessToken = signal<string | null>(null);
  readonly userId = signal<string | null>(null);
  readonly userName = signal<string | null>(null);
  readonly patientToken = signal<string | null>(null);

  // Patient context
  readonly patientId = signal<string | null>(null);
  readonly patientName = signal<string | null>(null);
  readonly soapNoteId = signal<string | null>(null);

  // Auto-join flag
  readonly autoJoin = signal(false);

  // Meeting mode: 'consult' for doctor, 'preconsult' for nurse
  readonly mode = signal<'preconsult' | 'consult'>('consult');

  // Computed
  readonly isAuthenticated = computed(() => !!this._accessToken());
  readonly isPatientFlow = computed(() => !!this.patientToken());
  // isDoctor: true for doctor (consult mode), false for nurse (preconsult) and patients
  readonly isDoctor = computed(
    () =>
      this.isAuthenticated() &&
      !this.isPatientFlow() &&
      this.mode() === 'consult',
  );
  readonly displayName = computed(() => {
    if (this.isPatientFlow()) {
      return this.patientName() || 'Guest';
    } else {
      return this.userName() || 'Guest';
    }
  });

  /**
   * Initialize from URL parameters (for patient flow)
   */
  initFromUrl(): void {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    if (token) {
      this.patientToken.set(token);
    }
  }

  /**
   * Initialize from parent window message (for doctor flow)
   */
  initFromParentMessage(data: AuthMessage): void {
    if (data.authToken) {
      this._accessToken.set(data.authToken);
      localStorage.setItem(
        'tokenData',
        JSON.stringify({ accessToken: data.authToken }),
      );
    }

    if (data.userId) {
      this.userId.set(data.userId);
      localStorage.setItem('userId', data.userId);
    }

    if (data.userName) {
      this.userName.set(data.userName);
    }

    if (data.patientId) {
      this.patientId.set(data.patientId);
      localStorage.setItem('patientId', data.patientId);
    }

    // if (data.patientName) {
    //     this.patientName.set(data.patientName);
    //     localStorage.setItem('patientName', data.patientName);
    // }

    if (data.soapNoteId) {
      this.soapNoteId.set(data.soapNoteId);
      localStorage.setItem('soapNoteId', data.soapNoteId);
    }

    if (data.autoJoin) {
      this.autoJoin.set(true);
    }

    if (data.mode) {
      this.mode.set(data.mode);
    }
  }

  /**
   * Try to restore auth from localStorage
   */
  restoreFromStorage(): void {
    try {
      const tokenData = localStorage.getItem('tokenData');
      if (tokenData) {
        const parsed = JSON.parse(tokenData);
        if (parsed.accessToken) {
          this._accessToken.set(parsed.accessToken);
        }
      }

      const userId = localStorage.getItem('userId');
      if (userId) this.userId.set(userId);

      const patientId = localStorage.getItem('patientId');
      if (patientId) this.patientId.set(patientId);

      // const patientName = localStorage.getItem('patientName');
      // if (patientName) this.patientName.set(patientName);

      const soapNoteId = localStorage.getItem('soapNoteId');
      if (soapNoteId) this.soapNoteId.set(soapNoteId);
    } catch (err) {
      console.error('[AuthService] Error restoring from storage:', err);
    }
  }

  /**
   * Get authorization headers for API calls
   */
  getAuthHeaders(): Record<string, string> {
    const token = this._accessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  /**
   * Get the access token
   */
  getToken(): string | null {
    return this._accessToken();
  }

  /**
   * Clear all auth state
   */
  clear(): void {
    this._accessToken.set(null);
    this.userId.set(null);
    this.userName.set(null);
    this.patientToken.set(null);
    this.patientId.set(null);
    this.patientName.set(null);
    this.soapNoteId.set(null);
    this.autoJoin.set(false);

    localStorage.removeItem('tokenData');
    localStorage.removeItem('userId');
    localStorage.removeItem('patientId');
    localStorage.removeItem('patientName');
    localStorage.removeItem('soapNoteId');
  }
}
