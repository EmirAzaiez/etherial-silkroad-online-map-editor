// @ts-nocheck
import { REGION_SIZE } from '@/shared/game/engine/constants';
import { useProjectStore } from '@/features/project/state/project-store';
import { createMapRuntimeBootstrap } from '@/features/editor/map/runtime/map-runtime-bootstrap';
import {
    createMapRuntimeDebugPanelUpdater,
    loadMapRuntimeWalkCharacterIntoControls,
} from '@/features/editor/map/runtime/map-runtime-lifecycle';
import { createMapRuntimeObjectVisibilityController } from '@/features/editor/map/runtime/map-runtime-object-visibility';
import { createMapRuntimeWaterVisibilityController } from '@/features/editor/map/runtime/map-runtime-water-visibility';
import { createMapRuntimeServices } from '@/features/editor/map/runtime/map-runtime-services';
import { startMapRuntimeFpsLoop } from '@/features/editor/map/runtime/map-runtime-status';

export function createMapRuntimeSessionEnvironment({
    getContainer,
    getViewportCanvas,
    getCompassCanvas,
    existingLoader,
    store,
}) {
    const {
        canvas,
        loadingOverlay,
        sceneCtx,
        scene,
        camera,
        renderer,
        setCameraMode,
        getCameraMode,
        ambientLight,
        dirLight,
        hemiLight,
        resizeRenderer,
        compass,
        loader,
    } = createMapRuntimeBootstrap({
        getContainer,
        existingLoader,
        projectStore: useProjectStore.getState(),
        store,
        viewportCanvas: getViewportCanvas(),
        compassCanvas: getCompassCanvas(),
    });

    resizeRenderer();

    let debugGridController = null;
    const setDebugGridController = (nextDebugGridController) => {
        debugGridController = nextDebugGridController;
    };
    const updateDebugGrid = () => debugGridController?.update();
    const isDebugGridEnabled = () => debugGridController?.isEnabled() ?? false;

    const {
        syncBorderVertices,
        rebuildRegionTexture,
        raycast,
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
    } = createMapRuntimeServices({
        loader,
        camera,
        sceneCtx,
        scene,
        ambientLight,
        dirLight,
        hemiLight,
    });

    const objectVisibility = createMapRuntimeObjectVisibilityController({
        loader,
        store,
    });

    const waterVisibility = createMapRuntimeWaterVisibilityController({
        loader,
        store,
    });

    const updateDebugPanel = createMapRuntimeDebugPanelUpdater({
        loader,
        camera,
        getBlockAt,
        regionSize: REGION_SIZE,
    });

    const stopFpsLoop = startMapRuntimeFpsLoop(store);

    async function loadWalkCharacter() {
        await loadMapRuntimeWalkCharacterIntoControls(loader, sceneCtx);
    }

    return {
        canvas,
        loadingOverlay,
        sceneCtx,
        scene,
        camera,
        renderer,
        setCameraMode,
        getCameraMode,
        resizeRenderer,
        compass,
        loader,
        setDebugGridController,
        updateDebugGrid,
        isDebugGridEnabled,
        objectVisibility,
        waterVisibility,
        updateDebugPanel,
        loadWalkCharacter,
        syncBorderVertices,
        rebuildRegionTexture,
        raycast,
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
        store,
        stopFpsLoop,
    };
}
