// @ts-nocheck
import * as THREE from 'three';

export function enterWaterSelectionMode(runtime, { scene, loader, createBlockGrid, blockSize }) {
    for (const [, data] of loader.loadedRegions) {
        if (!data.terrain) continue;
        const grid = createBlockGrid(data.terrain);
        scene.add(grid);
        runtime.waterGrids.push(grid);
    }

    if (!runtime.hoverHighlight) {
        const geo = new THREE.PlaneGeometry(blockSize - 4, blockSize - 4);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.1,
            depthTest: false,
            side: THREE.DoubleSide,
        });
        runtime.hoverHighlight = new THREE.Mesh(geo, mat);
        runtime.hoverHighlight.renderOrder = 999;
    }
    runtime.hoverHighlight.visible = false;
    scene.add(runtime.hoverHighlight);
}

export function exitWaterSelectionMode(
    runtime,
    { scene, isObjectsHidden, setObjectsHidden, waterStore, updateWaterSelectionUI },
) {
    for (const grid of runtime.waterGrids) {
        scene.remove(grid);
        grid.geometry.dispose();
        grid.material.dispose();
    }
    runtime.waterGrids.length = 0;

    for (const [, entry] of runtime.selectedBlocks) {
        scene.remove(entry.highlight);
        entry.highlight.geometry.dispose();
        entry.highlight.material.dispose();
    }
    runtime.selectedBlocks.clear();

    if (runtime.hoverHighlight) {
        scene.remove(runtime.hoverHighlight);
        runtime.hoverHighlight.visible = false;
    }

    runtime.waterPaintMode = null;
    updateWaterSelectionUI();

    if (isObjectsHidden()) setObjectsHidden(false);
}

export function updateWaterSelectionHeightControl(runtime, { loader, waterStore }) {
    // Show slider whenever at least one selected block has water/ice.
    // Display value = average height across the water blocks in selection
    // (rounded), so the user immediately sees the real current level.
    let sum = 0, n = 0;
    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block || block.waterType < 0) continue;
        sum += block.waterHeight;
        n += 1;
    }

    if (n > 0) {
        waterStore.getState().setShowHeightControl(true);
        waterStore.getState().setWaterHeight(Math.round(sum / n));
    } else {
        waterStore.getState().setShowHeightControl(false);
    }

    let aSet = null, aMixed = false;
    let bSet = null, bMixed = false;
    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block) continue;
        const w = (block.waterWaveType ?? 0) & 0x03;
        const a = (w & 1) === 1;
        const b = (w & 2) === 2;
        if (aSet === null) aSet = a; else if (a !== aSet) aMixed = true;
        if (bSet === null) bSet = b; else if (b !== bSet) bMixed = true;
    }
    waterStore.getState().setWaveBits(aMixed ? null : (aSet ?? false), bMixed ? null : (bSet ?? false));
}

export function updateWaterSelectionUI(runtime, { waterStore, updateWaterHeightControl }) {
    waterStore.getState().setSelectionCount(runtime.selectedBlocks.size);
    updateWaterHeightControl();
}

export function waterPaintBlock(runtime, info, key, { scene, createBlockPlane, updateWaterSelectionUI }) {
    if (runtime.waterPaintMode === 'deselect') {
        if (!runtime.selectedBlocks.has(key)) return;
        const entry = runtime.selectedBlocks.get(key);
        scene.remove(entry.highlight);
        entry.highlight.geometry.dispose();
        entry.highlight.material.dispose();
        runtime.selectedBlocks.delete(key);
    } else {
        if (runtime.selectedBlocks.has(key)) return;
        const block = info.regionData.meshData.blocks.find((b) => b.xBlock === info.xBlock && b.zBlock === info.zBlock);
        const color = block && block.waterType === 1 ? 0xaaddff : block && block.waterType === 0 ? 0x2288cc : 0xe8c547;
        const highlight = createBlockPlane(info.regionData.terrain, info.xBlock, info.zBlock, color, 0.25);
        scene.add(highlight);
        runtime.selectedBlocks.set(key, {
            regionKey: info.regionKey,
            xBlock: info.xBlock,
            zBlock: info.zBlock,
            highlight,
        });
    }

    updateWaterSelectionUI();
}

export function waterClickBlock(
    runtime,
    { raycastTerrain, waterStore, getBlocksInSquare, makeBlockKey, waterPaintBlock },
) {
    const hit = raycastTerrain();
    if (!hit) return;

    const brushSize = waterStore.getState().brushSize;
    const blocks = getBlocksInSquare(hit.point.x, hit.point.z, brushSize);
    if (blocks.length === 0) return;

    const firstKey = makeBlockKey(blocks[0].regionKey, blocks[0].xBlock, blocks[0].zBlock);
    runtime.waterPaintMode = runtime.selectedBlocks.has(firstKey) ? 'deselect' : 'select';
    for (const info of blocks) {
        const key = makeBlockKey(info.regionKey, info.xBlock, info.zBlock);
        waterPaintBlock(info, key);
    }
}

export function clearWaterSelection(runtime, { scene, updateWaterSelectionUI }) {
    for (const [, entry] of runtime.selectedBlocks) {
        scene.remove(entry.highlight);
        entry.highlight.geometry.dispose();
        entry.highlight.material.dispose();
    }
    runtime.selectedBlocks.clear();
    updateWaterSelectionUI();
}

export function updateWaterHover(
    runtime,
    {
        sceneCtx,
        waterStore,
        blockSize,
        regionSize,
        raycastTerrain,
        getBlockAt,
        getBlocksInSquare,
        makeBlockKey,
        waterPaintBlock,
    },
) {
    if (!runtime.hoverHighlight) return;

    if (!sceneCtx.flyControls.isLeftMouseDown) {
        runtime.waterPaintMode = null;
    }

    const brushSize = waterStore.getState().brushSize;
    if (brushSize !== runtime.waterBrushSizeCached) {
        runtime.waterBrushSizeCached = brushSize;
        runtime.hoverHighlight.geometry.dispose();
        const newGeo = new THREE.PlaneGeometry(brushSize * blockSize - 4, brushSize * blockSize - 4);
        newGeo.rotateX(-Math.PI / 2);
        runtime.hoverHighlight.geometry = newGeo;
    }

    const hit = raycastTerrain();
    if (!hit) {
        runtime.hoverHighlight.visible = false;
        return;
    }

    const info = getBlockAt(hit.point.x, hit.point.z);
    if (!info) {
        runtime.hoverHighlight.visible = false;
        return;
    }

    const half = regionSize / 2;
    const bHalf = Math.floor(brushSize / 2);
    const cx = info.regionData.terrain.position.x + half - info.xBlock * blockSize - blockSize / 2;
    const cz = info.regionData.terrain.position.z + info.zBlock * blockSize + blockSize / 2 - half;
    const offset = (brushSize - 1) / 2 - bHalf;
    runtime.hoverHighlight.position.x = cx - offset * blockSize;
    runtime.hoverHighlight.position.y = info.regionData.terrain.position.y + 7;
    runtime.hoverHighlight.position.z = cz + offset * blockSize;
    runtime.hoverHighlight.visible = true;

    if (runtime.waterPaintMode && sceneCtx.flyControls.isLeftMouseDown) {
        const blocks = getBlocksInSquare(hit.point.x, hit.point.z, brushSize);
        for (const block of blocks) {
            const key = makeBlockKey(block.regionKey, block.xBlock, block.zBlock);
            waterPaintBlock(block, key);
        }
    }
}
