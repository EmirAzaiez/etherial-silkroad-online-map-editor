// @ts-nocheck
import {
    forEachTerrainBrushRegion,
    getTerrainBrushAABB,
} from '@/features/editor/map/tools/terrain-tool-height-brush-utils';

export function applyTerrainHeightBrush(
    { loader, terrainStore, recomputeNormalsPartial, REGION_SIZE, GRID_SIZE, CELL_SIZE },
    worldX,
    worldZ,
    delta,
    brushAction,
) {
    const radius = terrainStore.getState().heightRadius;
    const strength = terrainStore.getState().heightStrength;
    const heightDelta = strength * delta * (brushAction === 'raise' ? 1 : -1);
    const brushRadiusWorld = radius * CELL_SIZE;
    const config = { REGION_SIZE, GRID_SIZE, CELL_SIZE };

    forEachTerrainBrushRegion({
        loader,
        worldX,
        worldZ,
        brushRadiusWorld,
        REGION_SIZE,
        applyToRegion: ({ data, mesh, localX, localZ }) => {
            const geo = mesh.geometry;
            const posAttr = geo.attributes.position;
            const { rMin, rMax, cMin, cMax } = getTerrainBrushAABB(localX, localZ, brushRadiusWorld, config);
            const radiusSq = brushRadiusWorld * brushRadiusWorld;

            let modified = false;
            for (let r = rMin; r <= rMax; r++) {
                for (let c = cMin; c <= cMax; c++) {
                    const i = r * GRID_SIZE + c;
                    const vx = posAttr.getX(i);
                    const vz = posAttr.getZ(i);
                    const dx = vx - localX;
                    const dz = vz - localZ;
                    const distSq = dx * dx + dz * dz;

                    if (distSq > radiusSq) continue;

                    const dist = Math.sqrt(distSq);
                    const falloff = 1 - dist / brushRadiusWorld;
                    posAttr.setY(i, posAttr.getY(i) + heightDelta * falloff);
                    modified = true;
                }
            }

            if (!modified) return;

            posAttr.needsUpdate = true;
            recomputeNormalsPartial(geo, rMin, rMax, cMin, cMax);
            if (data.meshData) data.meshData.dirty = true;
        },
    });
}

export function applyTerrainEqualizeBrush(
    { loader, terrainStore, recomputeNormalsPartial, REGION_SIZE, GRID_SIZE, CELL_SIZE },
    worldX,
    worldZ,
) {
    const radius = terrainStore.getState().eqRadius;
    const targetHeight = terrainStore.getState().eqTargetHeight;
    const brushRadiusWorld = radius * CELL_SIZE;
    const config = { REGION_SIZE, GRID_SIZE, CELL_SIZE };

    forEachTerrainBrushRegion({
        loader,
        worldX,
        worldZ,
        brushRadiusWorld,
        REGION_SIZE,
        applyToRegion: ({ data, mesh, localX, localZ }) => {
            const geo = mesh.geometry;
            const posAttr = geo.attributes.position;
            const { rMin, rMax, cMin, cMax } = getTerrainBrushAABB(localX, localZ, brushRadiusWorld, config);
            const radiusSq = brushRadiusWorld * brushRadiusWorld;

            let modified = false;
            for (let r = rMin; r <= rMax; r++) {
                for (let c = cMin; c <= cMax; c++) {
                    const i = r * GRID_SIZE + c;
                    const vx = posAttr.getX(i);
                    const vz = posAttr.getZ(i);
                    const dx = vx - localX;
                    const dz = vz - localZ;
                    const distSq = dx * dx + dz * dz;

                    if (distSq > radiusSq) continue;

                    const dist = Math.sqrt(distSq);
                    const falloff = Math.max(0, 1 - dist / brushRadiusWorld);
                    const currentY = posAttr.getY(i);
                    posAttr.setY(i, currentY + (targetHeight - currentY) * falloff);
                    modified = true;
                }
            }

            if (!modified) return;

            posAttr.needsUpdate = true;
            recomputeNormalsPartial(geo, rMin, rMax, cMin, cMax);
            if (data.meshData) data.meshData.dirty = true;
        },
    });
}
