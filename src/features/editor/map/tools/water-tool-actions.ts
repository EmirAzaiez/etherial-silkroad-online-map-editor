// @ts-nocheck
import * as THREE from 'three';
import { createWaterMesh } from '@/shared/game/engine/terrain';

function getRegionCoords(regionKey) {
    const [rx, ry] = regionKey.split(',').map(Number);
    return { rx, ry };
}

export function applyWaterType(
    runtime,
    newType,
    { scene, loader, getTerrainMeshes, regionSize, blockSize, setStatus },
) {
    if (runtime.selectedBlocks.size === 0) return;

    const { centerX, centerY } = loader.getBounds();
    const typeNames = { '-1': 'None', '0': 'Water', '1': 'Ice' };

    // Track regions that were in combined-mesh mode and need a full rebuild
    const combinedRegionsToRebuild = new Set();

    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;

        const { rx, ry } = getRegionCoords(entry.regionKey);
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block) continue;

        const wasNone = block.waterType < 0;
        block.waterType = newType;
        data.meshData.dirty = true;

        if (data.water) {
            if (data.water.userData._waterBlocks) {
                // Combined mesh — defer full rebuild after vertex/type updates
                combinedRegionsToRebuild.add(entry.regionKey);
            } else {
                const toRemove = [];
                data.water.traverse((child) => {
                    if (
                        child.userData.isWater &&
                        child.userData.xBlock === entry.xBlock &&
                        child.userData.zBlock === entry.zBlock
                    ) {
                        toRemove.push(child);
                    }
                });
                for (const child of toRemove) {
                    child.geometry.dispose();
                    if (!child.material._shared) child.material.dispose();
                    data.water.remove(child);
                }
            }
        }

        // Init waterHeight only when activating water on a previously-None block
        // with no height ever set (sentinel: exactly 0). Negative heights are valid.
        // Strategy: average waterHeight of all other water blocks in the same region.
        // Fallback: ground raycast + 20.
        if (newType >= 0 && wasNone && block.waterHeight === 0) {
            let sum = 0, n = 0;
            for (const b of data.meshData.blocks) {
                if (b !== block && b.waterType >= 0 && b.waterHeight !== 0) {
                    sum += b.waterHeight;
                    n += 1;
                }
            }
            if (n > 0) {
                block.waterHeight = sum / n;
            } else {
                const half = regionSize / 2;
                const cx = data.terrain.position.x + half - entry.xBlock * blockSize - blockSize / 2;
                const cz = data.terrain.position.z + entry.zBlock * blockSize + blockSize / 2 - half;
                const groundRay = new THREE.Raycaster(new THREE.Vector3(cx, 50000, cz), new THREE.Vector3(0, -1, 0));
                groundRay.far = 100000;
                const groundHits = groundRay.intersectObjects(getTerrainMeshes(), false);
                if (groundHits.length > 0) block.waterHeight = groundHits[0].point.y + 20;
                else block.waterHeight = 100;
            }
        }

        if (newType >= 0 && !combinedRegionsToRebuild.has(entry.regionKey)) {
            if (!data.water) {
                data.water = new THREE.Group();
                scene.add(data.water);
            }

            const isIce = newType === 1;
            const waterGeo = new THREE.PlaneGeometry(blockSize, blockSize);
            waterGeo.rotateX(-Math.PI / 2);
            const waterMat = new THREE.MeshLambertMaterial({
                color: isIce ? 0xaaddff : 0x2288cc,
                transparent: true,
                opacity: 0.5,
                side: THREE.DoubleSide,
            });
            const waterMesh = new THREE.Mesh(waterGeo, waterMat);

            const regionXOff = rx - centerX;
            const regionYOff = ry - centerY;
            waterMesh.position.x = -(
                regionXOff * regionSize +
                entry.xBlock * blockSize +
                blockSize / 2 -
                regionSize / 2
            );
            waterMesh.position.y = block.waterHeight;
            waterMesh.position.z = regionYOff * regionSize + entry.zBlock * blockSize + blockSize / 2 - regionSize / 2;
            waterMesh.userData = {
                isWater: true,
                regionX: rx,
                regionY: ry,
                xBlock: entry.xBlock,
                zBlock: entry.zBlock,
            };

            data.water.add(waterMesh);
        }

        const color = newType === 1 ? 0xaaddff : newType === 0 ? 0x2288cc : 0xe8c547;
        entry.highlight.material.color.setHex(color);
    }

    // Rebuild combined-mesh regions from scratch (preserves all other water blocks)
    for (const regionKey of combinedRegionsToRebuild) {
        const data = loader.loadedRegions.get(regionKey);
        if (!data || !data.water) continue;
        const { rx, ry } = getRegionCoords(regionKey);
        while (data.water.children.length > 0) {
            const child = data.water.children[0];
            if (child.geometry) child.geometry.dispose();
            data.water.remove(child);
        }
        scene.remove(data.water);
        data.water = createWaterMesh(data.meshData, rx - centerX, ry - centerY);
        if (data.water) scene.add(data.water);
    }

    setStatus(`Applied ${typeNames[String(newType)]} to ${runtime.selectedBlocks.size} block(s)`);
}

export function adjustWaterHeight(runtime, delta, { scene, loader, setStatus, updateWaterHeightControl }) {
    if (runtime.selectedBlocks.size === 0) return;

    let count = 0;
    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;

        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block || block.waterType < 0) continue;

        block.waterHeight += delta;
        data.meshData.dirty = true;

        if (data.water) {
            if (data.water.userData._waterBlocks) {
                while (data.water.children.length > 0) {
                    const child = data.water.children[0];
                    if (child.geometry) child.geometry.dispose();
                    data.water.remove(child);
                }
                scene.remove(data.water);
                const { rx, ry } = getRegionCoords(entry.regionKey);
                data.water = createWaterMesh(
                    data.meshData,
                    rx - loader.getBounds().centerX,
                    ry - loader.getBounds().centerY,
                );
                if (data.water) scene.add(data.water);
            } else {
                data.water.traverse((child) => {
                    if (
                        child.userData.isWater &&
                        child.userData.xBlock === entry.xBlock &&
                        child.userData.zBlock === entry.zBlock
                    ) {
                        child.position.y = block.waterHeight;
                    }
                });
            }
        }
        count += 1;
    }

    if (count > 0) {
        setStatus(`Water height ${delta > 0 ? '+' : ''}${delta} (${count} block(s))`);
        updateWaterHeightControl();
    }
}

export function levelWaterHeight(runtime, { loader, setStatus, updateWaterHeightControl }) {
    if (runtime.selectedBlocks.size === 0) return;

    let sum = 0;
    let count = 0;
    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block || block.waterType < 0) continue;
        sum += block.waterHeight;
        count += 1;
    }

    if (count === 0) return;
    const avgHeight = Math.round(sum / count);

    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block || block.waterType < 0) continue;

        block.waterHeight = avgHeight;
        data.meshData.dirty = true;

        if (data.water) {
            data.water.traverse((child) => {
                if (
                    child.userData.isWater &&
                    child.userData.xBlock === entry.xBlock &&
                    child.userData.zBlock === entry.zBlock
                ) {
                    child.position.y = avgHeight;
                }
            });
        }
    }

    setStatus(`Leveled ${count} block(s) to height ${avgHeight}`);
    updateWaterHeightControl();
}

/**
 * Toggle a single bit of waterWaveType on selected blocks.
 * waterWaveType is a 2-bit mask (observed from real game data):
 *   bit 0 (value 1) = wave style A
 *   bit 1 (value 2) = wave style B
 * The two can combine (value 3). Other bits are always 0 in valid data.
 */
export function applyWaterWaveBit(runtime, bit, on, { loader, setStatus, updateWaterHeightControl }) {
    if (runtime.selectedBlocks.size === 0) return;
    if (bit !== 1 && bit !== 2) return;

    let count = 0;
    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block) continue;

        // Sanitize: only the low 2 bits are meaningful — strip noise from corrupted blocks
        const current = (block.waterWaveType ?? 0) & 0x03;
        const next = on ? (current | bit) : (current & ~bit);
        block.waterWaveType = next;
        data.meshData.dirty = true;
        count += 1;
    }

    if (count > 0) {
        const label = bit === 1 ? 'A' : 'B';
        setStatus(`Wave ${label} ${on ? 'On' : 'Off'} on ${count} block(s)`);
        updateWaterHeightControl();
    }
}

export function setWaterHeight(runtime, newHeight, { scene, loader, updateWaterHeightControl }) {
    if (runtime.selectedBlocks.size === 0) return;

    const combinedRegionsToRebuild = new Set();

    for (const [, entry] of runtime.selectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (!block || block.waterType < 0) continue;

        block.waterHeight = newHeight;
        data.meshData.dirty = true;

        if (data.water) {
            if (data.water.userData._waterBlocks) {
                combinedRegionsToRebuild.add(entry.regionKey);
            } else {
                data.water.traverse((child) => {
                    if (
                        child.userData.isWater &&
                        child.userData.xBlock === entry.xBlock &&
                        child.userData.zBlock === entry.zBlock
                    ) {
                        child.position.y = newHeight;
                    }
                });
            }
        }
    }

    const { centerX, centerY } = loader.getBounds();
    for (const regionKey of combinedRegionsToRebuild) {
        const data = loader.loadedRegions.get(regionKey);
        if (!data || !data.water) continue;
        const [rx, ry] = regionKey.split(',').map(Number);
        while (data.water.children.length > 0) {
            const child = data.water.children[0];
            if (child.geometry) child.geometry.dispose();
            data.water.remove(child);
        }
        scene.remove(data.water);
        data.water = createWaterMesh(data.meshData, rx - centerX, ry - centerY);
        if (data.water) scene.add(data.water);
    }

    updateWaterHeightControl();
}
