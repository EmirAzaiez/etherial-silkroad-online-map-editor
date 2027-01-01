// @ts-nocheck
import * as THREE from 'three';
import {
    createEnvLabelMesh as createEnvLabelMeshEntry,
    drawEnvLabelsOnCanvas,
} from '@/features/editor/map/tools/env-tool-labels';

export function envIDToColor(envID) {
    const hue = (envID * 137) % 360;
    return new THREE.Color().setHSL(hue / 360, 0.6, 0.45);
}

export function addEnvLabelsForRegion(runtime, regionKey, data, { scene, loader, envStore, regionSize }) {
    if (runtime.envLabelMeshes.has(regionKey)) return;
    const result = createEnvLabelMeshEntry({
        data,
        regionSize,
        getProfileName: (envID) => loader.environmentData?.profiles.get(envID)?.name || '',
    });
    if (!result) return;
    result.mesh.visible = envStore.getState().labelsVisible;
    scene.add(result.mesh);
    runtime.envLabelMeshes.set(regionKey, result);
}

export function clearEnvLabels(runtime, { scene }) {
    for (const [, entry] of runtime.envLabelMeshes) {
        scene.remove(entry.mesh);
        entry.mesh.material.map.dispose();
        entry.mesh.material.dispose();
        entry.mesh.geometry.dispose();
    }
    runtime.envLabelMeshes.clear();
}

export function updateEnvLabelsForBlocks(runtime, entries, { loader }) {
    const regionKeys = new Set(entries.map((entry) => entry.regionKey));
    for (const regionKey of regionKeys) {
        const entry = runtime.envLabelMeshes.get(regionKey);
        const data = loader.loadedRegions.get(regionKey);
        if (!entry || !data || !data.meshData) continue;
        drawEnvLabelsOnCanvas(
            entry.ctx,
            data.meshData.blocks,
            96,
            (envID) => loader.environmentData?.profiles.get(envID)?.name || '',
        );
        entry.mesh.material.map.needsUpdate = true;
    }
}

export function syncEnvRegions(runtime, { loader, scene, createBlockGrid, envStore, regionSize }) {
    for (const [regionKey, data] of loader.loadedRegions) {
        if (!data.terrain) continue;
        const hasGrid = runtime.envGrids.some(
            (grid) => grid.position.x === data.terrain.position.x && grid.position.z === data.terrain.position.z,
        );
        if (!hasGrid) {
            const grid = createBlockGrid(data.terrain);
            scene.add(grid);
            runtime.envGrids.push(grid);
            addEnvLabelsForRegion(runtime, regionKey, data, { scene, loader, envStore, regionSize });
        }
    }
}

export function setEnvLabelsVisible(runtime, visible) {
    for (const [, entry] of runtime.envLabelMeshes) {
        entry.mesh.visible = visible;
    }
}
