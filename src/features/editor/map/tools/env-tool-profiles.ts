// @ts-nocheck
import { envIDToColor, updateEnvLabelsForBlocks } from '@/features/editor/map/tools/env-tool-label-runtime';
import { sampleColorGraph } from '@/shared/game/parsers/environment';

const PREVIEW_TIME = 12; // noon

function graphToCssAtNoon(graph) {
    const c = sampleColorGraph(graph, PREVIEW_TIME);
    const r = Math.max(0, Math.min(255, Math.round(c.r * 255)));
    const g = Math.max(0, Math.min(255, Math.round(c.g * 255)));
    const b = Math.max(0, Math.min(255, Math.round(c.b * 255)));
    return `rgb(${r}, ${g}, ${b})`;
}

export function populateEnvProfiles(runtime, { loader, envStore }) {
    if (!loader.environmentData) {
        envStore.getState().setProfiles([]);
        return;
    }

    const profiles = [];
    for (const [id, profile] of loader.environmentData.profiles) {
        profiles.push({
            id,
            name: profile.name,
            selected: id === runtime.envSelectedProfileID,
            colors: [
                graphToCssAtNoon(profile.sunColor),
                graphToCssAtNoon(profile.skyTopColor),
                graphToCssAtNoon(profile.fogColor),
                graphToCssAtNoon(profile.waterColor),
            ],
        });
    }
    envStore.getState().setProfiles(profiles);
}

export function selectEnvProfile(runtime, id, envStore) {
    runtime.envSelectedProfileID = id;
    const profiles = envStore.getState().profiles.map((profile) => ({
        ...profile,
        selected: profile.id === id,
    }));
    envStore.getState().setProfiles(profiles);
}

export function cycleEnvProfile(runtime, direction, envStore) {
    const profiles = envStore.getState().profiles;
    if (profiles.length === 0) return;

    const curIdx = profiles.findIndex((profile) => profile.selected);
    let nextIdx;
    if (curIdx === -1) {
        nextIdx = direction > 0 ? 0 : profiles.length - 1;
    } else {
        nextIdx = curIdx + direction;
        if (nextIdx < 0) nextIdx = 0;
        if (nextIdx >= profiles.length) nextIdx = profiles.length - 1;
    }
    selectEnvProfile(runtime, profiles[nextIdx].id, envStore);
}

export function pickEnvProfile(runtime, { raycastTerrain, getBlockAt, loader, envStore, setStatus }) {
    const hit = raycastTerrain();
    if (!hit) return;
    const info = getBlockAt(hit.point.x, hit.point.z);
    if (!info) return;
    const block = info.regionData.meshData.blocks.find((b) => b.xBlock === info.xBlock && b.zBlock === info.zBlock);
    if (!block) return;
    const envID = block.environmentID;
    selectEnvProfile(runtime, envID, envStore);
    const profileName = loader.environmentData?.profiles.get(envID)?.name || '';
    setStatus(`Picked environment: ${envID} — ${profileName}`);
}

export function applyEnvProfile(runtime, { loader, forceEnvironmentRefresh, setStatus, updateEnvSelectionUI }) {
    if (runtime.envSelectedBlocks.size === 0) return;
    if (runtime.envSelectedProfileID === null) return;
    const id = runtime.envSelectedProfileID;
    const profileName = loader.environmentData?.profiles.get(id)?.name || '';

    for (const [, entry] of runtime.envSelectedBlocks) {
        const data = loader.loadedRegions.get(entry.regionKey);
        if (!data) continue;
        const block = data.meshData.blocks.find((b) => b.xBlock === entry.xBlock && b.zBlock === entry.zBlock);
        if (block) {
            block.environmentID = id;
            data.meshData.dirty = true;
        }
        entry.highlight.material.color.copy(envIDToColor(id));
    }

    forceEnvironmentRefresh();
    updateEnvLabelsForBlocks(runtime, [...runtime.envSelectedBlocks.values()], { loader });
    updateEnvSelectionUI();
    setStatus(`Applied environment: ${id} — ${profileName}`);
}
