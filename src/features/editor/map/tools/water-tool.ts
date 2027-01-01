// @ts-nocheck
/**
 * WaterTool — handles water/ice block selection, type assignment,
 * height adjustment, hover preview, and keyboard shortcuts.
 *
 * Factory function receives shared deps from initEditor() and returns a tool
 * conforming to the EditorTool interface.
 */
import { useWaterStore } from '@/features/editor/map/state/water-store';
import {
    clearWaterSelection as clearSelectedWaterBlocks,
    enterWaterSelectionMode,
    exitWaterSelectionMode,
    updateWaterHover as updateWaterHoverPreview,
    updateWaterSelectionHeightControl,
    updateWaterSelectionUI as syncWaterSelectionUI,
    waterClickBlock as handleWaterBlockClick,
    waterPaintBlock as paintWaterBlock,
} from '@/features/editor/map/tools/water-tool-selection';
import {
    adjustWaterHeight as adjustSelectedWaterHeight,
    applyWaterType as applySelectedWaterType,
    applyWaterWaveBit as applySelectedWaterWaveBit,
    levelWaterHeight as levelSelectedWaterHeight,
    setWaterHeight as assignWaterHeight,
} from '@/features/editor/map/tools/water-tool-actions';

export function createWaterTool(deps) {
    const {
        scene,
        sceneCtx,
        loader,
        setStatus,
        raycastTerrain,
        raycastTerrainCached,
        getTerrainMeshes,
        setObjectsHidden,
        isObjectsHidden,
        // Shared block utilities (stay in main.js, used by env mode too)
        makeBlockKey,
        getBlocksInSquare,
        getBlockAt,
        createBlockGrid,
        createBlockPlane,
        // Constants
        REGION_SIZE,
        BLOCK_SIZE,
    } = deps;

    // ─── Water State ───
    const waterRuntime = {
        waterGrids: [],
        selectedBlocks: new Map(),
        hoverHighlight: null,
        waterPaintMode: null,
        waterBrushSizeCached: 1,
    };

    // ─── Enter / Exit ───

    function enterWaterMode() {
        enterWaterSelectionMode(waterRuntime, { scene, loader, createBlockGrid, blockSize: BLOCK_SIZE });
    }

    function exitWaterMode() {
        exitWaterSelectionMode(waterRuntime, {
            scene,
            isObjectsHidden,
            setObjectsHidden,
            waterStore,
            updateWaterSelectionUI,
        });
    }

    // ─── Block Selection ───

    function waterClickBlock() {
        handleWaterBlockClick(waterRuntime, {
            raycastTerrain,
            waterStore,
            getBlocksInSquare,
            makeBlockKey,
            waterPaintBlock,
        });
    }

    function waterPaintBlock(info, key) {
        paintWaterBlock(waterRuntime, info, key, {
            scene,
            createBlockPlane,
            updateWaterSelectionUI,
        });
    }

    function clearWaterSelection() {
        clearSelectedWaterBlocks(waterRuntime, { scene, updateWaterSelectionUI });
    }

    // ─── UI Updates ───

    const waterStore = useWaterStore;

    function updateWaterSelectionUI() {
        syncWaterSelectionUI(waterRuntime, { waterStore, updateWaterHeightControl });
    }

    function updateWaterHeightControl() {
        updateWaterSelectionHeightControl(waterRuntime, { loader, waterStore });
    }

    // ─── Water Hover (per-frame) ───

    function updateWaterHover() {
        updateWaterHoverPreview(waterRuntime, {
            sceneCtx,
            waterStore,
            blockSize: BLOCK_SIZE,
            regionSize: REGION_SIZE,
            // Per-frame hover: reuse the frame-cached terrain hit.
            raycastTerrain: raycastTerrainCached ?? raycastTerrain,
            getBlockAt,
            getBlocksInSquare,
            makeBlockKey,
            waterPaintBlock,
        });
    }

    // ─── Water Type / Height ───

    function applyWaterType(newType) {
        applySelectedWaterType(waterRuntime, newType, {
            scene,
            loader,
            getTerrainMeshes,
            regionSize: REGION_SIZE,
            blockSize: BLOCK_SIZE,
            setStatus,
        });
    }

    function applyWaterWaveBit(bit, on) {
        applySelectedWaterWaveBit(waterRuntime, bit, on, {
            loader,
            setStatus,
            updateWaterHeightControl,
        });
    }

    function adjustWaterHeight(delta) {
        adjustSelectedWaterHeight(waterRuntime, delta, {
            scene,
            loader,
            setStatus,
            updateWaterHeightControl,
        });
    }

    function levelWaterHeight() {
        levelSelectedWaterHeight(waterRuntime, {
            loader,
            setStatus,
            updateWaterHeightControl,
        });
    }

    // ─── UI Button Listeners ───

    // Imperative button listeners removed — React WaterModeSection handles these via toolAPIs

    function setWaterHeight(newHeight) {
        assignWaterHeight(waterRuntime, newHeight, { scene, loader, updateWaterHeightControl });
    }

    // ─── Tool Interface ───

    return {
        name: 'water',

        enter() {
            enterWaterMode();
        },

        exit() {
            exitWaterMode();
        },

        update() {
            updateWaterHover();
        },

        onLeftClick() {
            waterClickBlock();
        },

        onKeyDown(e) {
            const key = e.key.toLowerCase();
            if (key === 't') applyWaterType(-1);
            if (key === 'y') applyWaterType(0);
            if (key === 'u') applyWaterType(1);
            if (key === 'h') adjustWaterHeight(1);
            if (key === 'g') adjustWaterHeight(-1);
            if (key === 'b') levelWaterHeight();
            if (key === 'n') clearWaterSelection();
        },

        // Public API — called by React via toolAPIs registry
        applyWaterType,
        applyWaterWaveBit,
        levelWaterHeight,
        adjustWaterHeight,
        setWaterHeight,
        toggleObjectsHidden: () => setObjectsHidden(!isObjectsHidden()),
    };
}
