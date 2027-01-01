// @ts-nocheck
import * as THREE from 'three';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { createDebugRegionLabelSprite } from '@/features/editor/map/runtime/map-runtime-debug-labels';

export function createMapRuntimeDebugGridController({ scene, loader, REGION_SIZE, navmeshTool, onActivateEditor }) {
    let enabled = false;
    let activeMode = null;
    const activeModes = new Set();
    const debugGridObjects = [];

    function clear() {
        for (const obj of debugGridObjects) {
            scene.remove(obj.lines);
            scene.remove(obj.label);
            obj.lines.geometry.dispose();
            obj.lines.material.dispose();
            obj.label.material.map.dispose();
            obj.label.material.dispose();
        }
        debugGridObjects.length = 0;
    }

    function update() {
        clear();
        if (!enabled) return;

        for (const [key, data] of loader.loadedRegions) {
            if (!data.terrain) continue;
            const [rx, ry] = key.split(',').map(Number);
            const mx = data.terrain.position.x;
            const mz = data.terrain.position.z;
            const half = REGION_SIZE / 2;

            const mfoActive = loader.mapInfo && loader.mapInfo.hasRegion(rx, ry);
            const borderColor = mfoActive ? 0x4a9e3f : 0xcc8833;
            const titleColor = mfoActive ? '#4a9e3f' : '#cc8833';

            const hasTerrain = !!data.terrain;
            const hasO2 = loader.objectLoader.regionO2Data.has(key);
            const hasNvm = !!data.nvmData;
            const infoLines = [
                { text: `m: ${hasTerrain ? 'loaded' : 'not found'}`, color: hasTerrain ? '#4a9e3f' : '#cc4444' },
                { text: `o2: ${hasO2 ? 'loaded' : 'not found'}`, color: hasO2 ? '#4a9e3f' : '#cc4444' },
                { text: `nvm: ${hasNvm ? 'loaded' : 'not found'}`, color: hasNvm ? '#4a9e3f' : '#cc4444' },
                { text: `mfo: ${mfoActive ? 'on' : 'off'}`, color: mfoActive ? '#4a9e3f' : '#cc8833' },
            ];

            const y0 = -100;
            const y1 = 2000;
            const pts = [
                new THREE.Vector3(mx - half, y0, mz - half),
                new THREE.Vector3(mx + half, y0, mz - half),
                new THREE.Vector3(mx + half, y0, mz + half),
                new THREE.Vector3(mx - half, y0, mz + half),
                new THREE.Vector3(mx - half, y0, mz - half),
                new THREE.Vector3(mx - half, y1, mz - half),
                new THREE.Vector3(mx + half, y1, mz - half),
                new THREE.Vector3(mx + half, y1, mz + half),
                new THREE.Vector3(mx - half, y1, mz + half),
                new THREE.Vector3(mx - half, y1, mz - half),
            ];
            const geo = new THREE.BufferGeometry().setFromPoints(pts);
            const lineMat = new THREE.LineBasicMaterial({
                color: borderColor,
                transparent: true,
                opacity: 0.6,
                depthTest: false,
            });
            const lines = new THREE.Line(geo, lineMat);
            lines.renderOrder = 999;
            lines.raycast = () => {};
            scene.add(lines);

            const label = createDebugRegionLabelSprite(`${ry}/${rx}`, titleColor, infoLines);
            label.position.set(mx, y1 + 100, mz);
            label.userData = { isDebugLabel: true, regionX: rx, regionY: ry };
            scene.add(label);

            debugGridObjects.push({ lines, label });
        }
    }

    function deactivateMode(mode) {
        activeModes.delete(mode);
        useMapRuntimeStore.getState().setRuntimeMode(mode, false);
        if (mode === 'debug') {
            enabled = false;
            update();
        } else if (mode === 'navmesh') {
            navmeshTool.setNavmeshEnabled(false);
        }
    }

    function activateMode(mode) {
        activeModes.add(mode);
        useMapRuntimeStore.getState().setRuntimeMode(mode, true);
        if (mode === 'editor') {
            onActivateEditor();
        } else if (mode === 'debug') {
            enabled = true;
            update();
        } else if (mode === 'navmesh') {
            navmeshTool.setNavmeshEnabled(true);
        }
    }

    function setActiveMode(mode) {
        if (activeModes.has(mode)) {
            deactivateMode(mode);
            activeMode = activeModes.size > 0 ? [...activeModes].pop() : null;
        } else {
            activateMode(mode);
            activeMode = mode;
        }
    }

    function resetModes() {
        activeModes.clear();
        activeMode = null;
        enabled = false;
        update();
        navmeshTool.setNavmeshEnabled(false);
        useMapRuntimeStore.getState().resetRuntimeModes();
    }

    function handleDebugPick(sprite, setStatus) {
        if (!enabled || !loader.mapInfo) return;
        const { regionX, regionY } = sprite.userData;
        const wasActive = loader.mapInfo.hasRegion(regionX, regionY);
        loader.mapInfo.setRegionActive(regionX, regionY, !wasActive);
        loader.markRegionMfoChanged(regionX, regionY);
        const state = wasActive ? 'OFF' : 'ON';
        setStatus(`Region ${regionY}/${regionX} MFO: ${state}`);
        update();
    }

    return {
        update,
        clear,
        isEnabled: () => enabled,
        setActiveMode,
        activateMode,
        deactivateMode,
        resetModes,
        handleDebugPick,
    };
}
