// @ts-nocheck
import { createObjectTool } from '@/features/editor/map/tools/object-tool';
import { REGION_SIZE } from '@/shared/game/engine/constants';

export function createMapRuntimeObjectToolSetup({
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
}) {
    const objectTool = createObjectTool({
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
        REGION_SIZE,
    });
    toolManager.register(objectTool);

    return {
        objectTool,
    };
}
