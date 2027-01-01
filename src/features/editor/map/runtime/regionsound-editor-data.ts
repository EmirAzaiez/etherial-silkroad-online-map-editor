// @ts-nocheck
import { joinPath, listDir } from '@/shared/game/engine/fs';

export const REGION_SOUND_EDITOR_PALETTE = [
    '#e57373',
    '#f06292',
    '#ba68c8',
    '#9575cd',
    '#7986cb',
    '#64b5f6',
    '#4fc3f7',
    '#4dd0e1',
    '#4db6ac',
    '#81c784',
    '#aed581',
    '#dce775',
    '#fff176',
    '#ffd54f',
    '#ffb74d',
    '#ff8a65',
    '#a1887f',
    '#e0e0e0',
    '#90a4ae',
    '#80cbc4',
    '#ce93d8',
    '#ef9a9a',
    '#80deea',
    '#c5e1a5',
    '#ffe082',
    '#ffcc80',
    '#bcaaa4',
    '#b0bec5',
    '#9fa8da',
    '#f48fb1',
    '#b39ddb',
    '#82b1ff',
    '#84ffff',
    '#b9f6ca',
    '#f0f4c3',
    '#ffecb3',
    '#ffe0b2',
    '#d7ccc8',
    '#cfd8dc',
    '#e1bee7',
    '#c5cae9',
    '#b2ebf2',
    '#c8e6c9',
    '#fff9c4',
    '#ffccbc',
    '#d1c4e9',
    '#bbdefb',
    '#b2dfdb',
    '#e6ee9c',
    '#fff59d',
    '#ffab91',
];

export function initRegionSoundEditorMfo(editor) {
    const mapInfo = editor.loader.mapInfo;
    if (!mapInfo) return;

    let hasAny = false;
    for (const region of mapInfo.regions) {
        if (region.isDungeon) continue;
        const id = (region.y << 8) | region.x;
        editor._mfoSet.add(id);
        if (!hasAny) {
            editor._minX = region.x;
            editor._maxX = region.x;
            editor._minZ = region.y;
            editor._maxZ = region.y;
            hasAny = true;
            continue;
        }
        if (region.x < editor._minX) editor._minX = region.x;
        if (region.x > editor._maxX) editor._maxX = region.x;
        if (region.y < editor._minZ) editor._minZ = region.y;
        if (region.y > editor._maxZ) editor._maxZ = region.y;
    }
}

export function loadRegionSoundEditorProfiles(editor) {
    const data = editor.loader.effectEnvSndData;
    if (!data) return;

    for (const [name, profile] of data) {
        editor._soundProfiles.set(name, profile);
        editor._profileColors.set(name, editor._nextColor());
    }
}

export function loadExistingRegionSoundEditorData(editor) {
    const data = editor.loader.regionCodeData;
    if (!data || data.entries.size === 0) {
        console.warn('[RegionSound] No regioncode.txt entries loaded — editor starts empty');
        return;
    }

    for (const [regionID, entry] of data.entries) {
        if (entry.soundRef && entry.soundRef !== 'xxx' && editor._soundProfiles.has(entry.soundRef)) {
            editor._assignments.set(regionID, entry.soundRef);
        }
    }

    for (const [id, name] of editor._assignments) {
        editor._originalAssignments.set(id, name);
    }
}

export function nextRegionSoundEditorColor(editor) {
    const color = REGION_SOUND_EDITOR_PALETTE[editor._colorIdx % REGION_SOUND_EDITOR_PALETTE.length];
    editor._colorIdx += 1;
    return color;
}

export async function loadRegionSoundEditorMinimapTextures(editor) {
    const image = await editor.loader.getMinimapComposite(editor._minX, editor._maxX, editor._minZ, editor._maxZ);
    if (!image) return;
    editor._compositeImage = image;
    editor._draw();
}

export async function scanRegionSoundEditorMusicFiles(editor) {
    try {
        const musicDir = joinPath(editor.loader.rootDirPath, 'Music');
        const entries = await listDir(musicDir);
        editor._musicFiles = entries
            .filter((entry) => entry.isFile && entry.name.toLowerCase().endsWith('.ogg'))
            .map((entry) => entry.name);
        console.log(`[RegionSound] Found ${editor._musicFiles.length} music files`);
    } catch (err) {
        console.warn('[RegionSound] Could not scan Music/ dir:', err.message);
        editor._musicFiles = [];
    }
}
