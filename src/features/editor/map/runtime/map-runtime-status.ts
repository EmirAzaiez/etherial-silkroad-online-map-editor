// @ts-nocheck
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';

export function startMapRuntimeFpsLoop(store) {
    let frameCount = 0;
    let lastFpsTime = performance.now();
    let stopped = false;
    let animationFrameId = 0;

    function tick() {
        if (stopped) return;
        frameCount++;
        const now = performance.now();
        if (now - lastFpsTime >= 1000) {
            if (useEditorStore.getState().fpsCount !== frameCount) {
                store.setFps(frameCount);
            }
            frameCount = 0;
            lastFpsTime = now;
        }
        animationFrameId = requestAnimationFrame(tick);
    }

    animationFrameId = requestAnimationFrame(tick);

    return () => {
        stopped = true;
        cancelAnimationFrame(animationFrameId);
    };
}

export function updateMapRuntimeDebugPanel({ loader, camera, getBlockAt, REGION_SIZE }) {
    if (!loader.mapInfo) return;
    const cx = loader.getCenterX();
    const cy = loader.getCenterY();

    const rx = -camera.position.x / REGION_SIZE + cx;
    const ry = camera.position.z / REGION_SIZE + cy;
    const regionX = Math.round(rx);
    const regionY = Math.round(ry);
    const regionID = (regionY << 8) | regionX;

    const { worldX, worldZ } = loader.regionWorldOffset(regionX, regionY);
    const localX = camera.position.x - worldX + REGION_SIZE / 2;
    const localZ = camera.position.z - worldZ + REGION_SIZE / 2;

    const refEntry = loader.refRegionData?.entries.get(regionID);

    let zoneName = '—';
    let musicName = '—';
    if (loader.regionInfoData) {
        for (const zone of loader.regionInfoData.zones) {
            const match = zone.regions.find((r) => r.rx === regionX && r.ry === regionY);
            if (match) {
                zoneName = `${zone.type} ${zone.name}`;
                if (loader.effectEnvSndData) {
                    const sndProfile = loader.effectEnvSndData.get(zone.name);
                    if (sndProfile?.music) musicName = sndProfile.music;
                }
                break;
            }
        }
    }

    let envProfile = '—';
    let dayBGM = '—';
    let nightBGM = '—';
    const blockInfo = getBlockAt(camera.position.x, camera.position.z);
    if (blockInfo && loader.environmentData) {
        const block = blockInfo.regionData.meshData.blocks.find(
            (b) => b.xBlock === blockInfo.xBlock && b.zBlock === blockInfo.zBlock,
        );
        if (block) {
            const profile = loader.environmentData.profiles.get(block.environmentID);
            if (profile) {
                envProfile = `${block.environmentID} — ${profile.name}`;
                dayBGM = profile.dayBGM || '—';
                nightBGM = profile.nightBGM || '—';
            } else {
                envProfile = `${block.environmentID}`;
            }
        }
    }

    const next = {
        regionID,
        regionXY: `X: ${regionX}  Y: ${regionY}`,
        regionX,
        regionY,
        mapPath: `${regionY}/${regionX}`,
        nvm: `nv_${regionID.toString(16)}.nvm`,
        localPos: `X: ${localX.toFixed(1)}  Z: ${localZ.toFixed(1)}`,
        continent: refEntry?.ContinentName || '—',
        area: refEntry?.AreaName || '—',
        climate: refEntry ? refEntry.Climate : '—',
        battlefield: refEntry ? (refEntry.IsBattleField ? 'Yes' : 'No') : '—',
        zone: zoneName,
        music: musicName,
        envProfile,
        dayBGM,
        nightBGM,
    };

    // Only update zustand if something actually changed — avoids unnecessary React re-renders
    const prev = useMapRuntimeStore.getState().debugInfo;
    let changed = false;
    for (const key in next) {
        if (next[key] !== prev[key]) {
            changed = true;
            break;
        }
    }
    if (changed) {
        useMapRuntimeStore.getState().setDebugInfo(next);
    }
}
