// @ts-nocheck
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useRegionToolStore } from '@/features/editor/map/state/region-tool-store';
import { createWaterMesh } from '@/shared/game/engine/terrain';
import { applySingleRegionTransform } from '@/features/editor/map/runtime/region-transform-runtime';
import { serializeEffectEnvSnd } from '@/shared/game/parsers/effectenvsnd';
import { encodeTextFile } from '@/shared/game/parsers/text-codec';
import { ensureDir, joinPath, listDir, writeBinary } from '@/shared/game/engine/fs';

const DEFAULT_SOUND_PERIODS = [
    { name: '낮', ambients: [] },
    { name: '밤', ambients: [] },
];

let _musicFilesCache = null;
async function scanMusicFiles(loader) {
    if (_musicFilesCache) return _musicFilesCache;
    try {
        const musicDir = joinPath(loader.rootDirPath, 'Music');
        const entries = await listDir(musicDir);
        _musicFilesCache = entries
            .filter((e) => e.isFile && e.name.toLowerCase().endsWith('.ogg'))
            .map((e) => e.name)
            .sort();
    } catch {
        _musicFilesCache = [];
    }
    return _musicFilesCache;
}

function findZoneForRegion(loader, rx, ry) {
    if (!loader.regionInfoData) return null;
    for (const zone of loader.regionInfoData.zones) {
        if (zone.regions.some((r) => r.rx === rx && r.ry === ry)) return zone;
    }
    return null;
}

const GRID_SIZE = 97;

function labelForTransformOp(op) {
    switch (op) {
        case 'rotate-cw': return 'Rotate 90° CW';
        case 'rotate-ccw': return 'Rotate 90° CCW';
        case 'rotate-180': return 'Rotate 180°';
        case 'flip-h': return 'Flip Horizontal';
        case 'flip-v': return 'Flip Vertical';
        case 'flip-both': return 'Flip Both';
        default: return String(op);
    }
}

function getCurrentRegion() {
    const info = useMapRuntimeStore.getState().debugInfo;
    if (info?.regionX == null || info?.regionY == null) return null;
    return { x: info.regionX, y: info.regionY };
}

function getRegionData(loader, rx, ry) {
    const key = `${rx},${ry}`;
    return { key, data: loader.loadedRegions.get(key) };
}

function destroyWaterGroup(scene, data) {
    if (!data.water) return;
    while (data.water.children.length > 0) {
        const child = data.water.children[0];
        if (child.geometry) child.geometry.dispose();
        data.water.remove(child);
    }
    scene.remove(data.water);
    data.water = null;
}

// Build a snapshot entry from a scene node. Handles both regular meshes
// (one identity per node) and THREE.InstancedMesh (N identities packed into
// userData._instanceMap, sharing one parent position).
function buildNodeEntry(node) {
    if (!node?.position) return null;
    if (node.userData?._isInstanced && Array.isArray(node.userData._instanceMap)) {
        const inst = node.userData._instanceMap;
        if (inst.length === 0) return null;
        const homeRegionID = inst[0].regionID;
        return {
            node,
            y: node.position.y,
            homeRegionID,
            identities: inst.map((i) => ({ regionID: i.regionID, uid: i.uid, objID: i.objID })),
        };
    }
    if (node.userData?.regionID != null) {
        return {
            node,
            y: node.position.y,
            homeRegionID: node.userData.regionID,
            identities: [{
                regionID: node.userData.regionID,
                uid: node.userData.uid,
                objID: node.userData.objID,
            }],
        };
    }
    return null;
}

// Snapshot for a height-preview session. Stores enough to restore the visual
// state if the user cancels, and to commit a clean delta if they save.
//
// We capture the union of two sets, because either alone misses cases:
//   (a) every object inside (rx,ry)'s render group — what the user visually
//       sees sitting on this tile, regardless of home;
//   (b) every object anywhere whose home is this region — covers objects
//       adopted into a neighbour's render group (the ownership claim system
//       can place a "home (rx,ry)" object inside a neighbour's group when
//       that neighbour loaded first).
// Instance-rendered duplicates of the same objID (THREE.InstancedMesh) are
// recognised so all packed instances shift together.
function captureHeightSnapshot(loader, rx, ry) {
    const wRegionID = (ry << 8) | rx;
    const key = `${rx},${ry}`;
    const data = loader.loadedRegions.get(key);
    if (!data?.terrain) return null;

    const seen = new Set();
    const objects = [];
    const pushNode = (node) => {
        if (!node || seen.has(node.uuid)) return;
        const entry = buildNodeEntry(node);
        if (!entry) return;
        seen.add(node.uuid);
        objects.push(entry);
    };

    // (a) visual occupants of this region's render group
    const ownGroup = loader.objectLoader.regionObjects.get(key);
    if (ownGroup) ownGroup.traverse(pushNode);

    // (b) home-here objects rendered in another region's group
    for (const [groupKey, group] of loader.objectLoader.regionObjects) {
        if (groupKey === key) continue;
        group.traverse((node) => {
            const entry = buildNodeEntry(node);
            if (entry && entry.homeRegionID === wRegionID) pushNode(node);
        });
    }

    return {
        rx,
        ry,
        wRegionID,
        terrainY: data.terrain.position.y,
        waterY: data.water?.position.y ?? 0,
        objects,
    };
}

function applyVisualOffset(loader, snapshot, delta) {
    const data = loader.loadedRegions.get(`${snapshot.rx},${snapshot.ry}`);
    if (data?.terrain) data.terrain.position.y = snapshot.terrainY + delta;
    if (data?.water) data.water.position.y = snapshot.waterY + delta;
    for (const s of snapshot.objects) s.node.position.y = s.y + delta;
}

// Undo entry (see beginBrushUndo's `extras`) for a region's water blocks. The
// 'height' snapshot only covers terrain vertices, so fill / remove water and
// the water part of raise/lower used to survive Ctrl+Z.
function waterUndoEntry(scene, loader, rx, ry) {
    const key = `${rx},${ry}`;
    return {
        key: `water:${key}`,
        capture() {
            const blocks = loader.loadedRegions.get(key)?.meshData?.blocks ?? [];
            return {
                waterTypes: Int8Array.from(blocks, (b) => b.waterType),
                waterHeights: Float64Array.from(blocks, (b) => b.waterHeight),
            };
        },
        apply(state) {
            const data = loader.loadedRegions.get(key);
            if (!data?.meshData) return;
            data.meshData.blocks.forEach((block, i) => {
                if (i >= state.waterTypes.length) return;
                block.waterType = state.waterTypes[i];
                block.waterHeight = state.waterHeights[i];
            });
            data.meshData.dirty = true;
            destroyWaterGroup(scene, data);
            const { centerX, centerY } = loader.getBounds();
            data.water = createWaterMesh(data.meshData, rx - centerX, ry - centerY);
            if (data.water) scene.add(data.water);
        },
    };
}

// Undo entry for the object Y shift of raise/lower: the o2 records it lifted
// (marked dirty again so the restored Y is saved) and the rendered nodes.
function objectYUndoEntry(rx, ry, lifted, nodes) {
    return {
        key: `object-y:${rx},${ry}`,
        capture: () => ({
            records: Float64Array.from(lifted, (l) => l.record.position.y),
            nodes: Float64Array.from(nodes, (node) => node.position.y),
        }),
        apply(state) {
            lifted.forEach((l, i) => {
                l.record.position.y = state.records[i];
                if (l.isMother) l.record.dirty = true;
                l.o2Data.dirty = true;
            });
            nodes.forEach((node, i) => {
                node.position.y = state.nodes[i];
            });
        },
    };
}

export function createRegionToolActions({
    scene,
    loader,
    undoManager,
    setStatus,
    recomputeNormalsPartial,
    beginBrushUndo,
    endBrushUndo,
    rebuildRegionTexture,
}) {
    // Preview snapshot for raise/lower. Held outside the store because it
    // contains live THREE references that shouldn't go through zustand.
    let heightSnapshot = null;

    function beginHeightPreview() {
        const reg = getCurrentRegion();
        if (!reg) {
            setStatus('Move into a region first');
            return false;
        }
        if (heightSnapshot) cancelHeightPreview();
        const snapshot = captureHeightSnapshot(loader, reg.x, reg.y);
        if (!snapshot) {
            setStatus('Region not loaded');
            return false;
        }
        heightSnapshot = snapshot;
        useRegionToolStore.getState().setHeightPreview({ rx: reg.x, ry: reg.y, delta: 0 });
        setStatus(`Region (${reg.x},${reg.y}): raise/lower preview — drag the slider, then Save`);
        return true;
    }

    function setHeightDelta(delta) {
        if (!heightSnapshot) return;
        const d = Number.isFinite(delta) ? Number(delta) : 0;
        applyVisualOffset(loader, heightSnapshot, d);
        useRegionToolStore.getState().setHeightPreviewDelta(d);
    }

    function commitHeightPreview() {
        if (!heightSnapshot) return;
        const snap = heightSnapshot;
        const preview = useRegionToolStore.getState().heightPreview;
        const delta = preview?.delta ?? 0;

        // Reset visual offsets first so the underlying mutation produces the
        // exact same final positions (otherwise we'd double-shift).
        const data = loader.loadedRegions.get(`${snap.rx},${snap.ry}`);
        if (data?.terrain) data.terrain.position.y = snap.terrainY;
        if (data?.water) data.water.position.y = snap.waterY;
        for (const s of snap.objects) s.node.position.y = s.y;

        heightSnapshot = null;
        useRegionToolStore.getState().setHeightPreview(null);

        if (delta === 0 || !data?.terrain || !data.meshData) {
            setStatus(`Region (${snap.rx},${snap.ry}): nothing to apply`);
            return;
        }

        // Object positions in o2Data. We lift an entry if either:
        //   - its identity matches a visually-captured node (covers
        //     foreign-home objects sitting on this tile), OR
        //   - it's a home entry of this region (covers home entries whose
        //     object isn't currently rendered — e.g. unloaded neighbours).
        // We touch *every* o2 file that holds a copy of a matching identity
        // so home + LOD-copy Y values stay in sync on disk. Collected before
        // the undo snapshot so it can record exactly these records.
        const identityKeys = new Set();
        for (const s of snap.objects) {
            for (const id of s.identities || []) {
                if (id.regionID == null || id.uid == null || id.objID == null) continue;
                identityKeys.add(`${id.regionID}|${id.uid}|${id.objID}`);
            }
        }
        const lifted = [];
        for (const [, o2Data] of loader.objectLoader.regionO2Data) {
            for (const mother of o2Data.mothers?.values() ?? []) {
                const isHome = mother.regionID === snap.wRegionID;
                const matchesVisual = identityKeys.has(`${mother.regionID}|${mother.uid}|${mother.objID}`);
                if (isHome || matchesVisual) lifted.push({ o2Data, record: mother, isMother: true });
            }
            for (const ref of o2Data.foreignRefs ?? []) {
                if (ref.stale) continue;
                const isHome = ref.regionID === snap.wRegionID;
                const matchesVisual = identityKeys.has(`${ref.regionID}|${ref.uid}|${ref.objID}`);
                if (isHome || matchesVisual) lifted.push({ o2Data, record: ref, isMother: false });
            }
        }

        beginBrushUndo(`Region: height ${delta > 0 ? '+' : ''}${delta}`, 'height', null, [
            waterUndoEntry(scene, loader, snap.rx, snap.ry),
            objectYUndoEntry(
                snap.rx,
                snap.ry,
                lifted,
                snap.objects.map((s) => s.node),
            ),
        ]);

        // Terrain vertices
        const posAttr = data.terrain.geometry.attributes.position;
        for (let i = 0; i < posAttr.count; i++) {
            posAttr.setY(i, posAttr.getY(i) + delta);
        }
        for (const block of data.meshData.blocks) {
            for (const v of block.vertices) v.height += delta;
            if (block.waterType >= 0) block.waterHeight += delta;
        }
        posAttr.needsUpdate = true;
        recomputeNormalsPartial(data.terrain.geometry, 0, GRID_SIZE - 1, 0, GRID_SIZE - 1);
        data.meshData.dirty = true;

        // Rebuild water mesh from updated waterHeight values
        if (data.meshData.blocks.some((b) => b.waterType >= 0)) {
            destroyWaterGroup(scene, data);
            const { centerX, centerY } = loader.getBounds();
            data.water = createWaterMesh(data.meshData, snap.rx - centerX, snap.ry - centerY);
            if (data.water) scene.add(data.water);
        }

        for (const { o2Data, record, isMother } of lifted) {
            record.position.y += delta;
            if (isMother) record.dirty = true;
            o2Data.dirty = true;
        }
        // Re-apply the y shift to rendered home objects (vertex data didn't
        // move them — only o2 entries did).
        for (const s of snap.objects) s.node.position.y = s.y + delta;

        endBrushUndo();
        setStatus(`Region (${snap.rx},${snap.ry}): height ${delta > 0 ? '+' : ''}${delta} applied`);
    }

    function cancelHeightPreview() {
        if (!heightSnapshot) return;
        const snap = heightSnapshot;
        const data = loader.loadedRegions.get(`${snap.rx},${snap.ry}`);
        if (data?.terrain) data.terrain.position.y = snap.terrainY;
        if (data?.water) data.water.position.y = snap.waterY;
        for (const s of snap.objects) s.node.position.y = s.y;
        heightSnapshot = null;
        useRegionToolStore.getState().setHeightPreview(null);
        setStatus(`Region (${snap.rx},${snap.ry}): raise/lower discarded`);
    }

    function isHeightPreviewActive() {
        return heightSnapshot != null;
    }

    function flattenHeight(targetY) {
        if (heightSnapshot) cancelHeightPreview();
        const reg = getCurrentRegion();
        if (!reg) return;
        const { data } = getRegionData(loader, reg.x, reg.y);
        if (!data?.terrain || !data.meshData) {
            setStatus('Region not loaded');
            return;
        }
        beginBrushUndo(`Region: flatten ${targetY}`, 'height');
        const posAttr = data.terrain.geometry.attributes.position;
        for (let i = 0; i < posAttr.count; i++) posAttr.setY(i, targetY);
        for (const block of data.meshData.blocks) {
            for (const v of block.vertices) v.height = targetY;
        }
        posAttr.needsUpdate = true;
        recomputeNormalsPartial(data.terrain.geometry, 0, GRID_SIZE - 1, 0, GRID_SIZE - 1);
        data.meshData.dirty = true;
        endBrushUndo();
        setStatus(`Region (${reg.x},${reg.y}): flattened to ${targetY}`);
    }

    // type: 0 = water, 1 = ice
    function fillWithWater(type, targetY) {
        if (heightSnapshot) cancelHeightPreview();
        const reg = getCurrentRegion();
        if (!reg) return;
        const { data } = getRegionData(loader, reg.x, reg.y);
        if (!data?.meshData) {
            setStatus('Region not loaded');
            return;
        }
        const t = type === 1 ? 1 : 0;
        const label = t === 1 ? 'ice' : 'water';
        beginBrushUndo(`Region: fill ${label} ${targetY}`, 'height', null, [waterUndoEntry(scene, loader, reg.x, reg.y)]);
        for (const block of data.meshData.blocks) {
            block.waterType = t;
            block.waterHeight = targetY;
        }
        data.meshData.dirty = true;
        destroyWaterGroup(scene, data);
        const { centerX, centerY } = loader.getBounds();
        data.water = createWaterMesh(data.meshData, reg.x - centerX, reg.y - centerY);
        if (data.water) scene.add(data.water);
        endBrushUndo();
        setStatus(`Region (${reg.x},${reg.y}): filled with ${label} at ${targetY}`);
    }

    function removeWater() {
        if (heightSnapshot) cancelHeightPreview();
        const reg = getCurrentRegion();
        if (!reg) return;
        const { data } = getRegionData(loader, reg.x, reg.y);
        if (!data?.meshData) return;
        beginBrushUndo(`Region: remove water`, 'height', null, [waterUndoEntry(scene, loader, reg.x, reg.y)]);
        for (const block of data.meshData.blocks) {
            block.waterType = -1;
        }
        data.meshData.dirty = true;
        destroyWaterGroup(scene, data);
        endBrushUndo();
        setStatus(`Region (${reg.x},${reg.y}): water removed`);
    }

    async function paintFloor(textureID) {
        if (heightSnapshot) cancelHeightPreview();
        const reg = getCurrentRegion();
        if (!reg) return;
        const { key, data } = getRegionData(loader, reg.x, reg.y);
        if (!data?.meshData) {
            setStatus('Region not loaded');
            return;
        }
        const tid = textureID & 0x3ff;
        beginBrushUndo(`Region: paint floor`, 'texture');
        for (const block of data.meshData.blocks) {
            for (const v of block.vertices) v.textureID = tid;
        }
        data.meshData.dirty = true;

        const edges = [
            { dx: -1, dz: 0, dstBx: 5, dstVx: 16, axis: 'x' },
            { dx: 1, dz: 0, dstBx: 0, dstVx: 0, axis: 'x' },
            { dx: 0, dz: -1, dstBz: 5, dstVz: 16, axis: 'z' },
            { dx: 0, dz: 1, dstBz: 0, dstVz: 0, axis: 'z' },
        ];
        const neighborsTouched = [];
        for (const edge of edges) {
            const nKey = `${reg.x + edge.dx},${reg.y + edge.dz}`;
            const nData = loader.loadedRegions.get(nKey);
            if (!nData?.meshData) continue;
            let modified = false;
            if (edge.axis === 'x') {
                for (let bz = 0; bz < 6; bz++) {
                    const block = nData.meshData.blocks.find((b) => b.xBlock === edge.dstBx && b.zBlock === bz);
                    if (!block) continue;
                    for (let vz = 0; vz < 17; vz++) {
                        const v = block.vertices[vz * 17 + edge.dstVx];
                        if (v && v.textureID !== tid) {
                            v.textureID = tid;
                            modified = true;
                        }
                    }
                }
            } else {
                for (let bx = 0; bx < 6; bx++) {
                    const block = nData.meshData.blocks.find((b) => b.xBlock === bx && b.zBlock === edge.dstBz);
                    if (!block) continue;
                    for (let vx = 0; vx < 17; vx++) {
                        const v = block.vertices[edge.dstVz * 17 + vx];
                        if (v && v.textureID !== tid) {
                            v.textureID = tid;
                            modified = true;
                        }
                    }
                }
            }
            if (modified) {
                nData.meshData.dirty = true;
                neighborsTouched.push({ key: nKey, data: nData });
            }
        }

        await rebuildRegionTexture(key, data);
        for (const n of neighborsTouched) {
            await rebuildRegionTexture(n.key, n.data);
        }
        endBrushUndo();
        setStatus(`Region (${reg.x},${reg.y}): painted floor texture ${tid}`);
    }

    async function clearObjects() {
        if (heightSnapshot) cancelHeightPreview();
        const reg = getCurrentRegion();
        if (!reg) return;
        const wRegionID = (reg.y << 8) | reg.x;
        const { key } = getRegionData(loader, reg.x, reg.y);
        const objectLoader = loader.objectLoader;
        const o2Data = objectLoader.regionO2Data.get(key);
        if (!o2Data) {
            setStatus('No objects to clear');
            return;
        }

        const homeMothers = [...(o2Data.mothers?.values() ?? [])].filter((m) => m.regionID === wRegionID);
        if (homeMothers.length === 0) {
            setStatus('No objects to clear');
            return;
        }
        const homes = homeMothers.map((m) => ({ uid: m.uid, objID: m.objID }));

        for (const m of homeMothers) o2Data.mothers.delete(m.uid);
        o2Data.dirty = true;

        const touchedNeighborKeys = new Set();
        for (const h of homes) {
            const before = new Set(objectLoader.regionO2Data.keys());
            await objectLoader._purgeStaleCopies(h.uid, h.objID, wRegionID, key);
            for (const k of objectLoader.regionO2Data.keys()) {
                if (k !== key && before.has(k)) touchedNeighborKeys.add(k);
            }
            objectLoader.objectOwnership.delete(`${wRegionID}_${h.uid}_${h.objID}`);
        }

        const { worldX, worldZ } = loader.regionWorldOffset(reg.x, reg.y);
        await objectLoader.spawnRegionObjectsFromData(reg.x, reg.y, worldX, worldZ);

        for (const nKey of touchedNeighborKeys) {
            const [nrx, nry] = nKey.split(',').map(Number);
            const offset = loader.regionWorldOffset(nrx, nry);
            await objectLoader.spawnRegionObjectsFromData(nrx, nry, offset.worldX, offset.worldZ);
        }

        setStatus(`Region (${reg.x},${reg.y}): cleared ${homes.length} object(s)`);
    }

    function setClimate(climate) {
        const reg = getCurrentRegion();
        if (!reg) return;
        const wRegionID = (reg.y << 8) | reg.x;
        const refRegionData = loader.refRegionData;
        if (!refRegionData) {
            setStatus('No refregion.txt loaded');
            return;
        }
        const before = refRegionData.entries.get(wRegionID);
        const beforeRow = before ? { ...before } : null;
        // A missing row gets the World editor's defaults (createDefaultEntry):
        // a blank AreaName/ContinentName row is refused by the _RefRegion push.
        if (!before) loader.addRefRegionEntry(reg.x, reg.y);
        const entry = refRegionData.entries.get(wRegionID);
        entry.Climate = climate | 0;
        loader.markRefRegionChanged(wRegionID);
        const afterRow = { ...entry };
        useMapRuntimeStore.getState().setDebugInfo({ climate: entry.Climate });
        setStatus(`Region (${reg.x},${reg.y}): climate = ${entry.Climate}`);

        const restore = (row) => {
            if (row) refRegionData.entries.set(wRegionID, { ...row });
            else refRegionData.entries.delete(wRegionID);
            loader.markRefRegionChanged(wRegionID);
            setStatus(`Region (${reg.x},${reg.y}): climate = ${row ? row.Climate : '— (row removed)'}`);
        };
        undoManager?.push(
            `Set climate (${reg.x},${reg.y})`,
            () => restore(beforeRow),
            () => restore(afterRow),
        );
    }

    async function transformRegion(op) {
        if (heightSnapshot) cancelHeightPreview();
        const reg = getCurrentRegion();
        if (!reg) return;
        const { data } = getRegionData(loader, reg.x, reg.y);
        if (!data?.meshData) {
            setStatus('Region not loaded');
            return;
        }
        const label = labelForTransformOp(op);
        setStatus(`Region (${reg.x},${reg.y}): ${label}…`);
        const ok = await applySingleRegionTransform(loader, reg.x, reg.y, op);
        if (!ok) {
            setStatus(`Region (${reg.x},${reg.y}): ${label} failed`);
            return;
        }
        setStatus(
            `Region (${reg.x},${reg.y}): ${label} applied — shadows follow the terrain (written on save); ` +
                'minimap not updated: regenerate it from the World editor',
        );
    }

    async function getMusicState() {
        const reg = getCurrentRegion();
        if (!reg) return null;
        const zone = findZoneForRegion(loader, reg.x, reg.y);
        const musicFiles = await scanMusicFiles(loader);
        if (!zone) {
            return {
                hasZone: false,
                zoneName: null,
                currentMusic: '',
                regionCount: 0,
                musicFiles,
            };
        }
        const profile = loader.effectEnvSndData?.get(zone.name);
        return {
            hasZone: true,
            zoneName: zone.name,
            zoneType: zone.type,
            currentMusic: profile?.music || '',
            regionCount: zone.regions.length,
            musicFiles,
        };
    }

    async function setMusic(fileName) {
        const reg = getCurrentRegion();
        if (!reg) return;
        const zone = findZoneForRegion(loader, reg.x, reg.y);
        if (!zone) {
            setStatus(`Region (${reg.x},${reg.y}): no zone — assign one via the Music editor first`);
            return;
        }
        if (!loader.effectEnvSndData) {
            setStatus('No effectenvsnd.txt loaded');
            return;
        }

        let profile = loader.effectEnvSndData.get(zone.name);
        if (profile) {
            profile.music = fileName;
        } else {
            profile = {
                name: zone.name,
                music: fileName,
                periods: DEFAULT_SOUND_PERIODS.map((p) => ({ name: p.name, ambients: [] })),
            };
            loader.effectEnvSndData.set(zone.name, profile);
        }

        try {
            // Rewrites only this profile's block of the file as last saved.
            const soundText = serializeEffectEnvSnd(loader.effectEnvSndData, loader.effectEnvSndText);
            const soundDir = joinPath(loader.rootDirPath, 'Media', 'server_dep', 'silkroad', 'textdata');
            await ensureDir(soundDir);
            await writeBinary(
                joinPath(soundDir, 'effectenvsnd.txt'),
                encodeTextFile(soundText, loader.textFileFormats?.effectEnvSnd),
            );
            loader.effectEnvSndText = soundText;
            useMapRuntimeStore.getState().setDebugInfo({ music: fileName });
            setStatus(`Zone "${zone.name}" (${zone.regions.length} region${zone.regions.length === 1 ? '' : 's'}): music = ${fileName}`);
        } catch (err) {
            setStatus(`Save failed: ${err?.message ?? err}`);
        }
    }

    function setEnv(envID) {
        const reg = getCurrentRegion();
        if (!reg) return;
        const { data } = getRegionData(loader, reg.x, reg.y);
        if (!data?.meshData) {
            setStatus('Region not loaded');
            return;
        }
        const id = envID | 0;
        for (const block of data.meshData.blocks) {
            block.environmentID = id;
        }
        data.meshData.dirty = true;
        setStatus(`Region (${reg.x},${reg.y}): env = ${id}`);
    }

    return {
        beginHeightPreview,
        setHeightDelta,
        commitHeightPreview,
        cancelHeightPreview,
        isHeightPreviewActive,
        flattenHeight,
        fillWithWater,
        removeWater,
        paintFloor,
        clearObjects,
        setClimate,
        setEnv,
        transformRegion,
        getMusicState,
        setMusic,
    };
}
