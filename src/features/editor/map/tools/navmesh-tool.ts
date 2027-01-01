// @ts-nocheck
/**
 * NavMeshTool — handles navmesh visualization (cell/edge overlays),
 * walkability tile editor with brush painting, paint mode toggles,
 * and keyboard shortcuts.
 *
 * Factory function receives shared deps from initEditor() and returns a tool
 * conforming to the EditorTool interface, plus extra methods for external callers.
 */
import { useNavmeshStore } from '@/features/editor/map/state/navmesh-store';
import {
    clearNvmTileOverlays,
    updateNavmeshOverlays,
    updateNvmOverlayColors,
    updateNvmTileOverlays as syncNvmTileOverlays,
} from '@/features/editor/map/tools/navmesh-tool-overlays';
import { applyNvmBrush as applyNvmBrushAtPosition } from '@/features/editor/map/tools/navmesh-tool-brush';

export function createNavmeshTool(deps) {
    const {
        scene,
        sceneCtx,
        loader,
        setStatus,
        // Shared brush utilities (stay in main.js)
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo,
        endBrushUndo,
        setObjectsHidden,
        isObjectsHidden,
        // Constants
        REGION_SIZE,
        CELL_SIZE,
    } = deps;

    const NVM_TILE_SIZE = 20; // 1920 / 96
    const navmeshRuntime = {
        navmeshEnabled: false,
        navmeshOverlays: new Map(),
        nvmTileOverlays: new Map(),
        nvmPaintMode: 'walkable',
        /** The current stroke already said that the slope keeps some tiles blocked. */
        steepHintShown: false,
    };

    // ═══════════════════════════════════════════
    // ─── NAVMESH VISUALIZATION (toggle) ───────
    // ═══════════════════════════════════════════

    function updateNavmesh() {
        updateNavmeshOverlays(navmeshRuntime, { scene, loader });
    }

    // ═══════════════════════════════════════════
    // ─── NAVMESH EDITOR MODE ──────────────────
    // ═══════════════════════════════════════════

    // Paint mode toggle
    const navmeshStore = useNavmeshStore;

    function setNvmPaintMode(mode) {
        navmeshRuntime.nvmPaintMode = mode;
        navmeshStore.getState().setPaintMode(mode);
    }

    function enterNavmeshMode() {
        updateNvmTileOverlays();
    }

    function exitNavmeshMode() {
        clearNvmTileOverlays(navmeshRuntime, scene);
        if (isObjectsHidden()) setObjectsHidden(false);
    }

    /** Create or refresh tile overlays for all loaded regions with NVM data. */
    function updateNvmTileOverlays() {
        syncNvmTileOverlays(navmeshRuntime, { scene, loader, nvmTileSize: NVM_TILE_SIZE });
    }

    /** Apply the navmesh brush at a world position. */
    function applyNvmBrush(worldX, worldZ) {
        const steepTiles = applyNvmBrushAtPosition(
            navmeshRuntime,
            {
                loader,
                regionSize: REGION_SIZE,
                nvmTileSize: NVM_TILE_SIZE,
                navmeshStore,
            },
            worldX,
            worldZ,
        );
        if (steepTiles > 0 && !navmeshRuntime.steepHintShown) {
            navmeshRuntime.steepHintShown = true;
            setStatus('NavMesh: tiles too steep stay blocked (red). Paint Forced Walkable (U) to override the slope.');
        }
    }

    // ─── Tool Interface ───

    return {
        name: 'navmesh',

        enter() {
            enterNavmeshMode();
        },

        exit() {
            exitNavmeshMode();
        },

        update() {
            // Brush preview
            const r = navmeshStore.getState().brushRadius;
            updateBrushPreview(r * CELL_SIZE);

            // Continuous painting while holding click
            if (sceneCtx.flyControls.isLeftMouseDown) {
                // Raycast first, then snapshot only the regions under the
                // brush — a miss no longer costs a full-map snapshot.
                const hit = raycastTerrainCached();
                if (hit) {
                    beginBrushUndo('NavMesh paint', 'navmesh', {
                        worldX: hit.point.x,
                        worldZ: hit.point.z,
                        radius: r * CELL_SIZE,
                    });
                    applyNvmBrush(hit.point.x, hit.point.z);
                }
            } else {
                endBrushUndo();
                navmeshRuntime.steepHintShown = false;
            }
        },

        onKeyDown(e) {
            const key = e.key.toLowerCase();
            if (key === 't') {
                setNvmPaintMode('walkable');
                setStatus('NavMesh: Walkable');
            }
            if (key === 'y') {
                setNvmPaintMode('blocked');
                setStatus('NavMesh: Blocked');
            }
            if (key === 'u') {
                setNvmPaintMode('forced');
                setStatus('NavMesh: Forced Walkable');
            }
            if (key === 'b') {
                const cur = navmeshStore.getState().brushRadius;
                navmeshStore.getState().setBrushRadius(Math.min(12, cur + 1));
            }
            if (key === 'v') {
                const cur = navmeshStore.getState().brushRadius;
                navmeshStore.getState().setBrushRadius(Math.max(1, cur - 1));
            }
        },

        // ─── Extra methods for external callers ───

        /** Toggle navmesh visualization on/off. */
        setNavmeshEnabled(enabled) {
            navmeshRuntime.navmeshEnabled = enabled;
            updateNavmesh();
        },

        /** Returns whether navmesh visualization is enabled. */
        isNavmeshEnabled() {
            return navmeshRuntime.navmeshEnabled;
        },

        /** Refresh navmesh visualization overlays (call after region load/unload). */
        updateNavmesh,

        /** Refresh tile editor overlays (call after region load/unload). */
        updateNvmTileOverlays,

        /** Rebuild overlay colors from walkability array (used by undo restoreFn). */
        updateNvmOverlayColors,

        /** Get the tile overlay for a region key (used by undo restoreFn). */
        getNvmTileOverlay(regionKey) {
            return navmeshRuntime.nvmTileOverlays.get(regionKey);
        },

        // Public API — called by React via toolAPIs registry
        setPaintMode: setNvmPaintMode,
        toggleObjectsHidden: () => setObjectsHidden(!isObjectsHidden()),
    };
}
