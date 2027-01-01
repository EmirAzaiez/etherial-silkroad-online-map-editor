// @ts-nocheck
import * as THREE from 'three';
import { verifyAccess } from '@/shared/auth/verify-access';

export function createObjectToolModalActions({
    state,
    loader,
    camera,
    raycastTerrain,
    getTerrainHeightAt,
    REGION_SIZE,
    setStatus,
    selectObject,
    deselectObject,
    getSelectedObject,
    getMultiSelectedObjects,
    changeAllObjectsTo,
    objectMRUPush,
    closeAddObjectModal,
    openAddObjectModal,
}) {
    async function handleImportObject() {
        if (state.selectedAddObjID === null) return;
        const access = await verifyAccess();
        if (!access.ok) { setStatus(`Add object blocked: ${access.reason}`); closeAddObjectModal(); return; }

        const objID = state.selectedAddObjID;
        closeAddObjectModal();

        const hit = raycastTerrain();
        let placementPos;
        if (hit) {
            placementPos = hit.point.clone();
        } else {
            const dir = new THREE.Vector3();
            camera.getWorldDirection(dir);
            placementPos = camera.position.clone().addScaledVector(dir, 500);
            const groundY = getTerrainHeightAt(placementPos.x, placementPos.z);
            placementPos.y = groundY > -Infinity ? groundY : 0;
        }

        const cx = loader.getCenterX();
        const cy = loader.getCenterY();
        const regionX = Math.round(-placementPos.x / REGION_SIZE) + cx;
        const regionY = Math.round(placementPos.z / REGION_SIZE) + cy;
        const worldOffsetX = -(regionX - cx) * REGION_SIZE;
        const worldOffsetZ = (regionY - cy) * REGION_SIZE;

        try {
            setStatus(`Placing object ${objID}...`);
            const mesh = await loader.objectLoader.addObject(
                objID,
                placementPos,
                regionX,
                regionY,
                worldOffsetX,
                worldOffsetZ,
            );
            selectObject(mesh);
            objectMRUPush(objID);
            setStatus(`Added object ${objID} (UID: ${mesh.userData.uid})`);
        } catch (err) {
            console.error('Failed to add object:', err);
            setStatus(`Error adding object: ${err.message}`);
        }
    }

    function changeSelectedObject() {
        if (!getSelectedObject()) return;
        state.changeMode = true;
        openAddObjectModal();
    }

    function changeMultiObjects() {
        if (!getMultiSelectedObjects?.()?.length) return;
        state.changeAllMode = true;
        openAddObjectModal();
    }

    async function handleChangeObject(newObjID) {
        const oldObj = getSelectedObject();
        if (!oldObj) return;

        const pos = oldObj.position.clone();
        const rot = oldObj.rotation.clone();

        await loader.objectLoader.deleteObjectFromO2(oldObj);
        // Same as a plain delete: an extracted instance must not be baked back
        // into its InstancedMesh on deselect, or the old model stays drawn.
        if (oldObj.userData._extractedFrom) delete oldObj.userData._extractedFrom;
        const parent = oldObj.parent;
        if (parent) parent.remove(oldObj);
        deselectObject();

        const cx = loader.getCenterX();
        const cy = loader.getCenterY();
        const regionX = Math.round(-pos.x / REGION_SIZE) + cx;
        const regionY = Math.round(pos.z / REGION_SIZE) + cy;
        const worldOffsetX = -(regionX - cx) * REGION_SIZE;
        const worldOffsetZ = (regionY - cy) * REGION_SIZE;

        try {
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
            selectObject(mesh);
            objectMRUPush(newObjID);
            setStatus(`Changed to object ${newObjID} (UID: ${mesh.userData.uid})`);
        } catch (err) {
            console.error('Failed to change object:', err);
            setStatus(`Error: ${err.message}`);
        }
    }

    function confirmAddObjectImport() {
        if (state.changeAllMode && getMultiSelectedObjects?.()?.length) {
            if (state.selectedAddObjID !== null) {
                const newID = state.selectedAddObjID;
                closeAddObjectModal();
                state.changeAllMode = false;
                changeAllObjectsTo(newID);
                objectMRUPush(newID);
            }
            return;
        }
        if (state.changeMode && getSelectedObject()) {
            if (state.selectedAddObjID !== null) {
                const newID = state.selectedAddObjID;
                closeAddObjectModal();
                state.changeMode = false;
                handleChangeObject(newID);
            }
            return;
        }
        handleImportObject();
    }

    return {
        confirmAddObjectImport,
        changeSelectedObject,
        changeMultiObjects,
    };
}
