// @ts-nocheck
import { createSyncBorderVertices, createRebuildRegionTexture } from '@/shared/game/engine/terrain-utils';
import { createBlockUtils } from '@/shared/game/engine/block-utils';
import { createRaycastHelpers } from '@/shared/game/engine/raycast';
import { createBrushPreview } from '@/shared/game/engine/brush-preview';
import { createEnvironmentLighting } from '@/shared/game/engine/environment-lighting';

export function createMapRuntimeServices({
    loader,
    camera,
    sceneCtx,
    scene,
    ambientLight,
    dirLight,
    hemiLight,
    getBlockAtFromPreviousPass,
}) {
    const syncBorderVertices = createSyncBorderVertices(loader);
    const rebuildRegionTexture = createRebuildRegionTexture(loader);
    const raycast = createRaycastHelpers(camera, sceneCtx, loader);
    const { getTerrainMeshes, raycastTerrain, raycastTerrainCached, getTerrainHeightAt } = raycast;
    const blockUtils = createBlockUtils(loader);
    const { makeBlockKey, getBlockAt, getBlocksInSquare, createBlockGrid, createBlockPlane } = blockUtils;
    const brushPreview = createBrushPreview(scene, raycastTerrainCached);
    const updateBrushPreview = brushPreview.updateBrushPreview;
    const envLighting = createEnvironmentLighting(
        loader,
        camera,
        scene,
        { ambientLight, dirLight, hemiLight },
        getBlockAtFromPreviousPass || getBlockAt,
    );
    const applyEnvironment = envLighting.applyEnvironment;

    return {
        syncBorderVertices,
        rebuildRegionTexture,
        raycast,
        blockUtils,
        brushPreview,
        updateBrushPreview,
        envLighting,
        applyEnvironment,
        getTerrainMeshes,
        raycastTerrain,
        raycastTerrainCached,
        getTerrainHeightAt,
        makeBlockKey,
        getBlockAt,
        getBlocksInSquare,
        createBlockGrid,
        createBlockPlane,
    };
}
