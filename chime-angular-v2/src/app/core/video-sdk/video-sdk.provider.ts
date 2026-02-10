import { Provider } from '@angular/core';
import { VideoSdkAdapter, VIDEO_SDK_ADAPTER } from './video-sdk.interface';
import { ChimeAdapter } from './chime/chime-adapter';

export type VideoSdkType = 'chime' | 'zoom';

/**
 * Factory function to provide the appropriate video SDK adapter
 * 
 * Usage in app.config.ts:
 * ```
 * providers: [
 *   ...provideVideoSdk('chime'),
 * ]
 * ```
 */
export function provideVideoSdk(sdkType: VideoSdkType = 'chime'): Provider[] {
    const adapterClass = sdkType === 'chime' ? ChimeAdapter : ChimeAdapter; // Zoom placeholder

    return [
        {
            provide: VIDEO_SDK_ADAPTER,
            useClass: adapterClass,
        },
        {
            provide: VideoSdkAdapter,
            useExisting: VIDEO_SDK_ADAPTER,
        },
    ];
}
