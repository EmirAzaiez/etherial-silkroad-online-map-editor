'use client';

import { useEffect, useRef } from 'react';
import { createWorldEditor } from '@/features/editor/map/runtime/world-editor';
import { createRefRegionEditor } from '@/features/editor/map/runtime/refregion-editor';
import { createRegionSoundEditor } from '@/features/editor/map/runtime/regionsound-editor';
import { createMusicEditor } from '@/features/editor/map/runtime/music-editor';
import { WorldEditorShell } from '@/features/editor/map/runtime/MapAuxWorldEditorShell';
import { RefRegionEditorShell } from '@/features/editor/map/runtime/MapAuxRefRegionEditorShell';
import { RegionSoundEditorShell } from '@/features/editor/map/runtime/MapAuxRegionSoundEditorShell';
import { MusicEditorShell } from '@/features/editor/map/runtime/MapAuxMusicEditorShell';
import { useMapAuxEditorStore } from '@/features/editor/map/state/map-aux-editor-store';

function WorldEditorMount() {
    const request = useMapAuxEditorStore((s) => s.worldEditorRequest);
    const closeRequest = useMapAuxEditorStore((s) => s.closeWorldEditor);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        if (!request || !rootRef.current || !canvasRef.current) return undefined;

        const instance = createWorldEditor(
            request.loader,
            request.mapInfo,
            request.compositeImage,
            request.fileData,
            () => {
                request.onClose?.();
                closeRequest();
            },
            request.memoryData,
            request.renderer,
            request.onMinimapRefresh,
            { mount: rootRef.current, canvas: canvasRef.current, minimap: request.minimap },
        );

        return () => {
            instance.close?.();
        };
    }, [request, closeRequest]);

    if (!request) return null;

    return <WorldEditorShell rootRef={rootRef} canvasRef={canvasRef} />;
}

function RefRegionEditorMount() {
    const request = useMapAuxEditorStore((s) => s.refRegionEditorRequest);
    const closeRequest = useMapAuxEditorStore((s) => s.closeRefRegionEditor);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        if (!request || !rootRef.current || !canvasRef.current) return undefined;

        const instance = createRefRegionEditor(request.loader, () => closeRequest(), {
            mount: rootRef.current,
            canvas: canvasRef.current,
        });

        return () => {
            instance.close?.();
        };
    }, [request, closeRequest]);

    if (!request) return null;

    return <RefRegionEditorShell rootRef={rootRef} canvasRef={canvasRef} />;
}

function RegionSoundEditorMount() {
    const request = useMapAuxEditorStore((s) => s.regionSoundEditorRequest);
    const closeRequest = useMapAuxEditorStore((s) => s.closeRegionSoundEditor);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        if (!request || !rootRef.current || !canvasRef.current) return undefined;

        const instance = createRegionSoundEditor(request.loader, () => closeRequest(), {
            mount: rootRef.current,
            canvas: canvasRef.current,
        });

        return () => {
            instance.close?.();
        };
    }, [request, closeRequest]);

    if (!request) return null;

    return <RegionSoundEditorShell rootRef={rootRef} canvasRef={canvasRef} />;
}

function MusicEditorMount() {
    const request = useMapAuxEditorStore((s) => s.musicEditorRequest);
    const closeRequest = useMapAuxEditorStore((s) => s.closeMusicEditor);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        if (!request || !rootRef.current || !canvasRef.current) return undefined;

        const instance = createMusicEditor(request.loader, () => closeRequest(), {
            mount: rootRef.current,
            canvas: canvasRef.current,
        });

        return () => {
            instance.close?.();
        };
    }, [request, closeRequest]);

    if (!request) return null;

    return <MusicEditorShell rootRef={rootRef} canvasRef={canvasRef} />;
}

export default function MapAuxEditorHost() {
    return (
        <>
            <WorldEditorMount />
            <RefRegionEditorMount />
            <RegionSoundEditorMount />
            <MusicEditorMount />
        </>
    );
}
