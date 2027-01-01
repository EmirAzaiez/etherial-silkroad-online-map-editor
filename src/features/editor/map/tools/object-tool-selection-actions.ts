// @ts-nocheck
import * as THREE from 'three';
import { verifyAccess } from '@/shared/auth/verify-access';
import { normalizeObjectYaw } from '@/shared/game/engine/objectloader';

export function createObjectToolSelectionActions({
    loader,
    undoManager,
    setStatus,
    REGION_SIZE,
    scene,
    modalStore,
    getSelectedObject,
    deselectObject,
    selectObject,
}) {
    function showDeleteConfirm() {
        const selectedObject = getSelectedObject();
        if (!selectedObject) return;
        modalStore.getState().openModal('delete-object', {
            objID: selectedObject.userData.objID,
        });
    }

    async function confirmDeleteSelectedObject() {
        const selectedObject = getSelectedObject();
        if (!selectedObject) return;
        const obj = selectedObject;
        const objID = obj.userData.objID;
        const uid = obj.userData.uid;
        const regionID = obj.userData.regionID;
        const pos = obj.position.clone();
        const rot = obj.rotation.clone();
        const parent = obj.parent;

        // The removed record, taken where the delete actually found it (a move
        // into a region still loading only lands there once the load is done).
        const motherBackup = await loader.objectLoader.deleteObjectFromO2(obj);
        if (obj.userData._extractedFrom) {
            delete obj.userData._extractedFrom;
        }
        if (parent) parent.remove(obj);
        modalStore.getState().closeModal();
        deselectObject();
        setStatus('Object deleted');

        undoManager.push(
            'Delete object',
            () => {
                if (parent) parent.add(obj);
                obj.position.copy(pos);
                obj.rotation.copy(rot);
                loader.objectLoader.restoreDeletedObject(obj, motherBackup);
            },
            async () => {
                await loader.objectLoader.deleteObjectFromO2(obj);
                if (obj.parent) obj.parent.remove(obj);
                deselectObject();
            },
        );
    }

    async function cloneSelectedObject() {
        const selectedObject = getSelectedObject();
        if (!selectedObject) return;
        const access = await verifyAccess();
        if (!access.ok) { setStatus(`Clone blocked: ${access.reason}`); return; }
        const objID = selectedObject.userData.objID;
        const pos = selectedObject.position.clone();
        pos.x += 40;
        pos.z += 40;

        const cx = loader.getCenterX();
        const cy = loader.getCenterY();
        const regionX = Math.round(-pos.x / REGION_SIZE) + cx;
        const regionY = Math.round(pos.z / REGION_SIZE) + cy;
        const worldOffsetX = -(regionX - cx) * REGION_SIZE;
        const worldOffsetZ = (regionY - cy) * REGION_SIZE;

        try {
            setStatus(`Cloning object ${objID}...`);
            const mesh = await loader.objectLoader.addObject(objID, pos, regionX, regionY, worldOffsetX, worldOffsetZ);
            mesh.rotation.copy(selectedObject.rotation);
            // addObject recorded yaw 0; write the copied rotation.
            loader.objectLoader.commitObjectTransform(mesh);
            selectObject(mesh);
            setStatus(`Cloned object ${objID} (UID: ${mesh.userData.uid})`);
        } catch (err) {
            console.error('Failed to clone object:', err);
            setStatus(`Error cloning: ${err.message}`);
        }
    }

    function onExtractInstance(instMesh, instanceId) {
        const instData = instMesh.userData._instanceMap[instanceId];
        if (!instData) return null;
        const meshes = loader.objectLoader.objectCache.get(instData.objID);
        if (!meshes || meshes.length !== 1) return null;

        const mesh = meshes[0];
        const material = loader.objectLoader._materialCache.get(mesh.ddjPath) || loader.objectLoader.fallbackMaterial;
        const target = new THREE.Mesh(mesh.geometry, material);

        const mat = new THREE.Matrix4();
        instMesh.getMatrixAt(instanceId, mat);
        mat.decompose(target.position, target.quaternion, target.scale);
        // Past ±90° the decompose returns the (π, π-θ, π) form of the yaw.
        normalizeObjectYaw(target);

        target.userData = { ...instData };

        const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
        instMesh.setMatrixAt(instanceId, zeroMat);
        instMesh.instanceMatrix.needsUpdate = true;

        target.userData._extractedFrom = { instMesh, instanceId, originalMatrix: mat };

        const regionGroup = instMesh.parent;
        if (regionGroup) regionGroup.add(target);
        scene.updateMatrixWorld(true);

        return target;
    }

    return {
        showDeleteConfirm,
        confirmDeleteSelectedObject,
        cloneSelectedObject,
        onExtractInstance,
    };
}
