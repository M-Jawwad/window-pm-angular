import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject, filter } from 'rxjs';

export interface PostMessageData {
  type: string;
  payload?: ArrayBuffer;
  error?: string;
  length?: number;
  data?: any;
  [key: string]: any;
}

@Injectable({
  providedIn: 'root'
})
export class PostMessageService {
  private messages$ = new Subject<PostMessageData>();

  constructor(private ngZone: NgZone) {
    this.setupMessageListener();
  }

  private setupMessageListener(): void {
    window.addEventListener('message', (event: MessageEvent) => {
      // In production, verify event.origin here
      this.ngZone.run(() => {
        this.messages$.next(event.data);
      });
    });
  }

  onMessage(type?: string): Observable<PostMessageData> {
    if (type) {
      return this.messages$.pipe(
        filter(msg => msg.type === type)
      );
    }
    return this.messages$.asObservable();
  }

  sendToParent(data: PostMessageData): void {
    const target = window.opener || window.parent;
    if (target && target !== window) {
      target.postMessage(data, '*');
    }
  }

  sendToIframe(iframe: HTMLIFrameElement, data: PostMessageData): void {
    if (iframe?.contentWindow) {
      iframe.contentWindow.postMessage(data, '*');
    }
  }

  sendToWindow(targetWindow: Window, data: PostMessageData, targetOrigin: string = '*'): void {
    if (targetWindow && !targetWindow.closed) {
      targetWindow.postMessage(data, targetOrigin);
    }
  }
}
