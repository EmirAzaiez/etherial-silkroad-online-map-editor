// @ts-nocheck
import { createWaterTool } from '@/features/editor/map/tools/water-tool';
import { createEnvTool } from '@/features/editor/map/tools/env-tool';
import { REGION_SIZE, BLOCK_SIZE } from '@/shared/game/engine/constants';

export function createMapRuntimeWorldTools({
    toolManager,
    scene,
    sceneCtx,
    loader,
    store,
    setStatus,
    raycastTerrain,
    raycastTerrainCached,
    getTerrainMeshes,
    setObjectsHidden,
    isObjectsHidden,
    makeBlockKey,
    getBlockAt,
    getBlocksInSquare,
    createBlockGrid,
    createBlockPlane,
    envLighting,
}) {
    const waterTool = createWaterTool({
        scene,
        sceneCtx,
        loader,
        store,
        setStatus,
        raycastTerrain,
        raycastTerrainCached,
        getTerrainMeshes,
        setObjectsHidden,
        isObjectsHidden,
        makeBlockKey,
        getBlocksInSquare,
        getBlockAt,
        createBlockGrid,
        createBlockPlane,
        REGION_SIZE,
        BLOCK_SIZE,
    });
    toolManager.register(waterTool);

    const envTool = createEnvTool({
        scene,
        sceneCtx,
        loader,
        store,
        setStatus,
        raycastTerrain,
        raycastTerrainCached,
        setObjectsHidden,
        isObjectsHidden,
        forceEnvironmentRefresh: () => envLighting.forceRefresh(),
        getEnvTime: () => envLighting.getEnvTime(),
        makeBlockKey,
        getBlocksInSquare,
        getBlockAt,
        createBlockGrid,
        createBlockPlane,
        REGION_SIZE,
        BLOCK_SIZE,
    });
    toolManager.register(envTool);

    return {
        waterTool,
        envTool,
    };
}
