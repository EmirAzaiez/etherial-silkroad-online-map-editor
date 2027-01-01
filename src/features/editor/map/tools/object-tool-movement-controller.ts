// @ts-nocheck
import * as THREE from 'three';

export function createObjectToolMovementController(deps) {
    const {
        camera,
        loader,
        getTerrainHeightAt,
        objectStore,
        getSelectedObject,
        syncEditorFields,
        updateHighlight,
        showDeleteConfirm,
    } = deps;

    const objKeys = {};
    let objMoveSpeed = 100;
    // Object moved by held keys and not yet written to its .o2 record.
    let keyMovedObject = null;
    function isStickToGround() {
        return false;
    }

    function onKeyDown(e) {
        const tagName = e.target?.tagName;
        if (tagName === 'INPUT' || tagName === 'SELECT') return;

        objKeys[e.key.toLowerCase()] = true;

        const selectedObject = getSelectedObject();
        if (e.key.toLowerCase() === 'n' && selectedObject) {
            snapToGround();
        }
        if (e.code === 'Delete' && selectedObject) {
            e.preventDefault();
            showDeleteConfirm();
        }
    }

    function onKeyUp(e) {
        delete objKeys[e.key.toLowerCase()];
    }

    function update(delta) {
        updateHighlight();

        const selectedObject = getSelectedObject();
        if (keyMovedObject && keyMovedObject !== selectedObject) {
            loader.objectLoader.commitObjectTransform(keyMovedObject);
            keyMovedObject = null;
        }
        if (!selectedObject) return;

        const step = objMoveSpeed * delta;
        let moved = false;

        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        fwd.normalize();
        const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

        if (objKeys.t) {
            selectedObject.position.y += step;
            moved = true;
        }
        if (objKeys.g) {
            selectedObject.position.y -= step;
            moved = true;
        }
        if (objKeys.h) {
            selectedObject.position.addScaledVector(right, -step);
            moved = true;
        }
        if (objKeys.k) {
            selectedObject.position.addScaledVector(right, step);
            moved = true;
        }
        if (objKeys.u) {
            selectedObject.position.addScaledVector(fwd, step);
            moved = true;
        }
        if (objKeys.j) {
            selectedObject.position.addScaledVector(fwd, -step);
            moved = true;
        }

        const rotStep = THREE.MathUtils.degToRad(60) * delta;
        if (objKeys.y) {
            selectedObject.rotation.y += rotStep;
            moved = true;
        }
        if (objKeys.i) {
            selectedObject.rotation.y -= rotStep;
            moved = true;
        }

        if (moved) {
            loader.objectLoader.checkAndMigrateRegionGroup(selectedObject);
            syncEditorFields();
            keyMovedObject = selectedObject;
        } else if (keyMovedObject) {
            // Keys released: write the final transform once instead of every
            // frame (a bare dirty flag never wrote it at all).
            loader.objectLoader.commitObjectTransform(keyMovedObject);
            keyMovedObject = null;
        }
    }

    function snapToGround() {
        const selectedObject = getSelectedObject();
        if (!selectedObject) return;
        const groundY = getTerrainHeightAt(selectedObject.position.x, selectedObject.position.z);
        if (groundY > -Infinity) {
            selectedObject.position.y = groundY;
            loader.objectLoader.commitObjectTransform(selectedObject);
            syncEditorFields();
            updateHighlight();
        }
    }

    function reset() {
        for (const key of Object.keys(objKeys)) delete objKeys[key];
    }

    return {
        isStickToGround,
        onKeyDown,
        onKeyUp,
        update,
        snapToGround,
        reset,
    };
}
