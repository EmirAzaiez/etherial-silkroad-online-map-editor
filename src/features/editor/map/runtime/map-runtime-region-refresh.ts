// @ts-nocheck

export function createMapRuntimeRegionRefresh({
    loader,
    getMinimap,
    getEditorMode,
    envTool,
    spawnTool,
    teleportTool,
    isDebugGridEnabled,
    updateDebugGrid,
    navmeshTool,
}) {
    function updateMinimapKeys() {
        const minimap = getMinimap();
        if (!minimap) return;
        minimap.setLoadedRegions([...loader.loadedRegions.keys()]);
    }

    /** Redraw the navmesh views; they rebuild the regions whose navmesh was replaced. */
    function refreshNavmeshOverlays() {
        if (navmeshTool.isNavmeshEnabled()) navmeshTool.updateNavmesh();
        if (getEditorMode() === 'navmesh') navmeshTool.updateNvmTileOverlays();
    }

    function refreshLoadedRegionState() {
        if (getEditorMode() === 'env') envTool.onRegionsChanged();
        if (getEditorMode() === 'spawn') spawnTool.onRegionsChanged();
        if (getEditorMode() === 'teleport') teleportTool.onRegionsChanged();

        updateMinimapKeys();
        if (isDebugGridEnabled()) updateDebugGrid();
        refreshNavmeshOverlays();
    }

    return {
        refreshLoadedRegionState,
        refreshNavmeshOverlays,
        updateMinimapKeys,
    };
}
