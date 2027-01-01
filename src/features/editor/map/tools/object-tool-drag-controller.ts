// @ts-nocheck
import * as THREE from 'three';

export function createObjectToolDragController({
    canvas,
    camera,
    scene,
    loader,
    undoManager,
    getTerrainHeightAt,
    getSelectedObject,
    getGizmoMode,
    isStickToGround,
    syncEditorFields,
    updateHighlight,
}) {
    const dragPlane = new THREE.Plane();
    const dragIntersect = new THREE.Vector3();
    const dragOffset = new THREE.Vector3();
    const dragRay = new THREE.Raycaster();
    dragRay.far = 50000;

    let dragStartPos = null;

    function mouseToRay(event) {
        const rect = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        dragRay.setFromCamera(ndc, camera);
    }

    function onDragStart(event) {
        if (getGizmoMode() !== 'off') return false;
        const selectedObject = getSelectedObject();
        if (!selectedObject) return false;

        mouseToRay(event);
        const hits = dragRay.intersectObjects(scene.children, true);
        let hitSelected = false;
        for (const hit of hits) {
            let obj = hit.object;
            while (obj && obj.userData.objID === undefined) obj = obj.parent;
            if (obj === selectedObject) {
                hitSelected = true;
                break;
            }
        }
        if (!hitSelected) return false;

        dragStartPos = selectedObject.position.clone();
        dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), selectedObject.position);
        if (dragRay.ray.intersectPlane(dragPlane, dragIntersect)) {
            dragOffset.copy(selectedObject.position).sub(dragIntersect);
        }
        return true;
    }

    function onDrag(event) {
        const selectedObject = getSelectedObject();
        if (!selectedObject) return;

        mouseToRay(event);
        if (!dragRay.ray.intersectPlane(dragPlane, dragIntersect)) return;

        selectedObject.position.x = dragIntersect.x + dragOffset.x;
        selectedObject.position.z = dragIntersect.z + dragOffset.z;
        if (isStickToGround()) {
            const groundY = getTerrainHeightAt(selectedObject.position.x, selectedObject.position.z);
            if (groundY > -Infinity) selectedObject.position.y = groundY;
        }

        loader.objectLoader.checkAndMigrateRegionGroup(selectedObject);
        syncEditorFields();
        updateHighlight();
        const o2 = loader.objectLoader.regionO2Data.get(selectedObject.userData.regionKey);
        if (o2) o2.dirty = true;
    }

    // Undo/redo go through commitObjectTransform like the drag itself: a
    // bare dirty flag left the .o2 record where the drag put it, and a drag
    // back over a region border never re-filed the object.
    function applyPosition(obj, position) {
        obj.position.copy(position);
        loader.objectLoader.commitObjectTransform(obj);
        if (getSelectedObject() === obj) {
            syncEditorFields();
            updateHighlight();
        }
    }

    function onDragEnd() {
        const selectedObject = getSelectedObject();
        syncEditorFields();
        if (dragStartPos && selectedObject) {
            const before = dragStartPos.clone();
            const after = selectedObject.position.clone();
            if (!before.equals(after)) {
                loader.objectLoader.commitObjectTransform(selectedObject);
                undoManager.push(
                    'Move object',
                    () => applyPosition(selectedObject, before),
                    () => applyPosition(selectedObject, after),
                );
            }
        }
        dragStartPos = null;
    }

    return {
        onDragStart,
        onDrag,
        onDragEnd,
    };
}
