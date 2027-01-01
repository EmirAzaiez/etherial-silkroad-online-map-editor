// @ts-nocheck
import * as THREE from 'three';
import { getBindings } from '@/features/editor/shared/input/keybindings';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapAuxEditorStore } from '@/features/editor/map/state/map-aux-editor-store';

const PLAYER_HEIGHT = 80;

// Shared, immutable direction constants (never mutated — safe to reuse).
const _WORLD_UP = new THREE.Vector3(0, 1, 0);
const _WORLD_DOWN = new THREE.Vector3(0, -1, 0);

/**
 * First-person fly controls with standard 3D editor conventions:
 * - Right-click + drag: look around (pointer lock while held)
 * - Left-click: interact (select, drag, paint) — never locks pointer
 * - WASD/ZQSD: move (configurable via keybindings)
 * - Scroll: adjust speed
 */
export class FlyControls {
    constructor(camera, domElement, scene) {
        this.camera = camera;
        this.domElement = domElement;
        this.scene = scene;

        this.moveSpeed = 800;
        this.lookSpeed = 0.002;

        this.euler = new THREE.Euler(0, 0, 0, 'YXZ');
        this.euler.setFromQuaternion(camera.quaternion);

        this.enabled = true;
        this.keys = {};
        this.pointerLocked = false;
        this.isLeftMouseDown = false;
        this._isRightMouseDown = false;

        // Track mouse position for screen-space raycasting
        this._mouseX = 0;
        this._mouseY = 0;

        // Terrain meshes for optimized raycasting (set by main.js)
        this.terrainMeshes = null; // () => Mesh[]

        // Callbacks — main.js sets these based on active mode
        this.onSelect = null; // object mode: click to pick
        this.onLeftClick = null; // water/env mode: click to select block
        this.onMiddleClick = null; // terrain equalize: pick height
        this.onDebugPick = null; // debug mode: click label to toggle

        // Drag callbacks — object mode: click+drag to move object
        this.onDragStart = null; // (mouseEvent) => bool — return true to start drag
        this.onDrag = null; // (mouseEvent) => void
        this.onDragEnd = null; // (mouseEvent) => void
        this._isDragging = false;

        // Raycasters (camera needed for sprite intersection)
        this._downRay = new THREE.Raycaster();
        this._downRay.far = 50000;
        this._downRay.camera = camera;
        this._pickRay = new THREE.Raycaster();
        this._pickRay.far = 5000;
        this._pickRay.camera = camera;
        this._mouseRay = new THREE.Raycaster();
        this._mouseRay.far = 5000;
        this._mouseRay.camera = camera;

        // Reused temps — avoid per-call allocation in pick/move paths.
        this._tmpV2 = new THREE.Vector2();
        this._tmpDir = new THREE.Vector3();
        this._tmpForward = new THREE.Vector3();
        this._tmpRight = new THREE.Vector3();
        this._tmpMove = new THREE.Vector3();
        this._tmpRayOrigin = new THREE.Vector3();

        this._syncEulerToCamera = () => {
            this.euler.setFromQuaternion(this.camera.quaternion);
        };

        this._onKeyDown = (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
            if (useMapAuxEditorStore.getState().worldEditorRequest) return;
            this.keys[e.code] = true;
        };
        this._onKeyUp = (e) => {
            if (useMapAuxEditorStore.getState().worldEditorRequest) {
                this.keys = {};
                return;
            }
            this.keys[e.code] = false;
        };

        this._onMouseDown = (e) => {
            if (!this.enabled) return;
            if (e.button === 0) {
                // Left-click: always interaction, never pointer lock
                this.isLeftMouseDown = true;
                this._updateMousePos(e);

                if (this.onDragStart && this.onDragStart(e)) {
                    this._isDragging = true;
                } else if (this.onSelect) {
                    this._tryPickFromScreen(e);
                }
                if (this.onLeftClick) this.onLeftClick();
            } else if (e.button === 1) {
                // Middle-click
                e.preventDefault();
                if (this.onMiddleClick) this.onMiddleClick();
            } else if (e.button === 2) {
                // Right-click: camera look mode
                this._isRightMouseDown = true;
                this._syncEulerToCamera();
                // Skip pointer lock while left-painting — would yank the cursor to center mid-brush.
                if (this.isLeftMouseDown) {
                    this._usePointerLock = false;
                } else {
                    this.domElement
                        .requestPointerLock()
                        .then(() => {
                            this._usePointerLock = true;
                            this._syncEulerToCamera();
                        })
                        .catch(() => {
                            this._usePointerLock = false;
                            this._syncEulerToCamera();
                        });
                }
            }
        };

        this._onMouseUp = (e) => {
            if (e.button === 0) {
                if (this._isDragging) {
                    this._isDragging = false;
                    if (this.onDragEnd) this.onDragEnd(e);
                }
                this.isLeftMouseDown = false;
            } else if (e.button === 2) {
                this._isRightMouseDown = false;
                if (this.pointerLocked) {
                    document.exitPointerLock();
                }
            }
        };

        this._onPointerLockChange = () => {
            this.pointerLocked = document.pointerLockElement === this.domElement;
            useEditorStore.getState().setCrosshairVisible(this.pointerLocked);
            this._syncEulerToCamera();
            if (!this.pointerLocked) {
                this._isRightMouseDown = false;
            }
        };

        this._onMouseMove = (e) => {
            // Always track mouse position for screen-space raycasting
            this._updateMousePos(e);

            if (!this.enabled) return;

            if (this._isDragging) {
                if (this.onDrag) this.onDrag(e);
                return;
            }

            // Camera rotation during right-click (pointer lock or fallback)
            if (!this.pointerLocked && !this._isRightMouseDown) return;
            this.euler.y -= e.movementX * this.lookSpeed;
            this.euler.x -= e.movementY * this.lookSpeed;
            this.euler.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.euler.x));
            this.camera.quaternion.setFromEuler(this.euler);
        };

        this._onWheel = (e) => {
            if (e.deltaY < 0) this.moveSpeed *= 1.2;
            else this.moveSpeed /= 1.2;
            this.moveSpeed = Math.max(50, Math.min(10000, this.moveSpeed));
        };

        this._onContextMenu = (e) => e.preventDefault();

        domElement.addEventListener('mousedown', this._onMouseDown);
        domElement.addEventListener('mouseup', this._onMouseUp);
        domElement.addEventListener('mousemove', this._onMouseMove);
        domElement.addEventListener('wheel', this._onWheel);
        domElement.addEventListener('contextmenu', this._onContextMenu);
        document.addEventListener('pointerlockchange', this._onPointerLockChange);

        window.addEventListener('keydown', this._onKeyDown);
        window.addEventListener('keyup', this._onKeyUp);

        // Clear stuck keys when window loses focus or tab becomes hidden
        this._onBlur = () => {
            this.keys = {};
        };
        this._onVisChange = () => {
            if (document.hidden) this.keys = {};
        };
        window.addEventListener('blur', this._onBlur);
        document.addEventListener('visibilitychange', this._onVisChange);

        domElement.tabIndex = 0;
    }

    _updateMousePos(e) {
        const rect = this.domElement.getBoundingClientRect();
        this._mouseX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this._mouseY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    /** Raycast from screen center — returns { point, object } or null */
    raycastCenter() {
        this.camera.getWorldDirection(this._tmpDir);
        this._pickRay.set(this.camera.position, this._tmpDir);
        const hits = this._pickRay.intersectObjects(this.scene.children, true);
        return hits.length > 0 ? hits[0] : null;
    }

    /** Raycast from current mouse position — returns { point, object } or null */
    raycastFromMouse() {
        this._tmpV2.set(this._mouseX, this._mouseY);
        this._mouseRay.setFromCamera(this._tmpV2, this.camera);
        const hits = this._mouseRay.intersectObjects(this.scene.children, true);
        return hits.length > 0 ? hits[0] : null;
    }

    /** Raycast terrain from current mouse position (terrain-only mesh list, not the whole scene) */
    raycastTerrainFromMouse() {
        this._tmpV2.set(this._mouseX, this._mouseY);
        this._mouseRay.setFromCamera(this._tmpV2, this.camera);
        // Restrict to terrain meshes when available — avoids walking the entire
        // scene graph (instanced objects, overlays) on every call.
        const targets = this.terrainMeshes ? this.terrainMeshes() : this.scene.children;
        const recursive = !this.terrainMeshes;
        const hits = this._mouseRay.intersectObjects(targets, recursive);
        for (const hit of hits) {
            if (hit.object.userData.isTerrain) return hit;
        }
        return null;
    }

    /** Pick object from screen-space mouse position (left-click) */
    _tryPickFromScreen(e) {
        this._tmpV2.set(this._mouseX, this._mouseY);
        this._mouseRay.setFromCamera(this._tmpV2, this.camera);
        const hits = this._mouseRay.intersectObjects(this.scene.children, true);

        for (const hit of hits) {
            // Debug label click (priority)
            if (hit.object.userData.isDebugLabel && this.onDebugPick) {
                this.onDebugPick(hit.object);
                return;
            }

            // Object picking
            if (this.onSelect) {
                // InstancedMesh picking
                if (hit.object.isInstancedMesh && hit.object.userData._isInstanced && hit.instanceId !== undefined) {
                    const instData = hit.object.userData._instanceMap?.[hit.instanceId];
                    if (instData && this.onExtractInstance) {
                        const extracted = this.onExtractInstance(hit.object, hit.instanceId);
                        if (extracted) {
                            this.onSelect(extracted);
                            return;
                        }
                    }
                }
                // Regular mesh picking — walk up to find selectable parent
                let obj = hit.object;
                while (obj && obj.userData.objID === undefined && !obj.userData.isDunObj && !obj.userData.isDunParticle) {
                    obj = obj.parent;
                }
                if (obj && (obj.userData.objID !== undefined || obj.userData.isDunObj || obj.userData.isDunParticle)) {
                    this.onSelect(obj);
                    return;
                }
            }
        }
        // Nothing selectable found — notify deselect
        if (this.onDeselect) this.onDeselect();
    }

    /** Legacy pick from screen center (used when pointer is locked) */
    _tryPick() {
        this.camera.getWorldDirection(this._tmpDir);
        this._pickRay.set(this.camera.position, this._tmpDir);
        const hits = this._pickRay.intersectObjects(this.scene.children, true);

        for (const hit of hits) {
            if (hit.object.userData.isDebugLabel && this.onDebugPick) {
                this.onDebugPick(hit.object);
                return;
            }
            if (this.onSelect) {
                if (hit.object.isInstancedMesh && hit.object.userData._isInstanced && hit.instanceId !== undefined) {
                    const instData = hit.object.userData._instanceMap?.[hit.instanceId];
                    if (instData && this.onExtractInstance) {
                        const extracted = this.onExtractInstance(hit.object, hit.instanceId);
                        if (extracted) {
                            this.onSelect(extracted);
                            return;
                        }
                    }
                }
                let obj = hit.object;
                while (obj && obj.userData.objID === undefined && !obj.userData.isDunParticle) {
                    obj = obj.parent;
                }
                if (obj && (obj.userData.objID !== undefined || obj.userData.isDunParticle)) {
                    this.onSelect(obj);
                    return;
                }
            }
        }
    }

    update(delta) {
        // After a freeze (large delta), keyup events may have been lost — reset all keys
        if (delta > 0.5) {
            this.keys = {};
            return;
        }

        // Clamp delta to prevent large jumps on laggy frames
        const dt = Math.min(delta, 0.05);

        const bindings = getBindings();

        // Idle early-out before allocating/computing anything — the fly camera is
        // the default mode and is stationary most of the time.
        const anyMoveKey =
            bindings.forward.some((k) => this.keys[k]) ||
            bindings.backward.some((k) => this.keys[k]) ||
            bindings.left.some((k) => this.keys[k]) ||
            bindings.right.some((k) => this.keys[k]) ||
            bindings.up.some((k) => this.keys[k]) ||
            bindings.down.some((k) => this.keys[k]);
        if (!anyMoveKey) return;

        const speed = this.moveSpeed * dt;

        const forward = this._tmpForward;
        this.camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();

        const right = this._tmpRight.crossVectors(forward, _WORLD_UP).normalize();

        const move = this._tmpMove.set(0, 0, 0);

        if (bindings.forward.some((k) => this.keys[k])) move.addScaledVector(forward, speed);
        if (bindings.backward.some((k) => this.keys[k])) move.addScaledVector(forward, -speed);
        if (bindings.left.some((k) => this.keys[k])) move.addScaledVector(right, -speed);
        if (bindings.right.some((k) => this.keys[k])) move.addScaledVector(right, speed);

        if (bindings.up.some((k) => this.keys[k])) move.y += speed;
        if (bindings.down.some((k) => this.keys[k])) move.y -= speed;
        if (bindings.sprint.some((k) => this.keys[k])) move.multiplyScalar(3);

        if (move.lengthSq() === 0) return;

        this.camera.position.add(move);

        // Terrain collision (uses dedicated terrain mesh list for performance)
        this._tmpRayOrigin.set(this.camera.position.x, this.camera.position.y + 1000, this.camera.position.z);
        this._downRay.set(this._tmpRayOrigin, _WORLD_DOWN);
        const targets = this.terrainMeshes ? this.terrainMeshes() : this.scene.children;
        const recursive = !this.terrainMeshes;
        const hits = this._downRay.intersectObjects(targets, recursive);
        for (const hit of hits) {
            if (hit.object.userData.isTerrain) {
                const groundY = hit.point.y + PLAYER_HEIGHT;
                if (this.camera.position.y < groundY) {
                    this.camera.position.y = groundY;
                }
                break;
            }
        }
    }

    dispose() {
        this.domElement.removeEventListener('mousedown', this._onMouseDown);
        this.domElement.removeEventListener('mouseup', this._onMouseUp);
        this.domElement.removeEventListener('mousemove', this._onMouseMove);
        this.domElement.removeEventListener('wheel', this._onWheel);
        this.domElement.removeEventListener('contextmenu', this._onContextMenu);
        document.removeEventListener('pointerlockchange', this._onPointerLockChange);
        window.removeEventListener('keydown', this._onKeyDown);
        window.removeEventListener('keyup', this._onKeyUp);
        window.removeEventListener('blur', this._onBlur);
        document.removeEventListener('visibilitychange', this._onVisChange);
        useEditorStore.getState().setCrosshairVisible(false);
    }
}
