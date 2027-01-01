// @ts-nocheck
import { createTeleportTool } from '@/features/editor/map/tools/teleport-tool';

export function createMapRuntimeTeleportToolSetup({
    toolManager,
    scene,
    camera,
    canvas,
    sceneCtx,
    loader,
    setStatus,
    getTerrainHeightAt,
    getTerrainMeshes,
    loadingOverlay,
}) {
    const teleportTool = createTeleportTool({
        scene,
        camera,
        canvas,
        sceneCtx,
        loader,
        setStatus,
        getTerrainHeightAt,
        getTerrainMeshes,
        loadingOverlay,
    });
    toolManager.register(teleportTool);

    return {
        teleportTool,
    };
}
