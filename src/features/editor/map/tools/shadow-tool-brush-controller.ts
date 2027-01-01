// @ts-nocheck
import {
    applyShadowPaintBrush,
    applyShadowEraseBrush,
    applyShadowSmoothBrush,
    applyShadowFillRegion,
    upscale96To512RGBA,
} from '@/features/editor/map/tools/shadow-tool-brush-utils';

export function createShadowToolBrushController(deps) {
    const {
        loader,
        shadowStore,
        sceneCtx,
        setStatus,
        updateBrushPreview,
        raycastTerrainCached,
        beginBrushUndo,
        endBrushUndo,
        REGION_SIZE,
        CELL_SIZE,
    } = deps;

    let brushAction = 'paint';
    let lastFillTick = false;

    function onBrushModeChange(mode) {
        brushAction = mode;
    }

    function getRadius() {
        return shadowStore.getState().radius;
    }

    function refreshLivePreview(data) {
        if (!data?.lightmap?.lightmap96) return;
        const fresh = upscale96To512RGBA(data.lightmap.lightmap96);
        data.lightmap.hiResRGBA = fresh;
        loader._uploadLightmapToMaterial(data.terrain, data.lightmap);
    }

    function refreshAllDirty() {
        for (const [, data] of loader.loadedRegions) {
            if (data?.lightmap?._dirty) refreshLivePreview(data);
        }
    }

    function enter() {
        brushAction = shadowStore.getState().brushAction;
    }

    function exit() {
        updateBrushPreview(0);
        endBrushUndo();
    }

    function update(_delta) {
        const radius = getRadius();
        updateBrushPreview(radius * CELL_SIZE);

        const isDown = sceneCtx.flyControls.isLeftMouseDown;
        if (!isDown) {
            endBrushUndo();
            lastFillTick = false;
            return;
        }

        const hit = raycastTerrainCached();
        if (!hit) return;

        // After the raycast, and scoped to the brush footprint: snapshotting
        // every loaded region on every mouse-down is what filled the heap.
        beginBrushUndo(`Shadow: ${brushAction}`, 'shadow', {
            worldX: hit.point.x,
            worldZ: hit.point.z,
            radius: radius * CELL_SIZE,
        });

        const state = shadowStore.getState();
        const strength01 = Math.max(0, Math.min(1, state.strength / 100));

        if (brushAction === 'paint') {
            applyShadowPaintBrush({ loader, REGION_SIZE, CELL_SIZE }, hit.point.x, hit.point.z, radius, strength01);
        } else if (brushAction === 'erase') {
            applyShadowEraseBrush({ loader, REGION_SIZE, CELL_SIZE }, hit.point.x, hit.point.z, radius, strength01);
        } else if (brushAction === 'smooth') {
            applyShadowSmoothBrush({ loader, REGION_SIZE, CELL_SIZE }, hit.point.x, hit.point.z, radius, strength01);
        } else if (brushAction === 'fill') {
            // One-shot per click: only fill on the rising edge of the press.
            if (!lastFillTick) {
                const value = state.fillValue === 'shadow' ? 0x00 : 0xff;
                const data = applyShadowFillRegion({ loader, REGION_SIZE }, hit.point.x, hit.point.z, value);
                if (data) refreshLivePreview(data);
                lastFillTick = true;
            }
        }

        if (brushAction !== 'fill') refreshAllDirty();
    }

    function onKeyDown(e) {
        const key = e.key.toLowerCase();
        const state = shadowStore.getState();
        if (key === 'b' || key === 'v') {
            const delta = key === 'b' ? 1 : -1;
            state.setRadius(Math.max(1, Math.min(20, state.radius + delta)));
        }
        if (key === 'f' || key === 'c') {
            const delta = key === 'f' ? 5 : -5;
            state.setStrength(Math.max(1, Math.min(100, state.strength + delta)));
        }
    }

    return {
        onBrushModeChange,
        enter,
        exit,
        update,
        onKeyDown,
    };
}
