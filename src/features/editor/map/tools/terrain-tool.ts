// @ts-nocheck
import { useTerrainStore } from '@/features/editor/map/state/terrain-store';
import { useTerrainModalStore } from '@/features/editor/map/state/terrain-modal-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { createTerrainToolBrushController } from '@/features/editor/map/tools/terrain-tool-brush-controller';
import { createTerrainToolTextureController } from '@/features/editor/map/tools/terrain-tool-texture-controller';
import { createTerrainToolHeightmapController } from '@/features/editor/map/tools/terrain-tool-heightmap-controller';

/**
 * @param {Object} deps — shared dependencies injected from initEditor()
 */
export function createTerrainTool(deps) {
    const {
        sceneCtx,
        loader,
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
        updateNavmesh,
        updateNvmTileOverlays,
        isDebugGridEnabled,
        isNavmeshEnabled,
        setObjectsHidden,
        isObjectsHidden,
        loadingOverlay,
        REGION_SIZE,
        GRID_SIZE,
        CELL_SIZE,
    } = deps;

    const terrainStore = useTerrainStore;
    const textureController = createTerrainToolTextureController({
        loader,
        terrainStore,
        terrainModalStore: useTerrainModalStore,
        setStatus,
    });
    const heightmapController = createTerrainToolHeightmapController({
        loader,
        loadingOverlay,
        setStatus,
        rebuildRegionTexture,
        updateMinimapKeys,
        updateDebugGrid,
        updateNavmesh,
        updateNvmTileOverlays,
        isDebugGridEnabled,
        isNavmeshEnabled,
        GRID_SIZE,
    });
    const brushController = createTerrainToolBrushController({
        loader,
        terrainStore,
        textureController,
        sceneCtx,
        setStatus,
        raycastTerrain,
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo,
        endBrushUndo,
        recomputeNormalsPartial,
        syncBorderVertices,
        rebuildRegionTexture,
        REGION_SIZE,
        GRID_SIZE,
        CELL_SIZE,
    });

    useMapRuntimeStore.getState().registerRuntimeActions({
        importHeightmap: heightmapController.importHeightmapAction,
    });

    return {
        name: 'terrain',

        onBrushModeChange: brushController.onBrushModeChange,
        selectTexture: textureController.setActiveTexture,
        showAddTextureModal: textureController.showAddTextureModal,
        closeAddTextureModal: textureController.closeAddTextureModal,
        loadAddTextureFile: textureController.loadAddTextureFile,
        openAddTextureGrassPicker: textureController.openAddTextureGrassPicker,
        appendAddTextureGrass: textureController.appendAddTextureGrass,
        removeAddTextureGrass: textureController.removeAddTextureGrass,
        confirmAddTexture: textureController.confirmAddTexture,
        showGrassEditor: textureController.showGrassEditor,
        closeGrassEditor: textureController.closeGrassEditor,
        openGrassObjectPicker: textureController.openGrassObjectPicker,
        appendGrassEditorEntry: textureController.appendGrassEditorEntry,
        removeGrassEditorEntry: textureController.removeGrassEditorEntry,
        saveGrassEditor: textureController.saveGrassEditor,
        confirmTerrainObjectPick: textureController.confirmTerrainObjectPick,
        filterTexGrid: textureController.filterTexGrid,
        toggleObjectsHidden: () => setObjectsHidden(!isObjectsHidden()),

        enter: brushController.enter,

        exit() {
            brushController.exit();
            textureController.dispose();
        },

        update: brushController.update,
        onMiddleClick: brushController.onMiddleClick,
        onKeyDown: brushController.onKeyDown,
    };
}
