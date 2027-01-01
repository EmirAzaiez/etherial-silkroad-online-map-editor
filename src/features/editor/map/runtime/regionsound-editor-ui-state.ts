// @ts-nocheck
import { useRegionSoundEditorStore } from '@/features/editor/map/state/region-sound-editor-store';
import { REGION_SOUND_EDITOR_PALETTE } from '@/features/editor/map/runtime/regionsound-editor-data';

export function setRegionSoundEditorCoordText(editor, text) {
    editor._coordText = text;
    useRegionSoundEditorStore.getState().setUiState({ coordText: text });
}

export function setRegionSoundEditorZoomText(editor) {
    useRegionSoundEditorStore.getState().setUiState({ zoomText: `${editor._zoom.toFixed(1)}x` });
}

export function buildRegionSoundEditorProfilesView(editor) {
    const counts = new Map();
    for (const name of editor._assignments.values()) {
        counts.set(name, (counts.get(name) || 0) + 1);
    }

    const profiles = [];
    for (const [name, profile] of editor._soundProfiles) {
        profiles.push({
            name,
            music: profile.music || '',
            color: editor._profileColors.get(name) || '#555',
            count: counts.get(name) || 0,
            periods: profile.periods || [],
        });
    }

    return profiles;
}

export function getRegionSoundEditorStatusLabel(editor) {
    const total = editor._mfoSet.size;
    const assigned = editor._assignments.size;
    return `${assigned}/${total} assigned | ${editor._soundProfiles.size} profiles`;
}

export function syncRegionSoundEditorUiState(editor) {
    useRegionSoundEditorStore.getState().setUiState({
        profiles: editor._buildProfilesView(),
        selectedProfile: editor._selected,
        eraseMode: editor._eraseMode,
        statusText: editor._statusLabel(),
        zoomText: `${editor._zoom.toFixed(1)}x`,
        coordText: editor._coordText,
    });
}

export function selectRegionSoundEditorProfile(editor, name) {
    editor._eraseMode = false;
    editor._selected = editor._selected === name ? null : name;
    if (editor._canvas) {
        editor._canvas.style.cursor = editor._getCursor();
    }
    editor._syncUiState();
    editor._draw();
}

export function toggleRegionSoundEditorEraser(editor) {
    editor._eraseMode = !editor._eraseMode;
    if (editor._eraseMode) editor._selected = null;
    if (editor._canvas) {
        editor._canvas.style.cursor = editor._getCursor();
    }
    editor._syncUiState();
}

export function cycleRegionSoundEditorProfileColor(editor, name) {
    const color = editor._profileColors.get(name) || REGION_SOUND_EDITOR_PALETTE[0];
    const index = REGION_SOUND_EDITOR_PALETTE.indexOf(color);
    const nextColor = REGION_SOUND_EDITOR_PALETTE[(index + 1) % REGION_SOUND_EDITOR_PALETTE.length];
    editor._profileColors.set(name, nextColor);
    editor._syncUiState();
    editor._draw();
}

export function updateRegionSoundEditorStatus(editor) {
    useRegionSoundEditorStore.getState().setUiState({ statusText: editor._statusLabel() });
}
