'use client';

import { useRef } from 'react';
import LoadingOverlay from '@/components/editor/LoadingOverlay';
import { useMapRuntimeSession } from '@/features/editor/map/runtime/use-map-runtime-session';
import { useMapAuxEditorStore } from '@/features/editor/map/state/map-aux-editor-store';

type MapEditorRuntimeProps = {
    children?: React.ReactNode;
};

export default function MapEditorRuntime({ children }: MapEditorRuntimeProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewportCanvasRef = useRef<HTMLCanvasElement>(null);
    const compassCanvasRef = useRef<HTMLCanvasElement>(null);
    useMapRuntimeSession({
        containerRef,
        viewportCanvasRef,
        compassCanvasRef,
    });

    const isAuxEditorOpen = useMapAuxEditorStore(
        (s) =>
            Boolean(s.worldEditorRequest) ||
            Boolean(s.refRegionEditorRequest) ||
            Boolean(s.regionSoundEditorRequest) ||
            Boolean(s.musicEditorRequest),
    );

    return (
        <div
            id="editor-container"
            ref={containerRef}
            data-editor-id="map"
            style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
        >
            <canvas
                ref={viewportCanvasRef}
                data-editor-slot="viewport"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
            />
            <canvas
                ref={compassCanvasRef}
                data-editor-slot="compass"
                style={{ position: 'absolute', pointerEvents: 'none', display: isAuxEditorOpen ? 'none' : undefined }}
            />
            <LoadingOverlay />
            {children}
        </div>
    );
}
