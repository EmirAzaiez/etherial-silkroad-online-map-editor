'use client';

/**
 * Loading overlay shown during map loading operations.
 * Controlled through the map runtime store.
 */
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';

export default function LoadingOverlay() {
    const visible = useMapRuntimeStore((s) => s.loadingOverlayVisible);
    const text = useMapRuntimeStore((s) => s.loadingOverlayText);

    return (
        <div id="loading-overlay" className={visible ? '' : 'hidden'}>
            {text}
        </div>
    );
}
