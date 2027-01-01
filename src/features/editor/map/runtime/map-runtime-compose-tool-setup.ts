// @ts-nocheck
import { createComposeTool } from '@/features/editor/map/tools/compose-tool';

export function createMapRuntimeComposeToolSetup({
    toolManager,
    scene,
    camera,
    loader,
    setStatus,
    getTerrainHeightAt,
    undoManager,
    raycastTerrain,
}) {
    const composeTool = createComposeTool({
        scene,
        camera,
        loader,
        setStatus,
        getTerrainHeightAt,
        undoManager,
        raycastTerrain,
    });
    toolManager.register(composeTool);
    return { composeTool };
}
