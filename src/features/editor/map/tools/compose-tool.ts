// @ts-nocheck
import * as THREE from 'three';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useComposeStore } from '@/features/editor/map/state/compose-store';
import { profileFor } from '@/features/editor/map/tools/compose/compose-profiles';
import { regionsIntersectingPolygon } from '@/features/editor/map/tools/polygon-area';
import { computeScatterLocal } from '@/features/editor/map/tools/compose/compose-local';

const REGION_SIZE = 1920;
const GRID_SIZE = 97;

// Compose tool — interactive: user draws a closed polygon on the terrain
// (click points like the Path tool), then Preview/Apply scatters objects only
// at positions inside the polygon. Slope and existing-object collision
// filters still apply on top.

export function createComposeTool({
    scene,
    camera,
    loader,
    setStatus,
    getTerrainHeightAt,
    undoManager,
    raycastTerrain,
}) {
    // ── Polygon visualization (markers + edges + closing dashed edge) ────
    let polylineMesh = null;
    let pointMarkersMesh = null;
    let closeEdgeMesh = null;
    function disposePolygonVisual() {
        for (const m of [polylineMesh, pointMarkersMesh, closeEdgeMesh]) {
            if (m) {
                m.parent?.remove(m);
                m.geometry?.dispose();
                m.material?.dispose();
            }
        }
        polylineMesh = null;
        pointMarkersMesh = null;
        closeEdgeMesh = null;
    }
    function refreshPolygonVisual() {
        disposePolygonVisual();
        const pts = useComposeStore.getState().polygonPoints;
        if (pts.length === 0) return;

        // Yellow point markers above each anchor.
        const markerGeom = new THREE.BufferGeometry();
        const markerArr = new Float32Array(pts.length * 3);
        for (let i = 0; i < pts.length; i++) {
            markerArr[i * 3] = pts[i].x;
            markerArr[i * 3 + 1] = pts[i].y + 3;
            markerArr[i * 3 + 2] = pts[i].z;
        }
        markerGeom.setAttribute('position', new THREE.BufferAttribute(markerArr, 3));
        pointMarkersMesh = new THREE.Points(
            markerGeom,
            new THREE.PointsMaterial({
                color: 0xe8c547,
                size: 10,
                sizeAttenuation: false,
                depthTest: false,
                transparent: true,
            }),
        );
        pointMarkersMesh.renderOrder = 998;
        scene.add(pointMarkersMesh);

        if (pts.length >= 2) {
            const lineGeom = new THREE.BufferGeometry();
            const lineArr = new Float32Array(pts.length * 3);
            for (let i = 0; i < pts.length; i++) {
                lineArr[i * 3] = pts[i].x;
                lineArr[i * 3 + 1] = pts[i].y + 2;
                lineArr[i * 3 + 2] = pts[i].z;
            }
            lineGeom.setAttribute('position', new THREE.BufferAttribute(lineArr, 3));
            polylineMesh = new THREE.Line(
                lineGeom,
                new THREE.LineBasicMaterial({ color: 0xe8c547, depthTest: false, transparent: true, opacity: 0.85 }),
            );
            polylineMesh.renderOrder = 999;
            scene.add(polylineMesh);
        }

        // Dashed closing edge — last → first — drawn once ≥3 points exist so
        // the user can see the area is closed before previewing.
        if (pts.length >= 3) {
            const first = pts[0];
            const last = pts[pts.length - 1];
            const closeGeom = new THREE.BufferGeometry();
            closeGeom.setAttribute(
                'position',
                new THREE.BufferAttribute(
                    new Float32Array([last.x, last.y + 2, last.z, first.x, first.y + 2, first.z]),
                    3,
                ),
            );
            const closeMat = new THREE.LineDashedMaterial({
                color: 0xe8c547,
                dashSize: 6,
                gapSize: 4,
                depthTest: false,
                transparent: true,
                opacity: 0.7,
            });
            closeEdgeMesh = new THREE.Line(closeGeom, closeMat);
            closeEdgeMesh.computeLineDistances();
            closeEdgeMesh.renderOrder = 999;
            scene.add(closeEdgeMesh);
        }
    }

    // ── Preview overlay (ghost dots) ─────────────────────────────
    let previewPoints = null;
    function clearPreview() {
        if (previewPoints && previewPoints.parent) previewPoints.parent.remove(previewPoints);
        if (previewPoints) {
            previewPoints.geometry?.dispose();
            previewPoints.material?.dispose();
        }
        previewPoints = null;
    }
    function renderPreview(placements) {
        clearPreview();
        if (!placements || placements.length === 0) return;
        const geom = new THREE.BufferGeometry();
        const arr = new Float32Array(placements.length * 3);
        for (let i = 0; i < placements.length; i++) {
            arr[i * 3] = placements[i].x;
            arr[i * 3 + 1] = placements[i].y + 1.5;
            arr[i * 3 + 2] = placements[i].z;
        }
        geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const mat = new THREE.PointsMaterial({
            color: 0xe8c547,
            size: 8,
            sizeAttenuation: false,
            transparent: true,
            opacity: 0.85,
            depthTest: false,
        });
        previewPoints = new THREE.Points(geom, mat);
        previewPoints.renderOrder = 999;
        scene.add(previewPoints);
    }

    // ── Existing-object index for collision avoidance ────────────
    // (Local-space {x,z} per region — fed to the server, which runs the actual
    // distance test as part of the protected distribution pass.)
    function buildExistingIndex(regionKey) {
        const o2Data = loader.objectLoader.regionO2Data.get(regionKey);
        if (!o2Data) return [];
        const wRegionID = ((+regionKey.split(',')[1]) << 8) | (+regionKey.split(',')[0]);
        // Local coordinate space — same as region position before world transform.
        const pts = [];
        for (const entry of o2Data.entries) {
            if (entry.regionID !== wRegionID) continue;
            pts.push({ x: entry.position.x, z: entry.position.z });
        }
        return pts;
    }

    // ── Per-region height grid for the server (raw posAttr.getY, 97×97) ──
    // This is the exact data the protected slope filter reads on the server. It
    // is plain terrain geometry the client already renders — not proprietary.
    function extractRegionHeights(data) {
        const posAttr = data.terrain.geometry.attributes.position;
        const heights = new Float32Array(GRID_SIZE * GRID_SIZE);
        for (let i = 0; i < heights.length; i++) heights[i] = posAttr.getY(i);
        return heights;
    }

    // ── Generate scatter placements ──────────────────────────────
    // The distribution (Poisson/cluster), slope strata, collision and weighted
    // objID/yaw selection run in compose/scatter-compute.ts. This gathers the
    // terrain grids + existing objects, then re-snaps each returned XZ to an
    // exact Y via a terrain raycast before placement.
    //
    // `density` is still expressed "per region" — when the polygon spans multiple
    // regions, each contributes density independently, matching saved presets.
    async function computeScatter(s) {
        if (!s.picks || s.picks.length === 0) return { placements: [], regionsTouched: [], skipped: 0 };
        const polygon = s.polygonPoints;
        if (!polygon || polygon.length < 3) return { placements: [], regionsTouched: [], skipped: 0 };

        const regions = regionsIntersectingPolygon(polygon, loader, REGION_SIZE);
        if (regions.length === 0) return { placements: [], regionsTouched: [], skipped: 0 };

        const regionPayload = [];
        for (const { key, worldX, worldZ } of regions) {
            const data = loader.loadedRegions.get(key);
            if (!data?.terrain?.geometry) continue;
            regionPayload.push({
                key,
                worldX,
                worldZ,
                existing: s.avoidExisting ? buildExistingIndex(key) : [],
                heights: extractRegionHeights(data),
            });
        }
        if (regionPayload.length === 0) return { placements: [], regionsTouched: [], skipped: 0 };

        const params = {
            density: s.density,
            spacing: s.spacing,
            clusterStrength: s.clusterStrength,
            maxSlopeDeg: s.maxSlopeDeg,
            yawJitter: s.yawJitter,
            avoidExisting: s.avoidExisting,
            avoidExistingRadius: s.avoidExistingRadius,
            seed: s.seed | 0,
        };

        const result = await computeScatterLocal({
            polygon,
            params,
            picks: s.picks,
            regions: regionPayload,
        });

        // Re-snap Y locally against the real triangulated terrain (the server only
        // approximates height off the grid; the authoritative Y is the raycast).
        const placements = [];
        let dropped = 0;
        for (const [wx, wz, objID, yaw] of result.positions) {
            const h = getTerrainHeightAt(wx, wz);
            if (h === -Infinity) { dropped++; continue; }
            placements.push({ x: wx, y: h, z: wz, objID, yaw });
        }

        return {
            placements,
            regionsTouched: result.regionsTouched,
            skipped: (result.skipped || 0) + dropped,
        };
    }

    async function preview() {
        const s = useComposeStore.getState();
        if (!s.picks || s.picks.length === 0) {
            setStatus('Compose: pick at least one object first');
            return;
        }
        if (!s.polygonPoints || s.polygonPoints.length < 3) {
            setStatus('Compose: drop at least 3 polygon points first');
            return;
        }
        useComposeStore.getState().setBusy(true);
        try {
            const result = await computeScatter(s);
            useComposeStore.getState().setPreview({
                positions: result.placements,
                regionsTouched: result.regionsTouched,
                skipped: result.skipped,
            });
            renderPreview(result.placements);
            setStatus(
                `Compose preview: ${result.placements.length} placement(s) across ${result.regionsTouched.length} region(s)` +
                    (result.skipped ? ` (${result.skipped} rejected by polygon/slope/collision)` : ''),
            );
        } catch (err) {
            console.error('compose: preview failed', err);
            setStatus(`Compose preview failed: ${err.message || err}`);
        } finally {
            useComposeStore.getState().setBusy(false);
        }
    }

    async function apply() {
        const s = useComposeStore.getState();
        if (!s.picks || s.picks.length === 0) {
            setStatus('Compose: pick at least one object first');
            return;
        }
        if (!s.polygonPoints || s.polygonPoints.length < 3) {
            setStatus('Compose: draw a polygon first (≥3 points)');
            return;
        }
        useComposeStore.getState().setBusy(true);
        try {
            const placements = s.preview?.positions ?? (await computeScatter(s)).placements;
            if (!placements || placements.length === 0) {
                setStatus('Compose: nothing to place');
                return;
            }

            const cx = loader.getCenterX();
            const cy = loader.getCenterY();
            const records = []; // { mesh, parent, o2Data, entry }

            for (const { x: wx, y: wy, z: wz, objID, yaw } of placements) {
                const rx = Math.round(-wx / REGION_SIZE) + cx;
                const ry = Math.round(wz / REGION_SIZE) + cy;
                const worldOffsetX = -(rx - cx) * REGION_SIZE;
                const worldOffsetZ = (ry - cy) * REGION_SIZE;
                const pos = new THREE.Vector3(wx, wy, wz);
                try {
                    const mesh = await loader.objectLoader.addObject(
                        objID,
                        pos,
                        rx,
                        ry,
                        worldOffsetX,
                        worldOffsetZ,
                    );
                    const o2Data = loader.objectLoader.regionO2Data.get(mesh.userData.regionKey);
                    const mother = o2Data?.mothers?.get(mesh.userData.uid);
                    if (s.yawJitter > 0) {
                        mesh.rotation.y = yaw;
                        if (mother && mother.objID === mesh.userData.objID) {
                            mother.yaw = yaw;
                            mother.dirty = true;
                            o2Data.dirty = true;
                        }
                    }
                    records.push({ mesh, parent: mesh.parent, o2Data, mother: mother ?? null });
                } catch (err) {
                    console.error('compose: addObject failed', err);
                }
            }

            // Group into a single undo step. We have direct refs to every mesh and
            // its o2 entry, so undo/redo just toggle their presence — no async
            // reload needed.
            const label = `Compose scatter (${records.length} object${records.length === 1 ? '' : 's'})`;
            undoManager.push?.(
                label,
                () => {
                    for (const r of records) {
                        if (r.parent && r.mesh.parent === r.parent) r.parent.remove(r.mesh);
                        if (r.o2Data && r.mother) {
                            r.o2Data.mothers.delete(r.mother.uid);
                            r.o2Data.dirty = true;
                        }
                    }
                },
                () => {
                    for (const r of records) {
                        if (r.parent) r.parent.add(r.mesh);
                        if (r.o2Data && r.mother && !r.o2Data.mothers.has(r.mother.uid)) {
                            r.o2Data.mothers.set(r.mother.uid, { ...r.mother, dirty: true });
                            r.o2Data.dirty = true;
                        }
                    }
                },
            );

            clearPreview();
            useComposeStore.getState().setPreview(null);
            setStatus(`Compose: placed ${records.length} object(s)`);
        } catch (err) {
            console.error('compose: apply failed', err);
            setStatus(`Compose apply failed: ${err.message || err}`);
        } finally {
            useComposeStore.getState().setBusy(false);
        }
    }

    // ── Picking an object: add to picks, auto-fill profile on first pick ──
    function selectObject(objID) {
        const info = loader.objectLoader.objectInfoMap.get(objID);
        if (!info) return false;
        // Compute a rough bounding radius from cached meshes (if loaded).
        const cached = loader.objectLoader.objectCache.get(objID);
        let radius = 0;
        if (cached) {
            for (const m of cached) {
                if (m.geometry?.boundingSphere) {
                    radius = Math.max(radius, m.geometry.boundingSphere.radius);
                } else if (m.geometry) {
                    m.geometry.computeBoundingSphere();
                    if (m.geometry.boundingSphere) {
                        radius = Math.max(radius, m.geometry.boundingSphere.radius);
                    }
                }
            }
        }
        const store = useComposeStore.getState();
        const isFirstPick = store.picks.length === 0;
        store.addPick({ objID, path: info.path, boundingRadius: radius, weight: 1 });
        if (isFirstPick) {
            const prof = profileFor({ path: info.path, boundingRadius: radius });
            useComposeStore.getState().applyProfileParams({
                profileKey: prof.key,
                params: {
                    density: prof.density,
                    spacing: prof.spacing,
                    maxSlopeDeg: prof.maxSlopeDeg,
                    clusterStrength: prof.clusterStrength,
                    yawJitter: prof.yawJitter,
                },
            });
            setStatus(`Compose: added ${info.path} (profile: ${prof.label})`);
        } else {
            setStatus(`Compose: added ${info.path}`);
        }
        return true;
    }

    function removePick(objID) {
        useComposeStore.getState().removePick(objID);
    }
    function setPickWeight(objID, weight) {
        useComposeStore.getState().setPickWeight(objID, weight);
    }
    function clearPicks() {
        useComposeStore.getState().clearPicks();
    }

    function addPolygonPoint(p) {
        useComposeStore.getState().addPolygonPoint(p);
        refreshPolygonVisual();
    }
    function removeLastPolygonPoint() {
        useComposeStore.getState().removeLastPolygonPoint();
        refreshPolygonVisual();
    }
    function clearPolygon() {
        useComposeStore.getState().clearPolygon();
        disposePolygonVisual();
        clearPreview();
    }

    return {
        name: 'compose',
        enter: () => {
            setStatus('Compose tool — click on the terrain to drop polygon points (need ≥3), then Preview/Apply');
            refreshPolygonVisual();
        },
        exit: () => {
            clearPreview();
            disposePolygonVisual();
            // Polygon points themselves persist across mode toggles so the
            // user doesn't lose their selection if they switch tools briefly.
            useComposeStore.getState().setPreview(null);
        },
        update: () => {},

        onLeftClick: () => {
            const hit = raycastTerrain?.();
            if (!hit) return;
            addPolygonPoint({ x: hit.point.x, y: hit.point.y, z: hit.point.z });
        },

        // Panel API
        selectObject,
        removePick,
        setPickWeight,
        clearPicks,
        addPolygonPoint,
        removeLastPolygonPoint,
        clearPolygon,
        preview,
        apply,
        clearPreview: () => {
            clearPreview();
            useComposeStore.getState().setPreview(null);
        },
    };
}
