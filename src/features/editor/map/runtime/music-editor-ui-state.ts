// @ts-nocheck
import { useMusicEditorStore } from '@/features/editor/map/state/music-editor-store';
import { MUSIC_EDITOR_PALETTE } from '@/features/editor/map/runtime/music-editor-data';

export function setMusicEditorCoordText(editor, text) {
    editor._coordText = text;
    useMusicEditorStore.getState().setUiState({ coordText: text });
}

export function setMusicEditorZoomText(editor) {
    useMusicEditorStore.getState().setUiState({ zoomText: `${editor._zoom.toFixed(1)}x` });
}

export function buildMusicEditorZonesView(editor) {
    const counts = new Map();
    for (const idx of editor._regionToZone.values()) {
        counts.set(idx, (counts.get(idx) || 0) + 1);
    }

    return editor._zones.map((zone, index) => {
        const profile = editor._soundProfiles.get(zone.name);
        return {
            index,
            type: zone.type,
            name: zone.name,
            folder: zone.folder || '',
            music: editor._getZoneMusic(zone) || '',
            count: counts.get(index) || 0,
            color: editor._zoneColors.get(index) || '#555',
            periods: profile?.periods || [],
        };
    });
}

export function getMusicEditorStatusLabel(editor) {
    const totalRegions = editor._mfoSet.size;
    const assigned = editor._regionToZone.size;
    return `${assigned}/${totalRegions} regions | ${editor._zones.length} zones`;
}

export function syncMusicEditorUiState(editor, extra = {}) {
    useMusicEditorStore.getState().setUiState({
        zones: editor._buildZonesView(),
        selectedZoneIndex: editor._selectedZone,
        eraseMode: editor._eraseMode,
        coordText: editor._coordText,
        zoomText: `${editor._zoom.toFixed(1)}x`,
        statusText: editor._statusLabel(),
        musicFiles: editor._musicFiles,
        ...extra,
    });
}

export function selectMusicEditorZone(editor, zoneIndex) {
    editor._eraseMode = false;
    editor._selectedZone = editor._selectedZone === zoneIndex ? null : zoneIndex;
    if (editor._canvas) {
        editor._canvas.style.cursor = editor._getCursor();
    }
    editor._syncUiState();
    editor._draw();
}

export function toggleMusicEditorEraser(editor) {
    editor._eraseMode = !editor._eraseMode;
    if (editor._eraseMode) editor._selectedZone = null;
    if (editor._canvas) {
        editor._canvas.style.cursor = editor._getCursor();
    }
    editor._syncUiState();
}

export function cycleMusicEditorZoneColor(editor, zoneIndex) {
    const color = editor._zoneColors.get(zoneIndex) || MUSIC_EDITOR_PALETTE[0];
    const idx = MUSIC_EDITOR_PALETTE.indexOf(color);
    const nextColor = MUSIC_EDITOR_PALETTE[(idx + 1) % MUSIC_EDITOR_PALETTE.length];
    editor._zoneColors.set(zoneIndex, nextColor);
    editor._syncUiState();
    editor._draw();
}

export function openMusicEditorNewZoneModal() {
    useMusicEditorStore.getState().setUiState({ modal: { kind: 'new-zone' } });
}

export function openMusicEditorChangeMusicModal(editor, zoneIndex) {
    if (!editor._zones[zoneIndex]) return;
    useMusicEditorStore.getState().setUiState({ modal: { kind: 'change-music', zoneIndex } });
}

export function openMusicEditorUploadMusicModal() {
    useMusicEditorStore.getState().setUiState({ modal: { kind: 'upload-music' } });
}

export function closeMusicEditorModal() {
    useMusicEditorStore.getState().setUiState({ modal: { kind: null } });
}

export function createMusicEditorZone(editor, { type, name, folder, music }) {
    const trimmedName = name.trim();
    const trimmedFolder = folder.trim();
    if (!trimmedName) {
        alert('Zone name is required.');
        return;
    }

    const newZone = { type, name: trimmedName, folder: trimmedFolder, regions: [] };
    const idx = editor._zones.length;
    editor._zones.push(newZone);
    editor._zoneColors.set(idx, editor._nextColor());

    if (music && !editor._soundProfiles.has(trimmedName)) {
        const newProfile = {
            name: trimmedName,
            music,
            periods: editor._defaultPeriods(),
        };
        editor._soundProfiles.set(trimmedName, newProfile);
        editor.loader.effectEnvSndData.set(trimmedName, newProfile);
    }

    editor._selectedZone = idx;
    editor._eraseMode = false;
    editor.closeModal();
    editor._syncUiState();
    editor._draw();
}

export function changeMusicEditorZoneMusic(editor, zoneIndex, newMusic) {
    const zone = editor._zones[zoneIndex];
    if (!zone) return;

    let profile = editor._soundProfiles.get(zone.name);
    if (profile) {
        profile.music = newMusic;
    } else if (newMusic) {
        profile = {
            name: zone.name,
            music: newMusic,
            periods: editor._defaultPeriods(),
        };
        editor._soundProfiles.set(zone.name, profile);
        editor.loader.effectEnvSndData.set(zone.name, profile);
    }

    editor.closeModal();
    editor._syncUiState();
    editor._draw();
}

export function deleteMusicEditorZone(editor, idx) {
    if (idx === null || !editor._zones[idx]) return;
    const zone = editor._zones[idx];
    if (!confirm(`Delete zone "${zone.name}" and remove all its region assignments?`)) return;

    for (const [id, zoneIdx] of [...editor._regionToZone]) {
        if (zoneIdx === idx) editor._regionToZone.delete(id);
    }

    editor._zones.splice(idx, 1);
    editor._zoneColors.delete(idx);

    editor._zoneColors.clear();
    editor._regionToZone.clear();
    editor._colorIdx = 0;
    for (let i = 0; i < editor._zones.length; i += 1) {
        editor._zoneColors.set(i, editor._nextColor());
        for (const region of editor._zones[i].regions) {
            const id = (region.ry << 8) | region.rx;
            editor._regionToZone.set(id, i);
        }
    }

    editor._selectedZone = null;
    editor._syncUiState();
    editor._draw();
}

export function updateMusicEditorStatus(editor) {
    useMusicEditorStore.getState().setUiState({ statusText: editor._statusLabel() });
}
