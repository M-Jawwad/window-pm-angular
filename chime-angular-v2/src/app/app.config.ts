import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideVideoSdk } from './core/video-sdk/video-sdk.provider';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    ...provideVideoSdk('chime'),
  ],
};
