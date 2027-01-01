// @ts-nocheck

const AUTO_LOAD_INTERVAL = 0.4;

export function createMapRuntimeAutoLoadController({
    loader,
    setStatus,
    getLoadRadius,
    cameraToRegion,
    refreshLoadedRegionState,
    syncMinimapCameraRegion,
    updateDebugPanel,
}) {
    let autoLoadLastRegion = null;
    let autoLoadTimer = 0;
    let isAutoLoading = false;
    let autoLoadEnabled = false;

    async function autoLoadRegions() {
        if (isAutoLoading || !autoLoadEnabled || !loader.mapInfo) return;

        const reg = cameraToRegion();
        if (!reg) return;

        const radius = getLoadRadius();
        let needsLoad = false;

        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const key = `${reg.x + dx},${reg.y + dy}`;
                if (!loader.loadedRegions.has(key) && !loader.loading.has(key) && !loader.failedRegions.has(key)) {
                    needsLoad = true;
                    break;
                }
            }
            if (needsLoad) break;
        }

        if (!needsLoad && autoLoadLastRegion && autoLoadLastRegion.x === reg.x && autoLoadLastRegion.y === reg.y) {
            return;
        }

        isAutoLoading = true;
        autoLoadLastRegion = { x: reg.x, y: reg.y };

        try {
            await loader.loadRegionsAround(reg.x, reg.y, radius);
            loader.unloadFarRegions(reg.x, reg.y, radius + 6);
            refreshLoadedRegionState();
        } catch (error) {
            console.error('[MapRuntime] Auto-load failed:', error);
            setStatus(`Auto-load failed: ${error.message}`);
        } finally {
            isAutoLoading = false;
        }
    }

    function tick(delta) {
        autoLoadTimer += delta;
        if (autoLoadTimer < AUTO_LOAD_INTERVAL) return;

        autoLoadTimer = 0;
        void autoLoadRegions();
        syncMinimapCameraRegion();
        updateDebugPanel();
    }

    function enableAutoLoad() {
        autoLoadEnabled = true;
    }

    function resetTrackedRegion() {
        autoLoadLastRegion = null;
    }

    function resetAutoLoad() {
        autoLoadEnabled = false;
        isAutoLoading = false;
        autoLoadLastRegion = null;
        autoLoadTimer = 0;
    }

    return {
        enableAutoLoad,
        resetAutoLoad,
        resetTrackedRegion,
        tick,
    };
}
