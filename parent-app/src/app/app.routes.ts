import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./components/audio-processor/audio-processor.component')
      .then(m => m.AudioProcessorComponent)
  },
  {
    path: 'iframe',
    loadComponent: () => import('./components/microphone-controller/microphone-controller.component')
      .then(m => m.MicrophoneControllerComponent)
  },
  {
    path: 'chime-integration',
    loadComponent: () => import('./components/chime-integration/chime-integration.component')
      .then(m => m.ChimeIntegrationComponent)
  }
];
