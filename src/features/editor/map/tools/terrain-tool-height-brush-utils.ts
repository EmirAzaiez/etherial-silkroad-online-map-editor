// @ts-nocheck
export function getTerrainBrushAABB(localX, localZ, brushRadiusWorld, { REGION_SIZE, GRID_SIZE, CELL_SIZE }) {
    const half = REGION_SIZE / 2;
    const cMin = Math.max(0, Math.floor((half - localX - brushRadiusWorld) / CELL_SIZE));
    const cMax = Math.min(GRID_SIZE - 1, Math.ceil((half - localX + brushRadiusWorld) / CELL_SIZE));
    const rMin = Math.max(0, Math.floor((localZ - brushRadiusWorld + half) / CELL_SIZE));
    const rMax = Math.min(GRID_SIZE - 1, Math.ceil((localZ + brushRadiusWorld + half) / CELL_SIZE));
    return { rMin, rMax, cMin, cMax };
}

export function forEachTerrainBrushRegion({ loader, worldX, worldZ, brushRadiusWorld, REGION_SIZE, applyToRegion }) {
    for (const [, data] of loader.loadedRegions) {
        const mesh = data.terrain;
        if (!mesh) continue;

        const localX = worldX - mesh.position.x;
        const localZ = worldZ - mesh.position.z;
        const half = REGION_SIZE / 2;

        if (localX < -half - brushRadiusWorld || localX > half + brushRadiusWorld) continue;
        if (localZ < -half - brushRadiusWorld || localZ > half + brushRadiusWorld) continue;

        applyToRegion({
            data,
            mesh,
            localX,
            localZ,
        });
    }
}
