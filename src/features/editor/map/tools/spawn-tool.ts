// @ts-nocheck
import * as THREE from 'three';
import { useSpawnStore } from '@/features/editor/map/state/spawn-store';
import { buildSpawnIndex, nestMatchesFilters } from '@/features/editor/map/state/spawn-filters';
import { subscribeTacticsChanges, useTacticsStore } from '@/features/editor/map/state/tactics-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { getTacticsRanges } from '@/shared/game/engine/tactics-decode';

const REGION_SIZE = 1920;
const TACTICS_RING_THICKNESS = 1.0;

async function requestJson(url, init = {}) {
    const response = await fetch(url, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...init,
        headers: {
            'Content-Type': 'application/json',
            ...(init.headers || {}),
        },
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(payload?.error || `Request failed (${response.status})`);
    }

    return payload;
}

function worldToLocal(worldX, worldY, worldZ, bounds) {
    const regionX = Math.floor(bounds.centerX + (-worldX + REGION_SIZE / 2) / REGION_SIZE);
    const regionY = Math.floor(bounds.centerY + (worldZ + REGION_SIZE / 2) / REGION_SIZE);
    const worldOffsetX = -(regionX - bounds.centerX) * REGION_SIZE;
    const worldOffsetZ = (regionY - bounds.centerY) * REGION_SIZE;

    return {
        regionX,
        regionY,
        nRegionDBID: (regionY << 8) | regionX,
        fLocalPosX: worldOffsetX + REGION_SIZE / 2 - worldX,
        fLocalPosY: worldY,
        fLocalPosZ: worldZ - worldOffsetZ + REGION_SIZE / 2,
    };
}

export function createSpawnTool({ scene, camera, canvas, loader, setStatus, getTerrainHeightAt, getTerrainMeshes }) {
    const spawnStore = useSpawnStore;
    spawnStore.getState().reset();

    const spawnData = {
        loaded: false,
        catalog: [],
        catalogById: new Map(),
        nests: [],
    };

    const spawnVisuals = [];
    const spawnModelCache = new Map();
    const dirtyNestIds = new Set();
    let selectedSpawn = null;
    let placingSpawn = false;
    let refreshGeneration = 0;
    let lastMouseEvent = null;
    let dragStartPos = null;

    canvas.addEventListener('mousedown', (event) => {
        lastMouseEvent = event;
    });

    const dragPlane = new THREE.Plane();
    const dragIntersect = new THREE.Vector3();
    const dragOffset = new THREE.Vector3();
    const dragRay = new THREE.Raycaster();
    dragRay.far = 50000;

    const placeRay = new THREE.Raycaster();
    placeRay.far = 50000;

    function mouseToRay(event) {
        const rect = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        dragRay.setFromCamera(ndc, camera);
    }

    function getEffectiveTacticForNest(tacticsId) {
        if (!tacticsId || tacticsId <= 0) return null;
        const state = useTacticsStore.getState();
        const detail = state.cache.get(tacticsId);
        if (!detail?.tactic) return null;
        const draft = state.drafts.get(tacticsId);
        if (!draft || !Object.keys(draft).length) return detail.tactic;
        return { ...detail.tactic, ...draft };
    }

    function refreshSelectedTacticsRings() {
        if (!selectedSpawn) return;
        const visual = spawnVisuals.find((v) => v.nest.dwNestID === selectedSpawn.dwNestID);
        if (!visual) return;
        const tactic = getEffectiveTacticForNest(selectedSpawn.dwTacticsID);
        if (!tactic) return;
        drawTacticsRings(visual, tactic);
    }

    let lastTacticsSnapshot = null;
    const unsubscribeTactics = useTacticsStore.subscribe((state) => {
        if (!selectedSpawn?.dwTacticsID) {
            lastTacticsSnapshot = null;
            return;
        }
        const id = selectedSpawn.dwTacticsID;
        const detail = state.cache.get(id);
        const draft = state.drafts.get(id);
        const snapshot = JSON.stringify({
            tactic: detail?.tactic ?? null,
            draft: draft ?? null,
        });
        if (snapshot !== lastTacticsSnapshot) {
            lastTacticsSnapshot = snapshot;
            refreshSelectedTacticsRings();
        }
    });

    // The nests carry copies of tactics columns (aggro, description) and their
    // own dwTacticsID; a Tactics-modal save or Bind must update them, or the
    // next nest save writes the stale copies back.
    subscribeTacticsChanges((change) => {
        if (!spawnData.loaded) return;
        if (change.kind === 'bound') {
            void applyNestTacticsBinding(change.nestId, change.tacticsId);
            return;
        }
        const { btAggressType, szDescString128 } = change.fields;
        if (btAggressType === undefined && szDescString128 === undefined) return;
        applyTacticAggro(
            change.tacticsId,
            btAggressType === undefined ? undefined : Number(btAggressType),
            szDescString128 === undefined ? undefined : String(szDescString128 ?? ''),
        );
        if (selectedSpawn?.dwTacticsID === change.tacticsId) selectSpawn(selectedSpawn);
    });

    async function applyNestTacticsBinding(nestId, tacticsId) {
        const nest = spawnData.nests.find((entry) => entry.dwNestID === nestId);
        if (!nest) return;
        // Before the fetch: a nest save made while it runs must already send
        // the bound tactic, not the old one.
        nest.dwTacticsID = tacticsId;
        const detail = await useTacticsStore.getState().fetchTactics(tacticsId);
        // Bound again while fetching: that binding's own update wins.
        if (nest.dwTacticsID !== tacticsId) return;
        const tactic = detail?.tactic;

        if (tactic) {
            // Same projection as the bootstrap: the spawned object follows the tactic.
            nest.objID = Number(tactic.dwObjID);
            nest.aggressType = Number(tactic.btAggressType ?? 0);
            nest.tacticsDesc = String(tactic.szDescString128 ?? '');
            const entry = spawnData.catalogById.get(nest.objID);
            if (entry) {
                nest.codeName = entry.codeName || '';
                nest.objName = entry.objName || '';
                nest.nameStr = entry.nameStr || '';
                nest.assocFile = entry.assocFile || '';
                nest.spawnType = entry.spawnType || 'npc';
                nest.level = entry.level || 0;
                nest.maxHP = entry.maxHP || 0;
                nest.expToGive = entry.expToGive || 0;
            }
        }

        spawnStore.getState().setSpawnIndex(buildSpawnIndex(spawnData.nests));
        if (selectedSpawn?.dwNestID === nestId) selectSpawn(nest);
        await refreshSpawnVisuals();
    }

    function disposeTacticsRings(visual) {
        if (!visual?.tacticsRings?.length) return;
        for (const ring of visual.tacticsRings) {
            scene.remove(ring);
            ring.geometry.dispose();
            ring.material.dispose();
        }
        visual.tacticsRings.length = 0;
    }

    function drawTacticsRings(visual, tactic) {
        if (!visual || !tactic) return;
        disposeTacticsRings(visual);

        const ranges = getTacticsRanges(tactic);
        if (!ranges.length) return;

        const baseY = visual.ring?.position?.y ?? visual.mesh.position.y + 0.3;
        for (const range of ranges) {
            const inner = Math.max(0, range.radius - TACTICS_RING_THICKNESS);
            const geometry = new THREE.RingGeometry(inner, range.radius, 64);
            geometry.rotateX(-Math.PI / 2);
            const material = new THREE.MeshBasicMaterial({
                color: new THREE.Color(range.color),
                transparent: true,
                opacity: 0.85,
                side: THREE.DoubleSide,
                depthWrite: false,
            });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(visual.mesh.position.x, baseY + 0.4, visual.mesh.position.z);
            mesh.userData._spawnNest = visual.nest;
            mesh.userData._tacticsRange = range.id;
            scene.add(mesh);
            visual.tacticsRings.push(mesh);
        }
    }

    function clearSpawnVisuals({ keepSelection = false } = {}) {
        for (const visual of spawnVisuals) {
            scene.remove(visual.mesh);
            scene.remove(visual.ring);
            if (visual.zone) scene.remove(visual.zone);
            visual.ring.geometry.dispose();
            visual.ring.material.dispose();
            if (visual.zone) {
                visual.zone.geometry.dispose();
                visual.zone.material.dispose();
            }
            disposeTacticsRings(visual);
            if (visual.isFallback) {
                visual.mesh.geometry.dispose();
                visual.mesh.material.dispose();
            }
        }

        spawnVisuals.length = 0;
        spawnStore.getState().setDragPos(null, null);
        if (keepSelection) return;
        selectedSpawn = null;
        spawnStore.getState().setSelectedNest(null);
    }

    async function loadSpawnModel(assocFile) {
        if (!assocFile) return null;
        const key = assocFile.replace(/\\/g, '/').toLowerCase();
        if (spawnModelCache.has(key)) return spawnModelCache.get(key);

        try {
            let result = await loader.objectLoader._loadBSR(key);
            const dataIndex = loader.dataIndex || loader.objectLoader.dataIndex;

            if (!result) {
                const basename = key.split('/').pop();
                const resolved = dataIndex?.findByBasename?.(basename);
                if (resolved) result = await loader.objectLoader._loadBSR(resolved);
            }

            if (!result) {
                const basename = `${key.split('/').pop().replace(/\.[^.]+$/, '')}.bsr`;
                const resolved = dataIndex?.findByBasename?.(basename);
                if (resolved) result = await loader.objectLoader._loadBSR(resolved);
            }

            if (!result?.meshes?.length) {
                spawnModelCache.set(key, null);
                return null;
            }

            const materials = [];
            for (const mesh of result.meshes) {
                if (mesh.ddjPath && !loader.objectLoader._materialCache.has(mesh.ddjPath)) {
                    await loader.objectLoader._getMaterial(mesh.ddjPath);
                }
                materials.push(
                    (mesh.ddjPath && loader.objectLoader._materialCache.get(mesh.ddjPath)) || loader.objectLoader.fallbackMaterial,
                );
            }

            const cached = { meshes: result.meshes, materials };
            spawnModelCache.set(key, cached);
            return cached;
        } catch {
            spawnModelCache.set(key, null);
            return null;
        }
    }

    function createSpawnMesh(cached) {
        if (cached.meshes.length === 1) {
            return new THREE.Mesh(cached.meshes[0].geometry, cached.materials[0]);
        }

        const group = new THREE.Group();
        for (let index = 0; index < cached.meshes.length; index++) {
            group.add(new THREE.Mesh(cached.meshes[index].geometry, cached.materials[index]));
        }
        return group;
    }

    function getVisibleNests() {
        const regionKeys = new Set(loader.loadedRegions.keys());
        const { filters } = spawnStore.getState();

        // Two counts, because they answer different questions: "in range" is how
        // much the loaded regions hold, "visible" is what survived the filter.
        // The gap between them is what the panel reports as hidden.
        let inRange = 0;
        const visible = spawnData.nests.filter((nest) => {
            if (nest.gameWorldID !== 1) return false;
            if (!regionKeys.has(`${nest.regionX},${nest.regionY}`)) return false;
            inRange += 1;
            return nestMatchesFilters(nest, filters);
        });

        spawnStore.getState().setSpawnCounts({
            total: spawnData.nests.length,
            inRange,
            visible: visible.length,
        });
        return visible;
    }

    async function refreshSpawnVisuals() {
        // The selection (and the panel's unsaved fields) survives the rebuild:
        // a refresh runs on every region change, i.e. whenever the camera pans.
        // Clearing it here used to wipe whatever the user was typing, and two
        // overlapping refreshes lost the selection altogether.
        clearSpawnVisuals({ keepSelection: true });
        if (!spawnData.loaded || !loader._bounds) return;

        const generation = ++refreshGeneration;
        const { hideModels, hideZones } = spawnStore.getState().filters;
        const visibleNests = getVisibleNests();
        // "Hide 3D models" is the escape hatch for crowded areas: plain cones and
        // cylinders instead of the real meshes, so nothing has to be decoded.
        const modelPaths = hideModels
            ? new Set()
            : new Set(visibleNests.map((nest) => nest.assocFile?.replace(/\\/g, '/').toLowerCase()).filter(Boolean));

        await Promise.all([...modelPaths].map((path) => loadSpawnModel(path)));
        if (generation !== refreshGeneration) return;

        for (const nest of visibleNests) {
            const isNPC = nest.spawnType === 'npc';
            const assocKey = !hideModels && nest.assocFile ? nest.assocFile.replace(/\\/g, '/').toLowerCase() : '';
            const cachedModel = assocKey ? spawnModelCache.get(assocKey) : null;

            let marker;
            let isFallback = false;
            if (cachedModel) {
                marker = createSpawnMesh(cachedModel);
                marker.scale.x = -1;
                marker.rotation.y = (nest.wInitialDir / 32768) * Math.PI + Math.PI / 2;
            } else {
                const geometry = isNPC
                    ? new THREE.CylinderGeometry(3, 3, 20, 8)
                    : new THREE.ConeGeometry(4, 16, 6);
                const material = new THREE.MeshBasicMaterial({
                    color: isNPC ? 0x44aaff : 0xff4444,
                    transparent: true,
                    opacity: 0.85,
                });
                marker = new THREE.Mesh(geometry, material);
                isFallback = true;
            }

            marker.position.set(nest.worldX, nest.worldY, nest.worldZ);
            marker.userData._spawnNest = nest;
            marker.userData.objID = `spawn_${nest.dwNestID}`;
            scene.add(marker);

            const ringGeometry = new THREE.RingGeometry(5, 7, 20);
            ringGeometry.rotateX(-Math.PI / 2);
            const ringMaterial = new THREE.MeshBasicMaterial({
                color: isNPC ? 0x44aaff : 0xff4444,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.7,
                depthWrite: false,
            });
            const ring = new THREE.Mesh(ringGeometry, ringMaterial);
            ring.position.set(nest.worldX, nest.worldY + 0.3, nest.worldZ);
            ring.userData._spawnNest = nest;
            ring.userData.objID = `spawn_${nest.dwNestID}`;
            scene.add(ring);

            let zone = null;
            if (nest.nRadius > 0 && !hideZones) {
                const zoneGeometry = new THREE.CircleGeometry(nest.nRadius, 32);
                zoneGeometry.rotateX(-Math.PI / 2);
                const zoneMaterial = new THREE.MeshBasicMaterial({
                    color: 0xff2222,
                    transparent: true,
                    opacity: 0.15,
                    side: THREE.DoubleSide,
                    depthWrite: false,
                });
                zone = new THREE.Mesh(zoneGeometry, zoneMaterial);
                zone.position.set(nest.worldX, nest.worldY + 0.5, nest.worldZ);
                zone.userData._spawnNest = nest;
                zone.userData.objID = `spawn_${nest.dwNestID}`;
                scene.add(zone);
            }

            spawnVisuals.push({ mesh: marker, ring, zone, nest, isFallback, tacticsRings: [] });
        }

        if (selectedSpawn) {
            const selectedNestId = selectedSpawn.dwNestID;
            const nextSelected = spawnData.nests.find((nest) => nest.dwNestID === selectedNestId) || null;
            if (nextSelected) selectSpawn(nextSelected);
            else {
                selectedSpawn = null;
                spawnStore.getState().setSelectedNest(null);
            }
        }

        const counts = spawnStore.getState().spawnCounts;
        const hidden = counts.inRange - counts.visible;
        setStatus(
            hidden > 0
                ? `Showing ${spawnVisuals.length} spawn points (${hidden} hidden by filters)`
                : `Showing ${spawnVisuals.length} spawn points`,
        );
    }

    function selectSpawn(nest) {
        selectedSpawn = nest;
        // Same nest again (refresh, drag, rebind): the store keeps the typed
        // fields, so bring the rebuilt marker back to what the panel shows.
        spawnStore.getState().setSelectedNest({ ...nest });
        spawnStore.getState().setDragPos(null, null);

        let selectedVisual = null;
        for (const visual of spawnVisuals) {
            const selected = visual.nest.dwNestID === nest.dwNestID;
            visual.ring.material.color.set(selected ? 0x44ff44 : visual.nest.spawnType === 'npc' ? 0x44aaff : 0xff4444);
            visual.ring.material.opacity = selected ? 1 : 0.7;
            visual.ring.scale.setScalar(selected ? 1.5 : 1);
            if (visual.zone) {
                visual.zone.material.color.set(selected ? 0x44ff44 : 0xff2222);
                visual.zone.material.opacity = selected ? 0.25 : 0.15;
            }
            if (!selected) disposeTacticsRings(visual);
            else selectedVisual = visual;
        }

        const fields = spawnStore.getState().editFields;
        if (selectedVisual && fields) {
            if (fields.radius !== nest.nRadius && !spawnStore.getState().filters.hideZones) previewRadius(fields.radius);
            if (fields.dir !== nest.wInitialDir) previewDirection(fields.dir);
        }

        if (selectedVisual && nest.dwTacticsID > 0) {
            const tacticsStore = useTacticsStore.getState();
            const effective = getEffectiveTacticForNest(nest.dwTacticsID);
            if (effective) {
                drawTacticsRings(selectedVisual, effective);
            } else {
                tacticsStore.fetchTactics(nest.dwTacticsID).then(() => {
                    if (selectedSpawn?.dwNestID !== nest.dwNestID) return;
                    const stillVisual = spawnVisuals.find((v) => v.nest.dwNestID === nest.dwNestID);
                    const eff = getEffectiveTacticForNest(nest.dwTacticsID);
                    if (stillVisual && eff) drawTacticsRings(stillVisual, eff);
                });
            }
        }
    }

    function previewRadius(value) {
        if (!selectedSpawn) return;
        const visual = spawnVisuals.find((entry) => entry.nest.dwNestID === selectedSpawn.dwNestID);
        if (!visual) return;

        if (visual.zone) {
            scene.remove(visual.zone);
            visual.zone.geometry.dispose();
            visual.zone.material.dispose();
            visual.zone = null;
        }

        if (value > 0) {
            const zoneGeometry = new THREE.CircleGeometry(value, 32);
            zoneGeometry.rotateX(-Math.PI / 2);
            const zoneMaterial = new THREE.MeshBasicMaterial({
                color: 0xff2222,
                transparent: true,
                opacity: 0.15,
                side: THREE.DoubleSide,
                depthWrite: false,
            });
            visual.zone = new THREE.Mesh(zoneGeometry, zoneMaterial);
            visual.zone.position.copy(visual.ring.position);
            scene.add(visual.zone);
        }
    }

    function previewDirection(value) {
        if (!selectedSpawn) return;
        const visual = spawnVisuals.find((entry) => entry.nest.dwNestID === selectedSpawn.dwNestID);
        if (visual && !visual.isFallback) {
            visual.mesh.rotation.y = (value / 32768) * Math.PI + Math.PI / 2;
        }
    }

    // The aggro flag lives on Tab_RefTactics, shared by every nest (and catalog
    // entry) bound to that tactic: keep all of their copies in step.
    function applyTacticAggro(tacticsId, aggressType, tacticsDesc) {
        if (!tacticsId) return;
        for (const list of [spawnData.nests, spawnData.catalog]) {
            for (const entry of list) {
                if (entry.dwTacticsID !== tacticsId) continue;
                if (aggressType !== undefined) entry.aggressType = aggressType;
                if (tacticsDesc !== undefined) entry.tacticsDesc = tacticsDesc;
            }
        }
    }

    async function saveNest() {
        if (!selectedSpawn) return;
        const fields = spawnStore.getState().editFields;
        if (!fields) return;

        const nest = selectedSpawn;
        const values = {
            wInitialDir: fields.dir,
            nRadius: fields.radius,
            nGenerateRadius: fields.genRadius,
            dwMaxTotalCount: fields.maxCount,
            dwDelayTimeMin: fields.delayMin,
            dwDelayTimeMax: fields.delayMax,
            btRespawn: fields.respawn,
        };
        // Only send the aggro when the user changed it here: it is written to the
        // shared tactics row, and a copy loaded before a Tactics-modal save would
        // otherwise silently undo that save.
        const aggressType = fields.aggro !== nest.aggressType ? fields.aggro : null;

        try {
            await requestJson('/api/spawns/save', {
                method: 'POST',
                body: JSON.stringify({
                    dwNestID: nest.dwNestID,
                    dwHiveID: nest.dwHiveID,
                    dwTacticsID: nest.dwTacticsID,
                    nRegionDBID: nest.nRegionDBID,
                    fLocalPosX: nest.fLocalPosX,
                    fLocalPosY: nest.fLocalPosY,
                    fLocalPosZ: nest.fLocalPosZ,
                    ...values,
                    btFlag: nest.btFlag,
                    btType: nest.btType,
                    aggressType,
                }),
            });
            Object.assign(nest, values);
            if (aggressType != null) {
                applyTacticAggro(nest.dwTacticsID, aggressType);
                // The Tactics panel reads the cached row; refresh it if it is shown.
                if (useTacticsStore.getState().cache.has(nest.dwTacticsID)) {
                    void useTacticsStore.getState().fetchTactics(nest.dwTacticsID, true);
                }
            }
            dirtyNestIds.delete(nest.dwNestID);
            if (selectedSpawn === nest) spawnStore.getState().setSelectedNest({ ...nest });
            setStatus(`Spawn ${nest.dwNestID} saved`);
            await refreshSpawnVisuals();
        } catch (error) {
            setStatus(`Save failed: ${error.message}`);
        }
    }

    async function deleteNest() {
        if (!selectedSpawn) return;
        if (!window.confirm(`Delete spawn ${selectedSpawn.dwNestID} (${selectedSpawn.codeName})?`)) return;

        try {
            await requestJson('/api/spawns/delete', {
                method: 'POST',
                body: JSON.stringify({ dwNestID: selectedSpawn.dwNestID }),
            });

            dirtyNestIds.delete(selectedSpawn.dwNestID);
            spawnData.nests = spawnData.nests.filter((nest) => nest.dwNestID !== selectedSpawn.dwNestID);
            selectedSpawn = null;
            spawnStore.getState().setSelectedNest(null);
            setStatus('Spawn deleted');
            await refreshSpawnVisuals();
        } catch (error) {
            setStatus(`Delete failed: ${error.message}`);
        }
    }

    function buildPickerEntries() {
        return spawnData.catalog;
    }

    function openObjectPicker() {
        spawnStore.getState().openPicker('change', buildPickerEntries());
    }

    async function confirmChangeObject(objID) {
        if (!selectedSpawn) return;
        const selectedObject = spawnData.catalogById.get(objID);
        if (!selectedObject) return;

        selectedSpawn.objID = selectedObject.id;
        selectedSpawn.dwTacticsID = selectedObject.dwTacticsID;
        selectedSpawn.codeName = selectedObject.codeName || '';
        selectedSpawn.objName = selectedObject.objName || '';
        selectedSpawn.nameStr = selectedObject.nameStr || '';
        selectedSpawn.assocFile = selectedObject.assocFile || '';
        selectedSpawn.spawnType = selectedObject.spawnType || 'npc';
        selectedSpawn.level = selectedObject.level || 0;
        selectedSpawn.maxHP = selectedObject.maxHP || 0;
        selectedSpawn.expToGive = selectedObject.expToGive || 0;
        selectedSpawn.aggressType = selectedObject.aggressType || 0;
        selectedSpawn.tacticsDesc = selectedObject.tacticsDesc || '';
        dirtyNestIds.add(selectedSpawn.dwNestID);

        spawnStore.getState().closePicker();
        selectSpawn(selectedSpawn);
        await refreshSpawnVisuals();
    }

    function cancelSpawnPlacing() {
        placingSpawn = false;
        spawnStore.getState().setPlacing(false);
    }

    function showSpawnCreatePicker(worldX, worldY, worldZ) {
        spawnStore.getState().openPicker('create', buildPickerEntries(), { x: worldX, y: worldY, z: worldZ });
    }

    function handleSpawnPlace(event) {
        const rect = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        placeRay.setFromCamera(ndc, camera);

        const terrainHits = placeRay.intersectObjects(getTerrainMeshes(), false);
        if (!terrainHits.length) {
            setStatus('Click on the terrain to place a spawn');
            return;
        }

        const hit = terrainHits[0].point;
        cancelSpawnPlacing();
        showSpawnCreatePicker(hit.x, hit.y, hit.z);
    }

    async function confirmCreateSpawn(objID) {
        const position = spawnStore.getState().pickerPosition;
        if (!position || !loader._bounds) return;

        const local = worldToLocal(position.x, position.y, position.z, loader._bounds);

        try {
            const result = await requestJson('/api/spawns/create', {
                method: 'POST',
                body: JSON.stringify({
                    objID,
                    nRegionDBID: local.nRegionDBID,
                    fLocalPosX: local.fLocalPosX,
                    fLocalPosY: local.fLocalPosY,
                    fLocalPosZ: local.fLocalPosZ,
                }),
            });

            const createdNest = {
                ...result.nest,
                worldX: position.x,
                worldY: position.y,
                worldZ: position.z,
            };

            spawnStore.getState().closePicker();
            spawnData.nests.push(createdNest);
            setStatus(`Created spawn ${createdNest.codeName} (${createdNest.dwNestID})`);
            await refreshSpawnVisuals();
            selectSpawn(createdNest);
        } catch (error) {
            setStatus(`Create failed: ${error.message}`);
        }
    }

    function consumePendingFocus() {
        // Drain ?focus=nest:<id> / ?focus=hive:<id> requests dispatched from outside.
        // Center the camera on the target's region and select the nest so the user
        // lands directly on the right marker.
        const pending = spawnStore.getState().pendingFocus;
        if (!pending || !spawnData.loaded) return;

        let target = null;
        if (pending.kind === 'nest') {
            target = spawnData.nests.find((n) => n.dwNestID === pending.id);
        } else if (pending.kind === 'hive') {
            target = spawnData.nests.find((n) => n.dwHiveID === pending.id);
        }

        if (target) {
            // A focus request from another editor beats the current filter: being
            // sent to a nest and shown an empty map is worse than losing a filter.
            if (!nestMatchesFilters(target, spawnStore.getState().filters)) {
                spawnStore.getState().resetFilters();
                void refreshSpawnVisuals();
            }
            const runtimeActions = useMapRuntimeStore.getState();
            if (typeof runtimeActions.setNavPosition === 'function') {
                runtimeActions.setNavPosition(target.regionX, target.regionY);
            }
            try {
                selectSpawn(target);
            } catch {
                // selectSpawn can throw if confirmation is declined; safe to ignore for focus.
            }
            setStatus(
                pending.kind === 'hive'
                    ? `Focused hive #${pending.id} (${target.codeName || 'spawn'})`
                    : `Focused nest #${pending.id} (${target.codeName || 'spawn'})`,
            );
        } else {
            setStatus(`Focus target not found: ${pending.kind} #${pending.id}`);
        }

        spawnStore.getState().setPendingFocus(null);
    }

    async function loadSpawns() {
        try {
            spawnStore.getState().setLoadStatus('Loading snapshot...', '#888');
            const data = await requestJson('/api/spawns/bootstrap');

            spawnData.catalog = data.catalog || [];
            spawnData.catalogById = new Map(spawnData.catalog.map((entry) => [entry.id, entry]));
            dirtyNestIds.clear();
            spawnData.nests = (data.nests || []).map((nest) => {
                const worldOffsetX = -(nest.regionX - loader._bounds.centerX) * REGION_SIZE;
                const worldOffsetZ = (nest.regionY - loader._bounds.centerY) * REGION_SIZE;

                return {
                    ...nest,
                    worldX: worldOffsetX + REGION_SIZE / 2 - nest.fLocalPosX,
                    worldY: nest.fLocalPosY,
                    worldZ: worldOffsetZ - REGION_SIZE / 2 + nest.fLocalPosZ,
                };
            });
            spawnData.loaded = true;

            spawnStore.getState().setLoaded(true);
            spawnStore.getState().setShowFilters(true);
            spawnStore.getState().setSpawnIndex(buildSpawnIndex(spawnData.nests));
            spawnStore.getState().setLoadStatus(`Loaded ${spawnData.nests.length} spawn points`, '#4c4');

            await refreshSpawnVisuals();
            consumePendingFocus();
        } catch (error) {
            spawnStore.getState().setLoadStatus(String(error.message || error).slice(0, 120), '#f66');
            setStatus(`Spawn load failed: ${error.message}`);
        }
    }

    function togglePlacing() {
        if (!spawnData.loaded) {
            setStatus('Load spawns first');
            return;
        }

        placingSpawn = !placingSpawn;
        spawnStore.getState().setPlacing(placingSpawn);
        setStatus(placingSpawn ? 'Click on the terrain to place a new spawn' : 'Spawn placement cancelled');
    }

    return {
        name: 'spawn',

        enter() {
            cancelSpawnPlacing();
            if (spawnData.loaded) {
                refreshSpawnVisuals();
                consumePendingFocus();
            }
        },

        exit() {
            cancelSpawnPlacing();
            spawnStore.getState().closePicker();
            // Drop any refresh still loading models, or it would add markers
            // to the scene after the tool is gone.
            refreshGeneration++;
            clearSpawnVisuals();
        },

        update() {},

        onSelect(obj) {
            if (placingSpawn) return;

            let target = obj;
            while (target && !target.userData._spawnNest) target = target.parent;
            if (target?.userData._spawnNest) selectSpawn(target.userData._spawnNest);
        },

        onLeftClick() {
            if (placingSpawn && lastMouseEvent) handleSpawnPlace(lastMouseEvent);
        },

        onDragStart(event) {
            if (!selectedSpawn) return false;

            const visual = spawnVisuals.find((entry) => entry.nest.dwNestID === selectedSpawn.dwNestID);
            if (!visual) return false;

            mouseToRay(event);
            const targets = [visual.mesh, visual.ring];
            if (visual.zone) targets.push(visual.zone);
            const hits = dragRay.intersectObjects(targets, true);
            if (!hits.length) return false;

            dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), visual.mesh.position);
            if (dragRay.ray.intersectPlane(dragPlane, dragIntersect)) {
                dragOffset.copy(visual.mesh.position).sub(dragIntersect);
            }
            dragStartPos = { x: visual.mesh.position.x, z: visual.mesh.position.z };

            return true;
        },

        onDrag(event) {
            if (!selectedSpawn) return;

            const visual = spawnVisuals.find((entry) => entry.nest.dwNestID === selectedSpawn.dwNestID);
            if (!visual) return;

            mouseToRay(event);
            if (!dragRay.ray.intersectPlane(dragPlane, dragIntersect)) return;

            const nextX = dragIntersect.x + dragOffset.x;
            const nextZ = dragIntersect.z + dragOffset.z;
            visual.mesh.position.x = nextX;
            visual.mesh.position.z = nextZ;
            visual.ring.position.x = nextX;
            visual.ring.position.z = nextZ;
            if (visual.zone) {
                visual.zone.position.x = nextX;
                visual.zone.position.z = nextZ;
            }
            for (const tRing of visual.tacticsRings || []) {
                tRing.position.x = nextX;
                tRing.position.z = nextZ;
            }

            const groundY = getTerrainHeightAt(nextX, nextZ);
            if (groundY > -Infinity) {
                visual.mesh.position.y = groundY;
                visual.ring.position.y = groundY + 0.3;
                if (visual.zone) visual.zone.position.y = groundY + 0.5;
                for (const tRing of visual.tacticsRings || []) {
                    tRing.position.y = groundY + 0.7;
                }
            }

            if (loader._bounds) {
                const local = worldToLocal(nextX, visual.mesh.position.y, nextZ, loader._bounds);
                spawnStore.getState().setDragPos(
                    { x: local.fLocalPosX, y: local.fLocalPosY, z: local.fLocalPosZ },
                    { x: local.regionX, y: local.regionY },
                );
            }
        },

        onDragEnd() {
            const start = dragStartPos;
            dragStartPos = null;
            if (!selectedSpawn || !loader._bounds) return;

            const visual = spawnVisuals.find((entry) => entry.nest.dwNestID === selectedSpawn.dwNestID);
            if (!visual) return;
            // flycontrols ends a "drag" on every mouseup over the selected marker,
            // plain clicks included: those must not dirty the nest.
            if (
                start &&
                Math.abs(visual.mesh.position.x - start.x) < 1e-3 &&
                Math.abs(visual.mesh.position.z - start.z) < 1e-3
            ) {
                spawnStore.getState().setDragPos(null, null);
                return;
            }

            const local = worldToLocal(visual.mesh.position.x, visual.mesh.position.y, visual.mesh.position.z, loader._bounds);
            visual.nest.fLocalPosX = local.fLocalPosX;
            visual.nest.fLocalPosY = local.fLocalPosY;
            visual.nest.fLocalPosZ = local.fLocalPosZ;
            visual.nest.regionX = local.regionX;
            visual.nest.regionY = local.regionY;
            visual.nest.nRegionDBID = local.nRegionDBID;
            visual.nest.worldX = visual.mesh.position.x;
            visual.nest.worldY = visual.mesh.position.y;
            visual.nest.worldZ = visual.mesh.position.z;
            dirtyNestIds.add(visual.nest.dwNestID);

            spawnStore.getState().setSelectedNest({ ...visual.nest });
        },

        onRegionsChanged() {
            if (spawnData.loaded) refreshSpawnVisuals();
        },

        loadSpawns,
        refreshVisuals: () => refreshSpawnVisuals(),
        togglePlacing,
        openObjectPicker,
        confirmChangeObject,
        confirmCreateSpawn,
        saveNest,
        deleteNest,
        previewRadius,
        previewDirection,
        getUnsavedState() {
            const fields = spawnStore.getState().editFields;
            const hasFieldChanges =
                !!selectedSpawn &&
                !!fields &&
                (fields.dir !== selectedSpawn.wInitialDir ||
                    fields.radius !== selectedSpawn.nRadius ||
                    fields.genRadius !== selectedSpawn.nGenerateRadius ||
                    fields.maxCount !== selectedSpawn.dwMaxTotalCount ||
                    fields.delayMin !== selectedSpawn.dwDelayTimeMin ||
                    fields.delayMax !== selectedSpawn.dwDelayTimeMax ||
                    fields.respawn !== selectedSpawn.btRespawn ||
                    fields.aggro !== selectedSpawn.aggressType);

            const totalUnsaved =
                dirtyNestIds.size +
                (hasFieldChanges && !dirtyNestIds.has(selectedSpawn?.dwNestID) ? 1 : 0);

            if (totalUnsaved <= 0) {
                return { dirty: false };
            }

            return {
                dirty: true,
                message:
                    totalUnsaved === 1
                        ? 'Spawn Editor has 1 unsaved spawn/shop change.'
                        : `Spawn Editor has ${totalUnsaved} unsaved spawn/shop changes.`,
            };
        },
    };
}
