// @ts-nocheck
import { TransformControls } from 'three/addons/controls/TransformControls.js';

export function createObjectToolGizmoRuntime({
    scene,
    camera,
    renderer,
    sceneCtx,
    objectStore,
    getSelectedObject,
    onObjectChanged,
    onDragStart = null,
    onDragEnd = null,
}) {
    const gizmo = new TransformControls(camera, renderer.domElement);
    gizmo.setSize(0.8);
    gizmo.visible = false;
    gizmo.enabled = false;
    scene.add(gizmo.getHelper());

    let gizmoMode = 'off';

    gizmo.addEventListener('dragging-changed', (event) => {
        if (sceneCtx.orbitControls) {
            sceneCtx.orbitControls.enabled = !event.value && sceneCtx.getCameraMode() === 'orbit';
        }
        const selectedObject = getSelectedObject();
        if (!selectedObject) return;
        if (event.value) onDragStart?.(selectedObject);
        else onDragEnd?.(selectedObject);
    });

    // 'change' fires on ANY gizmo update, including camera moves (gizmo
    // rescales itself to stay the same on-screen size). 'objectChange' fires
    // only when the attached object is actually transformed.
    gizmo.addEventListener('objectChange', () => {
        const selectedObject = getSelectedObject();
        if (selectedObject) onObjectChanged(selectedObject);
    });

    function setGizmoMode(mode) {
        gizmoMode = mode;
        objectStore.getState().setGizmoMode(mode);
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
        gizmo.visible = true;
        gizmo.enabled = true;

        const selectedObject = getSelectedObject();
        if (selectedObject) gizmo.attach(selectedObject);
    }

    function getGizmoMode() {
        return gizmoMode;
    }

    return {
        gizmo,
        setGizmoMode,
        getGizmoMode,
    };
}
