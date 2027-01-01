// @ts-nocheck
import { createMapRuntimeBrushTools } from '@/features/editor/map/runtime/map-runtime-brush-tools';
import { createMapRuntimeObjectToolSetup } from '@/features/editor/map/runtime/map-runtime-object-tool-setup';
import { createMapRuntimeSpawnToolSetup } from '@/features/editor/map/runtime/map-runtime-spawn-tool-setup';
import { createMapRuntimeTeleportToolSetup } from '@/features/editor/map/runtime/map-runtime-teleport-tool-setup';
import { createMapRuntimeComposeToolSetup } from '@/features/editor/map/runtime/map-runtime-compose-tool-setup';

export function createMapRuntimeEditTools({
    toolManager,
    scene,
    camera,
    renderer,
    canvas,
    sceneCtx,
    loader,
    undoManager,
    store,
    setStatus,
    recomputeNormalsPartial,
    getTerrainHeightAt,
    raycastTerrain,
    raycastTerrainCached,
    updateBrushPreview,
    syncBorderVertices,
    rebuildRegionTexture,
    updateMinimapKeys,
    updateDebugGrid,
    setObjectsHidden,
    isObjectsHidden,
    loadingOverlay,
    isDebugGridEnabled,
    getTerrainMeshes,
}) {
    const { objectTool } = createMapRuntimeObjectToolSetup({
        toolManager,
        scene,
        camera,
        renderer,
        canvas,
        sceneCtx,
        loader,
        undoManager,
        store,
        setStatus,
        getTerrainHeightAt,
        raycastTerrain,
        isObjectsHidden,
        setObjectsHidden,
    });

    const { navmeshTool, terrainTool, shadowTool, regionTool, pathTool, biomeTool } = createMapRuntimeBrushTools({
        toolManager,
        scene,
        camera,
        sceneCtx,
        canvas,
        loader,
        undoManager,
        store,
        setStatus,
        recomputeNormalsPartial,
        getTerrainHeightAt,
        raycastTerrain,
        raycastTerrainCached,
        updateBrushPreview,
        syncBorderVertices,
        rebuildRegionTexture,
        updateMinimapKeys,
        updateDebugGrid,
        setObjectsHidden,
        isObjectsHidden,
        loadingOverlay,
        isDebugGridEnabled,
    });

    const { spawnTool } = createMapRuntimeSpawnToolSetup({
        toolManager,
        scene,
        camera,
        canvas,
        loader,
        setStatus,
        getTerrainHeightAt,
        getTerrainMeshes,
    });

    const { teleportTool } = createMapRuntimeTeleportToolSetup({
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
    });

    const { composeTool } = createMapRuntimeComposeToolSetup({
        toolManager,
        scene,
        camera,
        loader,
        setStatus,
        getTerrainHeightAt,
        undoManager,
        raycastTerrain,
    });

    return {
        objectTool,
        spawnTool,
        teleportTool,
        terrainTool,
        navmeshTool,
        shadowTool,
        regionTool,
        composeTool,
        pathTool,
        biomeTool,
    };
}
