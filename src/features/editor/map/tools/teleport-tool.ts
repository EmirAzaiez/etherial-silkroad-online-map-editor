// @ts-nocheck
import * as THREE from 'three';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useTeleportStore } from '@/features/editor/map/state/teleport-store';

const REGION_SIZE = 1920;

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

function clampSmallInt(value) {
    return Math.max(-32768, Math.min(32767, Math.round(Number(value) || 0)));
}

function regionParts(genRegionID) {
    const id = Number(genRegionID) || 0;
    // Dungeon regions are negative as a signed smallint; an arithmetic shift
    // keeps their high byte (Math.trunc(id / 256) was off by one for them).
    return {
        regionX: id & 255,
        regionY: (id >> 8) & 255,
    };
}

function normalizeTeleport(row) {
    const parts = regionParts(row.genRegionID);
    return {
        ...row,
        id: Number(row.id),
        service: Number(row.service ?? 1),
        genRegionID: Number(row.genRegionID ?? 0),
        genPosX: Number(row.genPosX ?? 0),
        genPosY: Number(row.genPosY ?? 0),
        genPosZ: Number(row.genPosZ ?? 0),
        genAreaRadius: Number(row.genAreaRadius ?? 30),
        canBeResurrectPos: !!Number(row.canBeResurrectPos ?? 0),
        canGotoResurrectPos: !!Number(row.canGotoResurrectPos ?? 0),
        genWorldID: Number(row.genWorldID ?? 1),
        bindInteractionMask: Number(row.bindInteractionMask ?? 1),
        fixedService: Number(row.fixedService ?? 0),
        regionX: Number(row.regionX ?? parts.regionX),
        regionY: Number(row.regionY ?? parts.regionY),
        codeName: String(row.codeName || '').trim(),
        assocRefObjCodeName: String(row.assocRefObjCodeName || 'xxx').trim() || 'xxx',
        zoneName: String(row.zoneName || 'xxx').trim() || 'xxx',
    };
}

const TELEPORT_LINK_NUMERIC_FIELDS = [
    'service',
    'ownerTeleportID',
    'targetTeleportID',
    'fee',
    'restrictBindMethod',
    'runTimeTeleportMethod',
    'checkResult',
    'restrict1',
    'data1_1',
    'data1_2',
    'restrict2',
    'data2_1',
    'data2_2',
    'restrict3',
    'data3_1',
    'data3_2',
    'restrict4',
    'data4_1',
    'data4_2',
    'restrict5',
    'data5_1',
    'data5_2',
];

function normalizeTeleportLink(row) {
    const link = {
        ...row,
        ownerCodeName: String(row.ownerCodeName || '').trim(),
        targetCodeName: String(row.targetCodeName || '').trim(),
    };
    for (const field of TELEPORT_LINK_NUMERIC_FIELDS) {
        link[field] = Number(row[field] ?? 0);
    }
    return link;
}

function teleportLabel(teleport) {
    if (!teleport) return 'Teleport';
    return teleport.codeName || `Teleport ${teleport.id}`;
}

function linkKey(link) {
    return `${Number(link.ownerTeleportID)}:${Number(link.targetTeleportID)}`;
}

function worldToLocal(worldX, worldY, worldZ, bounds) {
    const regionX = Math.floor(bounds.centerX + (-worldX + REGION_SIZE / 2) / REGION_SIZE);
    const regionY = Math.floor(bounds.centerY + (worldZ + REGION_SIZE / 2) / REGION_SIZE);
    const worldOffsetX = -(regionX - bounds.centerX) * REGION_SIZE;
    const worldOffsetZ = (regionY - bounds.centerY) * REGION_SIZE;

    return {
        regionX,
        regionY,
        genRegionID: (regionY << 8) | regionX,
        genPosX: clampSmallInt(worldOffsetX + REGION_SIZE / 2 - worldX),
        genPosY: clampSmallInt(worldY),
        genPosZ: clampSmallInt(worldZ - worldOffsetZ + REGION_SIZE / 2),
    };
}

function applyWorldPosition(teleport, bounds) {
    if (!bounds) return teleport;
    const regionX = Number(teleport.regionX ?? regionParts(teleport.genRegionID).regionX);
    const regionY = Number(teleport.regionY ?? regionParts(teleport.genRegionID).regionY);
    const worldOffsetX = -(regionX - bounds.centerX) * REGION_SIZE;
    const worldOffsetZ = (regionY - bounds.centerY) * REGION_SIZE;

    return {
        ...teleport,
        regionX,
        regionY,
        worldX: worldOffsetX + REGION_SIZE / 2 - Number(teleport.genPosX || 0),
        worldY: Number(teleport.genPosY || 0),
        worldZ: worldOffsetZ - REGION_SIZE / 2 + Number(teleport.genPosZ || 0),
    };
}

function disposeMaterial(material) {
    if (!material) return;
    if (Array.isArray(material)) {
        material.forEach(disposeMaterial);
        return;
    }
    if (material.map) material.map.dispose();
    material.dispose();
}

function disposeObject(object) {
    object.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) disposeMaterial(child.material);
    });
}

function createLabelSprite(text, color) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(6, 10, 18, 0.72)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(12, 18, 488, 74, 14);
    ctx.fill();
    ctx.stroke();
    ctx.font = '600 34px Inter, Arial, sans-serif';
    ctx.fillStyle = '#eef6ff';
    ctx.textBaseline = 'middle';
    const clipped = text.length > 28 ? `${text.slice(0, 25)}...` : text;
    ctx.fillText(clipped, 32, 56, 448);

    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(150, 37, 1);
    return sprite;
}

function makeTeleportPayload(teleport, fields) {
    const merged = {
        ...teleport,
        ...fields,
        service: Number(fields.service ?? teleport.service ?? 1),
        genWorldID: Number(fields.genWorldID ?? teleport.genWorldID ?? 1),
        genRegionID: Number(fields.genRegionID ?? teleport.genRegionID ?? 0),
        genPosX: clampSmallInt(fields.genPosX ?? teleport.genPosX ?? 0),
        genPosY: clampSmallInt(fields.genPosY ?? teleport.genPosY ?? 0),
        genPosZ: clampSmallInt(fields.genPosZ ?? teleport.genPosZ ?? 0),
        genAreaRadius: clampSmallInt(fields.genAreaRadius ?? teleport.genAreaRadius ?? 30),
        bindInteractionMask: Number(fields.bindInteractionMask ?? teleport.bindInteractionMask ?? 1),
        fixedService: Number(fields.fixedService ?? teleport.fixedService ?? 0),
        canBeResurrectPos: !!fields.canBeResurrectPos,
        canGotoResurrectPos: !!fields.canGotoResurrectPos,
    };
    const parts = regionParts(merged.genRegionID);

    return {
        id: Number(merged.id),
        codeName: String(merged.codeName || '').trim(),
        assocRefObjCodeName: String(merged.assocRefObjCodeName || 'xxx').trim() || 'xxx',
        zoneName: String(merged.zoneName || 'xxx').trim() || 'xxx',
        service: merged.service ? 1 : 0,
        genWorldID: clampSmallInt(merged.genWorldID),
        genRegionID: clampSmallInt(merged.genRegionID),
        genPosX: clampSmallInt(merged.genPosX),
        genPosY: clampSmallInt(merged.genPosY),
        genPosZ: clampSmallInt(merged.genPosZ),
        genAreaRadius: Math.max(0, clampSmallInt(merged.genAreaRadius)),
        canBeResurrectPos: merged.canBeResurrectPos,
        canGotoResurrectPos: merged.canGotoResurrectPos,
        bindInteractionMask: Math.max(0, Math.min(255, Math.round(merged.bindInteractionMask || 0))),
        fixedService: Math.max(0, Math.min(255, Math.round(merged.fixedService || 0))),
        regionX: parts.regionX,
        regionY: parts.regionY,
    };
}

export function createTeleportTool({
    scene,
    camera,
    canvas,
    sceneCtx,
    loader,
    setStatus,
    getTerrainHeightAt,
    getTerrainMeshes,
    loadingOverlay,
}) {
    const teleportStore = useTeleportStore;
    teleportStore.getState().reset();

    const teleportData = {
        loaded: false,
        teleports: [],
        links: [],
    };

    const teleportVisuals = [];
    const linkVisuals = [];
    const dirtyTeleportIds = new Set();
    let selectedTeleport = null;
    let placingTeleport = false;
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

    function updateDirtyCount() {
        teleportStore.getState().setDirtyCount(dirtyTeleportIds.size);
    }

    function updateStoreTeleports() {
        teleportStore.getState().setTeleports(teleportData.teleports.map((teleport) => ({ ...teleport })));
        teleportStore.getState().setLinks(teleportData.links.map((link) => ({ ...link })));
    }

    function upsertTeleportLinks(links) {
        const byKey = new Map(teleportData.links.map((link) => [linkKey(link), link]));
        for (const link of links) {
            byKey.set(linkKey(link), normalizeTeleportLink(link));
        }
        teleportData.links = Array.from(byKey.values()).sort((a, b) => {
            const ownerDelta = Number(a.ownerTeleportID) - Number(b.ownerTeleportID);
            return ownerDelta || Number(a.targetTeleportID) - Number(b.targetTeleportID);
        });
    }

    function cancelTeleportLinking() {
        teleportStore.getState().setLinkSourceTeleportId(null);
        refreshSelectionStyles();
    }

    function clearLinkVisuals() {
        for (const visual of linkVisuals) {
            scene.remove(visual);
            disposeObject(visual);
        }
        linkVisuals.length = 0;
    }

    function clearTeleportVisuals({ keepSelection = false } = {}) {
        clearLinkVisuals();
        for (const visual of teleportVisuals) {
            scene.remove(visual.group);
            disposeObject(visual.group);
        }
        teleportVisuals.length = 0;
        teleportStore.getState().setVisibleCount(0);

        if (!keepSelection) {
            selectedTeleport = null;
            teleportStore.getState().setSelectedTeleport(null);
        }
    }

    function isVisibleTeleport(teleport) {
        const state = teleportStore.getState();
        if (!state.showInactive && !teleport.service) return false;
        if (teleport.genWorldID !== 1) return false;
        return loader.loadedRegions.has(`${teleport.regionX},${teleport.regionY}`);
    }

    function createTeleportVisual(teleport) {
        const active = !!teleport.service;
        const baseColor = active ? 0x38d9ff : 0x8a7f93;
        const accentColor = active ? '#38d9ff' : '#a99aad';
        const group = new THREE.Group();
        group.position.set(teleport.worldX, teleport.worldY, teleport.worldZ);
        group.userData._teleportPoint = teleport;
        group.userData.objID = `teleport_${teleport.id}`;

        const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(3.2, 3.2, 150, 18, 1, true),
            new THREE.MeshBasicMaterial({
                color: baseColor,
                transparent: true,
                opacity: active ? 0.33 : 0.18,
                depthWrite: false,
                side: THREE.DoubleSide,
            }),
        );
        beam.position.y = 75;
        group.add(beam);

        const core = new THREE.Mesh(
            new THREE.OctahedronGeometry(13, 1),
            new THREE.MeshBasicMaterial({
                color: baseColor,
                transparent: true,
                opacity: active ? 0.95 : 0.55,
                depthWrite: false,
            }),
        );
        core.position.y = 38;
        group.add(core);

        const ringA = new THREE.Mesh(
            new THREE.TorusGeometry(21, 1.4, 8, 52),
            new THREE.MeshBasicMaterial({
                color: baseColor,
                transparent: true,
                opacity: active ? 0.86 : 0.48,
                depthWrite: false,
            }),
        );
        ringA.rotation.x = Math.PI / 2;
        ringA.position.y = 3;
        group.add(ringA);

        const ringB = new THREE.Mesh(
            new THREE.TorusGeometry(13, 1, 8, 42),
            new THREE.MeshBasicMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: active ? 0.45 : 0.2,
                depthWrite: false,
            }),
        );
        ringB.rotation.x = Math.PI / 2;
        ringB.position.y = 26;
        group.add(ringB);

        let area = null;
        if (teleport.genAreaRadius > 0) {
            area = new THREE.Mesh(
                new THREE.CircleGeometry(Math.max(8, teleport.genAreaRadius), 48),
                new THREE.MeshBasicMaterial({
                    color: baseColor,
                    transparent: true,
                    opacity: active ? 0.12 : 0.06,
                    side: THREE.DoubleSide,
                    depthWrite: false,
                }),
            );
            area.rotation.x = -Math.PI / 2;
            area.position.y = 0.6;
            group.add(area);
        }

        const label = createLabelSprite(teleport.codeName || `Teleport ${teleport.id}`, accentColor);
        label.position.y = 118;
        group.add(label);

        scene.add(group);
        teleportVisuals.push({ group, teleport, beam, core, ringA, ringB, area, label });
    }

    function refreshSelectionStyles() {
        const selectedId = selectedTeleport?.id ?? null;
        const linkSourceId = teleportStore.getState().linkSourceTeleportId;
        for (const visual of teleportVisuals) {
            const selected = visual.teleport.id === selectedId;
            const linkSource = visual.teleport.id === linkSourceId;
            const active = !!visual.teleport.service;
            const color = linkSource ? 0x70f39d : selected ? 0xffd166 : active ? 0x38d9ff : 0x8a7f93;
            visual.group.scale.setScalar(selected || linkSource ? 1.18 : 1);
            visual.beam.material.color.set(color);
            visual.beam.material.opacity = linkSource ? 0.62 : selected ? 0.52 : active ? 0.33 : 0.18;
            visual.core.material.color.set(color);
            visual.core.material.opacity = selected || linkSource ? 1 : active ? 0.95 : 0.55;
            visual.ringA.material.color.set(color);
            visual.ringA.material.opacity = selected || linkSource ? 1 : active ? 0.86 : 0.48;
            visual.ringB.material.opacity = selected || linkSource ? 0.72 : active ? 0.45 : 0.2;
            if (visual.area) {
                visual.area.material.color.set(color);
                visual.area.material.opacity = linkSource ? 0.24 : selected ? 0.2 : active ? 0.12 : 0.06;
            }
        }

        for (const visual of linkVisuals) {
            const linked = visual.userData.ownerId === selectedId || visual.userData.targetId === selectedId;
            const linkingFrom = visual.userData.ownerId === linkSourceId;
            const color = linkingFrom ? 0x70f39d : linked ? 0xffd166 : 0x4fd6ff;
            const opacity = linkingFrom ? 0.9 : linked ? 0.82 : 0.28;
            visual.traverse((child) => {
                if (!child.material?.color) return;
                child.material.color.set(color);
                child.material.opacity = opacity;
            });
        }
    }

    function drawLinks() {
        clearLinkVisuals();
        if (!teleportStore.getState().showLinks) return;

        const visibleById = new Map(teleportVisuals.map((visual) => [visual.teleport.id, visual]));
        for (const link of teleportData.links) {
            const owner = visibleById.get(Number(link.ownerTeleportID));
            const target = visibleById.get(Number(link.targetTeleportID));
            if (!owner || !target || owner === target) continue;

            const start = owner.group.position.clone().add(new THREE.Vector3(0, 55, 0));
            const end = target.group.position.clone().add(new THREE.Vector3(0, 55, 0));
            const distance = start.distanceTo(end);
            const mid = start.clone().lerp(end, 0.5);
            mid.y += Math.min(650, Math.max(120, distance * 0.18));
            const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
            const points = curve.getPoints(36);
            const geometry = new THREE.BufferGeometry().setFromPoints(points);
            const material = new THREE.LineBasicMaterial({
                color: 0x4fd6ff,
                transparent: true,
                opacity: 0.28,
                depthWrite: false,
            });
            const line = new THREE.Line(geometry, material);

            const direction = points[points.length - 1].clone().sub(points[points.length - 2]).normalize();
            const arrow = new THREE.Mesh(
                new THREE.ConeGeometry(10, 28, 18),
                new THREE.MeshBasicMaterial({
                    color: 0x4fd6ff,
                    transparent: true,
                    opacity: 0.28,
                    depthWrite: false,
                }),
            );
            arrow.position.copy(end.clone().add(direction.clone().multiplyScalar(-26)));
            arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);

            const group = new THREE.Group();
            group.userData.ownerId = Number(link.ownerTeleportID);
            group.userData.targetId = Number(link.targetTeleportID);
            group.add(line);
            group.add(arrow);
            scene.add(group);
            linkVisuals.push(group);
        }

        refreshSelectionStyles();
    }

    function selectTeleport(teleport, { focus = false } = {}) {
        selectedTeleport = teleport;
        teleportStore.getState().setSelectedTeleport({ ...teleport });
        refreshSelectionStyles();
        if (focus) focusTeleport(teleport);
    }

    async function refreshTeleportVisuals() {
        const selectedId = selectedTeleport?.id ?? null;
        clearTeleportVisuals({ keepSelection: true });
        if (!teleportData.loaded || !loader._bounds) return;

        const visibleTeleports = teleportData.teleports.filter(isVisibleTeleport);
        for (const teleport of visibleTeleports) {
            createTeleportVisual(teleport);
        }
        drawLinks();
        teleportStore.getState().setVisibleCount(visibleTeleports.length);

        if (selectedId != null) {
            const nextSelected = teleportData.teleports.find((teleport) => teleport.id === selectedId) || null;
            if (nextSelected) selectTeleport(nextSelected);
            else teleportStore.getState().setSelectedTeleport(null);
        }

        setStatus(`Showing ${visibleTeleports.length} teleport points`);
    }

    function cancelTeleportPlacing() {
        placingTeleport = false;
        teleportStore.getState().setPlacing(false);
    }

    async function loadTeleports() {
        if (!loader._bounds) {
            setStatus('Open a map before loading teleports');
            teleportStore.getState().setLoadStatus('Open a map first', '#f6b73c');
            return;
        }
        // Reloading replaces every gate with the snapshot: moved gates that were
        // never saved would be dropped without a word.
        const unsaved = teleportData.loaded ? getUnsavedState() : { dirty: false };
        if (unsaved.dirty && !window.confirm(`${unsaved.message} Reload and discard them?`)) return;

        try {
            teleportStore.getState().setLoadStatus('Loading snapshot...', '#888');
            const data = await requestJson('/api/teleports/bootstrap');
            teleportData.links = (data.links || []).map(normalizeTeleportLink);
            teleportData.teleports = (data.teleports || []).map((row) =>
                applyWorldPosition(normalizeTeleport(row), loader._bounds),
            );
            teleportData.loaded = true;
            cancelTeleportLinking();
            dirtyTeleportIds.clear();
            updateDirtyCount();
            teleportStore.getState().setLoaded(true);
            teleportStore.getState().setLoadStatus(`Loaded ${teleportData.teleports.length} teleport points`, '#4c4');
            updateStoreTeleports();
            await refreshTeleportVisuals();
        } catch (error) {
            teleportStore.getState().setLoadStatus(String(error.message || error).slice(0, 120), '#f66');
            setStatus(`Teleport load failed: ${error.message}`);
        }
    }

    async function focusTeleportById(id) {
        const teleport = teleportData.teleports.find((entry) => entry.id === Number(id));
        if (!teleport) return;
        selectTeleport(teleport, { focus: true });
    }

    async function focusTeleport(teleport) {
        if (!teleport || !loader._bounds) return;

        const radius = useMapRuntimeStore.getState().loadRadius || 1;
        useMapRuntimeStore.getState().setNavPosition(teleport.regionX, teleport.regionY);
        if (loadingOverlay) {
            loadingOverlay.classList.remove('hidden');
            loadingOverlay.textContent = `Teleporting to ${teleport.codeName || teleport.id}...`;
        }
        setStatus(`Teleporting to ${teleport.codeName || teleport.id}...`);

        try {
            await loader.loadRegionsAround(teleport.regionX, teleport.regionY, radius);
            loader.unloadFarRegions(teleport.regionX, teleport.regionY, radius + 6);

            const fresh = applyWorldPosition(teleport, loader._bounds);
            const groundY = getTerrainHeightAt(fresh.worldX, fresh.worldZ);
            const targetY = Number.isFinite(groundY) && groundY > -Infinity ? Math.max(fresh.worldY, groundY) : fresh.worldY;

            camera.position.set(fresh.worldX, targetY + 620, fresh.worldZ + 860);
            camera.lookAt(fresh.worldX, targetY + 45, fresh.worldZ);
            sceneCtx.orbitControls.target.set(fresh.worldX, targetY, fresh.worldZ);
            sceneCtx.orbitControls.update();
            sceneCtx.flyControls.euler.setFromQuaternion(camera.quaternion);

            await refreshTeleportVisuals();
            setStatus(`Teleport ${fresh.codeName || fresh.id} focused`);
        } catch (error) {
            setStatus(`Teleport focus failed: ${error.message}`);
        } finally {
            loadingOverlay?.classList.add('hidden');
        }
    }

    function startLinkFromSelected() {
        if (!teleportData.loaded) {
            setStatus('Load teleports first');
            return;
        }
        if (!selectedTeleport) {
            setStatus('Select a teleport first');
            return;
        }

        cancelTeleportPlacing();
        teleportStore.getState().setLinkSourceTeleportId(selectedTeleport.id);
        refreshSelectionStyles();
        setStatus(`Link source set to ${teleportLabel(selectedTeleport)}`);
    }

    async function linkToTeleportById(id) {
        const state = teleportStore.getState();
        const ownerId = Number(state.linkSourceTeleportId);
        const targetId = Number(id);
        const owner = teleportData.teleports.find((entry) => entry.id === ownerId);
        const target = teleportData.teleports.find((entry) => entry.id === targetId);

        if (!owner) {
            cancelTeleportLinking();
            setStatus('Teleport link source was not found');
            return;
        }
        if (!target) {
            setStatus('Teleport link target was not found');
            return;
        }
        if (owner.id === target.id) {
            setStatus('Pick a different teleport as target');
            selectTeleport(target);
            return;
        }

        const fee = Math.max(0, Math.round(Number(state.linkFee) || 0));
        const bidirectional = !!state.linkBidirectional;

        try {
            const result = await requestJson('/api/teleports/link/create', {
                method: 'POST',
                body: JSON.stringify({
                    ownerTeleportID: owner.id,
                    targetTeleportID: target.id,
                    fee,
                    bidirectional,
                    service: 1,
                }),
            });

            upsertTeleportLinks((result.links || []).map(normalizeTeleportLink));
            cancelTeleportLinking();
            updateStoreTeleports();
            await refreshTeleportVisuals();
            selectTeleport(target);
            setStatus(
                bidirectional
                    ? `Linked ${teleportLabel(owner)} <-> ${teleportLabel(target)}`
                    : `Linked ${teleportLabel(owner)} -> ${teleportLabel(target)}`,
            );
        } catch (error) {
            setStatus(`Create teleport link failed: ${error.message}`);
        }
    }

    async function deleteTeleportLink(ownerTeleportID, targetTeleportID, options = {}) {
        const owner = teleportData.teleports.find((entry) => entry.id === Number(ownerTeleportID));
        const target = teleportData.teleports.find((entry) => entry.id === Number(targetTeleportID));
        const label = `${teleportLabel(owner)} -> ${teleportLabel(target)}`;

        if (!options.skipConfirm && !window.confirm(`Delete teleport link ${label}?`)) return;

        try {
            await requestJson('/api/teleports/link/delete', {
                method: 'POST',
                body: JSON.stringify({
                    ownerTeleportID: Number(ownerTeleportID),
                    targetTeleportID: Number(targetTeleportID),
                    bidirectional: !!options.bidirectional,
                }),
            });

            teleportData.links = teleportData.links.filter((link) => {
                const sameDirection =
                    Number(link.ownerTeleportID) === Number(ownerTeleportID) &&
                    Number(link.targetTeleportID) === Number(targetTeleportID);
                const reverseDirection =
                    !!options.bidirectional &&
                    Number(link.ownerTeleportID) === Number(targetTeleportID) &&
                    Number(link.targetTeleportID) === Number(ownerTeleportID);
                return !sameDirection && !reverseDirection;
            });
            updateStoreTeleports();
            await refreshTeleportVisuals();
            setStatus(`Deleted teleport link ${label}`);
        } catch (error) {
            setStatus(`Delete teleport link failed: ${error.message}`);
        }
    }

    function togglePlacing() {
        if (!teleportData.loaded) {
            setStatus('Load teleports first');
            return;
        }

        placingTeleport = !placingTeleport;
        if (placingTeleport) cancelTeleportLinking();
        teleportStore.getState().setPlacing(placingTeleport);
        setStatus(placingTeleport ? 'Click on the terrain to place a new teleport point' : 'Teleport placement cancelled');
    }

    async function handleTeleportPlace(event) {
        if (!loader._bounds) return;

        const rect = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        placeRay.setFromCamera(ndc, camera);

        const terrainHits = placeRay.intersectObjects(getTerrainMeshes(), false);
        if (!terrainHits.length) {
            setStatus('Click on the terrain to place a teleport point');
            return;
        }

        const hit = terrainHits[0].point;
        const local = worldToLocal(hit.x, hit.y, hit.z, loader._bounds);
        cancelTeleportPlacing();

        try {
            const result = await requestJson('/api/teleports/create', {
                method: 'POST',
                body: JSON.stringify({
                    genRegionID: local.genRegionID,
                    genPosX: local.genPosX,
                    genPosY: local.genPosY,
                    genPosZ: local.genPosZ,
                    service: 1,
                    genWorldID: 1,
                    genAreaRadius: 30,
                    bindInteractionMask: 1,
                    fixedService: 0,
                    assocRefObjCodeName: 'xxx',
                    zoneName: 'xxx',
                }),
            });

            const createdTeleport = applyWorldPosition(normalizeTeleport(result.teleport), loader._bounds);
            teleportData.teleports.push(createdTeleport);
            updateStoreTeleports();
            setStatus(`Created teleport ${createdTeleport.codeName} (${createdTeleport.id})`);
            await refreshTeleportVisuals();
            selectTeleport(createdTeleport);
        } catch (error) {
            setStatus(`Create teleport failed: ${error.message}`);
        }
    }

    async function saveTeleportRecord(teleport, fields) {
        const payload = makeTeleportPayload(teleport, fields);
        if (!payload.codeName) throw new Error('Teleport CodeName128 is required');

        await requestJson('/api/teleports/save', {
            method: 'POST',
            body: JSON.stringify(payload),
        });

        const index = teleportData.teleports.findIndex((entry) => entry.id === payload.id);
        if (index < 0) return null;
        const updated = applyWorldPosition(normalizeTeleport({ ...teleport, ...payload }), loader._bounds);
        teleportData.teleports[index] = updated;
        teleportData.links = teleportData.links.map((link) => ({
            ...link,
            ownerCodeName: Number(link.ownerTeleportID) === Number(updated.id) ? updated.codeName : link.ownerCodeName,
            targetCodeName: Number(link.targetTeleportID) === Number(updated.id) ? updated.codeName : link.targetCodeName,
        }));
        dirtyTeleportIds.delete(updated.id);
        return updated;
    }

    async function saveTeleport() {
        if (!selectedTeleport) return;
        const fields = teleportStore.getState().editFields;
        if (!fields) return;
        if (!String(fields.codeName || '').trim()) {
            setStatus('Teleport CodeName128 is required');
            return;
        }

        // Save is the only way to persist a drag, and the panel counts every
        // moved gate as unsaved: flush them all, not just the selected one
        // (the others used to stay dirty until a reload silently dropped them).
        const target = selectedTeleport;
        const others = teleportData.teleports.filter((entry) => entry.id !== target.id && dirtyTeleportIds.has(entry.id));
        const failures = [];
        let savedCount = 0;

        try {
            const updated = await saveTeleportRecord(target, fields);
            savedCount += 1;
            if (updated && selectedTeleport === target) {
                selectedTeleport = updated;
                teleportStore.getState().setSelectedTeleport({ ...updated }, { reset: true });
            }
        } catch (error) {
            failures.push(`${teleportLabel(target)}: ${error.message}`);
        }
        for (const teleport of others) {
            try {
                await saveTeleportRecord(teleport, teleport);
                savedCount += 1;
            } catch (error) {
                failures.push(`${teleportLabel(teleport)}: ${error.message}`);
            }
        }

        updateDirtyCount();
        updateStoreTeleports();
        await refreshTeleportVisuals();
        if (failures.length) {
            setStatus(`Save teleport failed (${savedCount} saved): ${failures.join('; ')}`);
        } else {
            setStatus(savedCount === 1 ? `Teleport ${teleportLabel(selectedTeleport || target)} saved` : `${savedCount} teleports saved`);
        }
    }

    async function deleteTeleport() {
        if (!selectedTeleport) return;
        if (!window.confirm(`Delete teleport ${selectedTeleport.id} (${selectedTeleport.codeName}) and its links?`)) return;

        try {
            await requestJson('/api/teleports/delete', {
                method: 'POST',
                body: JSON.stringify({ id: selectedTeleport.id }),
            });

            dirtyTeleportIds.delete(selectedTeleport.id);
            teleportData.links = teleportData.links.filter(
                (link) =>
                    Number(link.ownerTeleportID) !== Number(selectedTeleport.id) &&
                    Number(link.targetTeleportID) !== Number(selectedTeleport.id),
            );
            teleportData.teleports = teleportData.teleports.filter((teleport) => teleport.id !== selectedTeleport.id);
            selectedTeleport = null;
            cancelTeleportLinking();
            updateDirtyCount();
            updateStoreTeleports();
            teleportStore.getState().setSelectedTeleport(null);
            await refreshTeleportVisuals();
            setStatus('Teleport deleted');
        } catch (error) {
            setStatus(`Delete teleport failed: ${error.message}`);
        }
    }

    function markSelectedPositionFromVisual(visual) {
        if (!loader._bounds) return;
        const local = worldToLocal(visual.group.position.x, visual.group.position.y, visual.group.position.z, loader._bounds);
        Object.assign(visual.teleport, local, {
            worldX: visual.group.position.x,
            worldY: visual.group.position.y,
            worldZ: visual.group.position.z,
        });
        dirtyTeleportIds.add(visual.teleport.id);
        selectedTeleport = visual.teleport;
        updateDirtyCount();
        updateStoreTeleports();
        // The drag owns the position; every other typed field is kept.
        teleportStore.getState().setSelectedTeleport(
            { ...visual.teleport },
            { overwrite: ['genRegionID', 'genPosX', 'genPosY', 'genPosZ'] },
        );
    }

    function getUnsavedState() {
        const fields = teleportStore.getState().editFields;
        const hasFieldChanges =
            !!selectedTeleport &&
            !!fields &&
            (fields.codeName !== selectedTeleport.codeName ||
                fields.assocRefObjCodeName !== selectedTeleport.assocRefObjCodeName ||
                fields.zoneName !== selectedTeleport.zoneName ||
                Number(fields.service) !== selectedTeleport.service ||
                Number(fields.genWorldID) !== selectedTeleport.genWorldID ||
                Number(fields.genRegionID) !== selectedTeleport.genRegionID ||
                Number(fields.genPosX) !== selectedTeleport.genPosX ||
                Number(fields.genPosY) !== selectedTeleport.genPosY ||
                Number(fields.genPosZ) !== selectedTeleport.genPosZ ||
                Number(fields.genAreaRadius) !== selectedTeleport.genAreaRadius ||
                !!fields.canBeResurrectPos !== !!selectedTeleport.canBeResurrectPos ||
                !!fields.canGotoResurrectPos !== !!selectedTeleport.canGotoResurrectPos ||
                Number(fields.bindInteractionMask) !== selectedTeleport.bindInteractionMask ||
                Number(fields.fixedService) !== selectedTeleport.fixedService);

        const totalUnsaved =
            dirtyTeleportIds.size + (hasFieldChanges && !dirtyTeleportIds.has(selectedTeleport?.id) ? 1 : 0);

        if (totalUnsaved <= 0) {
            return { dirty: false };
        }

        return {
            dirty: true,
            message:
                totalUnsaved === 1
                    ? 'Teleport Editor has 1 unsaved teleport change.'
                    : `Teleport Editor has ${totalUnsaved} unsaved teleport changes.`,
        };
    }

    return {
        name: 'teleport',

        enter() {
            cancelTeleportPlacing();
            if (teleportData.loaded) refreshTeleportVisuals();
        },

        exit() {
            cancelTeleportPlacing();
            cancelTeleportLinking();
            clearTeleportVisuals();
        },

        update(delta) {
            const selectedId = selectedTeleport?.id ?? null;
            for (const visual of teleportVisuals) {
                visual.ringA.rotation.z += delta * (visual.teleport.id === selectedId ? 1.6 : 0.75);
                visual.ringB.rotation.z -= delta * 1.1;
                visual.core.rotation.y += delta * 1.4;
            }
        },

        onSelect(obj) {
            if (placingTeleport) return;
            let target = obj;
            while (target && !target.userData._teleportPoint) target = target.parent;
            if (target?.userData._teleportPoint) {
                const teleport = target.userData._teleportPoint;
                if (teleportStore.getState().linkSourceTeleportId) {
                    void linkToTeleportById(teleport.id);
                    return;
                }
                selectTeleport(teleport, { focus: true });
            }
        },

        onLeftClick() {
            if (placingTeleport && lastMouseEvent) handleTeleportPlace(lastMouseEvent);
        },

        onDragStart(event) {
            if (!selectedTeleport) return false;
            const visual = teleportVisuals.find((entry) => entry.teleport.id === selectedTeleport.id);
            if (!visual) return false;

            mouseToRay(event);
            const hits = dragRay.intersectObject(visual.group, true);
            if (!hits.length) return false;

            dragPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), visual.group.position);
            if (dragRay.ray.intersectPlane(dragPlane, dragIntersect)) {
                dragOffset.copy(visual.group.position).sub(dragIntersect);
            }
            dragStartPos = { x: visual.group.position.x, z: visual.group.position.z };

            return true;
        },

        onDrag(event) {
            if (!selectedTeleport) return;
            const visual = teleportVisuals.find((entry) => entry.teleport.id === selectedTeleport.id);
            if (!visual) return;

            mouseToRay(event);
            if (!dragRay.ray.intersectPlane(dragPlane, dragIntersect)) return;

            const nextX = dragIntersect.x + dragOffset.x;
            const nextZ = dragIntersect.z + dragOffset.z;
            visual.group.position.x = nextX;
            visual.group.position.z = nextZ;

            const groundY = getTerrainHeightAt(nextX, nextZ);
            if (groundY > -Infinity) {
                visual.group.position.y = groundY;
            }
        },

        async onDragEnd() {
            const start = dragStartPos;
            dragStartPos = null;
            if (!selectedTeleport || !loader._bounds) return;
            const visual = teleportVisuals.find((entry) => entry.teleport.id === selectedTeleport.id);
            if (!visual) return;
            // flycontrols ends a "drag" on every mouseup over the selected gate,
            // plain clicks included: those must not dirty it.
            if (
                start &&
                Math.abs(visual.group.position.x - start.x) < 1e-3 &&
                Math.abs(visual.group.position.z - start.z) < 1e-3
            ) {
                return;
            }

            markSelectedPositionFromVisual(visual);
            await refreshTeleportVisuals();
        },

        onRegionsChanged() {
            if (teleportData.loaded) refreshTeleportVisuals();
        },

        loadTeleports,
        refreshVisuals: () => refreshTeleportVisuals(),
        togglePlacing,
        selectTeleport: (id, options) => {
            const teleport = teleportData.teleports.find((entry) => entry.id === Number(id));
            if (teleport) selectTeleport(teleport, options || {});
        },
        focusTeleport: focusTeleportById,
        saveTeleport,
        deleteTeleport,
        startLinkFromSelected,
        cancelLinking: cancelTeleportLinking,
        linkToTeleport: linkToTeleportById,
        deleteTeleportLink,
        getUnsavedState,
    };
}
