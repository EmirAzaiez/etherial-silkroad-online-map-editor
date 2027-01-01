// @ts-nocheck
import { createTerrainToolHeightBrushes } from '@/features/editor/map/tools/terrain-tool-height-brushes';
import { createTerrainToolTextureBrush } from '@/features/editor/map/tools/terrain-tool-texture-brush';

export function createTerrainToolBrushController(deps) {
    const {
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
    } = deps;

    let brushAction = 'raise';
    const heightBrushes = createTerrainToolHeightBrushes({
        loader,
        terrainStore,
        setStatus,
        raycastTerrain,
        recomputeNormalsPartial,
        syncBorderVertices,
        REGION_SIZE,
        GRID_SIZE,
        CELL_SIZE,
    });
    const textureBrush = createTerrainToolTextureBrush({
        loader,
        terrainStore,
        textureController,
        setStatus,
        raycastTerrain,
        rebuildRegionTexture,
        REGION_SIZE,
        GRID_SIZE,
        CELL_SIZE,
    });

    function onBrushModeChange(mode) {
        brushAction = mode;
        if (mode === 'texture') {
            const terrainState = terrainStore.getState();
            if (!terrainState.texGridPopulated) {
                textureController.populateTexGrid(terrainState.texGridFilter);
                terrainState.setTexGridPopulated(true);
            }
        }
    }

    function getActiveRadius() {
        const state = terrainStore.getState();
        if (brushAction === 'equalize') return state.eqRadius;
        if (brushAction === 'smooth') return state.smoothRadius;
        if (brushAction === 'texture') return state.texRadius;
        return state.heightRadius;
    }

    function enter() {
        brushAction = terrainStore.getState().brushAction;
        textureController.updateActiveTexturePreview();
        if (brushAction === 'texture') {
            textureController.populateTexGrid(terrainStore.getState().texGridFilter);
        }
    }

    function exit() {
        updateBrushPreview(0);
    }

    function update(delta) {
        updateBrushPreview(getActiveRadius() * CELL_SIZE);

        if (!sceneCtx.flyControls.isLeftMouseDown) {
            endBrushUndo();
            return;
        }

        // Raycast BEFORE opening the undo action: a stroke that never lands on
        // terrain used to still snapshot the whole loaded map. And the hit
        // point is what lets us snapshot only the regions the brush can reach.
        const hit = raycastTerrainCached();
        if (!hit) return;

        const snapshotMode = brushAction === 'texture' ? 'texture' : 'height';
        beginBrushUndo(`Terrain: ${brushAction}`, snapshotMode, {
            worldX: hit.point.x,
            worldZ: hit.point.z,
            radius: getActiveRadius() * CELL_SIZE,
        });

        if (brushAction === 'texture') {
            textureBrush.applyTextureBrush(hit.point.x, hit.point.z);
        } else if (brushAction === 'equalize') {
            heightBrushes.applyEqualizeBrush(hit.point.x, hit.point.z);
        } else if (brushAction === 'smooth') {
            heightBrushes.applySmoothBrush(hit.point.x, hit.point.z);
        } else {
            heightBrushes.applyHeightBrush(hit.point.x, hit.point.z, delta, brushAction);
        }
    }

    function onMiddleClick() {
        if (brushAction === 'equalize') heightBrushes.pickHeightUnderCursor();
        else if (brushAction === 'texture') textureBrush.pickTextureUnderCursor();
    }

    function onKeyDown(e) {
        if (brushAction === 'texture') {
            const digitMatch = e.code.match(/^Digit([1-9])$/);
            if (digitMatch) {
                const idx = parseInt(digitMatch[1]) - 1;
                const textureMRU = textureController.getTextureMRU();
                if (idx < textureMRU.length) {
                    textureController.setActiveTexture(textureMRU[idx]);
                    setStatus(`Texture: ${textureController.getActiveTextureId()}`);
                }
            }
        }

        const state = terrainStore.getState();
        const key = e.key.toLowerCase();

        if (key === 'b' || key === 'v') {
            const delta = key === 'b' ? 1 : -1;
            if (brushAction === 'texture') state.setTexRadius(Math.max(1, Math.min(20, state.texRadius + delta)));
            else if (brushAction === 'equalize') state.setEqRadius(Math.max(1, Math.min(20, state.eqRadius + delta)));
            else if (brushAction === 'smooth')
                state.setSmoothRadius(Math.max(1, Math.min(20, state.smoothRadius + delta)));
            else state.setHeightRadius(Math.max(1, Math.min(20, state.heightRadius + delta)));
        }

        if (key === 'f' || key === 'c') {
            const delta = key === 'f' ? 5 : -5;
            if (brushAction === 'smooth')
                state.setSmoothStrength(Math.max(1, Math.min(100, state.smoothStrength + delta)));
            else if (brushAction === 'raise' || brushAction === 'lower')
                state.setHeightStrength(Math.max(1, Math.min(1000, state.heightStrength + delta)));
        }
    }

    return {
        onBrushModeChange,
        enter,
        exit,
        update,
        onMiddleClick,
        onKeyDown,
    };
}
