// @ts-nocheck
import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

/**
 * Patch Three.js once so `raycaster.intersectObject` uses a BVH when the target
 * geometry has a `boundsTree`. O(log n) triangle tests instead of linear —
 * typically 10-50× faster on dense terrain/object meshes. Geometry without a
 * boundsTree falls back to the default linear raycast, so this patch is always
 * safe to apply globally.
 *
 * This lives in its own module (rather than as an import side-effect of the
 * lightmap baker) so the patch is applied deterministically at engine init,
 * independent of import order.
 */
if (!THREE.BufferGeometry.prototype.computeBoundsTree) {
    THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
    THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
    THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

/** Refit an existing boundsTree after vertex positions changed (topology unchanged). */
export function refitBoundsTree(geometry) {
    if (geometry?.boundsTree) geometry.boundsTree.refit();
}

export { computeBoundsTree, disposeBoundsTree, acceleratedRaycast };
