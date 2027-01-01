// @ts-nocheck
import * as THREE from 'three';

export function createObjectToolSelectionState({
    scene,
    loader,
    gizmo,
    getGizmoMode,
    objectStore,
    modalStore,
    setStatus,
}) {
    let selectedObject = null;
    let selectedHighlight = null;
    let initialPosition = null;
    let initialRotationY = null;

    function getSelectedObject() {
        return selectedObject;
    }

    function updateHighlight() {
        if (selectedHighlight && selectedObject) selectedHighlight.update();
    }

    function syncEditorFields() {
        if (!selectedObject) return;
        const px = parseFloat(selectedObject.position.x.toFixed(1));
        const py = parseFloat(selectedObject.position.y.toFixed(1));
        const pz = parseFloat(selectedObject.position.z.toFixed(1));
        const yawDeg = parseFloat(
            (((THREE.MathUtils.radToDeg(selectedObject.rotation.y) % 360) + 360) % 360).toFixed(1),
        );
        objectStore.getState().syncFields({ posX: px, posY: py, posZ: pz, rotYaw: yawDeg });
    }

    function applyEditorInput() {
        if (!selectedObject) return;
        loader.objectLoader.commitObjectTransform(selectedObject);
        updateHighlight();
    }

    function deselectObject() {
        if (selectedHighlight) {
            scene.remove(selectedHighlight);
            selectedHighlight.dispose();
            selectedHighlight = null;
        }
        gizmo.detach();

        // Last chance to write an edit to the .o2: an extracted instance's mesh
        // is dropped below, and the save only re-syncs meshes still in a group.
        // (A deleted object is already out of its group.)
        if (
            selectedObject?.parent &&
            initialPosition &&
            (!selectedObject.position.equals(initialPosition) || selectedObject.rotation.y !== initialRotationY)
        ) {
            loader.objectLoader.commitObjectTransform(selectedObject);
        }

        if (selectedObject?.userData._extractedFrom) {
            const { instMesh, instanceId } = selectedObject.userData._extractedFrom;
            if (instMesh.parent) {
                const mat = new THREE.Matrix4();
                mat.compose(selectedObject.position, selectedObject.quaternion, selectedObject.scale);
                instMesh.setMatrixAt(instanceId, mat);
                instMesh.instanceMatrix.needsUpdate = true;
                instMesh.userData._instanceMap[instanceId] = {
                    objID: selectedObject.userData.objID,
                    uid: selectedObject.userData.uid,
                    regionID: selectedObject.userData.regionID,
                    short0: selectedObject.userData.short0,
                    regionKey: selectedObject.userData.regionKey,
                    worldOffsetX: selectedObject.userData.worldOffsetX,
                    worldOffsetZ: selectedObject.userData.worldOffsetZ,
                };
            }
            if (selectedObject.parent) selectedObject.parent.remove(selectedObject);
        }

        selectedObject = null;
        objectStore.getState().setSelected(false);
        if (modalStore.getState().activeModal === 'delete-object') {
            modalStore.getState().closeModal();
        }
    }

    function selectObject(obj) {
        deselectObject();
        selectedObject = obj;
        initialPosition = obj.position.clone();
        initialRotationY = obj.rotation.y;

        obj.updateWorldMatrix(true, true);
        const box = new THREE.BoxHelper(obj, 0xe8c547);
        scene.add(box);
        selectedHighlight = box;

        if (getGizmoMode() !== 'off') gizmo.attach(obj);

        const regionKey = obj.userData.regionKey;
        const objInfo = loader.objectLoader.objectInfoMap.get(obj.userData.objID);
        const o2Data = loader.objectLoader.regionO2Data.get(regionKey);
        const o2Entry = o2Data?.entries.find(
            (entry) =>
                entry.uid === obj.userData.uid &&
                entry.objID === obj.userData.objID &&
                (obj.userData.regionID == null || entry.regionID === obj.userData.regionID),
        );
        const isBigVal = o2Entry?.isBig ?? '?';
        const isStructVal = o2Entry?.isStruct ?? '?';
        const bsrPath = objInfo?.path ?? '?';
        const isCPD = objInfo?.isCPD ? ' (CPD)' : '';
        const particleFx = loader.objectLoader._particleCache.get(obj.userData.objID);
        const particleInfo = particleFx ? ` | ${particleFx.length} effect(s)` : '';
        const lodVal = o2Entry?.lodGroup ?? '?';

        const range = 500;
        const px = parseFloat(obj.position.x.toFixed(1));
        const py = parseFloat(obj.position.y.toFixed(1));
        const pz = parseFloat(obj.position.z.toFixed(1));
        const yawVal = parseFloat((THREE.MathUtils.radToDeg(obj.rotation.y) % 360).toFixed(1));

        objectStore.getState().syncFields({
            selected: true,
            objID: obj.userData.objID,
            uid: obj.userData.uid,
            regionID: o2Entry?.regionID ?? obj.userData.regionID ?? 0,
            short0: obj.userData.short0 ?? 0,
            regionKey: regionKey ?? '',
            extraInfo: `${bsrPath}${isCPD} | Big: ${isBigVal} | Struct: ${isStructVal} | LOD: ${lodVal}${particleInfo}`,
            objPath: bsrPath,
            isStatic: (o2Entry?.isStatic ?? 0) !== 0,
            isBig: (o2Entry?.isBig ?? 0) !== 0,
            isStruct: (o2Entry?.isStruct ?? 0) !== 0,
            lodGroup: o2Entry?.lodGroup ?? 2,
            posX: px,
            posY: py,
            posZ: pz,
            sliderXMin: Math.round(px - range),
            sliderXMax: Math.round(px + range),
            sliderYMin: Math.round(py - range),
            sliderYMax: Math.round(py + range),
            sliderZMin: Math.round(pz - range),
            sliderZMax: Math.round(pz + range),
            rotYaw: yawVal,
        });

        setStatus(`Selected object ${obj.userData.objID} (UID: ${obj.userData.uid})`);
    }

    function setPosition(axis, value) {
        if (!selectedObject || isNaN(value)) return;
        selectedObject.position[axis] = value;
        applyEditorInput();
        syncEditorFields();
    }

    function setRotation(yawDeg) {
        if (!selectedObject || isNaN(yawDeg)) return;
        selectedObject.rotation.y = THREE.MathUtils.degToRad(yawDeg);
        applyEditorInput();
        syncEditorFields();
    }

    function rotateBy(degrees) {
        if (!selectedObject) return;
        const state = objectStore.getState();
        let current = state.rotYaw || 0;
        current = (((current + degrees) % 360) + 360) % 360;
        if (current > 180) current -= 360;
        setRotation(current);
    }

    function resetPosition() {
        if (!selectedObject || !initialPosition) return;
        selectedObject.position.copy(initialPosition);
        selectedObject.rotation.y = initialRotationY;
        applyEditorInput();
        syncEditorFields();
    }

    // V2: the selected object's editable record is its mother (keyed by uid).
    // The synthesized `entries` array is rebuilt on every access, so mutating
    // its items is silently lost — always write through the mothers map.
    function _getSelectedMother(o2Data) {
        const mother = o2Data.mothers?.get(selectedObject.userData.uid);
        if (!mother) return null;
        if (mother.objID !== selectedObject.userData.objID) return null;
        if (selectedObject.userData.regionID != null && mother.regionID !== selectedObject.userData.regionID) return null;
        return mother;
    }

    // All four go through updateObjectFlags (objectloader.ts), which dirties the
    // mother the same way a move does — see there for why a bare field write
    // was not enough.
    function _setFlags(updates) {
        if (!selectedObject) return false;
        const changed = loader.objectLoader.updateObjectFlags(selectedObject, updates);
        _refreshExtraInfo();
        return changed;
    }

    // Rebuild the "Big | Struct | LOD" summary line from the .o2 data, so it
    // shows what will actually be saved.
    function _refreshExtraInfo() {
        const { regionKey, objID, uid, regionID } = selectedObject.userData;
        const o2Data = loader.objectLoader.regionO2Data.get(regionKey);
        const o2Entry = o2Data?.entries.find(
            (e) => e.uid === uid && e.objID === objID && (regionID == null || e.regionID === regionID),
        );
        const objInfo = loader.objectLoader.objectInfoMap.get(objID);
        const bsrPath = objInfo?.path ?? '?';
        const isCPD = objInfo?.isCPD ? ' (CPD)' : '';
        const particleFx = loader.objectLoader._particleCache.get(objID);
        const particleInfo = particleFx ? ` | ${particleFx.length} effect(s)` : '';
        objectStore.getState().syncFields({
            extraInfo: `${bsrPath}${isCPD} | Big: ${o2Entry?.isBig ?? '?'} | Struct: ${o2Entry?.isStruct ?? '?'} | LOD: ${o2Entry?.lodGroup ?? '?'}${particleInfo}`,
        });
    }

    function setStatic(checked) {
        _setFlags({ isStatic: checked ? -1 : 0 });
        objectStore.getState().syncFields({ isStatic: checked });
    }

    function setBig(checked) {
        _setFlags({ isBig: checked ? 1 : 0 });
        objectStore.getState().syncFields({ isBig: checked });
    }

    function setStruct(checked) {
        _setFlags({ isStruct: checked ? 1 : 0 });
        objectStore.getState().syncFields({ isStruct: checked });
    }

    function setLodGroup(lod) {
        if (!selectedObject) return;
        const lodVal = Math.max(0, Math.min(3, Math.round(Number(lod))));
        if (!Number.isFinite(lodVal)) return;
        _setFlags({ lodGroup: lodVal });
        objectStore.getState().syncFields({ lodGroup: lodVal });
    }

    return {
        getSelectedObject,
        updateHighlight,
        syncEditorFields,
        applyEditorInput,
        deselectObject,
        selectObject,
        setPosition,
        setRotation,
        rotateBy,
        resetPosition,
        setStatic,
        setBig,
        setStruct,
        setLodGroup,
    };
}
