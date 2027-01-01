// @ts-nocheck
import * as THREE from 'three';

/**
 * Create raycast helper functions bound to camera, scene context, and loader.
 */
export function createRaycastHelpers(camera, sceneCtx, loader) {
    // Dedicated raycaster for terrain — only tests terrain meshes, not entire scene.
    // far is large: SRO maps are huge and the fly camera moves fast, so the cursor
    // routinely points at terrain well beyond a few thousand units.
    const _terrainRay = new THREE.Raycaster();
    _terrainRay.far = 5000000;
    // We only ever use the closest hit — let three-mesh-bvh short-circuit on the
    // first intersection (the terrain geometry carries a boundsTree, see terrain.ts).
    _terrainRay.firstHitOnly = true;

    // Shared raycaster for getTerrainHeightAt (vertical ray)
    const _objGroundRay = new THREE.Raycaster();
    _objGroundRay.far = 50000;
    _objGroundRay.firstHitOnly = true;

    // Reused temps — avoid per-call allocation in the hover/paint path.
    const _ndc = new THREE.Vector2();
    const _camDir = new THREE.Vector3();
    const _vDown = new THREE.Vector3(0, -1, 0);
    const _vOrigin = new THREE.Vector3();

    // Per-frame raycast cache — avoids double-raycast (preview + painting)
    let _cachedTerrainHit = null;
    let _cachedTerrainHitFrame = -1;
    let _frameCounter = 0;

    // Terrain-mesh list cache — rebuilt at most once per frame (the list only
    // changes on region load/unload, never mid-frame).
    let _terrainMeshes = [];
    let _terrainMeshesFrame = -1;

    /** Collect terrain meshes from loaded regions (cached per frame) */
    function getTerrainMeshes() {
        if (_terrainMeshesFrame === _frameCounter) return _terrainMeshes;
        _terrainMeshes = [];
        for (const [, data] of loader.loadedRegions) {
            if (data.terrain) _terrainMeshes.push(data.terrain);
        }
        _terrainMeshesFrame = _frameCounter;
        return _terrainMeshes;
    }

    function raycastTerrain() {
        // Use mouse-position raycast against terrain meshes only
        const fc = sceneCtx.flyControls;
        _ndc.set(fc._mouseX, fc._mouseY);
        _terrainRay.setFromCamera(_ndc, camera);
        const terrainMeshes = getTerrainMeshes();
        const hits = _terrainRay.intersectObjects(terrainMeshes, false);
        if (hits.length > 0) return hits[0];

        // Fallback: raycast from screen center — ONLY when the pointer is locked
        // (right-click look mode, where the mouse position is meaningless and the
        // user aims with the center crosshair). When NOT locked, returning the
        // center hit would teleport the brush to the middle of the screen the
        // moment the cursor points past terrain — so return null instead and let
        // the brush no-op this frame.
        if (!fc.pointerLocked) return null;
        camera.getWorldDirection(_camDir);
        _terrainRay.set(camera.position, _camDir);
        const hits2 = _terrainRay.intersectObjects(terrainMeshes, false);
        return hits2.length > 0 ? hits2[0] : null;
    }

    function raycastTerrainCached() {
        if (_cachedTerrainHitFrame === _frameCounter) return _cachedTerrainHit;
        _cachedTerrainHit = raycastTerrain();
        _cachedTerrainHitFrame = _frameCounter;
        return _cachedTerrainHit;
    }

    function getTerrainHeightAt(x, z) {
        _vOrigin.set(x, 50000, z);
        _objGroundRay.set(_vOrigin, _vDown);
        const hits = _objGroundRay.intersectObjects(getTerrainMeshes(), false);
        return hits.length > 0 ? hits[0].point.y : -Infinity;
    }

    /** Advance frame counter — call once per frame from the render loop */
    function advanceFrame() {
        _frameCounter++;
    }

    return { getTerrainMeshes, raycastTerrain, raycastTerrainCached, getTerrainHeightAt, advanceFrame };
}
