// @ts-nocheck
import * as THREE from 'three';

/**
 * Create a brush preview circle that follows the terrain cursor.
 * Shared by terrain tool and navmesh tool.
 */
export function createBrushPreview(scene, raycastTerrainCached) {
    const _brushPreviewMat = new THREE.LineBasicMaterial({
        color: 0xe8c547,
        depthTest: false,
        transparent: true,
        opacity: 0.8,
    });
    const _brushPreview = new THREE.Line(new THREE.BufferGeometry(), _brushPreviewMat);
    _brushPreview.renderOrder = 999;
    _brushPreview.visible = false;
    _brushPreview.frustumCulled = false;
    scene.add(_brushPreview);

    // Cache: only rebuild circle geometry when radius changes
    let _brushPreviewCachedRadius = -1;

    function buildBrushShape(radiusWorld) {
        const pts = [];
        const seg = 32;
        for (let i = 0; i <= seg; i++) {
            const a = (i / seg) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(a) * radiusWorld, 0, Math.sin(a) * radiusWorld));
        }
        return pts;
    }

    function updateBrushPreview(radiusWorld) {
        if (!radiusWorld || radiusWorld <= 0) {
            _brushPreview.visible = false;
            return;
        }
        const hit = raycastTerrainCached();
        if (!hit) {
            _brushPreview.visible = false;
            return;
        }

        // Only rebuild geometry when radius changes
        if (radiusWorld !== _brushPreviewCachedRadius) {
            _brushPreviewCachedRadius = radiusWorld;
            const pts = buildBrushShape(radiusWorld);
            _brushPreview.geometry.dispose();
            _brushPreview.geometry = new THREE.BufferGeometry().setFromPoints(pts);
        }

        _brushPreview.position.set(hit.point.x, hit.point.y + 3, hit.point.z);
        _brushPreview.visible = true;
    }

    return {
        updateBrushPreview,
        get visible() {
            return _brushPreview.visible;
        },
        set visible(v) {
            _brushPreview.visible = v;
        },
    };
}
