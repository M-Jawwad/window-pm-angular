import { Component, inject } from '@angular/core';
import { ToastService } from '../../core/services/toast.service';

@Component({
    selector: 'app-toast-container',
    standalone: true,
    template: `
        <div class="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
            @for (toast of toastService.toasts(); track toast.id) {
            <div class="px-4 py-3 rounded-lg shadow-lg flex items-center gap-2 min-w-[280px] animate-slide-in"
                [class.bg-green-600]="toast.type === 'success'"
                [class.bg-red-600]="toast.type === 'error'"
                [class.bg-blue-600]="toast.type === 'info'"
                [class.bg-amber-500]="toast.type === 'warning'">
                <span class="material-symbols-outlined text-white text-lg">
                    @switch (toast.type) {
                        @case ('success') { check_circle }
                        @case ('error') { error }
                        @case ('warning') { warning }
                        @default { info }
                    }
                </span>
                <span class="text-white text-sm font-medium">{{ toast.message }}</span>
            </div>
            }
        </div>
    `,
    styles: [`
        @keyframes slide-in {
            from {
                transform: translateX(100%);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        .animate-slide-in {
            animation: slide-in 0.3s ease-out;
        }
    `]
})
export class ToastContainerComponent {
    readonly toastService = inject(ToastService);
}
