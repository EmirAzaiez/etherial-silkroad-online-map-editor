// @ts-nocheck
import * as THREE from 'three';
import {
    addEnvLabelsForRegion,
    clearEnvLabels,
    envIDToColor,
} from '@/features/editor/map/tools/env-tool-label-runtime';

export function enterEnvSelectionMode(
    runtime,
    { scene, loader, createBlockGrid, blockSize, envStore, regionSize, populateEnvProfiles },
) {
    for (const [regionKey, data] of loader.loadedRegions) {
        if (!data.terrain) continue;
        const grid = createBlockGrid(data.terrain);
        scene.add(grid);
        runtime.envGrids.push(grid);
        addEnvLabelsForRegion(runtime, regionKey, data, { scene, loader, envStore, regionSize });
    }

    if (!runtime.envHoverHighlight) {
        const geo = new THREE.PlaneGeometry(blockSize - 4, blockSize - 4);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.1,
            depthTest: false,
            side: THREE.DoubleSide,
        });
        runtime.envHoverHighlight = new THREE.Mesh(geo, mat);
        runtime.envHoverHighlight.renderOrder = 999;
    }
    runtime.envHoverHighlight.visible = false;
    scene.add(runtime.envHoverHighlight);

    populateEnvProfiles();
}

export function exitEnvSelectionMode(runtime, { scene, isObjectsHidden, setObjectsHidden, updateEnvSelectionUI }) {
    for (const grid of runtime.envGrids) {
        scene.remove(grid);
        grid.geometry.dispose();
        grid.material.dispose();
    }
    runtime.envGrids.length = 0;

    clearEnvLabels(runtime, { scene });

    for (const [, entry] of runtime.envSelectedBlocks) {
        scene.remove(entry.highlight);
        entry.highlight.geometry.dispose();
        entry.highlight.material.dispose();
    }
    runtime.envSelectedBlocks.clear();

    if (runtime.envHoverHighlight) {
        scene.remove(runtime.envHoverHighlight);
        runtime.envHoverHighlight.visible = false;
    }

    runtime.envPaintMode = null;
    updateEnvSelectionUI();

    if (isObjectsHidden()) setObjectsHidden(false);
}

export function envPaintBlock(runtime, info, key, { scene, createBlockPlane, updateEnvSelectionUI }) {
    if (runtime.envPaintMode === 'deselect') {
        if (!runtime.envSelectedBlocks.has(key)) return;
        const entry = runtime.envSelectedBlocks.get(key);
        scene.remove(entry.highlight);
        entry.highlight.geometry.dispose();
        entry.highlight.material.dispose();
        runtime.envSelectedBlocks.delete(key);
    } else {
        if (runtime.envSelectedBlocks.has(key)) return;
        const block = info.regionData.meshData.blocks.find((b) => b.xBlock === info.xBlock && b.zBlock === info.zBlock);
        const color = block ? envIDToColor(block.environmentID) : 0xe8c547;
        const highlight = createBlockPlane(info.regionData.terrain, info.xBlock, info.zBlock, color, 0.25);
        scene.add(highlight);
        runtime.envSelectedBlocks.set(key, {
            regionKey: info.regionKey,
            xBlock: info.xBlock,
            zBlock: info.zBlock,
            highlight,
        });
    }
    updateEnvSelectionUI();
}

export function envClickBlock(runtime, { raycastTerrain, envStore, getBlocksInSquare, makeBlockKey, envPaintBlock }) {
    const hit = raycastTerrain();
    if (!hit) return;

    const brushSize = envStore.getState().brushSize;
    const blocks = getBlocksInSquare(hit.point.x, hit.point.z, brushSize);
    if (blocks.length === 0) return;

    const firstKey = makeBlockKey(blocks[0].regionKey, blocks[0].xBlock, blocks[0].zBlock);
    runtime.envPaintMode = runtime.envSelectedBlocks.has(firstKey) ? 'deselect' : 'select';
    for (const info of blocks) {
        const key = makeBlockKey(info.regionKey, info.xBlock, info.zBlock);
        envPaintBlock(info, key);
    }
}

export function clearEnvSelection(runtime, { scene, updateEnvSelectionUI }) {
    for (const [, entry] of runtime.envSelectedBlocks) {
        scene.remove(entry.highlight);
        entry.highlight.geometry.dispose();
        entry.highlight.material.dispose();
    }
    runtime.envSelectedBlocks.clear();
    updateEnvSelectionUI();
}

export function updateEnvHover(
    runtime,
    {
        sceneCtx,
        envStore,
        blockSize,
        regionSize,
        raycastTerrain,
        getBlockAt,
        getBlocksInSquare,
        makeBlockKey,
        envPaintBlock,
    },
) {
    if (!runtime.envHoverHighlight) return;

    if (!sceneCtx.flyControls.isLeftMouseDown) {
        runtime.envPaintMode = null;
    }

    const brushSize = envStore.getState().brushSize;
    if (brushSize !== runtime.envBrushSizeCached) {
        runtime.envBrushSizeCached = brushSize;
        runtime.envHoverHighlight.geometry.dispose();
        const newGeo = new THREE.PlaneGeometry(brushSize * blockSize - 4, brushSize * blockSize - 4);
        newGeo.rotateX(-Math.PI / 2);
        runtime.envHoverHighlight.geometry = newGeo;
    }

    const hit = raycastTerrain();
    if (!hit) {
        runtime.envHoverHighlight.visible = false;
        return;
    }

    const info = getBlockAt(hit.point.x, hit.point.z);
    if (!info) {
        runtime.envHoverHighlight.visible = false;
        return;
    }

    const half = regionSize / 2;
    const bHalf = Math.floor(brushSize / 2);
    const cx = info.regionData.terrain.position.x + half - info.xBlock * blockSize - blockSize / 2;
    const cz = info.regionData.terrain.position.z + info.zBlock * blockSize + blockSize / 2 - half;
    const offset = (brushSize - 1) / 2 - bHalf;
    runtime.envHoverHighlight.position.x = cx - offset * blockSize;
    runtime.envHoverHighlight.position.y = info.regionData.terrain.position.y + 7;
    runtime.envHoverHighlight.position.z = cz + offset * blockSize;
    runtime.envHoverHighlight.visible = true;

    if (runtime.envPaintMode && sceneCtx.flyControls.isLeftMouseDown) {
        const blocks = getBlocksInSquare(hit.point.x, hit.point.z, brushSize);
        for (const block of blocks) {
            const key = makeBlockKey(block.regionKey, block.xBlock, block.zBlock);
            envPaintBlock(block, key);
        }
    }
}

export function updateEnvSelectionUI(runtime, { envStore, loader }) {
    const count = runtime.envSelectedBlocks.size;
    envStore.getState().setSelectionCount(count);

    if (count === 0) {
        envStore.getState().setCurrentProfile('');
        return;
    }

    const last = [...runtime.envSelectedBlocks.values()].pop();
    const data = loader.loadedRegions.get(last.regionKey);
    if (data) {
        const block = data.meshData.blocks.find((b) => b.xBlock === last.xBlock && b.zBlock === last.zBlock);
        if (block && loader.environmentData) {
            const profile = loader.environmentData.profiles.get(block.environmentID);
            envStore
                .getState()
                .setCurrentProfile(profile ? `${block.environmentID} — ${profile.name}` : `${block.environmentID}`);
        }
    }
}
