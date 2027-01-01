// @ts-nocheck
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { showImportHeightmapModal } from '@/features/editor/map/runtime/map-runtime-modals';
import { loadHeightmapLuminosity } from '@/features/editor/map/tools/terrain-tool-image-utils';

export function createTerrainToolHeightmapController(deps) {
    const {
        loader,
        loadingOverlay,
        setStatus,
        rebuildRegionTexture,
        updateMinimapKeys,
        updateDebugGrid,
        updateNavmesh,
        updateNvmTileOverlays,
        isDebugGridEnabled,
        isNavmeshEnabled,
        GRID_SIZE,
    } = deps;

    async function importHeightmap({ file, minHeight, maxHeight, textureID, startX, startY }) {
        const { width, height, luminosity } = await loadHeightmapLuminosity(file);

        const regionsX = Math.ceil(width / 96);
        const regionsY = Math.ceil(height / 96);
        const heightRange = maxHeight - minHeight;

        let modified = 0;

        for (let dy = 0; dy < regionsY; dy++) {
            for (let dx = 0; dx < regionsX; dx++) {
                const rx = startX + dx;
                const ry = startY + dy;
                if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
                const key = `${rx},${ry}`;

                if (!loader.loadedRegions.has(key)) {
                    await loader.loadRegion(rx, ry);
                }

                const data = loader.loadedRegions.get(key);
                if (!data || !data.terrain || !data.meshData) {
                    console.warn(`[Heightmap] Region ${key} could not be loaded, skipping`);
                    continue;
                }

                const geo = data.terrain.geometry;
                const posAttr = geo.attributes.position;

                const imgOffX = dx * 96;
                const imgOffY = dy * 96;

                const heightAt = (gx, gz) => {
                    const px = imgOffX + gx;
                    const py = imgOffY + gz;
                    if (px >= width || py >= height) return null;
                    const lum = luminosity[py * width + px];
                    return minHeight + (lum / 255) * heightRange;
                };

                for (let gz = 0; gz < GRID_SIZE; gz++) {
                    for (let gx = 0; gx < GRID_SIZE; gx++) {
                        const vertexHeight = heightAt(gx, gz);
                        if (vertexHeight !== null) posAttr.setY(gz * GRID_SIZE + gx, vertexHeight);
                    }
                }

                // Walk every block's own 17×17 vertices rather than mapping each
                // grid vertex to a single block: a grid vertex on an internal
                // block seam exists in BOTH blocks, and the copy that was
                // skipped kept its old textureID in the saved .m.
                for (const block of data.meshData.blocks) {
                    for (let vz = 0; vz < 17; vz++) {
                        for (let vx = 0; vx < 17; vx++) {
                            const vertexHeight = heightAt(block.xBlock * 16 + vx, block.zBlock * 16 + vz);
                            if (vertexHeight === null) continue;
                            const vertex = block.vertices[vz * 17 + vx];
                            if (!vertex) continue;
                            vertex.height = vertexHeight;
                            vertex.textureID = textureID & 0x3ff;
                        }
                    }
                }

                for (const block of data.meshData.blocks) {
                    let bMin = Infinity;
                    let bMax = -Infinity;
                    for (const vertex of block.vertices) {
                        if (vertex.height < bMin) bMin = vertex.height;
                        if (vertex.height > bMax) bMax = vertex.height;
                    }
                    block.heightMin = bMin;
                    block.heightMax = bMax;
                }

                posAttr.needsUpdate = true;
                geo.computeVertexNormals();
                data.meshData.dirty = true;

                rebuildRegionTexture(key, data);
                modified++;
            }
        }

        return modified;
    }

    async function importHeightmapAction() {
        const { navX: currentX, navY: currentY } = useMapRuntimeStore.getState();
        const result = await showImportHeightmapModal(currentX, currentY);
        if (!result) return;

        loadingOverlay.classList.remove('hidden');
        loadingOverlay.textContent = 'Importing heightmap...';
        setStatus('Importing heightmap...');

        try {
            const count = await importHeightmap(result);

            updateMinimapKeys();
            if (isDebugGridEnabled()) updateDebugGrid();
            if (isNavmeshEnabled()) updateNavmesh();
            updateNvmTileOverlays();

            setStatus(`Heightmap imported \u2014 ${count} region(s) modified`);
        } catch (err) {
            console.error('[Heightmap] Error:', err);
            setStatus(`Heightmap import failed: ${err.message}`);
        } finally {
            loadingOverlay.classList.add('hidden');
        }
    }

    return {
        importHeightmap,
        importHeightmapAction,
    };
}
