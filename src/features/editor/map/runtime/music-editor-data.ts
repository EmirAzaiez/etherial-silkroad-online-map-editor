// @ts-nocheck
import { joinPath, listDir } from '@/shared/game/engine/fs';

export const MUSIC_EDITOR_PALETTE = [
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

export function initMusicEditorMfo(editor) {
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

export function loadMusicEditorData(editor) {
    const regionInfoData = editor.loader.regionInfoData;
    if (regionInfoData?.zones) {
        editor._zones = JSON.parse(JSON.stringify(regionInfoData.zones));
    }

    const soundData = editor.loader.effectEnvSndData;
    if (soundData) {
        for (const [name, profile] of soundData) {
            editor._soundProfiles.set(name, profile);
        }
    }

    for (let i = 0; i < editor._zones.length; i += 1) {
        editor._zoneColors.set(i, editor._nextColor());
        for (const region of editor._zones[i].regions) {
            const id = (region.ry << 8) | region.rx;
            editor._regionToZone.set(id, i);
        }
    }
}

export function nextMusicEditorColor(editor) {
    const color = MUSIC_EDITOR_PALETTE[editor._colorIdx % MUSIC_EDITOR_PALETTE.length];
    editor._colorIdx += 1;
    return color;
}

export function getMusicEditorZoneMusic(editor, zone) {
    const profile = editor._soundProfiles.get(zone.name);
    return profile ? profile.music : '';
}

export async function loadMusicEditorMinimapTextures(editor) {
    const image = await editor.loader.getMinimapComposite(editor._minX, editor._maxX, editor._minZ, editor._maxZ);
    if (!image) return;
    editor._compositeImage = image;
    editor._draw();
}

export async function scanMusicEditorFiles(editor) {
    try {
        const musicDir = joinPath(editor.loader.rootDirPath, 'Music');
        const entries = await listDir(musicDir);
        editor._musicFiles = entries
            .filter((entry) => entry.isFile && entry.name.toLowerCase().endsWith('.ogg'))
            .map((entry) => entry.name);
        console.log(`[MusicEditor] Found ${editor._musicFiles.length} music files`);
    } catch (err) {
        console.warn('[MusicEditor] Could not scan Music/ dir:', err.message);
        editor._musicFiles = [];
    }
    editor._syncUiState();
}

export function defaultMusicEditorPeriods() {
    return [
        { name: '\uB0AE', ambients: [] },
        { name: '\uBC24', ambients: [] },
    ];
}
