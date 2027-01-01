// @ts-nocheck
import { createUndoHelpers } from '@/shared/game/engine/undo-helpers';
import { createTerrainTool } from '@/features/editor/map/tools/terrain-tool';
import { createNavmeshTool } from '@/features/editor/map/tools/navmesh-tool';
import { createShadowTool } from '@/features/editor/map/tools/shadow-tool';
import { createRegionTool } from '@/features/editor/map/tools/region-tool';
import { createPathTool } from '@/features/editor/map/tools/path-tool';
import { createComposeBiomeTool } from '@/features/editor/map/tools/compose-biome-tool';
import { upscale96To512RGBA } from '@/features/editor/map/tools/shadow-tool-brush-utils';
import { REGION_SIZE, GRID_SIZE, CELL_SIZE, BLOCK_SIZE } from '@/shared/game/engine/constants';

export function createMapRuntimeBrushTools({
    toolManager,
    scene,
    camera,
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
}) {
    let beginBrushUndo = () => {};
    let endBrushUndo = () => {};

    const navmeshTool = createNavmeshTool({
        scene,
        sceneCtx,
        loader,
        store,
        setStatus,
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo: (...args) => beginBrushUndo(...args),
        endBrushUndo: () => endBrushUndo(),
        setObjectsHidden,
        isObjectsHidden,
        REGION_SIZE,
        CELL_SIZE,
    });
    toolManager.register(navmeshTool);

    const refreshShadowVisual = (data) => {
        if (!data?.lightmap?.lightmap96) return;
        data.lightmap.hiResRGBA = upscale96To512RGBA(data.lightmap.lightmap96);
        loader._uploadLightmapToMaterial(data.terrain, data.lightmap);
    };

    const undoHelpers = createUndoHelpers(
        undoManager,
        loader,
        syncBorderVertices,
        rebuildRegionTexture,
        navmeshTool,
        refreshShadowVisual,
    );
    beginBrushUndo = undoHelpers.beginBrushUndo;
    endBrushUndo = undoHelpers.endBrushUndo;

    const terrainTool = createTerrainTool({
        scene,
        camera,
        canvas,
        sceneCtx,
        loader,
        undoManager,
        store,
        setStatus,
        raycastTerrain,
        getTerrainHeightAt,
        recomputeNormalsPartial,
        syncBorderVertices,
        rebuildRegionTexture,
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo,
        endBrushUndo,
        updateMinimapKeys,
        updateDebugGrid,
        setObjectsHidden,
        isObjectsHidden,
        loadingOverlay,
        updateNavmesh: () => navmeshTool.updateNavmesh(),
        updateNvmTileOverlays: () => navmeshTool.updateNvmTileOverlays(),
        isDebugGridEnabled,
        isNavmeshEnabled: () => navmeshTool.isNavmeshEnabled(),
        REGION_SIZE,
        GRID_SIZE,
        CELL_SIZE,
        BLOCK_SIZE,
    });
    toolManager.register(terrainTool);

    const shadowTool = createShadowTool({
        sceneCtx,
        loader,
        setStatus,
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo,
        endBrushUndo,
        REGION_SIZE,
        CELL_SIZE,
    });
    toolManager.register(shadowTool);

    const regionTool = createRegionTool({
        scene,
        loader,
        camera,
        undoManager,
        setStatus,
        recomputeNormalsPartial,
        beginBrushUndo,
        endBrushUndo,
        rebuildRegionTexture,
    });
    toolManager.register(regionTool);

    const pathTool = createPathTool({
        scene,
        loader,
        setStatus,
        rebuildRegionTexture,
        beginBrushUndo,
        endBrushUndo,
        raycastTerrain,
        syncBorderVertices,
        recomputeNormalsPartial,
    });
    toolManager.register(pathTool);

    const biomeTool = createComposeBiomeTool({
        scene,
        loader,
        setStatus,
        rebuildRegionTexture,
        beginBrushUndo,
        endBrushUndo,
        raycastTerrain,
    });
    toolManager.register(biomeTool);

    return {
        navmeshTool,
        terrainTool,
        shadowTool,
        regionTool,
        pathTool,
        biomeTool,
    };
}
