// @ts-nocheck
import { createMapRuntimeModeController } from '@/features/editor/map/runtime/map-runtime-mode-controller';
import { registerMapRuntimeToolApis } from '@/features/editor/map/runtime/map-runtime-tool-apis';

export function createMapRuntimeModeSetup({
    store,
    loader,
    setStatus,
    setCameraMode,
    toolManager,
    brushPreview,
    waterTool,
    navmeshTool,
    envTool,
    terrainTool,
    objectTool,
    spawnTool,
    teleportTool,
    shadowTool,
    regionTool,
}) {
    const modeController = createMapRuntimeModeController({
        store,
        setStatus,
        setCameraMode,
        toolManager,
        brushPreview,
    });

    registerMapRuntimeToolApis({
        store,
        loader,
        waterTool,
        navmeshTool,
        envTool,
        terrainTool,
        objectTool,
        spawnTool,
        teleportTool,
        shadowTool,
        regionTool,
    });

    return {
        modeController,
    };
}
