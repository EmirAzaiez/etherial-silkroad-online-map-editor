'use client';

import { useEffect, type RefObject } from 'react';
import { useRouter } from 'next/navigation';
import { getRootHandle, tryRestoreHandle } from '@/shared/game/engine/fs';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useMapRuntimeModalStore } from '@/features/editor/map/state/map-runtime-modal-store';
import { useProjectStore } from '@/features/project/state/project-store';
import { mountMapRuntimeSession } from '@/features/editor/map/runtime/map-runtime';

type UseMapRuntimeSessionArgs = {
    containerRef: RefObject<HTMLDivElement | null>;
    viewportCanvasRef: RefObject<HTMLCanvasElement | null>;
    compassCanvasRef: RefObject<HTMLCanvasElement | null>;
};

export function useMapRuntimeSession({ containerRef, viewportCanvasRef, compassCanvasRef }: UseMapRuntimeSessionArgs) {
    const router = useRouter();

    useEffect(() => {
        const container = containerRef.current;
        const viewportCanvas = viewportCanvasRef.current;
        const compassCanvas = compassCanvasRef.current;
        if (!container || !viewportCanvas || !compassCanvas) return;

        let disposed = false;
        let resizeObserver: ResizeObserver | null = null;
        let runtimeSession: ReturnType<typeof mountMapRuntimeSession> | null = null;
        const navigate = router.push.bind(router);
        useEditorStore.getState().setNavigate(navigate);

        const handleWindowResize = () => {
            runtimeSession?.resizeRenderer();
        };

        const handleWindowKeyDown = (event: KeyboardEvent) => {
            runtimeSession?.handleGlobalKeyDown(event);
        };

        const handleWindowKeyUp = (event: KeyboardEvent) => {
            runtimeSession?.handleGlobalKeyUp(event);
        };

        const start = async () => {
            await tryRestoreHandle();
            if (disposed) return;

            useEditorStore.getState().setActiveWorkspace('map');
            runtimeSession = mountMapRuntimeSession({
                containerEl: container,
                viewportCanvasEl: viewportCanvas,
                compassCanvasEl: compassCanvas,
            });
            runtimeSession.switchWorkspace('map');
            runtimeSession.resizeRenderer();
        };

        window.addEventListener('keydown', handleWindowKeyDown);
        window.addEventListener('keyup', handleWindowKeyUp);
        window.addEventListener('resize', handleWindowResize);

        resizeObserver = new ResizeObserver(() => {
            runtimeSession?.resizeRenderer();
        });
        resizeObserver.observe(container);

        start().catch((error) => {
            console.error('[MapEditorRuntime] Failed to mount map editor', error);
        });

        let autoOpenDone = false;
        const autoOpenTimer = window.setTimeout(() => {
            if (disposed || autoOpenDone) return;
            autoOpenDone = true;

            const editorState = useEditorStore.getState();
            const startupOpen = Boolean(useMapRuntimeModalStore.getState().startupConfigRequest);
            const loader = editorState.loader || useProjectStore.getState().loader;
            const hasProjectData = Boolean(loader?.mapInfo || getRootHandle());
            const hasLoadedRegions = Boolean(loader?.loadedRegions?.size);

            if (!hasProjectData || startupOpen || hasLoadedRegions) return;

            useMapRuntimeStore.getState().runtimeActions.openMap?.();
        }, 200);

        return () => {
            disposed = true;
            resizeObserver?.disconnect();
            window.removeEventListener('keydown', handleWindowKeyDown);
            window.removeEventListener('keyup', handleWindowKeyUp);
            window.removeEventListener('resize', handleWindowResize);
            window.clearTimeout(autoOpenTimer);
            // Clear stale modal requests so they don't re-appear on remount
            const modalStore = useMapRuntimeModalStore.getState();
            if (modalStore.startupConfigRequest) modalStore.cancelStartupConfig();
            if (modalStore.importHeightmapRequest) modalStore.cancelImportHeightmap();
            runtimeSession?.unmount();
            runtimeSession = null;
        };
    }, [compassCanvasRef, containerRef, router, viewportCanvasRef]);
}
