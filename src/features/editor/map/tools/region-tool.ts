// @ts-nocheck
import * as THREE from 'three';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useRegionToolStore } from '@/features/editor/map/state/region-tool-store';
import { createRegionToolActions } from '@/features/editor/map/tools/region-tool-actions';
import { REGION_SIZE } from '@/shared/game/engine/constants';

const WALL_HEIGHT = 2000;
const WALL_COLOR = 0xe8c547; // matches the editor's accent

// Region-scope authoring tool. UI is panel-driven (no mouse interaction); the
// "current region" is whichever cell the camera is over. While the tool is
// active it can render a wireframe box highlighting that region's bounds.
export function createRegionTool({
    scene,
    loader,
    camera,
    undoManager,
    setStatus,
    recomputeNormalsPartial,
    beginBrushUndo,
    endBrushUndo,
    rebuildRegionTexture,
}) {
    function getCurrentRegion() {
        const info = useMapRuntimeStore.getState().debugInfo;
        if (info?.regionX != null && info?.regionY != null) {
            return { x: info.regionX, y: info.regionY };
        }
        if (!loader.mapInfo || !camera) return null;
        const cx = loader.getCenterX();
        const cy = loader.getCenterY();
        const rx = Math.round(-camera.position.x / REGION_SIZE + cx);
        const ry = Math.round(camera.position.z / REGION_SIZE + cy);
        return { x: rx, y: ry };
    }

    // ── Wireframe bounds visual ──
    let bounds = null; // THREE.LineSegments
    let currentRx = null;
    let currentRy = null;
    let attached = false;

    function ensureBounds() {
        if (bounds) return bounds;
        const half = REGION_SIZE / 2;
        const box = new THREE.BoxGeometry(REGION_SIZE, WALL_HEIGHT, REGION_SIZE);
        // Center the box: origin at (0, WALL_HEIGHT/2, 0) so the floor sits at y=0.
        box.translate(0, WALL_HEIGHT / 2, 0);
        const edges = new THREE.EdgesGeometry(box);
        box.dispose();
        const mat = new THREE.LineBasicMaterial({
            color: WALL_COLOR,
            transparent: true,
            opacity: 0.65,
            depthTest: true,
        });
        bounds = new THREE.LineSegments(edges, mat);
        bounds.name = 'region-tool-bounds';
        bounds.frustumCulled = false;
        return bounds;
    }

    function attach() {
        if (attached || !scene) return;
        scene.add(ensureBounds());
        attached = true;
    }

    function detach() {
        if (!attached || !bounds) return;
        scene.remove(bounds);
        attached = false;
    }

    function updateBoundsTransform() {
        const reg = getCurrentRegion();
        if (!reg) return;
        if (reg.x === currentRx && reg.y === currentRy) return;
        currentRx = reg.x;
        currentRy = reg.y;
        const { worldX, worldZ } = loader.regionWorldOffset(reg.x, reg.y);
        ensureBounds().position.set(worldX, 0, worldZ);
    }

    function applyVisibility() {
        const visible = useRegionToolStore.getState().boundsVisible;
        if (visible) {
            attach();
            updateBoundsTransform();
        } else {
            detach();
        }
    }

    const actions = createRegionToolActions({
        scene,
        loader,
        undoManager,
        setStatus,
        recomputeNormalsPartial,
        beginBrushUndo,
        endBrushUndo,
        rebuildRegionTexture,
    });

    return {
        name: 'region',
        enter: () => {
            const reg = getCurrentRegion();
            if (reg) setStatus(`Region tools — focused on (${reg.x}, ${reg.y})`);
            applyVisibility();
        },
        exit: () => {
            // Hide bounds on mode switch — the region tools are no longer the focus.
            detach();
            // Drop any in-progress raise/lower preview: leaving the tool reverts
            // visual offsets, matching the "save to commit" contract.
            actions.cancelHeightPreview();
        },
        update: () => {
            if (!attached) return;
            updateBoundsTransform();
        },
        getCurrentRegion,
        setBoundsVisible(visible) {
            useRegionToolStore.getState().setBoundsVisible(Boolean(visible));
            applyVisibility();
        },
        isBoundsVisible() {
            return useRegionToolStore.getState().boundsVisible;
        },
        ...actions,
    };
}
