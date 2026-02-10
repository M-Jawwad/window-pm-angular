import { Component, input } from '@angular/core';
import { Attendee } from '../../../../core/models';

@Component({
    selector: 'app-participant-strip',
    standalone: true,
    templateUrl: './participant-strip.component.html',
})
export class ParticipantStripComponent {
    attendees = input.required<Attendee[]>();

    initials(name: string): string {
        return name
            .split(' ')
            .map((n) => n[0])
            .join('')
            .slice(0, 2)
            .toUpperCase();
    }

    firstName(name: string): string {
        return name.split(' ')[0] || name;
    }

    /**
     * Returns a box-shadow style for speaking glow effect based on volume
     */
    getSpeakingGlow(attendee: Attendee): string {
        if (attendee.isMuted || !attendee.volume || attendee.volume < 0.01) {
            return 'none';
        }
        const intensity = Math.min(attendee.volume * 2, 1);
        const spread = Math.round(3 + intensity * 8);
        const opacity = 0.4 + intensity * 0.4;
        return `0 0 ${spread}px ${spread / 2}px rgba(0, 172, 193, ${opacity.toFixed(2)})`;
    }
}

