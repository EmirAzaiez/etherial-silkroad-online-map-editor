// @ts-nocheck
import * as THREE from 'three';
import { REGION_SIZE, BLOCK_SIZE } from './constants';

/**
 * Create block utility functions bound to a loader instance.
 */
export function createBlockUtils(loader) {
    function makeBlockKey(regionKey, xBlock, zBlock) {
        return `${regionKey}:${xBlock},${zBlock}`;
    }

    /** Resolve a block from a region we already know contains the point. */
    function _blockIn(key, data, worldX, worldZ) {
        const mesh = data?.terrain;
        if (!mesh) return null;
        const half = REGION_SIZE / 2;
        const localX = worldX - mesh.position.x;
        const localZ = worldZ - mesh.position.z;
        if (localX < -half || localX >= half || localZ < -half || localZ >= half) return null;
        const xBlock = Math.floor((half - localX) / BLOCK_SIZE);
        const zBlock = Math.floor((localZ + half) / BLOCK_SIZE);
        if (xBlock < 0 || xBlock > 5 || zBlock < 0 || zBlock > 5) return null;
        return { regionKey: key, regionData: data, xBlock, zBlock };
    }

    function getBlockAt(worldX, worldZ) {
        // Direct lookup. Region meshes sit at position
        //   x = -(rx - centerX) * REGION_SIZE, z = (ry - centerY) * REGION_SIZE
        // so the containing region is arithmetic, not a search. getBlocksInSquare
        // calls this once per block of the brush, and the old linear scan walked
        // every loaded region (225 at the default radius) each time.
        const bounds = loader._bounds;
        if (bounds) {
            const rx = bounds.centerX - Math.floor(worldX / REGION_SIZE + 0.5);
            const ry = bounds.centerY + Math.floor(worldZ / REGION_SIZE + 0.5);
            const key = `${rx},${ry}`;
            const hit = _blockIn(key, loader.loadedRegions.get(key), worldX, worldZ);
            if (hit) return hit;
        }
        // Fallback: bounds not set yet, or a mesh parked off its nominal slot.
        for (const [key, data] of loader.loadedRegions) {
            const hit = _blockIn(key, data, worldX, worldZ);
            if (hit) return hit;
        }
        return null;
    }

    /** Return an array of block infos forming an NxN square centered on the block at (worldX, worldZ). */
    function getBlocksInSquare(worldX, worldZ, brushSize) {
        const center = getBlockAt(worldX, worldZ);
        if (!center) return [];
        if (brushSize <= 1) return [center];

        const half = Math.floor(brushSize / 2);
        // Compute world-space center of the center block
        const regionHalf = REGION_SIZE / 2;
        const cx = center.regionData.terrain.position.x + regionHalf - center.xBlock * BLOCK_SIZE - BLOCK_SIZE / 2;
        const cz = center.regionData.terrain.position.z + center.zBlock * BLOCK_SIZE + BLOCK_SIZE / 2 - regionHalf;

        const seen = new Set();
        const results = [];
        for (let dx = -half; dx < brushSize - half; dx++) {
            for (let dz = -half; dz < brushSize - half; dz++) {
                // X is inverted in getBlockAt, so subtract dx
                const wx = cx - dx * BLOCK_SIZE;
                const wz = cz + dz * BLOCK_SIZE;
                const info = getBlockAt(wx, wz);
                if (!info) continue;
                const key = makeBlockKey(info.regionKey, info.xBlock, info.zBlock);
                if (seen.has(key)) continue;
                seen.add(key);
                results.push(info);
            }
        }
        return results;
    }

    /** Create a 6x6 grid overlay for a region. */
    function createBlockGrid(terrainMesh) {
        const pts = [];
        const half = REGION_SIZE / 2;
        for (let i = 0; i <= 6; i++) {
            const off = -half + i * BLOCK_SIZE;
            pts.push(new THREE.Vector3(off, 0, -half), new THREE.Vector3(off, 0, half));
            pts.push(new THREE.Vector3(-half, 0, off), new THREE.Vector3(half, 0, off));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.15,
            depthTest: false,
        });
        const grid = new THREE.LineSegments(geo, mat);
        grid.position.copy(terrainMesh.position);
        grid.position.y += 5;
        grid.renderOrder = 998;
        return grid;
    }

    /** Create a highlight plane for one block. */
    function createBlockPlane(terrainMesh, xBlock, zBlock, color, opacity) {
        const geo = new THREE.PlaneGeometry(BLOCK_SIZE - 4, BLOCK_SIZE - 4);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity,
            depthTest: false,
            side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geo, mat);
        const half = REGION_SIZE / 2;
        mesh.position.x = terrainMesh.position.x + half - xBlock * BLOCK_SIZE - BLOCK_SIZE / 2;
        mesh.position.y = terrainMesh.position.y + 6;
        mesh.position.z = terrainMesh.position.z + zBlock * BLOCK_SIZE + BLOCK_SIZE / 2 - half;
        mesh.renderOrder = 999;
        return mesh;
    }

    return { makeBlockKey, getBlockAt, getBlocksInSquare, createBlockGrid, createBlockPlane };
}
