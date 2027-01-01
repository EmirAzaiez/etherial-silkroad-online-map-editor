// @ts-nocheck
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { registerUVAnimation, updateUVAnimations } from '@/shared/game/engine/objectloader';
import { createEmittersFromEFP, updateParticles } from '@/shared/game/engine/particles';
import { parseBSR } from '@/shared/game/parsers/bsr';
import { parseBMS } from '@/shared/game/parsers/bms';
import { collectEFPResources } from '@/shared/game/parsers/efp';
import { loadSkinnedBSR, loadAnimationClip } from '@/shared/game/engine/skeleton-runtime';

/**
 * Standalone 3D preview renderer for the BSR Editor.
 * Features: OrbitControls camera, wireframe/grid toggles,
 * interactive collision box handles (drag to resize).
 */
export class ObjectPreview {
    constructor(container) {
        this._container = container;

        this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this._renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this._renderer.setClearColor(0x12121a);
        container.appendChild(this._renderer.domElement);

        this._scene = new THREE.Scene();
        this._camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10000);

        // Orbit controls
        this._orbit = new OrbitControls(this._camera, this._renderer.domElement);
        this._orbit.enableDamping = true;
        this._orbit.dampingFactor = 0.12;
        this._orbit.autoRotate = false;
        this._orbit.autoRotateSpeed = 2.0;

        // Lighting
        this._scene.add(new THREE.AmbientLight(0xffffff, 0.6));
        this._scene.add(new THREE.HemisphereLight(0x87ceeb, 0x444422, 0.5));
        const dirLight = new THREE.DirectionalLight(0xffffff, 1.0);
        dirLight.position.set(5, 10, 7);
        this._scene.add(dirLight);
        const fillLight = new THREE.DirectionalLight(0xffffff, 0.4);
        fillLight.position.set(-5, 3, -7);
        this._scene.add(fillLight);

        this._group = new THREE.Group();
        this._scene.add(this._group);

        // Grid helper (hidden by default)
        this._gridHelper = new THREE.GridHelper(200, 40, 0x333355, 0x222233);
        this._gridHelper.visible = false;
        this._scene.add(this._gridHelper);

        this._fallback = new THREE.MeshLambertMaterial({
            color: 0xbb8844,
            side: THREE.DoubleSide,
        });

        this._animId = null;
        this._emitters = []; // particle emitters for current object

        // ── Skeleton / animation preview state ──
        this._skinnedSkeleton = null; // THREE.Skeleton (shared across skinned meshes)
        this._skinnedMeshes = []; // current SkinnedMesh children in _group
        this._skinnedRootBones = []; // bone roots added directly to _group
        this._animMixer = null; // THREE.AnimationMixer
        this._animAction = null; // currently playing action
        this._currentBsrDataForAnim = null; // cached BSR data for the animated object
        this._currentObjectLoaderForAnim = null;

        // Mount-point editing state
        this._mountMarker = null;
        this._mountMarkerParent = null;
        this._mountGizmo = null;

        // Reference character for scale comparison
        this._refCharGroup = new THREE.Group();
        this._refCharGroup.name = '__ref_char__';
        this._refCharGroup.visible = false;
        this._scene.add(this._refCharGroup);
        this._refCharLoaded = false;
        this._refCharVisible = false;

        // ── Collision handle system ──
        this._handleGroup = new THREE.Group();
        this._handleGroup.name = '__collision_handles__';
        this._scene.add(this._handleGroup);
        this._handles = []; // { mesh, axis, sign, face }
        this._draggingHandle = null;
        this._dragPlane = new THREE.Plane();
        this._dragOffset = new THREE.Vector3();
        this._raycaster = new THREE.Raycaster();
        this._mouse = new THREE.Vector2();
        this._collisionData = null; // reference to bsrData.collision
        this._onCollisionChange = null; // callback

        this._ptclMoveMode = 'gizmo';
        this._ptclFreeHandle = null;
        this._ptclFreeMaterial = null;
        this._ptclDragging = false;
        this._ptclDragPlane = new THREE.Plane();
        this._ptclDragOffset = new THREE.Vector3();

        this._boundMouseDown = this._onMouseDown.bind(this);
        this._boundMouseMove = this._onMouseMove.bind(this);
        this._boundMouseUp = this._onMouseUp.bind(this);
        this._renderer.domElement.addEventListener('pointerdown', this._boundMouseDown);
        this._renderer.domElement.addEventListener('pointermove', this._boundMouseMove);
        this._renderer.domElement.addEventListener('pointerup', this._boundMouseUp);

        this._resize();
    }

    _resize() {
        const w = this._container.clientWidth;
        const h = this._container.clientHeight;
        if (w === 0 || h === 0) return;
        this._renderer.setSize(w, h);
        this._camera.aspect = w / h;
        this._camera.updateProjectionMatrix();
    }

    /**
     * Load and display an object by its ID.
     */
    async showObject(objID, objectLoader) {
        this.clear();

        const meshes = await objectLoader.retryObject(objID);
        if (!meshes) return false;

        const particleFx = objectLoader._particleCache.get(objID) || null;
        await this._displayMeshesAndParticles(meshes, particleFx, objectLoader);
        return true;
    }

    /**
     * Load and display a BSR or CPD resource by its filesystem path.
     * Used for objects that aren't registered in object.ifo (e.g. mob BSRs).
     */
    async showObjectByPath(resPath, objectLoader, isCPD = false) {
        this.clear();

        const result = isCPD
            ? await objectLoader._loadCPD(resPath)
            : await objectLoader._loadBSR(resPath);
        if (!result || (!result.meshes?.length && !result.particles?.length)) return false;

        for (const m of result.meshes) m.geometry.computeBoundingSphere();

        const particleFx = result.particles?.length
            ? await objectLoader._buildParticleFxList(result.particles, resPath)
            : null;

        await this._displayMeshesAndParticles(result.meshes, particleFx, objectLoader);
        return true;
    }

    /**
     * Unified preview entry point: given parsed BSR data (from parseBSRFull),
     * decide whether to render it as a plain Mesh group or as a SkinnedMesh
     * preview (bind pose), then attach particle FX and fit camera.
     *
     * When the BSR has a skeleton, this is the ONLY path that should be used —
     * playAnimation() can then be called on the already-bound skinned preview
     * without any rebuild.
     */
    async showObjectFromBSRData(bsrData, resPath, objectLoader) {
        this.clear();

        const hasSkeleton = !!(bsrData?.skeleton?.hasSkeleton && bsrData.skeleton.path);

        if (!hasSkeleton) {
            // Non-skeletal BSR: defer to the existing plain-mesh path, which
            // also collects particles via objectLoader._loadBSR (both system-
            // and animation-set particles — fine for props like fires/torches).
            const loaded = await objectLoader._loadBSR(resPath);
            if (!loaded || (!loaded.meshes?.length && !loaded.particles?.length)) return false;
            for (const m of loaded.meshes) m.geometry.computeBoundingSphere();
            const particleFx = loaded.particles?.length
                ? await objectLoader._buildParticleFxList(loaded.particles, resPath)
                : null;
            await this._displayMeshesAndParticles(loaded.meshes, particleFx, objectLoader);
            return true;
        }

        // Skeletal BSR: no particles at bind pose. A mob's particle attachments
        // are keyed per animation (cast/attack/cloak/death...) — attaching
        // them all here would fire every effect at once, which doesn't match
        // what the game shows at idle. A future improvement could wire the
        // AnimationMixer to swap particle sets when a clip starts, but the
        // idle preview should stay clean.
        const particleFx = null;

        // Skeletal BSR: build SkinnedMesh preview in bind pose
        let skin;
        try {
            skin = await loadSkinnedBSR(bsrData, objectLoader);
        } catch (err) {
            console.error('[ObjectPreview] loadSkinnedBSR failed', err);
            return false;
        }
        if (!skin || skin.skinnedMeshes.length === 0) {
            console.warn('[ObjectPreview] No skinned meshes produced');
            return false;
        }

        // Add root bones and skinned meshes to the group. Bind AFTER the group's
        // transform is final (centering step below).
        for (const root of skin.rootBones) this._group.add(root);
        this._skinnedRootBones = skin.rootBones;
        for (const skinned of skin.skinnedMeshes) {
            skinned.geometry.computeBoundingBox();
            skinned.geometry.computeBoundingSphere();
            this._group.add(skinned);
        }

        // Center the rig using the skinned meshes' LOCAL geometry bounds.
        const box = new THREE.Box3();
        for (const skinned of skin.skinnedMeshes) {
            if (skinned.geometry.boundingBox) box.union(skinned.geometry.boundingBox);
        }
        if (!box.isEmpty()) {
            const center = box.getCenter(new THREE.Vector3());
            this._groupCenter = center.clone();
            this._group.position.sub(center);
        }
        this._objectScale = 1.0;
        this._group.scale.set(1, 1, 1);

        // Finalize matrixWorld before bind so three.js captures consistent
        // bindMatrix / bindMatrixInverse pairs.
        this._group.updateMatrixWorld(true);
        for (const skinned of skin.skinnedMeshes) skinned.bind(skin.skeleton);

        this._skinnedMeshes = skin.skinnedMeshes;
        this._skinnedSkeleton = skin.skeleton;
        this._currentBsrDataForAnim = bsrData;
        this._currentObjectLoaderForAnim = objectLoader;

        // Animation mixer is ready to use — playAnimation() will attach clips later.
        this._animMixer = new THREE.AnimationMixer(skin.skinnedMeshes[0]);

        // Attach particle FX to the group (bones + skinned meshes already there)
        if (particleFx) {
            await this._attachParticleFx(particleFx, objectLoader);
        }

        // Ref char + camera fit (same pattern as the plain-mesh path)
        if (!this._refCharLoaded) {
            await this.loadReferenceCharacter(objectLoader);
        }
        if (this._refCharLoaded) {
            this._refCharVisible = true;
            this._refCharGroup.visible = true;
            this._positionRefChar();
        } else {
            this._fitCameraToGroup();
        }

        this._startLoop();
        return true;
    }

    /**
     * Shared particle-attachment helper. Expects an already-built particleFx list
     * (same shape as what _displayMeshesAndParticles consumes).
     */
    async _attachParticleFx(particleFx, objectLoader) {
        for (const fx of particleFx) {
            if (fx.meshPaths) {
                await Promise.all(fx.meshPaths.map((mp) => objectLoader._loadParticleMesh(mp)));
            }
            const texMap = new Map();
            for (const tp of fx.texturePaths) {
                if (tp) {
                    if (!objectLoader._textureCache.has(tp)) {
                        await objectLoader._getMaterial(tp);
                    }
                    const tex = objectLoader._textureCache.get(tp);
                    if (tex) texMap.set(tp, tex);
                }
            }
            const meshGeoMap = new Map();
            if (fx.meshPaths) {
                for (const mp of fx.meshPaths) {
                    const geo = objectLoader._particleMeshCache.get(mp);
                    if (geo) meshGeoMap.set(mp, geo);
                }
            }
            const emitters = createEmittersFromEFP(fx.efpData, texMap, meshGeoMap);
            for (const emitter of emitters) {
                const obj3d = emitter.getObject3D();
                if (fx.attachPos) {
                    obj3d.position.set(fx.attachPos.x || 0, fx.attachPos.y || 0, fx.attachPos.z || 0);
                }
                this._group.add(obj3d);
                this._emitters.push(emitter);
            }
        }
    }

    /**
     * Shared rendering path for object preview: populates `_group` with Three.js
     * meshes from the given per-mesh descriptors and attaches particle emitters
     * built from the (already-resolved) particleFx list.
     */
    async _displayMeshesAndParticles(meshes, particleFx, objectLoader) {
        for (const m of meshes) {
            if (m.ddjPath) await objectLoader._getMaterial(m.ddjPath);
        }

        for (const m of meshes) {
            let mat = (m.ddjPath && objectLoader._materialCache.get(m.ddjPath)) || this._fallback;
            // Clone material for UV animation (TextureSlide)
            if (m.texAni && mat.map) {
                mat = mat.clone();
                mat.map = mat.map.clone();
                mat.map.needsUpdate = true;
                registerUVAnimation(mat, m.texAni.scrollU, m.texAni.scrollV, m.texAni.speedScale);
            }
            this._group.add(new THREE.Mesh(m.geometry, mat));
        }

        if (particleFx) {
            await this._attachParticleFx(particleFx, objectLoader);
        }

        // Fit camera to bounding box
        const box = new THREE.Box3().setFromObject(this._group);
        const center = box.getCenter(new THREE.Vector3());
        this._groupCenter = center.clone(); // store for scale reset

        this._group.position.sub(center);
        this._objectScale = 1.0;

        // Auto-load and show reference character
        if (!this._refCharLoaded) {
            await this.loadReferenceCharacter(objectLoader);
        }
        if (this._refCharLoaded) {
            this._refCharVisible = true;
            this._refCharGroup.visible = true;
            this._positionRefChar();
        } else {
            this._fitCameraToGroup();
        }

        this._startLoop();
    }

    /**
     * Load and display a particle effect on its own.
     * Useful for picker/browser previews where no object mesh is involved.
     */
    async showParticleEffect(efpData, objectLoader, options = {}) {
        this.clear();
        this._refCharVisible = false;
        this._refCharGroup.visible = false;
        this._group.position.set(0, 0, 0);
        this._group.scale.set(1, 1, 1);
        this._objectScale = 1;

        await this.addParticleFromEFP(
            efpData,
            objectLoader,
            options.position || { x: 0, y: 0, z: 0 },
            options.id || '__particle_preview__',
        );

        // Warm up the emitters a little so the preview is visible immediately.
        const warmupSteps = options.warmupSteps ?? 12;
        const warmupDelta = options.warmupDelta ?? 1 / 30;
        for (let i = 0; i < warmupSteps; i++) {
            for (const emitter of this._emitters) emitter.update(warmupDelta);
        }

        const box = new THREE.Box3().setFromObject(this._group);
        if (!box.isEmpty()) {
            const center = box.getCenter(new THREE.Vector3());
            this._group.position.sub(center);

            const size = box.getSize(new THREE.Vector3());
            const radius = Math.max(size.length() / 2, 4);
            this._orbit.target.set(0, 0, 0);
            this._camera.position.set(radius * 1.5, radius * 0.8, radius * 1.5);
            this._camera.lookAt(this._orbit.target);
        } else {
            this._orbit.target.set(0, 0, 0);
            this._camera.position.set(6, 4, 6);
            this._camera.lookAt(0, 0, 0);
        }

        this._orbit.update();
        this._startLoop();
        return true;
    }

    // ── Skeletal Animation Preview ──

    /**
     * Load a .ban animation file and play it on the current animated preview.
     * `banPath` is the resource path as stored in bsrData.animation.entries[i].
     */
    async playAnimation(banPath, objectLoader) {
        if (!this._animMixer || !banPath || !this._skinnedMeshes[0]) return false;

        const clip = await loadAnimationClip(banPath, objectLoader);
        if (!clip) return false;

        // Nuke the entire mixer instead of trying to stop/uncache individual
        // actions. Three.js's AnimationMixer caches every clipAction it has
        // ever created, and across clip switches there have been persistent
        // "multiple animations at once" symptoms — bones animated by a prior
        // clip stay driven even after stop(). The only reliable reset is
        // building a fresh mixer.
        this._animMixer.stopAllAction();
        this._animMixer.uncacheRoot(this._skinnedMeshes[0]);
        this._animAction = null;

        // Reset every bone to its bind-pose local transform, then force a
        // matrixWorld refresh so the reset is reflected this frame instead of
        // waiting for the mixer's first update.
        if (this._skinnedSkeleton) {
            this._skinnedSkeleton.pose();
            for (const root of this._skinnedRootBones) root.updateMatrixWorld(true);
        }

        this._animMixer = new THREE.AnimationMixer(this._skinnedMeshes[0]);

        const action = this._animMixer.clipAction(clip);
        const cyclic = clip.userData?.isCyclic !== false; // default to looping
        action.setLoop(cyclic ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        action.clampWhenFinished = !cyclic;
        action.reset();
        action.play();
        this._animAction = action;
        return true;
    }

    /** Stop the currently playing animation (bones return to bind pose). */
    stopAnimation() {
        this._animAction = null;
        if (this._animMixer && this._skinnedMeshes[0]) {
            this._animMixer.stopAllAction();
            this._animMixer.uncacheRoot(this._skinnedMeshes[0]);
            this._animMixer = new THREE.AnimationMixer(this._skinnedMeshes[0]);
        }
        if (this._skinnedSkeleton) {
            this._skinnedSkeleton.pose();
            for (const root of this._skinnedRootBones) root.updateMatrixWorld(true);
        }
    }

    /**
     * Tear down all skeletal state — used by clear() and when switching back to
     * a regular static object preview.
     */
    _clearSkinnedState() {
        if (this._animAction) {
            this._animAction.stop();
            this._animAction = null;
        }
        if (this._animMixer) {
            this._animMixer.stopAllAction();
            this._animMixer = null;
        }
        // Detach root bones from their parent (the _group) before disposing them;
        // the main `clear()` loop will remove them from _group as part of its child clear.
        for (const m of this._skinnedMeshes) {
            if (m.geometry) m.geometry.dispose();
        }
        this._skinnedMeshes = [];
        this._skinnedRootBones = [];
        if (this._skinnedSkeleton) {
            this._skinnedSkeleton.dispose?.();
            this._skinnedSkeleton = null;
        }
        this._currentBsrDataForAnim = null;
        this._currentObjectLoaderForAnim = null;
    }

    _startLoop() {
        if (this._animId) return;
        if (!this._clock) this._clock = new THREE.Clock();
        this._clock.start();
        const loop = () => {
            this._animId = requestAnimationFrame(loop);
            const delta = this._clock.getDelta();
            this._orbit.update();
            this._resize();
            updateUVAnimations(delta);
            // Update particle emitters
            for (const emitter of this._emitters) emitter.update(delta);
            // Update skeletal animation mixer
            if (this._animMixer) this._animMixer.update(delta);
            this._renderer.render(this._scene, this._camera);
        };
        loop();
    }

    clear() {
        if (this._animId) {
            cancelAnimationFrame(this._animId);
            this._animId = null;
        }
        this.disableParticleGizmo();
        this.hideMountPoint();
        // Dispose particle emitters
        for (const emitter of this._emitters) emitter.dispose();
        this._emitters = [];
        // Tear down skeletal animation state
        this._clearSkinnedState();
        while (this._group.children.length > 0) {
            this._group.remove(this._group.children[0]);
        }
        this._group.position.set(0, 0, 0);
        this._group.rotation.y = 0;
        this._group.scale.set(1, 1, 1);
        this._objectScale = 1.0;
        this._clearHandles();
        this._renderer.render(this._scene, this._camera);
    }

    // ── Public API ──

    setWireframe(enabled) {
        this._group.traverse((child) => {
            if (child.isMesh && child.material) {
                child.material.wireframe = enabled;
            }
        });
    }

    setGrid(enabled) {
        this._gridHelper.visible = enabled;
    }

    /**
     * Add a live particle emitter at a given position (for editing).
     * Returns an id that can be used to update/remove it.
     */
    async addParticleFromEFP(efpData, objectLoader, position, id) {
        // Remove existing emitter with same id
        this.removeParticleById(id);

        const resources = collectEFPResources(efpData);
        const texturePaths = resources.texturePaths.map((path) => 'particles/' + path.toLowerCase());
        const meshPaths = resources.meshPaths.map((path) => 'particles/' + path.toLowerCase());

        // Preload textures
        const texMap = new Map();
        for (const tp of texturePaths) {
            if (tp) {
                if (!objectLoader._textureCache.has(tp)) await objectLoader._getMaterial(tp);
                const tex = objectLoader._textureCache.get(tp);
                if (tex) texMap.set(tp, tex);
            }
        }
        // Preload meshes
        const meshGeoMap = new Map();
        for (const mp of meshPaths) {
            await objectLoader._loadParticleMesh(mp);
            const geo = objectLoader._particleMeshCache.get(mp);
            if (geo) meshGeoMap.set(mp, geo);
        }

        const emitters = createEmittersFromEFP(efpData, texMap, meshGeoMap);
        for (const emitter of emitters) {
            const obj3d = emitter.getObject3D();
            obj3d.position.set(position.x || 0, position.y || 0, position.z || 0);
            emitter._liveEditId = id;
            this._group.add(obj3d);
            this._emitters.push(emitter);
        }
    }

    /** Update position of a live-edit particle by id. */
    updateParticlePosition(id, position) {
        for (const emitter of this._emitters) {
            if (emitter._liveEditId === id) {
                emitter.getObject3D().position.set(position.x || 0, position.y || 0, position.z || 0);
            }
        }
        // Sync active particle move handle if attached to this particle
        if (this._ptclGizmoId === id && this._ptclGizmoAnchor) {
            this._ptclGizmoAnchor.position.set(position.x || 0, position.y || 0, position.z || 0);
        }
        if (this._ptclGizmoId === id && this._ptclFreeHandle) {
            this._ptclFreeHandle.position.set(position.x || 0, position.y || 0, position.z || 0);
        }
    }

    /** Remove particle emitter(s) by live-edit id. */
    removeParticleById(id) {
        if (this._ptclGizmoId === id) this.disableParticleGizmo();
        const toRemove = this._emitters.filter((e) => e._liveEditId === id);
        for (const emitter of toRemove) {
            this._group.remove(emitter.getObject3D());
            emitter.dispose();
        }
        this._emitters = this._emitters.filter((e) => e._liveEditId !== id);
    }

    _updateLiveParticleTargets(id, position) {
        for (const emitter of this._emitters) {
            if (emitter._liveEditId === id) {
                emitter.getObject3D().position.set(position.x || 0, position.y || 0, position.z || 0);
            }
        }
    }

    enableParticleMove(id, mode, onMove) {
        if (mode === 'free') {
            this.enableParticleFreeMove(id, onMove);
            return;
        }
        this.enableParticleGizmo(id, onMove);
    }

    /**
     * Enable a 3D translate gizmo on a live-edit particle.
     * @param {string} id - live-edit particle id
     * @param {function} onMove - callback({x,y,z}) when position changes
     */
    enableParticleGizmo(id, onMove) {
        this.disableParticleGizmo();

        // Find emitter(s) with this id to get initial position
        const emitter = this._emitters.find((e) => e._liveEditId === id);
        if (!emitter) return;

        const pos = emitter.getObject3D().position;

        this._ptclGizmoAnchor = new THREE.Object3D();
        this._ptclGizmoAnchor.position.copy(pos);
        this._group.add(this._ptclGizmoAnchor);

        this._ptclGizmo = new TransformControls(this._camera, this._renderer.domElement);
        this._ptclGizmo.setMode('translate');
        this._ptclGizmo.setSize(0.7);
        this._ptclGizmo.attach(this._ptclGizmoAnchor);
        this._scene.add(this._ptclGizmo.getHelper());

        this._ptclGizmoId = id;
        this._ptclOnMove = onMove;
        this._ptclMoveMode = 'gizmo';

        this._ptclGizmo.addEventListener('dragging-changed', (e) => {
            this._orbit.enabled = !e.value;
            this._orbit.autoRotate = !e.value && this._orbit.autoRotate;
        });

        this._ptclGizmo.addEventListener('change', () => {
            if (!this._ptclGizmoAnchor) return;
            const p = this._ptclGizmoAnchor.position;
            this._updateLiveParticleTargets(id, p);
        });

        this._ptclGizmo.addEventListener('mouseUp', () => {
            if (!this._ptclGizmoAnchor || !this._ptclOnMove) return;
            const p = this._ptclGizmoAnchor.position;
            this._ptclOnMove({ x: p.x, y: p.y, z: p.z });
        });
    }

    enableParticleFreeMove(id, onMove) {
        this.disableParticleGizmo();

        const emitter = this._emitters.find((e) => e._liveEditId === id);
        if (!emitter) return;

        if (!this._ptclFreeMaterial) {
            this._ptclFreeMaterial = new THREE.MeshBasicMaterial({
                color: 0x5aa8ff,
                transparent: true,
                opacity: 0.9,
                depthTest: false,
            });
        }

        this._ptclFreeHandle = new THREE.Mesh(new THREE.SphereGeometry(1.3, 16, 16), this._ptclFreeMaterial.clone());
        this._ptclFreeHandle.renderOrder = 1000;
        this._ptclFreeHandle.position.copy(emitter.getObject3D().position);
        this._ptclFreeHandle.userData.isParticleFreeHandle = true;
        this._group.add(this._ptclFreeHandle);

        this._ptclGizmoId = id;
        this._ptclOnMove = onMove;
        this._ptclMoveMode = 'free';
    }

    disableParticleGizmo() {
        this._ptclDragging = false;
        this._orbit.enabled = true;
        if (this._ptclGizmo) {
            this._ptclGizmo.detach();
            this._scene.remove(this._ptclGizmo.getHelper());
            this._ptclGizmo.dispose();
            this._ptclGizmo = null;
        }
        if (this._ptclGizmoAnchor) {
            this._group.remove(this._ptclGizmoAnchor);
            this._ptclGizmoAnchor = null;
        }
        if (this._ptclFreeHandle) {
            this._group.remove(this._ptclFreeHandle);
            this._ptclFreeHandle.geometry.dispose();
            this._ptclFreeHandle.material.dispose();
            this._ptclFreeHandle = null;
        }
        this._ptclGizmoId = null;
        this._ptclOnMove = null;
    }

    // ─── Mount Point (saddle) ───
    //
    // Two coexisting visual states:
    //   1. "Marker mode" — a small golden sphere + axes helper parented to the
    //      saddle bone (or placed at an explicit world transform when adding a
    //      new one). Follows animations.
    //   2. "Edit mode"   — the marker is detached from the bone and attached
    //      to a TransformControls gizmo so the user can drag/rotate it.

    /**
     * Show a marker at the given bone, or at a free world transform.
     * Pass `bone` to parent the marker to a bone in the current skinned
     * skeleton (it'll follow animations). Pass `worldTransform` instead to
     * place a free marker (used when adding a brand-new mount point that
     * has no bone yet).
     */
    showMountPoint({ bone = null, worldTransform = null } = {}) {
        this.hideMountPoint();
        const marker = this._buildMountMarker();
        if (bone) {
            bone.add(marker);
            this._mountMarkerParent = bone;
        } else if (worldTransform) {
            marker.position.set(worldTransform.position.x, worldTransform.position.y, worldTransform.position.z);
            if (worldTransform.quaternion) {
                marker.quaternion.set(
                    worldTransform.quaternion.x,
                    worldTransform.quaternion.y,
                    worldTransform.quaternion.z,
                    worldTransform.quaternion.w,
                );
            }
            this._group.add(marker);
            this._mountMarkerParent = this._group;
        } else {
            this._group.add(marker);
            this._mountMarkerParent = this._group;
        }
        this._mountMarker = marker;
    }

    hideMountPoint() {
        this.disableMountPointEdit();
        if (this._mountMarker) {
            this._mountMarker.parent?.remove(this._mountMarker);
            this._mountMarker.traverse((o) => {
                if (o.geometry) o.geometry.dispose();
                if (o.material) o.material.dispose();
            });
            this._mountMarker = null;
            this._mountMarkerParent = null;
        }
    }

    _buildMountMarker() {
        const group = new THREE.Group();
        group.userData.isMountMarker = true;
        // Renders on top of skin so the user can always see it.
        const sphere = new THREE.Mesh(
            new THREE.SphereGeometry(2.5, 16, 12),
            new THREE.MeshBasicMaterial({ color: 0xffc400, depthTest: false, transparent: true, opacity: 0.95 }),
        );
        sphere.renderOrder = 999;
        group.add(sphere);
        const axes = new THREE.AxesHelper(8);
        axes.material.depthTest = false;
        axes.material.transparent = true;
        axes.renderOrder = 1000;
        group.add(axes);
        return group;
    }

    /**
     * Move the existing marker into "edit mode": detach from any bone parent,
     * place it at its current world transform inside the scene, attach
     * TransformControls. Calls onChange continuously while dragging and
     * onCommit on mouseUp with the final world transform.
     */
    enableMountPointEdit({ mode = 'translate', onChange = null, onCommit = null } = {}) {
        if (!this._mountMarker) return;
        // Detach from bone: capture current worldMatrix, reparent to scene at
        // the same world transform. The gizmo only handles unparented anchors
        // reliably (otherwise the gizmo helper drags relative to the parent).
        this._mountMarker.updateMatrixWorld(true);
        const worldPos = new THREE.Vector3();
        const worldQuat = new THREE.Quaternion();
        const worldScale = new THREE.Vector3();
        this._mountMarker.matrixWorld.decompose(worldPos, worldQuat, worldScale);
        this._mountMarker.parent?.remove(this._mountMarker);
        this._mountMarker.position.copy(worldPos);
        this._mountMarker.quaternion.copy(worldQuat);
        this._mountMarker.scale.copy(worldScale);
        this._scene.add(this._mountMarker);
        this._mountMarkerParent = this._scene;

        this._mountGizmo = new TransformControls(this._camera, this._renderer.domElement);
        this._mountGizmo.setMode(mode);
        this._mountGizmo.setSize(0.9);
        this._mountGizmo.attach(this._mountMarker);
        this._scene.add(this._mountGizmo.getHelper());

        this._mountGizmo.addEventListener('dragging-changed', (e) => {
            this._orbit.enabled = !e.value;
            this._orbit.autoRotate = !e.value && this._orbit.autoRotate;
        });
        this._mountGizmo.addEventListener('change', () => {
            if (!this._mountMarker || !onChange) return;
            const p = this._mountMarker.position;
            const q = this._mountMarker.quaternion;
            onChange({
                position: { x: p.x, y: p.y, z: p.z },
                quaternion: { x: q.x, y: q.y, z: q.z, w: q.w },
            });
        });
        this._mountGizmo.addEventListener('mouseUp', () => {
            if (!this._mountMarker || !onCommit) return;
            const p = this._mountMarker.position;
            const q = this._mountMarker.quaternion;
            onCommit({
                position: { x: p.x, y: p.y, z: p.z },
                quaternion: { x: q.x, y: q.y, z: q.z, w: q.w },
            });
        });
    }

    setMountPointGizmoMode(mode) {
        if (this._mountGizmo) this._mountGizmo.setMode(mode);
    }

    disableMountPointEdit() {
        if (this._mountGizmo) {
            this._mountGizmo.detach();
            this._scene.remove(this._mountGizmo.getHelper());
            this._mountGizmo.dispose();
            this._mountGizmo = null;
        }
    }

    /**
     * Convert a world-space transform (as produced by the gizmo) into a
     * world transform expressed in the editor group's local space — which is
     * what we want to feed into upsertSaddleBone (BSK stores world bind-pose
     * transforms relative to the model's own origin, not the scene's).
     */
    worldToGroupLocal({ position, quaternion }) {
        if (!this._group) return { position, quaternion };
        this._group.updateMatrixWorld(true);
        const inv = new THREE.Matrix4().copy(this._group.matrixWorld).invert();
        const v = new THREE.Vector3(position.x, position.y, position.z).applyMatrix4(inv);
        const groupQuat = new THREE.Quaternion();
        this._group.getWorldQuaternion(groupQuat);
        const localQuat = groupQuat.clone().invert().multiply(
            new THREE.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w),
        );
        return {
            position: { x: v.x, y: v.y, z: v.z },
            quaternion: { x: localQuat.x, y: localQuat.y, z: localQuat.z, w: localQuat.w },
        };
    }

    /**
     * Find a bone by name in the currently-loaded skinned skeleton.
     * Case-insensitive (SRO data inconsistency precedent).
     */
    findSkeletonBone(name) {
        if (!this._skinnedSkeleton?.bones?.length) return null;
        const lower = name.toLowerCase();
        return this._skinnedSkeleton.bones.find((b) => b.name.toLowerCase() === lower) || null;
    }

    /** Names of all bones in the current skinned skeleton, in declaration order. */
    listSkeletonBoneNames() {
        return this._skinnedSkeleton?.bones?.map((b) => b.name) || [];
    }

    /**
     * Load the reference character model (call once, reused across showObject calls).
     */
    async loadReferenceCharacter(objectLoader) {
        if (this._refCharLoaded) return;
        const charPaths = ['res/char/china/chinawoman_assassin.bsr', 'res/char/china/chinaman_warrior.bsr'];
        for (const charPath of charPaths) {
            try {
                const buf = await objectLoader._readFile(charPath);
                if (!buf) continue;
                const bsr = parseBSR(buf);
                if (bsr.meshPaths.length === 0) continue;
                const matMap = await objectLoader._buildMaterialMap(bsr.materialPaths);
                for (const meshPath of bsr.meshPaths) {
                    const bmsBuf = await objectLoader._readFile(meshPath);
                    if (!bmsBuf) continue;
                    const bms = parseBMS(bmsBuf);
                    if (bms.vertexCount === 0) continue;
                    const geo = new THREE.BufferGeometry();
                    geo.setAttribute('position', new THREE.BufferAttribute(bms.positions, 3));
                    geo.setAttribute('normal', new THREE.BufferAttribute(bms.normals, 3));
                    geo.setAttribute('uv', new THREE.BufferAttribute(bms.uvs, 2));
                    geo.setIndex(new THREE.BufferAttribute(bms.indices, 1));
                    const ddjPath = matMap.get((bms.material || '').toLowerCase()) || null;
                    const mat = await objectLoader._getMaterial(ddjPath);
                    this._refCharGroup.add(new THREE.Mesh(geo, mat || this._fallback));
                }
                this._refCharLoaded = true;
                // Mirror X like game objects
                this._refCharGroup.scale.x = -1;
                return;
            } catch (e) {
                /* try next */
            }
        }
    }

    /**
     * Toggle the reference character visibility. Returns new state.
     */
    toggleReferenceCharacter() {
        this._refCharVisible = !this._refCharVisible;
        this._refCharGroup.visible = this._refCharVisible;
        if (this._refCharVisible) this._positionRefChar();
        return this._refCharVisible;
    }

    setReferenceCharacter(visible) {
        this._refCharVisible = visible;
        this._refCharGroup.visible = visible;
        if (visible) this._positionRefChar();
    }

    _positionRefChar() {
        if (!this._refCharLoaded) return;
        // Place the character next to the object, standing on the same ground plane
        const objBox = new THREE.Box3().setFromObject(this._group);
        const objSize = objBox.getSize(new THREE.Vector3());
        const objCenter = objBox.getCenter(new THREE.Vector3());
        // Compute character bounds at scale=1 (ref char is never scaled)
        const charBox = new THREE.Box3().setFromObject(this._refCharGroup);
        const charSize = charBox.getSize(new THREE.Vector3());
        const gap = Math.max(objSize.x * 0.2, charSize.x * 0.3, 3);
        this._refCharGroup.position.set(
            objCenter.x + objSize.x / 2 + gap + charSize.x / 2,
            objBox.min.y - charBox.min.y, // align feet
            objCenter.z,
        );
        // Refit camera to include both
        this._fitCameraToGroup();
    }

    /**
     * Set the preview object's uniform scale (for visual comparison).
     */
    setObjectScale(scale) {
        this._objectScale = scale;
        // Apply scale (keep X=-1 mirror for Silkroad convention)
        this._group.scale.set(-scale, scale, scale);
        // Reposition ref char to match new object size
        if (this._refCharVisible && this._refCharLoaded) {
            this._positionRefChar();
        }
    }

    getObjectScale() {
        return this._objectScale || 1.0;
    }

    _fitCameraToGroup() {
        // Orbit always centers on the main object, not the ref char
        const objBox = new THREE.Box3().setFromObject(this._group);
        const objCenter = objBox.getCenter(new THREE.Vector3());

        // Compute visible radius including ref char for camera distance
        const visBox = objBox.clone();
        if (this._refCharVisible && this._refCharLoaded) {
            visBox.expandByObject(this._refCharGroup);
        }
        const visSize = visBox.getSize(new THREE.Vector3());
        const radius = visSize.length() / 2 || 5;

        this._orbit.target.copy(objCenter);
        this._camera.position.set(objCenter.x + radius * 1.5, objCenter.y + radius * 0.8, objCenter.z + radius * 1.5);
        this._camera.lookAt(objCenter);
        this._orbit.update();
    }

    toggleRotation() {
        this._orbit.autoRotate = !this._orbit.autoRotate;
        return this._orbit.autoRotate;
    }

    setAutoRotate(enabled) {
        this._orbit.autoRotate = !!enabled;
    }

    resetCamera() {
        this._group.rotation.y = 0;
        if (this._refCharVisible && this._refCharLoaded) {
            this._positionRefChar();
        } else {
            this._fitCameraToGroup();
        }
    }

    // ── Collision Handles ──

    /**
     * Enable interactive collision editing.
     * @param {object} collisionData - reference to bsrData.collision (bbMin/bbMax)
     * @param {THREE.Vector3} groupOffset - the group.position offset (to translate handles)
     * @param {function} onChange - callback when collision values change
     */
    enableCollisionHandles(collisionData, onChange) {
        this._collisionData = collisionData;
        this._onCollisionChange = onChange;
        this._orbit.autoRotate = false; // stop rotation for editing
        this._rebuildHandles();
    }

    disableCollisionHandles() {
        this._collisionData = null;
        this._onCollisionChange = null;
        this._clearHandles();
    }

    _clearHandles() {
        while (this._handleGroup.children.length > 0) {
            const c = this._handleGroup.children[0];
            c.geometry?.dispose();
            c.material?.dispose();
            this._handleGroup.remove(c);
        }
        this._handles = [];
        this._draggingHandle = null;
    }

    _rebuildHandles() {
        this._clearHandles();
        if (!this._collisionData) return;

        const c = this._collisionData;
        const off = this._group.position; // offset applied when centering

        // 6 face handles: +X, -X, +Y, -Y, +Z, -Z
        const faces = [
            { axis: 'x', sign: +1, color: 0xff4444 }, // +X = red
            { axis: 'x', sign: -1, color: 0xff4444 }, // -X = red
            { axis: 'y', sign: +1, color: 0x44ff44 }, // +Y = green
            { axis: 'y', sign: -1, color: 0x44ff44 }, // -Y = green
            { axis: 'z', sign: +1, color: 0x4488ff }, // +Z = blue
            { axis: 'z', sign: -1, color: 0x4488ff }, // -Z = blue
        ];

        const boxSize = new THREE.Vector3(c.bbMax.x - c.bbMin.x, c.bbMax.y - c.bbMin.y, c.bbMax.z - c.bbMin.z);
        const handleSize = Math.max(0.3, boxSize.length() * 0.03);

        for (const f of faces) {
            const geo = new THREE.BoxGeometry(handleSize, handleSize, handleSize);
            const mat = new THREE.MeshBasicMaterial({
                color: f.color,
                transparent: true,
                opacity: 0.8,
                depthTest: false,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.renderOrder = 999;
            mesh.userData = { isHandle: true, axis: f.axis, sign: f.sign };

            this._positionHandle(mesh, f.axis, f.sign, c, off);
            this._handleGroup.add(mesh);
            this._handles.push({ mesh, axis: f.axis, sign: f.sign });
        }
    }

    _positionHandle(mesh, axis, sign, c, off) {
        const cx = (c.bbMin.x + c.bbMax.x) / 2 + off.x;
        const cy = (c.bbMin.y + c.bbMax.y) / 2 + off.y;
        const cz = (c.bbMin.z + c.bbMax.z) / 2 + off.z;

        let x = cx,
            y = cy,
            z = cz;
        if (axis === 'x') x = (sign > 0 ? c.bbMax.x : c.bbMin.x) + off.x;
        if (axis === 'y') y = (sign > 0 ? c.bbMax.y : c.bbMin.y) + off.y;
        if (axis === 'z') z = (sign > 0 ? c.bbMax.z : c.bbMin.z) + off.z;

        mesh.position.set(x, y, z);
    }

    _updateHandlePositions() {
        if (!this._collisionData) return;
        const c = this._collisionData;
        const off = this._group.position;
        for (const h of this._handles) {
            this._positionHandle(h.mesh, h.axis, h.sign, c, off);
        }
    }

    // ── Mouse interaction ──

    _getMouseNDC(event) {
        const rect = this._renderer.domElement.getBoundingClientRect();
        return new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
    }

    // ── NavMesh Editing ──

    /**
     * Enable navmesh editing mode.
     * @param {object} navData - { vertices: [{x,y,z}], cells: [{v0,v1,v2,flag}], outlineEdges, inlineEdges }
     * @param {function} onChange - callback when the selection or the navmesh changes;
     *   called with `true` only when navData itself was edited
     */
    enableNavMeshEditor(navData, onChange, colors = null) {
        this._navData = navData;
        this._onNavChange = onChange;
        this._navColors = colors || {
            face: [0.2, 0.7, 0.3],
            faceSelected: [1.0, 0.5, 0.2],
            edge: 0x44ffaa,
            vertex: 0x44ff44,
            selected: 0xff4444,
            building: 0xffff44,
        };
        this._navTool = 'select'; // select | move | addVertex | addTriangle | delete
        this._navSelectedVerts = new Set();
        this._navSelectedCell = -1;
        this._navTriangleVerts = []; // for addTriangle tool: collect 3 clicks
        this._navDragging = false;
        this._orbit.autoRotate = false;

        // Create navmesh scene group
        this._navGroup = new THREE.Group();
        this._navGroup.name = '__navmesh__';
        this._scene.add(this._navGroup);

        // Gizmo for vertex movement
        this._navGizmo = new TransformControls(this._camera, this._renderer.domElement);
        this._navGizmo.setMode('translate');
        this._navGizmo.setSize(0.6);
        this._navGizmoAnchor = new THREE.Object3D();
        this._navGizmoAnchor.name = '__nav_gizmo_anchor__';
        this._scene.add(this._navGizmoAnchor);
        this._scene.add(this._navGizmo.getHelper());
        this._navGizmo.addEventListener('dragging-changed', (e) => {
            this._orbit.enabled = !e.value;
        });
        this._navGizmo.addEventListener('change', () => {
            if (!this._navGizmoAttached || this._navSelectedVerts.size === 0) return;
            const pos = this._navGizmoAnchor.position;
            if (this._navGizmoPrevPos) {
                const dx = pos.x - this._navGizmoPrevPos.x;
                const dy = pos.y - this._navGizmoPrevPos.y;
                const dz = pos.z - this._navGizmoPrevPos.z;
                if (dx === 0 && dy === 0 && dz === 0) return;
                for (const vi of this._navSelectedVerts) {
                    this._navData.vertices[vi].x += dx;
                    this._navData.vertices[vi].y += dy;
                    this._navData.vertices[vi].z += dz;
                }
                // Live update: move dot meshes without full rebuild
                const off = this._group.position;
                if (this._navGroup) {
                    for (const child of this._navGroup.children) {
                        if (child.userData.isNavVertex && this._navSelectedVerts.has(child.userData.vertexIndex)) {
                            const v = this._navData.vertices[child.userData.vertexIndex];
                            child.position.set(v.x + off.x, v.y + off.y, v.z + off.z);
                        }
                    }
                }
            }
            this._navGizmoPrevPos = pos.clone();
            this._navGizmoDirty = true;
        });
        this._navGizmo.addEventListener('mouseUp', () => {
            const moved = this._navGizmoDirty;
            if (moved) {
                this._rebuildNavMesh();
                this._navGizmoDirty = false;
            }
            if (this._onNavChange) this._onNavChange(moved);
        });
        this._navGizmoAttached = false;
        this._navGizmoPrevPos = null;

        this._rebuildNavMesh();
    }

    disableNavMeshEditor() {
        this._navData = null;
        this._onNavChange = null;
        this._navSelectedVerts = new Set();
        this._navSelectedCell = -1;
        this._navTriangleVerts = [];
        this._detachNavGizmo();
        if (this._navGizmo) {
            this._scene.remove(this._navGizmo.getHelper());
            this._navGizmo.dispose();
            this._navGizmo = null;
        }
        if (this._navGizmoAnchor) {
            this._scene.remove(this._navGizmoAnchor);
            this._navGizmoAnchor = null;
        }
        if (this._navGroup) {
            this._navGroup.traverse((c) => {
                c.geometry?.dispose();
                c.material?.dispose();
            });
            this._scene.remove(this._navGroup);
            this._navGroup = null;
        }
    }

    setNavTool(tool) {
        this._navTool = tool;
        this._navTriangleVerts = [];
        this._navSelectedVerts.clear();
        this._navSelectedCell = -1;
        this._detachNavGizmo();
        this._rebuildNavMesh();
    }

    _attachNavGizmo() {
        if (!this._navGizmo || !this._navGizmoAnchor || this._navSelectedVerts.size === 0) {
            this._detachNavGizmo();
            return;
        }
        // Position at centroid of selected vertices
        const off = this._group.position;
        let cx = 0,
            cy = 0,
            cz = 0,
            n = 0;
        for (const vi of this._navSelectedVerts) {
            const v = this._navData.vertices[vi];
            if (!v) continue;
            cx += v.x + off.x;
            cy += v.y + off.y;
            cz += v.z + off.z;
            n++;
        }
        if (n === 0) {
            this._detachNavGizmo();
            return;
        }
        this._navGizmoAnchor.position.set(cx / n, cy / n, cz / n);
        this._navGizmoPrevPos = this._navGizmoAnchor.position.clone();
        if (!this._navGizmoAttached) {
            this._navGizmo.attach(this._navGizmoAnchor);
            this._navGizmoAttached = true;
        }
    }

    _detachNavGizmo() {
        if (this._navGizmo && this._navGizmoAttached) {
            this._navGizmo.detach();
            this._navGizmoAttached = false;
            this._navGizmoPrevPos = null;
        }
    }

    _rebuildNavMesh() {
        if (!this._navGroup || !this._navData) return;

        // Clear old
        while (this._navGroup.children.length > 0) {
            const c = this._navGroup.children[0];
            c.geometry?.dispose();
            c.material?.dispose();
            this._navGroup.remove(c);
        }

        const nd = this._navData;
        const off = this._group.position;

        // 1. Triangle faces (semi-transparent)
        if (nd.cells.length > 0 && nd.vertices.length > 0) {
            const positions = [];
            const colors = [];
            // Cells with a missing vertex are skipped, so a face index is not
            // always a cell index.
            const faceToCell = [];
            for (let ci = 0; ci < nd.cells.length; ci++) {
                const c = nd.cells[ci];
                const v0 = nd.vertices[c.v0],
                    v1 = nd.vertices[c.v1],
                    v2 = nd.vertices[c.v2];
                if (!v0 || !v1 || !v2) continue;
                faceToCell.push(ci);
                positions.push(
                    v0.x + off.x,
                    v0.y + off.y,
                    v0.z + off.z,
                    v1.x + off.x,
                    v1.y + off.y,
                    v1.z + off.z,
                    v2.x + off.x,
                    v2.y + off.y,
                    v2.z + off.z,
                );
                const sel = ci === this._navSelectedCell;
                const clr = sel ? this._navColors.faceSelected : this._navColors.face;
                const r = clr[0],
                    g = clr[1],
                    b = clr[2];
                colors.push(r, g, b, r, g, b, r, g, b);
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
            geo.computeVertexNormals();
            const mat = new THREE.MeshBasicMaterial({
                vertexColors: true,
                transparent: true,
                opacity: 0.35,
                side: THREE.DoubleSide,
                depthWrite: false,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.renderOrder = 10;
            mesh.userData.isNavFaces = true;
            mesh.userData.faceToCell = faceToCell;
            this._navGroup.add(mesh);
        }

        // 2. Edges (wireframe lines)
        if (nd.cells.length > 0 && nd.vertices.length > 0) {
            const linePos = [];
            for (const c of nd.cells) {
                const v0 = nd.vertices[c.v0],
                    v1 = nd.vertices[c.v1],
                    v2 = nd.vertices[c.v2];
                if (!v0 || !v1 || !v2) continue;
                linePos.push(
                    v0.x + off.x,
                    v0.y + off.y,
                    v0.z + off.z,
                    v1.x + off.x,
                    v1.y + off.y,
                    v1.z + off.z,
                    v1.x + off.x,
                    v1.y + off.y,
                    v1.z + off.z,
                    v2.x + off.x,
                    v2.y + off.y,
                    v2.z + off.z,
                    v2.x + off.x,
                    v2.y + off.y,
                    v2.z + off.z,
                    v0.x + off.x,
                    v0.y + off.y,
                    v0.z + off.z,
                );
            }
            const lineGeo = new THREE.BufferGeometry();
            lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
            const lineMat = new THREE.LineBasicMaterial({
                color: this._navColors.edge,
                transparent: true,
                opacity: 0.7,
                depthTest: false,
            });
            const lines = new THREE.LineSegments(lineGeo, lineMat);
            lines.renderOrder = 11;
            this._navGroup.add(lines);
        }

        // 3. Vertex dots (spheres)
        const dotSize = this._getNavDotSize();
        for (let i = 0; i < nd.vertices.length; i++) {
            const v = nd.vertices[i];
            const geo = new THREE.SphereGeometry(dotSize, 8, 8);
            const selected = this._navSelectedVerts.has(i);
            const inTriBuild = this._navTriangleVerts.includes(i);
            const color = inTriBuild
                ? this._navColors.building
                : selected
                  ? this._navColors.selected
                  : this._navColors.vertex;
            const mat = new THREE.MeshBasicMaterial({ color, depthTest: false });
            const dot = new THREE.Mesh(geo, mat);
            dot.position.set(v.x + off.x, v.y + off.y, v.z + off.z);
            dot.renderOrder = 12;
            dot.userData = { isNavVertex: true, vertexIndex: i };
            this._navGroup.add(dot);
        }
    }

    _getNavDotSize() {
        const box = new THREE.Box3().setFromObject(this._group);
        const size = box.getSize(new THREE.Vector3());
        return Math.max(0.05, size.length() * 0.005);
    }

    // Override mouse handlers to support navmesh editing
    _onMouseDown(event) {
        if (this._ptclMoveMode === 'free' && this._ptclFreeHandle) {
            if (event.button !== 0) return;

            this._mouse.copy(this._getMouseNDC(event));
            this._raycaster.setFromCamera(this._mouse, this._camera);

            const hits = this._raycaster.intersectObject(this._ptclFreeHandle, false);
            if (hits.length > 0) {
                event.stopPropagation();
                this._renderer.domElement.setPointerCapture(event.pointerId);

                this._ptclDragging = true;
                this._orbit.enabled = false;

                const camDir = new THREE.Vector3();
                this._camera.getWorldDirection(camDir);
                this._ptclDragPlane.setFromNormalAndCoplanarPoint(camDir, this._ptclFreeHandle.position.clone());

                const point = new THREE.Vector3();
                this._raycaster.ray.intersectPlane(this._ptclDragPlane, point);
                if (point) this._ptclDragOffset.copy(this._ptclFreeHandle.position).sub(point);

                this._ptclFreeHandle.material.opacity = 1.0;
                this._ptclFreeHandle.scale.setScalar(1.15);
                return;
            }
        }

        // NavMesh editing takes priority
        if (this._navData && this._navGroup) {
            if (event.button !== 0) return;
            this._mouse.copy(this._getMouseNDC(event));
            this._raycaster.setFromCamera(this._mouse, this._camera);

            const tool = this._navTool;

            if (tool === 'select' || tool === 'move' || tool === 'delete') {
                // Try to hit a vertex dot first
                const dots = this._navGroup.children.filter((c) => c.userData.isNavVertex);
                const hits = this._raycaster.intersectObjects(dots, false);
                if (hits.length > 0) {
                    const vi = hits[0].object.userData.vertexIndex;
                    event.stopPropagation();

                    if (tool === 'select' || tool === 'move') {
                        if (event.shiftKey) {
                            if (this._navSelectedVerts.has(vi)) this._navSelectedVerts.delete(vi);
                            else this._navSelectedVerts.add(vi);
                        } else {
                            this._navSelectedVerts.clear();
                            this._navSelectedVerts.add(vi);
                        }
                        this._rebuildNavMesh();
                        this._attachNavGizmo();
                        if (this._onNavChange) this._onNavChange();
                        return;
                    }

                    if (tool === 'delete') {
                        this._deleteVertex(vi);
                        this._rebuildNavMesh();
                        if (this._onNavChange) this._onNavChange(true);
                        return;
                    }
                }

                // Try to hit a triangle face
                if (tool === 'select' || tool === 'delete') {
                    const faces = this._navGroup.children.filter((c) => c.userData.isNavFaces);
                    const faceHits = this._raycaster.intersectObjects(faces, false);
                    if (faceHits.length > 0) {
                        event.stopPropagation();
                        const faceToCell = faceHits[0].object.userData.faceToCell;
                        const faceIdx = faceToCell?.[Math.floor(faceHits[0].faceIndex)] ?? -1;
                        if (faceIdx < 0) return;
                        if (tool === 'select') {
                            this._navSelectedCell = this._navSelectedCell === faceIdx ? -1 : faceIdx;
                            this._navSelectedVerts.clear();
                            this._detachNavGizmo();
                            this._rebuildNavMesh();
                            if (this._onNavChange) this._onNavChange();
                        } else if (tool === 'delete') {
                            this._deleteNavCells(new Set([faceIdx]));
                            this._navSelectedCell = -1;
                            this._rebuildNavMesh();
                            if (this._onNavChange) this._onNavChange(true);
                        }
                        return;
                    }
                }
            }

            if (tool === 'addVertex') {
                // Place vertex at intersection with a horizontal plane at the mesh center
                event.stopPropagation();
                const box = new THREE.Box3().setFromObject(this._group);
                const centerY = box.getCenter(new THREE.Vector3()).y;
                const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -centerY);
                const point = new THREE.Vector3();
                if (this._raycaster.ray.intersectPlane(plane, point)) {
                    const off = this._group.position;
                    this._navData.vertices.push({
                        x: point.x - off.x,
                        y: point.y - off.y,
                        z: point.z - off.z,
                    });
                    this._rebuildNavMesh();
                    if (this._onNavChange) this._onNavChange(true);
                }
                return;
            }

            if (tool === 'addTriangle') {
                // Click on existing vertices to build a triangle
                const dots = this._navGroup.children.filter((c) => c.userData.isNavVertex);
                const hits = this._raycaster.intersectObjects(dots, false);
                if (hits.length > 0) {
                    event.stopPropagation();
                    const vi = hits[0].object.userData.vertexIndex;
                    if (!this._navTriangleVerts.includes(vi)) {
                        this._navTriangleVerts.push(vi);
                        if (this._navTriangleVerts.length === 3) {
                            const [a, b, c] = this._navTriangleVerts;
                            this._addNavCell(a, b, c);
                            this._navTriangleVerts = [];
                            if (this._onNavChange) this._onNavChange(true);
                        }
                        this._rebuildNavMesh();
                    }
                }
                return;
            }

            return; // Don't fall through to collision handles
        }

        // Collision handles
        if (!this._collisionData || this._handles.length === 0) return;
        if (event.button !== 0) return;

        this._mouse.copy(this._getMouseNDC(event));
        this._raycaster.setFromCamera(this._mouse, this._camera);

        const meshes = this._handles.map((h) => h.mesh);
        const intersects = this._raycaster.intersectObjects(meshes, false);
        if (intersects.length === 0) return;

        event.stopPropagation();
        this._renderer.domElement.setPointerCapture(event.pointerId);

        const hit = intersects[0].object;
        const handle = this._handles.find((h) => h.mesh === hit);
        if (!handle) return;

        this._draggingHandle = handle;
        this._orbit.enabled = false;

        const camDir = new THREE.Vector3();
        this._camera.getWorldDirection(camDir);

        const axisVec = new THREE.Vector3(
            handle.axis === 'x' ? 1 : 0,
            handle.axis === 'y' ? 1 : 0,
            handle.axis === 'z' ? 1 : 0,
        );

        let planeNormal = new THREE.Vector3().crossVectors(axisVec, camDir).cross(axisVec).normalize();
        if (planeNormal.lengthSq() < 0.001) {
            planeNormal = new THREE.Vector3(0, 1, 0);
        }

        this._dragPlane.setFromNormalAndCoplanarPoint(planeNormal, hit.position.clone());
        const point = new THREE.Vector3();
        this._raycaster.ray.intersectPlane(this._dragPlane, point);
        if (point) this._dragOffset.copy(hit.position).sub(point);

        hit.material.opacity = 1.0;
        hit.scale.setScalar(1.4);
    }

    _onMouseMove(event) {
        if (this._ptclDragging && this._ptclFreeHandle && this._ptclGizmoId) {
            this._renderer.domElement.style.cursor = 'grabbing';
            this._mouse.copy(this._getMouseNDC(event));
            this._raycaster.setFromCamera(this._mouse, this._camera);

            const point = new THREE.Vector3();
            if (!this._raycaster.ray.intersectPlane(this._ptclDragPlane, point)) return;
            point.add(this._ptclDragOffset);

            this._ptclFreeHandle.position.copy(point);
            this._updateLiveParticleTargets(this._ptclGizmoId, point);
            return;
        }

        if (this._ptclMoveMode === 'free' && this._ptclFreeHandle) {
            this._mouse.copy(this._getMouseNDC(event));
            this._raycaster.setFromCamera(this._mouse, this._camera);
            const hits = this._raycaster.intersectObject(this._ptclFreeHandle, false);

            this._ptclFreeHandle.material.opacity = hits.length > 0 ? 1.0 : 0.9;
            this._ptclFreeHandle.scale.setScalar(hits.length > 0 ? 1.08 : 1);
            if (hits.length > 0) {
                this._renderer.domElement.style.cursor = 'grab';
                return;
            }
        }

        // NavMesh hover
        if (this._navData && this._navGroup && !this._draggingHandle) {
            this._mouse.copy(this._getMouseNDC(event));
            this._raycaster.setFromCamera(this._mouse, this._camera);
            const dots = this._navGroup.children.filter((c) => c.userData.isNavVertex);
            const hits = this._raycaster.intersectObjects(dots, false);
            this._renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : '';
            return;
        }

        if (!this._draggingHandle) {
            // Collision handle hover
            if (!this._collisionData || this._handles.length === 0) {
                this._renderer.domElement.style.cursor = '';
                return;
            }
            this._mouse.copy(this._getMouseNDC(event));
            this._raycaster.setFromCamera(this._mouse, this._camera);
            const meshes = this._handles.map((h) => h.mesh);
            const intersects = this._raycaster.intersectObjects(meshes, false);
            this._renderer.domElement.style.cursor = intersects.length > 0 ? 'grab' : '';

            for (const h of this._handles) {
                h.mesh.material.opacity = 0.8;
                h.mesh.scale.setScalar(1);
            }
            if (intersects.length > 0) {
                intersects[0].object.material.opacity = 1.0;
                intersects[0].object.scale.setScalar(1.2);
            }
            return;
        }

        this._renderer.domElement.style.cursor = 'grabbing';
        this._mouse.copy(this._getMouseNDC(event));
        this._raycaster.setFromCamera(this._mouse, this._camera);

        const point = new THREE.Vector3();
        if (!this._raycaster.ray.intersectPlane(this._dragPlane, point)) return;
        point.add(this._dragOffset);

        const h = this._draggingHandle;
        const c = this._collisionData;
        const off = this._group.position;
        const newVal = point[h.axis] - off[h.axis];

        if (h.sign > 0) {
            c.bbMax[h.axis] = Math.max(c.bbMin[h.axis] + 0.1, newVal);
            c.bbMax2[h.axis] = c.bbMax[h.axis];
        } else {
            c.bbMin[h.axis] = Math.min(c.bbMax[h.axis] - 0.1, newVal);
            c.bbMin2[h.axis] = c.bbMin[h.axis];
        }

        this._updateHandlePositions();
        if (this._onCollisionChange) this._onCollisionChange();
    }

    _onMouseUp(event) {
        if (this._ptclDragging) {
            this._renderer.domElement.releasePointerCapture(event.pointerId);
            this._ptclDragging = false;
            this._orbit.enabled = true;
            this._renderer.domElement.style.cursor = '';

            if (this._ptclFreeHandle) {
                this._ptclFreeHandle.material.opacity = 0.9;
                this._ptclFreeHandle.scale.setScalar(1);
            }

            if (this._ptclFreeHandle && this._ptclOnMove) {
                const p = this._ptclFreeHandle.position;
                this._ptclOnMove({ x: p.x, y: p.y, z: p.z });
            }
            return;
        }

        if (!this._draggingHandle) return;

        this._renderer.domElement.releasePointerCapture(event.pointerId);
        this._draggingHandle.mesh.material.opacity = 0.8;
        this._draggingHandle.mesh.scale.setScalar(1);
        this._draggingHandle = null;
        this._orbit.enabled = true;
        this._renderer.domElement.style.cursor = '';
    }

    _deleteVertex(vi) {
        const nd = this._navData;
        const touching = new Set();
        nd.cells.forEach((c, ci) => {
            if (c.v0 === vi || c.v1 === vi || c.v2 === vi) touching.add(ci);
        });
        this._deleteNavCells(touching);
        nd.outlineEdges = nd.outlineEdges.filter((e) => e.srcVertex !== vi && e.dstVertex !== vi);
        nd.inlineEdges = nd.inlineEdges.filter((e) => e.srcVertex !== vi && e.dstVertex !== vi);
        nd.vertices.splice(vi, 1);
        for (const c of nd.cells) {
            if (c.v0 > vi) c.v0--;
            if (c.v1 > vi) c.v1--;
            if (c.v2 > vi) c.v2--;
        }
        for (const e of [...nd.outlineEdges, ...nd.inlineEdges]) {
            if (e.srcVertex > vi) e.srcVertex--;
            if (e.dstVertex > vi) e.dstVertex--;
        }
        this._navSelectedVerts.clear();
        this._detachNavGizmo();
    }

    // Edges point at cells by index (srcCell / dstCell, 0xffff = none), and
    // the client walks them to move from cell to cell. Removing cells must
    // keep them in step: an inline edge that loses one side becomes a blocked
    // outline edge of the surviving cell, edges with no cell left go away, and
    // every index above a removed cell shifts down. The other edges keep their
    // flags and event zones.
    _deleteNavCells(removed) {
        const nd = this._navData;
        if (!removed || removed.size === 0) return;
        const remap = new Array(nd.cells.length);
        const kept = [];
        for (let ci = 0; ci < nd.cells.length; ci++) {
            if (removed.has(ci)) {
                remap[ci] = -1;
            } else {
                remap[ci] = kept.length;
                kept.push(nd.cells[ci]);
            }
        }
        const mapCell = (ci) => (ci === 0xffff || ci >= remap.length ? ci : remap[ci]);
        nd.cells = kept;

        const outline = [];
        for (const e of nd.outlineEdges) {
            const src = mapCell(e.srcCell);
            if (src === -1) continue;
            const dst = mapCell(e.dstCell);
            outline.push({ ...e, srcCell: src, dstCell: dst === -1 ? 0xffff : dst });
        }
        const inline = [];
        for (const e of nd.inlineEdges) {
            const src = mapCell(e.srcCell);
            const dst = mapCell(e.dstCell);
            if (src !== -1 && dst !== -1) {
                inline.push({ ...e, srcCell: src, dstCell: dst });
            } else if (src !== -1 || dst !== -1) {
                // Same shape as _autoComputeEdges gives a border edge.
                outline.push({ ...e, srcCell: src !== -1 ? src : dst, dstCell: 0xffff, flag: 3 });
            }
        }
        nd.outlineEdges = outline;
        nd.inlineEdges = inline;
    }

    // A new cell needs its three edges, or the client has no way into it: a
    // side shared with an existing cell becomes an inline edge (replacing that
    // cell's outline edge if it had one), any other side an outline edge.
    _addNavCell(v0, v1, v2) {
        const nd = this._navData;
        const ci = nd.cells.length;
        nd.cells.push({ v0, v1, v2, flag: 0 });
        const samePair = (e, a, b) =>
            (e.srcVertex === a && e.dstVertex === b) || (e.srcVertex === b && e.dstVertex === a);
        for (const [a, b] of [
            [v0, v1],
            [v1, v2],
            [v2, v0],
        ]) {
            if (nd.inlineEdges.some((e) => samePair(e, a, b))) continue; // side already has two cells
            const oi = nd.outlineEdges.findIndex((e) => samePair(e, a, b) && e.srcCell !== 0xffff);
            if (oi >= 0) {
                const e = nd.outlineEdges[oi];
                nd.outlineEdges.splice(oi, 1);
                nd.inlineEdges.push({ ...e, dstCell: ci, flag: 4 });
                continue;
            }
            let neighbor = -1;
            for (let cj = 0; cj < ci && neighbor < 0; cj++) {
                const c = nd.cells[cj];
                const has = (v) => c.v0 === v || c.v1 === v || c.v2 === v;
                if (has(a) && has(b)) neighbor = cj;
            }
            if (neighbor >= 0) {
                nd.inlineEdges.push({ srcVertex: a, dstVertex: b, srcCell: neighbor, dstCell: ci, flag: 4 });
            } else {
                nd.outlineEdges.push({ srcVertex: a, dstVertex: b, srcCell: ci, dstCell: 0xffff, flag: 3 });
            }
        }
    }

    dispose() {
        this.clear();
        this.disableNavMeshEditor();
        this._renderer.domElement.removeEventListener('pointerdown', this._boundMouseDown);
        this._renderer.domElement.removeEventListener('pointermove', this._boundMouseMove);
        this._renderer.domElement.removeEventListener('pointerup', this._boundMouseUp);
        this._orbit.dispose();
        this._renderer.dispose();
        if (this._renderer.domElement.parentNode) {
            this._renderer.domElement.parentNode.removeChild(this._renderer.domElement);
        }
    }
}
