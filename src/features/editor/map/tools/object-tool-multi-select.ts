// @ts-nocheck
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';

/**
 * Multi-select controller for the object tool.
 * When multi mode is on, clicks toggle objects in/out of a selection set and
 * bulk operations (move/rotate/snap/delete/change model) apply to every
 * selected object at once. A group gizmo attached to a pivot at the
 * selection centroid moves/rotates the whole set directly in the 3D view.
 */
export function createObjectToolMultiSelectController({
    scene,
    loader,
    undoManager,
    setStatus,
    objectStore,
    modalStore,
    getTerrainHeightAt,
    camera,
    renderer,
    sceneCtx,
    deselectSingle,
}) {
    let enabled = false;
    let selectedObjects = [];
    const highlights = new Map(); // obj -> THREE.BoxHelper
    const initialTransforms = new Map(); // obj -> { position, rotationY }

    const multiKeys = {};
    const MOVE_SPEED = 100;

    // ─── Group gizmo (pivot at selection centroid) ───

    const pivot = new THREE.Object3D();
    scene.add(pivot);

    const gizmo = new TransformControls(camera, renderer.domElement);
    gizmo.setSize(0.9);
    gizmo.visible = false;
    gizmo.enabled = false;
    scene.add(gizmo.getHelper());

    let gizmoMode = 'translate'; // 'off' | 'translate' | 'rotate' — move by default
    const lastPivotPos = new THREE.Vector3();
    let lastPivotYaw = 0;
    // Transforms at gizmo grab, for the undo step pushed on release.
    let dragStartTransforms = null;
    // Objects moved by held keys and not yet written to their .o2 record.
    const keyMovedObjects = new Set();

    function _snapshot(objs) {
        return objs.map((obj) => ({ obj, position: obj.position.clone(), rotationY: obj.rotation.y }));
    }

    function _applySnapshot(snapshot) {
        for (const { obj, position, rotationY } of snapshot) {
            obj.position.copy(position);
            obj.rotation.set(0, rotationY, 0);
            _markDirty(obj);
        }
        _refreshPivot();
    }

    gizmo.addEventListener('dragging-changed', (event) => {
        if (sceneCtx.orbitControls) {
            sceneCtx.orbitControls.enabled = !event.value && sceneCtx.getCameraMode() === 'orbit';
        }
        if (event.value) {
            dragStartTransforms = _snapshot(selectedObjects);
            return;
        }
        // Drag ended — write every object's final transform once
        for (const obj of selectedObjects) _markDirty(obj);
        _refreshPivot();
        const before = dragStartTransforms;
        dragStartTransforms = null;
        if (!before) return;
        const after = _snapshot(before.map((t) => t.obj));
        const changed = before.some(
            (t, i) => !t.position.equals(after[i].position) || t.rotationY !== after[i].rotationY,
        );
        if (!changed) return;
        undoManager.push(
            `Transform ${before.length} objects`,
            () => _applySnapshot(before),
            () => _applySnapshot(after),
        );
    });

    gizmo.addEventListener('objectChange', () => {
        if (!selectedObjects.length) return;
        if (gizmoMode === 'translate') {
            const delta = new THREE.Vector3().subVectors(pivot.position, lastPivotPos);
            if (delta.lengthSq() === 0) return;
            for (const obj of selectedObjects) {
                obj.position.add(delta);
                highlights.get(obj)?.update();
            }
            lastPivotPos.copy(pivot.position);
        } else if (gizmoMode === 'rotate') {
            // Yaw from the quaternion: past ±90° the Euler form flips to
            // (π, π-θ, π), and differencing rotation.y turned the rotation back.
            const pivotYaw = 2 * Math.atan2(pivot.quaternion.y, pivot.quaternion.w);
            let deltaYaw = pivotYaw - lastPivotYaw;
            deltaYaw = Math.atan2(Math.sin(deltaYaw), Math.cos(deltaYaw));
            if (!deltaYaw) return;
            const c = Math.cos(deltaYaw);
            const s = Math.sin(deltaYaw);
            const cx = pivot.position.x;
            const cz = pivot.position.z;
            for (const obj of selectedObjects) {
                const relX = obj.position.x - cx;
                const relZ = obj.position.z - cz;
                obj.position.x = cx + c * relX + s * relZ;
                obj.position.z = cz - s * relX + c * relZ;
                obj.rotation.y += deltaYaw;
                highlights.get(obj)?.update();
            }
            lastPivotYaw = pivotYaw;
        }
    });

    /** Re-center the pivot on the selection centroid and sync gizmo visibility. */
    function _refreshPivot() {
        if (gizmo.dragging) return; // never fight an active drag
        if (!selectedObjects.length || gizmoMode === 'off') {
            gizmo.detach();
            gizmo.visible = false;
            gizmo.enabled = false;
            return;
        }
        const center = new THREE.Vector3();
        for (const obj of selectedObjects) center.add(obj.position);
        center.divideScalar(selectedObjects.length);
        pivot.position.copy(center);
        pivot.rotation.set(0, 0, 0);
        lastPivotPos.copy(center);
        lastPivotYaw = 0;
        gizmo.attach(pivot);
        gizmo.setMode(gizmoMode);
        gizmo.visible = true;
        gizmo.enabled = true;
    }

    function setGizmoMode(mode) {
        gizmoMode = mode;
        objectStore.getState().syncFields({ multiGizmoMode: mode });
        if (mode === 'off') {
            gizmo.detach();
            gizmo.visible = false;
            gizmo.enabled = false;
            return;
        }
        gizmo.setMode(mode);
        if (mode === 'rotate') {
            gizmo.showX = false;
            gizmo.showZ = false;
            gizmo.showY = true;
        } else {
            gizmo.showX = true;
            gizmo.showY = true;
            gizmo.showZ = true;
        }
        _refreshPivot();
    }

    /** True while the pointer is on a gizmo handle or a drag is running — picks must be ignored. */
    function isGizmoBusy() {
        return gizmoMode !== 'off' && (gizmo.dragging || gizmo.axis != null);
    }

    function isMultiMode() {
        return enabled;
    }

    function getSelectedObjects() {
        return selectedObjects;
    }

    function syncStore() {
        objectStore.getState().syncFields({ multiCount: selectedObjects.length });
    }

    function setMultiMode(on) {
        if (enabled === !!on) return;
        enabled = !!on;
        if (enabled) {
            deselectSingle();
        } else {
            clearSelection();
            for (const key of Object.keys(multiKeys)) delete multiKeys[key];
        }
        objectStore.getState().syncFields({ multiMode: enabled });
        setStatus(enabled ? 'Multi-select: click objects to add/remove them' : 'Multi-select off');
    }

    // Writes the object's transform to its .o2 record (a bare dirty flag left
    // the record where it was, so an instance's move was lost on deselect).
    function _markDirty(obj) {
        loader.objectLoader.commitObjectTransform(obj);
        keyMovedObjects.delete(obj);
        highlights.get(obj)?.update();
    }

    /** Re-bake an extracted instance back into its InstancedMesh (mirrors deselectObject). */
    function _rebakeIfExtracted(obj) {
        if (!obj.userData._extractedFrom) return;
        const { instMesh, instanceId } = obj.userData._extractedFrom;
        if (instMesh.parent) {
            const mat = new THREE.Matrix4();
            mat.compose(obj.position, obj.quaternion, obj.scale);
            instMesh.setMatrixAt(instanceId, mat);
            instMesh.instanceMatrix.needsUpdate = true;
            instMesh.userData._instanceMap[instanceId] = {
                objID: obj.userData.objID,
                uid: obj.userData.uid,
                regionID: obj.userData.regionID,
                short0: obj.userData.short0,
                regionKey: obj.userData.regionKey,
                worldOffsetX: obj.userData.worldOffsetX,
                worldOffsetZ: obj.userData.worldOffsetZ,
            };
        }
        if (obj.parent) obj.parent.remove(obj);
    }

    function _removeHighlight(obj) {
        const box = highlights.get(obj);
        if (box) {
            scene.remove(box);
            box.dispose();
            highlights.delete(obj);
        }
    }

    function removeFromSelection(obj, { rebake = true } = {}) {
        const idx = selectedObjects.indexOf(obj);
        if (idx < 0) return;
        selectedObjects.splice(idx, 1);
        const initial = initialTransforms.get(obj);
        initialTransforms.delete(obj);
        _removeHighlight(obj);
        // Same last-chance write as deselectObject (a deleted object is
        // already out of its group).
        if (
            obj.parent &&
            initial &&
            (keyMovedObjects.has(obj) || !obj.position.equals(initial.position) || obj.rotation.y !== initial.rotationY)
        ) {
            loader.objectLoader.commitObjectTransform(obj);
        }
        keyMovedObjects.delete(obj);
        if (rebake) _rebakeIfExtracted(obj);
    }

    function addToSelection(obj) {
        if (selectedObjects.includes(obj)) return;
        selectedObjects.push(obj);
        initialTransforms.set(obj, { position: obj.position.clone(), rotationY: obj.rotation.y });
        obj.updateWorldMatrix(true, true);
        const box = new THREE.BoxHelper(obj, 0x47b8e8);
        scene.add(box);
        highlights.set(obj, box);
    }

    function toggleObject(obj) {
        if (selectedObjects.includes(obj)) {
            removeFromSelection(obj);
        } else {
            addToSelection(obj);
        }
        syncStore();
        _refreshPivot();
        setStatus(`Multi-select: ${selectedObjects.length} object(s) selected`);
    }

    function clearSelection() {
        for (const obj of [...selectedObjects]) {
            removeFromSelection(obj);
        }
        syncStore();
        _refreshPivot();
        if (modalStore.getState().activeModal === 'delete-multi') {
            modalStore.getState().closeModal();
        }
    }

    // ─── Bulk transforms ───

    function translateAllBy(dx, dy, dz) {
        if (!selectedObjects.length) return;
        const vx = Number(dx) || 0;
        const vy = Number(dy) || 0;
        const vz = Number(dz) || 0;
        if (!vx && !vy && !vz) return;
        for (const obj of selectedObjects) {
            obj.position.x += vx;
            obj.position.y += vy;
            obj.position.z += vz;
            _markDirty(obj);
        }
        _refreshPivot();
        setStatus(`Moved ${selectedObjects.length} object(s) by (${vx}, ${vy}, ${vz})`);
    }

    function rotateAllBy(degrees, aroundCenter = false) {
        if (!selectedObjects.length || isNaN(degrees)) return;
        const rad = THREE.MathUtils.degToRad(degrees);
        if (aroundCenter && selectedObjects.length > 1) {
            let cx = 0;
            let cz = 0;
            for (const obj of selectedObjects) {
                cx += obj.position.x;
                cz += obj.position.z;
            }
            cx /= selectedObjects.length;
            cz /= selectedObjects.length;
            const c = Math.cos(rad);
            const s = Math.sin(rad);
            for (const obj of selectedObjects) {
                const relX = obj.position.x - cx;
                const relZ = obj.position.z - cz;
                obj.position.x = cx + c * relX + s * relZ;
                obj.position.z = cz - s * relX + c * relZ;
                obj.rotation.y += rad;
                _markDirty(obj);
            }
        } else {
            for (const obj of selectedObjects) {
                obj.rotation.y += rad;
                _markDirty(obj);
            }
        }
        _refreshPivot();
        setStatus(`Rotated ${selectedObjects.length} object(s) by ${degrees}°`);
    }

    function snapAllToGround() {
        for (const obj of selectedObjects) {
            const groundY = getTerrainHeightAt(obj.position.x, obj.position.z);
            if (groundY > -Infinity) {
                obj.position.y = groundY;
                _markDirty(obj);
            }
        }
        _refreshPivot();
        setStatus(`Snapped ${selectedObjects.length} object(s) to ground`);
    }

    function resetAllTransforms() {
        for (const obj of selectedObjects) {
            const initial = initialTransforms.get(obj);
            if (!initial) continue;
            obj.position.copy(initial.position);
            obj.rotation.y = initial.rotationY;
            _markDirty(obj);
        }
        _refreshPivot();
        setStatus(`Reset ${selectedObjects.length} object(s)`);
    }

    // ─── Bulk delete ───

    function showDeleteAllConfirm() {
        if (!selectedObjects.length) return;
        modalStore.getState().openModal('delete-multi', { count: selectedObjects.length });
    }

    async function confirmDeleteAll() {
        const objs = [...selectedObjects];
        if (!objs.length) return;

        const backups = [];
        for (const obj of objs) {
            backups.push({
                obj,
                parent: obj.parent,
                mother: null,
                pos: obj.position.clone(),
                rot: obj.rotation.clone(),
            });
        }

        for (const b of backups) {
            // The removed record, as deleteObjectFromO2 found it (checked
            // against the object's identity, unlike a bare uid lookup).
            b.mother = await loader.objectLoader.deleteObjectFromO2(b.obj);
            if (b.obj.userData._extractedFrom) delete b.obj.userData._extractedFrom;
            if (b.parent) b.parent.remove(b.obj);
        }

        modalStore.getState().closeModal();
        clearSelection();
        setStatus(`Deleted ${objs.length} object(s)`);

        undoManager.push(
            `Delete ${objs.length} objects`,
            () => {
                for (const b of backups) {
                    if (b.parent) b.parent.add(b.obj);
                    b.obj.position.copy(b.pos);
                    b.obj.rotation.copy(b.rot);
                    loader.objectLoader.restoreDeletedObject(b.obj, b.mother);
                }
            },
            async () => {
                for (const b of backups) {
                    await loader.objectLoader.deleteObjectFromO2(b.obj);
                    if (b.obj.parent) b.obj.parent.remove(b.obj);
                }
            },
        );
    }

    // ─── Bulk change model (BSR) ───

    async function changeAllTo(newObjID, REGION_SIZE) {
        const objs = [...selectedObjects];
        if (!objs.length) return;

        setStatus(`Changing ${objs.length} object(s) to ${newObjID}...`);
        const cx = loader.getCenterX();
        const cy = loader.getCenterY();
        const newMeshes = [];
        let changed = 0;

        for (const obj of objs) {
            const pos = obj.position.clone();
            const rot = obj.rotation.clone();
            // The old object is deleted for good — never re-bake its extracted instance
            if (obj.userData._extractedFrom) delete obj.userData._extractedFrom;
            removeFromSelection(obj, { rebake: false });

            try {
                await loader.objectLoader.deleteObjectFromO2(obj);
                if (obj.parent) obj.parent.remove(obj);

                const regionX = Math.round(-pos.x / REGION_SIZE) + cx;
                const regionY = Math.round(pos.z / REGION_SIZE) + cy;
                const worldOffsetX = -(regionX - cx) * REGION_SIZE;
                const worldOffsetZ = (regionY - cy) * REGION_SIZE;

                const mesh = await loader.objectLoader.addObject(
                    newObjID,
                    pos,
                    regionX,
                    regionY,
                    worldOffsetX,
                    worldOffsetZ,
                );
                mesh.rotation.copy(rot);
                // addObject recorded yaw 0; write the kept rotation.
                loader.objectLoader.commitObjectTransform(mesh);
                newMeshes.push(mesh);
                changed++;
            } catch (err) {
                console.error('Failed to change object:', err);
            }
        }

        // Keep the new meshes selected so the user can continue bulk-editing
        for (const mesh of newMeshes) addToSelection(mesh);
        syncStore();
        _refreshPivot();
        setStatus(`Changed ${changed}/${objs.length} object(s) to ${newObjID}`);
    }

    // ─── Keyboard (same bindings as single-object mode, applied to all) ───

    function onKeyDown(e) {
        const tagName = e.target?.tagName;
        if (tagName === 'INPUT' || tagName === 'SELECT') return;

        multiKeys[e.key.toLowerCase()] = true;

        if (e.key.toLowerCase() === 'n' && selectedObjects.length) {
            snapAllToGround();
        }
        if (e.code === 'Delete' && selectedObjects.length) {
            e.preventDefault();
            showDeleteAllConfirm();
        }
    }

    function onKeyUp(e) {
        delete multiKeys[e.key.toLowerCase()];
    }

    function update(delta) {
        if (!enabled || !selectedObjects.length) return;

        const step = MOVE_SPEED * delta;
        let moved = false;

        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        fwd.normalize();
        const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

        const rotStep = THREE.MathUtils.degToRad(60) * delta;

        for (const obj of selectedObjects) {
            let objMoved = false;
            if (multiKeys.t) { obj.position.y += step; objMoved = true; }
            if (multiKeys.g) { obj.position.y -= step; objMoved = true; }
            if (multiKeys.h) { obj.position.addScaledVector(right, -step); objMoved = true; }
            if (multiKeys.k) { obj.position.addScaledVector(right, step); objMoved = true; }
            if (multiKeys.u) { obj.position.addScaledVector(fwd, step); objMoved = true; }
            if (multiKeys.j) { obj.position.addScaledVector(fwd, -step); objMoved = true; }
            if (multiKeys.y) { obj.rotation.y += rotStep; objMoved = true; }
            if (multiKeys.i) { obj.rotation.y -= rotStep; objMoved = true; }
            if (objMoved) {
                // Re-file across region borders live; the .o2 write waits
                // for the keys to be released.
                loader.objectLoader.checkAndMigrateRegionGroup(obj);
                highlights.get(obj)?.update();
                keyMovedObjects.add(obj);
                moved = true;
            }
        }
        if (moved) _refreshPivot();
        else if (keyMovedObjects.size) {
            for (const obj of [...keyMovedObjects]) _markDirty(obj);
        }
        return moved;
    }

    function reset() {
        for (const key of Object.keys(multiKeys)) delete multiKeys[key];
    }

    return {
        isMultiMode,
        setMultiMode,
        setGizmoMode,
        isGizmoBusy,
        getSelectedObjects,
        toggleObject,
        clearSelection,
        translateAllBy,
        rotateAllBy,
        snapAllToGround,
        resetAllTransforms,
        showDeleteAllConfirm,
        confirmDeleteAll,
        changeAllTo,
        onKeyDown,
        onKeyUp,
        update,
        reset,
    };
}
