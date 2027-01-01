// @ts-nocheck
/**
 * EnvironmentTool — handles environment block selection, profile assignment,
 * hover preview, env labels, and keyboard shortcuts.
 *
 * Factory function receives shared deps from initEditor() and returns a tool
 * conforming to the EditorTool interface.
 */
import { useEnvStore } from '@/features/editor/map/state/env-store';
import {
    clearEnvSelection as clearSelectedEnvBlocks,
    enterEnvSelectionMode,
    envClickBlock as handleEnvBlockClick,
    envPaintBlock as paintEnvBlock,
    exitEnvSelectionMode,
    updateEnvHover as updateEnvHoverPreview,
    updateEnvSelectionUI as syncEnvSelectionUI,
} from '@/features/editor/map/tools/env-tool-block-selection';
import { setEnvLabelsVisible, syncEnvRegions } from '@/features/editor/map/tools/env-tool-label-runtime';
import {
    applyEnvProfile as applySelectedEnvProfile,
    cycleEnvProfile as cycleSelectedEnvProfile,
    pickEnvProfile as pickCurrentEnvProfile,
    populateEnvProfiles as populateAvailableEnvProfiles,
    selectEnvProfile as chooseEnvProfile,
} from '@/features/editor/map/tools/env-tool-profiles';

export function createEnvTool(deps) {
    const {
        scene,
        sceneCtx,
        loader,
        setStatus,
        raycastTerrain,
        raycastTerrainCached,
        setObjectsHidden,
        isObjectsHidden,
        forceEnvironmentRefresh,
        // Shared block utilities (stay in main.js, used by water mode too)
        makeBlockKey,
        getBlocksInSquare,
        getBlockAt,
        createBlockGrid,
        createBlockPlane,
        // Constants
        REGION_SIZE,
        BLOCK_SIZE,
    } = deps;

    // ─── Env State ───
    const envRuntime = {
        envGrids: [],
        envLabelMeshes: new Map(),
        envSelectedBlocks: new Map(),
        envHoverHighlight: null,
        envPaintMode: null,
        envBrushSizeCached: 1,
        envSelectedProfileID: null,
    };

    const envStore = useEnvStore;

    // ─── Enter / Exit ───

    function enterEnvMode() {
        enterEnvSelectionMode(envRuntime, {
            scene,
            loader,
            createBlockGrid,
            blockSize: BLOCK_SIZE,
            envStore,
            regionSize: REGION_SIZE,
            populateEnvProfiles,
        });
    }

    function exitEnvMode() {
        exitEnvSelectionMode(envRuntime, {
            scene,
            isObjectsHidden,
            setObjectsHidden,
            updateEnvSelectionUI,
        });
    }

    // ─── Block Selection ───

    function envClickBlock() {
        handleEnvBlockClick(envRuntime, {
            raycastTerrain,
            envStore,
            getBlocksInSquare,
            makeBlockKey,
            envPaintBlock,
        });
    }

    function envPaintBlock(info, key) {
        paintEnvBlock(envRuntime, info, key, {
            scene,
            createBlockPlane,
            updateEnvSelectionUI,
        });
    }

    function clearEnvSelection() {
        clearSelectedEnvBlocks(envRuntime, { scene, updateEnvSelectionUI });
    }

    // ─── Hover (per-frame) ───

    function updateEnvHover() {
        updateEnvHoverPreview(envRuntime, {
            sceneCtx,
            envStore,
            blockSize: BLOCK_SIZE,
            regionSize: REGION_SIZE,
            // Per-frame hover: reuse the frame-cached terrain hit so we don't
            // re-raycast when the brush stroke also raycasts this frame.
            raycastTerrain: raycastTerrainCached ?? raycastTerrain,
            getBlockAt,
            getBlocksInSquare,
            makeBlockKey,
            envPaintBlock,
        });
    }

    // ─── UI Updates ───

    function updateEnvSelectionUI() {
        syncEnvSelectionUI(envRuntime, { envStore, loader });
    }

    // ─── Profile Selection ───

    function populateEnvProfiles() {
        populateAvailableEnvProfiles(envRuntime, { loader, envStore });
    }

    function selectEnvProfile(id) {
        chooseEnvProfile(envRuntime, id, envStore);
    }

    function cycleEnvProfile(direction) {
        cycleSelectedEnvProfile(envRuntime, direction, envStore);
    }

    function pickEnvProfile() {
        pickCurrentEnvProfile(envRuntime, {
            raycastTerrain,
            getBlockAt,
            loader,
            envStore,
            setStatus,
        });
    }

    function applyEnvProfile() {
        applySelectedEnvProfile(envRuntime, {
            loader,
            forceEnvironmentRefresh,
            setStatus,
            updateEnvSelectionUI,
        });
    }

    // Imperative button listeners removed — React EnvEditSection handles these via toolAPIs

    function setLabelsVisible(visible) {
        setEnvLabelsVisible(envRuntime, visible);
    }

    // ─── Tool Interface ───

    return {
        name: 'env',

        enter() {
            enterEnvMode();
        },

        exit() {
            exitEnvMode();
        },

        update() {
            updateEnvHover();
        },

        onLeftClick() {
            envClickBlock();
        },

        onMiddleClick() {
            pickEnvProfile();
        },

        onKeyDown(e) {
            const key = e.key.toLowerCase();
            if (key === 'n') clearEnvSelection();
            if (key === 'b') cycleEnvProfile(1);
            if (key === 'v') cycleEnvProfile(-1);
            if (key === 'enter') {
                e.preventDefault();
                applyEnvProfile();
            }
        },

        // ─── Extra methods for external callers ───

        /** Called by autoLoadRegions when new regions are loaded while env mode is active. */
        onRegionsChanged() {
            syncEnvRegions(envRuntime, {
                loader,
                scene,
                createBlockGrid,
                envStore,
                regionSize: REGION_SIZE,
            });
        },

        // Public API — called by React via toolAPIs registry
        selectProfile: selectEnvProfile,
        applyProfile: applyEnvProfile,
        clearSelection: clearEnvSelection,
        setLabelsVisible,
        toggleObjectsHidden: () => setObjectsHidden(!isObjectsHidden()),
        populateProfiles: populateEnvProfiles,
    };
}
