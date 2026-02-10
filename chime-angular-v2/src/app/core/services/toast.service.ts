import { Injectable, signal } from '@angular/core';

export interface Toast {
    id: number;
    message: string;
    type: 'success' | 'error' | 'info' | 'warning';
}

@Injectable({ providedIn: 'root' })
export class ToastService {
    private id = 0;
    readonly toasts = signal<Toast[]>([]);

    show(message: string, type: Toast['type'] = 'info', duration = 3000): void {
        const toast = { id: this.id++, message, type };
        this.toasts.update(list => [...list, toast]);
        setTimeout(() => this.toasts.update(list => list.filter(t => t.id !== toast.id)), duration);
    }

    success(msg: string) { this.show(msg, 'success'); }
    error(msg: string) { this.show(msg, 'error', 5000); }
    info(msg: string) { this.show(msg, 'info'); }
    warning(msg: string) { this.show(msg, 'warning'); }
}
