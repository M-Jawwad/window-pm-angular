import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';

// Declare the global io function from socket.io CDN
declare const io: any;

@Injectable({
  providedIn: 'root'
})
export class SocketService {
  private socket: any = null;
  private audioPacketEcho$ = new Subject<ArrayBuffer>();
  private connected$ = new Subject<boolean>();

  constructor(private ngZone: NgZone) {}

  connect(): void {
    if (this.socket?.connected) return;

    // Use the global io function from socket.io script loaded in index.html
    if (typeof io === 'undefined') {
      console.error('Socket.io not loaded. Make sure /socket.io/socket.io.js is available.');
      return;
    }

    this.socket = io();

    this.socket.on('connect', () => {
      this.ngZone.run(() => {
        console.log('Connected to backend server');
        this.connected$.next(true);
      });
    });

    this.socket.on('disconnect', () => {
      this.ngZone.run(() => {
        console.log('Disconnected from backend server');
        this.connected$.next(false);
      });
    });

    this.socket.on('AUDIO_PACKET_ECHO', (data: ArrayBuffer) => {
      this.ngZone.run(() => {
        this.audioPacketEcho$.next(data);
      });
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }

  sendAudioPacket(data: ArrayBuffer): void {
    if (this.socket?.connected) {
      this.socket.emit('AUDIO_PACKET', data);
    }
  }

  onAudioPacketEcho(): Observable<ArrayBuffer> {
    return this.audioPacketEcho$.asObservable();
  }

  onConnectionChange(): Observable<boolean> {
    return this.connected$.asObservable();
  }

  isConnected(): boolean {
    return this.socket?.connected ?? false;
  }
}
