// @ts-nocheck
import * as THREE from 'three';
import { useMapAuxEditorStore } from '@/features/editor/map/state/map-aux-editor-store';
import { getBindings } from '@/features/editor/shared/input/keybindings';
import { NAV_BLOCKED, clonePlace, makePlace } from '@/shared/game/nvm/nav-runtime';

const CHARACTER_HEIGHT = 18;
const DEFAULT_DISTANCE = 120;
const MIN_DISTANCE = 30;
const MAX_DISTANCE = 800;
const MOVE_SPEED = 400;
const SPRINT_MULTIPLIER = 3;
const MIN_PITCH = (-10 * Math.PI) / 180; // -10 degrees
const MAX_PITCH = (80 * Math.PI) / 180; //  80 degrees
const ROTATION_SMOOTH = 10; // radians/sec factor for lerp

/**
 * Third-person WoW-style walk controls.
 * - ZQSD/Arrows to move character on XZ plane
 * - Right-click + drag to orbit camera around character
 * - Scroll to zoom in/out
 * - Character follows terrain height
 * - Where the region's .nvm is loaded, moves go through the game server's navigation
 *   runtime (nav-runtime.ts): blocked tiles / edges stop the character, and it walks on
 *   object floors (bridges, buildings) like on the server. Elsewhere it free-walks on the
 *   rendered terrain as before.
 */
export class WalkControls {
    constructor(camera, domElement, scene) {
        this.camera = camera;
        this.domElement = domElement;
        this.scene = scene;

        // Terrain meshes for raycasting (set by main.js)
        this.terrainMeshes = null; // () => Mesh[]

        // Navigation runtime source (EditorNavSource, set by the render loop); null: free walk.
        this.navSource = null;
        // The character's NavPlace while it moves through the runtime (null: free walk).
        this._navPlace = null;

        // Camera orbit state
        this._yaw = Math.PI; // behind character
        this._pitch = (20 * Math.PI) / 180; // slight downward angle
        this._distance = DEFAULT_DISTANCE;

        // Character state
        this._charPosition = new THREE.Vector3(0, 0, 0);
        this._charYaw = 0; // direction character faces

        // Character mesh group
        this._charGroup = null;
        this._enabled = false;

        // Input state
        this._keys = {};
        this._isRightMouseDown = false;

        // Raycaster for terrain
        this._downRay = new THREE.Raycaster();
        this._downRay.far = 50000;
        this._viewRay = new THREE.Raycaster();
        this._viewRay.far = 50000;

        // Build character mesh
        this._buildCharacter();

        // ── Event handlers ──
        this._onKeyDown = (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
            if (useMapAuxEditorStore.getState().worldEditorRequest) return;
            this._keys[e.code] = true;
        };
        this._onKeyUp = (e) => {
            if (useMapAuxEditorStore.getState().worldEditorRequest) {
                this._keys = {};
                return;
            }
            this._keys[e.code] = false;
        };

        this._onMouseDown = (e) => {
            if (e.button === 2) {
                this._isRightMouseDown = true;
                this.domElement.requestPointerLock().catch(() => {});
            }
        };

        this._onMouseUp = (e) => {
            if (e.button === 2) {
                this._isRightMouseDown = false;
                if (document.pointerLockElement === this.domElement) {
                    document.exitPointerLock();
                }
            }
        };

        this._onMouseMove = (e) => {
            if (!this._isRightMouseDown) return;
            this._yaw -= e.movementX * 0.003;
            this._pitch += e.movementY * 0.003;
            this._pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, this._pitch));
        };

        this._onWheel = (e) => {
            this._distance += e.deltaY * 0.5;
            this._distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, this._distance));
        };

        this._onContextMenu = (e) => e.preventDefault();

        this._onBlur = () => {
            this._keys = {};
        };
        this._onVisChange = () => {
            if (document.hidden) this._keys = {};
        };

        this._onPointerLockChange = () => {
            if (document.pointerLockElement !== this.domElement) {
                this._isRightMouseDown = false;
            }
        };
    }

    _buildCharacter() {
        this._charGroup = new THREE.Group();
        this._buildPlaceholder();
        this._charGroup.traverse((child) => {
            child.userData._walkChar = true;
        });
    }

    _buildPlaceholder() {
        const skin = new THREE.MeshLambertMaterial({ color: 0xdeb887 });
        const shirt = new THREE.MeshLambertMaterial({ color: 0x3366aa });
        const pants = new THREE.MeshLambertMaterial({ color: 0x444455 });
        const shoes = new THREE.MeshLambertMaterial({ color: 0x332222 });

        const legH = 4,
            legR = 0.6;
        for (const side of [-1, 1]) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(legR, legR, legH, 6), pants);
            leg.position.set(side * 0.9, legH / 2 + 0.75, 0);
            this._charGroup.add(leg);
            const shoe = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.75, 1.75), shoes);
            shoe.position.set(side * 0.9, 0.375, 0.15);
            this._charGroup.add(shoe);
        }
        const torso = new THREE.Mesh(new THREE.BoxGeometry(3, 4, 1.75), shirt);
        torso.position.y = 6.75;
        this._charGroup.add(torso);
        for (const side of [-1, 1]) {
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 3.5, 6), shirt);
            arm.position.set(side * 2, 6.5, 0);
            this._charGroup.add(arm);
            const hand = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 4), skin);
            hand.position.set(side * 2, 4.5, 0);
            this._charGroup.add(hand);
        }
        const head = new THREE.Mesh(new THREE.SphereGeometry(1.25, 8, 6), skin);
        head.position.y = 10;
        this._charGroup.add(head);

        // Scale placeholder to match CHARACTER_HEIGHT (model is ~10.5 units tall)
        this._charGroup.scale.setScalar(CHARACTER_HEIGHT / 10.5);
    }

    /**
     * Replace the placeholder with a real character model.
     * @param {Array<{geometry, material}>} meshData - Array of geometry+material pairs
     */
    setCharacterModel(meshData) {
        // Remove existing children
        while (this._charGroup.children.length > 0) {
            this._charGroup.remove(this._charGroup.children[0]);
        }

        // Reset scale — real model is already at correct height
        this._charGroup.scale.setScalar(1);

        for (const { geometry, material } of meshData) {
            const mesh = new THREE.Mesh(geometry, material);
            this._charGroup.add(mesh);
        }

        this._charGroup.traverse((child) => {
            child.userData._walkChar = true;
        });
    }

    /** Head position (camera look-at target) */
    _getHeadPos() {
        return new THREE.Vector3(
            this._charPosition.x,
            this._charPosition.y + CHARACTER_HEIGHT * 0.9,
            this._charPosition.z,
        );
    }

    _getTerrainTargets() {
        return this.terrainMeshes ? this.terrainMeshes() : this.scene.children;
    }

    _placeCharacterAtCameraFocus() {
        const dir = new THREE.Vector3();
        this.camera.getWorldDirection(dir);

        const targets = this._getTerrainTargets();
        const recursive = !this.terrainMeshes;
        this._viewRay.set(this.camera.position, dir);
        const hits = this._viewRay.intersectObjects(targets, recursive);
        for (const hit of hits) {
            if (hit.object.userData.isTerrain) {
                this._charPosition.copy(hit.point);
                return;
            }
        }

        // Fallback for views looking above the terrain: keep the camera X/Z and
        // let the ground snap below find the correct height.
        this._charPosition.copy(this.camera.position);
        this._snapToGround();
    }

    enable() {
        if (this._enabled) return;
        this._enabled = true;

        // Init yaw from camera direction
        const dir = new THREE.Vector3();
        this.camera.getWorldDirection(dir);
        this._yaw = Math.atan2(-dir.x, -dir.z);
        this._pitch = (20 * Math.PI) / 180;
        this._charYaw = Math.atan2(-dir.x, -dir.z) + Math.PI;
        this._navPlace = null;
        this._placeCharacterAtCameraFocus();

        this.scene.add(this._charGroup);

        // Bind events
        this.domElement.addEventListener('mousedown', this._onMouseDown);
        this.domElement.addEventListener('mouseup', this._onMouseUp);
        this.domElement.addEventListener('mousemove', this._onMouseMove);
        this.domElement.addEventListener('wheel', this._onWheel);
        this.domElement.addEventListener('contextmenu', this._onContextMenu);
        window.addEventListener('keydown', this._onKeyDown);
        window.addEventListener('keyup', this._onKeyUp);
        window.addEventListener('blur', this._onBlur);
        document.addEventListener('visibilitychange', this._onVisChange);
        document.addEventListener('pointerlockchange', this._onPointerLockChange);
    }

    disable() {
        if (!this._enabled) return;
        this._enabled = false;
        this._keys = {};
        this._isRightMouseDown = false;
        this._navPlace = null;

        if (this._charGroup.parent) {
            this.scene.remove(this._charGroup);
        }

        // Release pointer lock if held
        if (document.pointerLockElement === this.domElement) {
            document.exitPointerLock();
        }

        // Unbind events
        this.domElement.removeEventListener('mousedown', this._onMouseDown);
        this.domElement.removeEventListener('mouseup', this._onMouseUp);
        this.domElement.removeEventListener('mousemove', this._onMouseMove);
        this.domElement.removeEventListener('wheel', this._onWheel);
        this.domElement.removeEventListener('contextmenu', this._onContextMenu);
        window.removeEventListener('keydown', this._onKeyDown);
        window.removeEventListener('keyup', this._onKeyUp);
        window.removeEventListener('blur', this._onBlur);
        document.removeEventListener('visibilitychange', this._onVisChange);
        document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    }

    _snapToGround() {
        this._downRay.set(
            new THREE.Vector3(this._charPosition.x, this._charPosition.y + 5000, this._charPosition.z),
            new THREE.Vector3(0, -1, 0),
        );
        const targets = this._getTerrainTargets();
        const recursive = !this.terrainMeshes;
        const hits = this._downRay.intersectObjects(targets, recursive);
        for (const hit of hits) {
            if (hit.object.userData.isTerrain) {
                this._charPosition.y = hit.point.y;
                return;
            }
        }
    }

    /**
     * One move step through the navigation runtime, like the server's CGObj::MoveToPlace
     * (CRegionManagerBody::ResolveMove(1, 1, ...)): a refused move keeps the place, a
     * collision takes the place where the wall stopped it (the server has no wall slide).
     * False when the runtime does not apply here (no .nvm loaded): free walk.
     */
    _moveOnNavmesh(stepX, stepZ) {
        const src = this.navSource;
        if (!src) return false;
        const here = src.sceneToGame(this._charPosition.x, this._charPosition.z);
        if (!here) return false;
        src.prefetchAround(here.region);
        if (!src.hasNvm(here.region)) {
            this._navPlace = null;
            return false;
        }

        let place = this._navPlace;
        if (place && !src.isPlaceCurrent(place)) place = null;
        if (!place) {
            // Region mesh still loading its object meshes: hold still for now.
            if (!src.getRegionMesh(here.region)) return true;
            place = makePlace(here.region, here.x, this._charPosition.y, here.z);
            // CRegionManagerBody::ResolveCell: no cell (blocked tile): free walk until one.
            if (!src.manager.resolveCell(place)) {
                this._navPlace = null;
                return false;
            }
            this._navPlace = place;
        }

        // Scene X is mirrored: a scene step +x is a game step -x.
        const next = clonePlace(place);
        next.x -= stepX;
        next.z += stepZ;
        const result = src.manager.resolveMove(1, 1, place, next);
        if (result & NAV_BLOCKED) {
            // Walking off the .nvm data loaded in the editor: back to the free walk.
            const there = src.sceneToGame(this._charPosition.x + stepX, this._charPosition.z + stepZ);
            if (there && !src.hasNvm(there.region)) {
                this._navPlace = null;
                return false;
            }
        } else {
            this._navPlace = next;
        }
        const p = this._navPlace;
        const scenePos = src.gameToScene(p.region, p.x, p.z);
        this._charPosition.set(scenePos.x, p.y, scenePos.z);
        return true;
    }

    update(delta) {
        if (!this._enabled) return;

        // After a freeze, reset keys
        if (delta > 0.5) {
            this._keys = {};
            return;
        }

        const bindings = getBindings();

        // ── Movement ──
        // Movement direction is relative to camera yaw (the orbit yaw)
        const camForward = new THREE.Vector3(-Math.sin(this._yaw), 0, -Math.cos(this._yaw));
        const camRight = new THREE.Vector3(-camForward.z, 0, camForward.x);

        const moveDir = new THREE.Vector3();
        let moving = false;

        if (bindings.forward.some((k) => this._keys[k])) {
            moveDir.add(camForward);
            moving = true;
        }
        if (bindings.backward.some((k) => this._keys[k])) {
            moveDir.sub(camForward);
            moving = true;
        }
        if (bindings.left.some((k) => this._keys[k])) {
            moveDir.sub(camRight);
            moving = true;
        }
        if (bindings.right.some((k) => this._keys[k])) {
            moveDir.add(camRight);
            moving = true;
        }

        if (moving && moveDir.lengthSq() > 0) {
            moveDir.normalize();

            let speed = MOVE_SPEED;
            if (bindings.sprint.some((k) => this._keys[k])) speed *= SPRINT_MULTIPLIER;

            const stepX = moveDir.x * speed * delta;
            const stepZ = moveDir.z * speed * delta;
            if (!this._moveOnNavmesh(stepX, stepZ)) {
                this._charPosition.x += stepX;
                this._charPosition.z += stepZ;

                // Snap to terrain
                this._snapToGround();
            }

            // Rotate character to face movement direction (smooth)
            const targetYaw = Math.atan2(moveDir.x, moveDir.z);
            let diff = targetYaw - this._charYaw;
            // Normalize to -PI..PI
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            this._charYaw += diff * Math.min(1, ROTATION_SMOOTH * delta);
        }

        // ── Update character mesh ──
        this._charGroup.position.copy(this._charPosition);
        this._charGroup.rotation.y = this._charYaw;

        // ── Update camera (orbit around character head) ──
        const headPos = this._getHeadPos();
        const camOffset = new THREE.Vector3(
            Math.sin(this._yaw) * Math.cos(this._pitch) * this._distance,
            Math.sin(this._pitch) * this._distance,
            Math.cos(this._yaw) * Math.cos(this._pitch) * this._distance,
        );
        this.camera.position.copy(headPos).add(camOffset);
        this.camera.lookAt(headPos);
    }

    dispose() {
        this.disable();
    }
}
