// @ts-nocheck
import { createSpawnTool } from '@/features/editor/map/tools/spawn-tool';

export function createMapRuntimeSpawnToolSetup({
    toolManager,
    scene,
    camera,
    canvas,
    loader,
    setStatus,
    getTerrainHeightAt,
    getTerrainMeshes,
}) {
    const spawnTool = createSpawnTool({
        scene,
        camera,
        canvas,
        loader,
        setStatus,
        getTerrainHeightAt,
        getTerrainMeshes,
    });
    toolManager.register(spawnTool);

    return {
        spawnTool,
    };
}
