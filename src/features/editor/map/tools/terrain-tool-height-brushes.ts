// @ts-nocheck
import {
    applyTerrainEqualizeBrush,
    applyTerrainHeightBrush,
} from '@/features/editor/map/tools/terrain-tool-height-sculpt';
import { applyTerrainSmoothBrush } from '@/features/editor/map/tools/terrain-tool-height-smooth';
import { getTerrainBrushAABB } from '@/features/editor/map/tools/terrain-tool-height-brush-utils';

export function createTerrainToolHeightBrushes({
    loader,
    terrainStore,
    setStatus,
    raycastTerrain,
    recomputeNormalsPartial,
    syncBorderVertices,
    REGION_SIZE,
    GRID_SIZE,
    CELL_SIZE,
}) {
    function getBrushAABB(localX, localZ, brushRadiusWorld) {
        return getTerrainBrushAABB(localX, localZ, brushRadiusWorld, {
            REGION_SIZE,
            GRID_SIZE,
            CELL_SIZE,
        });
    }

    function applyHeightBrush(worldX, worldZ, delta, brushAction) {
        applyTerrainHeightBrush(
            {
                loader,
                terrainStore,
                recomputeNormalsPartial,
                REGION_SIZE,
                GRID_SIZE,
                CELL_SIZE,
            },
            worldX,
            worldZ,
            delta,
            brushAction,
        );
    }

    function applyEqualizeBrush(worldX, worldZ) {
        applyTerrainEqualizeBrush(
            {
                loader,
                terrainStore,
                recomputeNormalsPartial,
                REGION_SIZE,
                GRID_SIZE,
                CELL_SIZE,
            },
            worldX,
            worldZ,
        );
    }

    function applySmoothBrush(worldX, worldZ) {
        applyTerrainSmoothBrush(
            {
                loader,
                terrainStore,
                recomputeNormalsPartial,
                syncBorderVertices,
                REGION_SIZE,
                GRID_SIZE,
                CELL_SIZE,
            },
            worldX,
            worldZ,
        );
    }

    function pickHeightUnderCursor() {
        const hit = raycastTerrain();
        if (!hit) return;
        const roundedHeight = Math.round(hit.point.y * 10) / 10;
        terrainStore.getState().setEqTargetHeight(roundedHeight);
        setStatus(`Picked height: ${roundedHeight}`);
    }

    return {
        getBrushAABB,
        applyHeightBrush,
        applyEqualizeBrush,
        applySmoothBrush,
        pickHeightUnderCursor,
    };
}
