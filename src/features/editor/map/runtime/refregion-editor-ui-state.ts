// @ts-nocheck
import { useRefRegionEditorStore } from '@/features/editor/map/state/ref-region-editor-store';
import { REFREGION_EDITOR_PALETTE } from '@/features/editor/map/runtime/refregion-editor-data';
import { zoomRefRegionEditorToContinent } from '@/features/editor/map/runtime/refregion-editor-view';

export function setRefRegionEditorCoordText(editor, text) {
    editor._coordText = text;
    useRefRegionEditorStore.getState().setUiState({ coordText: text });
}

export function setRefRegionEditorZoomText(editor) {
    useRefRegionEditorStore.getState().setUiState({ zoomText: `${editor._zoom.toFixed(1)}x` });
}

export function buildRefRegionEditorContinentsView(editor) {
    const counts = new Map();
    for (const name of editor._assignments.values()) {
        counts.set(name, (counts.get(name) || 0) + 1);
    }

    const continents = [];
    for (const [name, definition] of editor._continents) {
        continents.push({
            name,
            count: counts.get(name) || 0,
            color: definition.color,
            assocServer: definition.assocServer ?? 1,
        });
    }

    return continents;
}

export function getRefRegionEditorStatusLabel(editor) {
    const total = editor._mfoSet.size;
    const assigned = editor._assignments.size;
    return `${assigned}/${total} assigned | ${editor._continents.size} continents`;
}

function buildSelectedRegionView(editor) {
    if (editor._selectedRegion == null) return null;
    const id = editor._selectedRegion;
    const x = id & 0xff;
    const z = (id >> 8) & 0x7f;
    const row = editor._regionRows.get(id);
    const inMFO = editor._mfoSet.has(id);
    return {
        wRegionID: id,
        X: row?.X ?? x,
        Z: row?.Z ?? z,
        active: inMFO,
        hasRow: Boolean(row),
        ContinentName: row?.ContinentName ?? '',
        AreaName: row?.AreaName ?? '',
        IsBattleField: row?.IsBattleField ?? 0,
        Climate: row?.Climate ?? 0,
        MaxCapacity: row?.MaxCapacity ?? 0,
    };
}

export function syncRefRegionEditorUiState(editor) {
    useRefRegionEditorStore.getState().setUiState({
        continents: editor._buildContinentsView(),
        selectedContinent: editor._selected,
        mode: editor._mode,
        selectedRegion: buildSelectedRegionView(editor),
        coordText: editor._coordText,
        zoomText: `${editor._zoom.toFixed(1)}x`,
        statusText: editor._statusLabel(),
    });
}

export function selectRefRegionEditorContinent(editor, name) {
    editor._selected = name;
    if (editor._canvas) {
        editor._canvas.style.cursor = editor._getCursor();
    }
    zoomRefRegionEditorToContinent(editor, name);
    editor._syncUiState();
    editor._draw();
}

export function cycleRefRegionEditorContinentColor(editor, name) {
    const definition = editor._continents.get(name);
    if (!definition) return;
    const idx = REFREGION_EDITOR_PALETTE.indexOf(definition.color);
    definition.color = REFREGION_EDITOR_PALETTE[(idx + 1) % REFREGION_EDITOR_PALETTE.length];
    editor._syncUiState();
    editor._draw();
}

export function setRefRegionEditorContinentAssocServer(editor, name, assocServer) {
    const definition = editor._continents.get(name);
    if (!definition) return;
    const value = Number(assocServer);
    if (!Number.isFinite(value)) return;
    definition.assocServer = Math.max(0, Math.trunc(value));
    editor._syncUiState();
    editor._draw();
}

export function deleteRefRegionEditorContinent(editor, name) {
    if (!editor._continents.has(name)) return;
    if (!confirm(`Delete continent "${name}" and unassign all its regions?`)) return;
    for (const [id, assignedName] of editor._assignments) {
        if (assignedName === name) editor._assignments.delete(id);
    }
    for (const [id, row] of editor._regionRows) {
        if (row.ContinentName === name) editor._regionRows.delete(id);
    }
    editor._continents.delete(name);
    if (editor._selected === name) editor._selected = null;
    editor._syncUiState();
    editor._draw();
}

export function renameRefRegionEditorContinent(editor, currentName, newName) {
    const trimmed = newName.trim();
    if (!currentName || !editor._continents.has(currentName)) return;
    if (!trimmed || trimmed === currentName) {
        editor._syncUiState();
        return;
    }
    if (editor._continents.has(trimmed)) {
        alert('Name already exists');
        editor._syncUiState();
        return;
    }

    const props = editor._continents.get(currentName);
    editor._continents.delete(currentName);
    editor._continents.set(trimmed, props);
    for (const [id, assignedName] of editor._assignments) {
        if (assignedName === currentName) editor._assignments.set(id, trimmed);
    }
    for (const [id, row] of editor._regionRows) {
        if (row.ContinentName === currentName) row.ContinentName = trimmed;
    }
    editor._selected = trimmed;
    editor._syncUiState();
    editor._draw();
}

export function selectRefRegionEditorRegion(editor, wRegionID) {
    editor._selectedRegion = editor._selectedRegion === wRegionID ? null : wRegionID;
    editor._syncUiState();
    editor._draw();
}

export function setRefRegionEditorMode(editor, mode) {
    if (mode !== 'continent' && mode !== 'region') return;
    if (editor._mode === mode) return;
    editor._mode = mode;
    if (mode === 'continent') {
        editor._selectedRegion = null;
    } else {
        editor._selected = null;
    }
    if (editor._canvas) {
        editor._canvas.style.cursor = editor._getCursor();
    }
    editor._syncUiState();
    editor._draw();
}

export function updateRefRegionEditorRegionField(editor, wRegionID, field, value) {
    const row = editor._regionRows.get(wRegionID);
    if (!row) return;
    row[field] = value;
    editor._syncUiState();
}

export function disableRefRegionEditorRegion(editor, wRegionID) {
    if (!editor._mfoSet.has(wRegionID)) return;
    // Saves never write a row for an MFO-inactive region (the GameServer can't
    // load it), so the row is only kept in memory — say so.
    const message =
        `Disable region ${wRegionID} in mapinfo.mfo?\n\n` +
        'While it is disabled, its row is left out of refregion.txt and _RefRegion. ' +
        'The row is kept in memory for this session and comes back if you re-enable the region ' +
        '(after a reload it is gone). Its regioncode.txt line is kept.';
    if (!confirm(message)) return;
    const x = wRegionID & 0xff;
    const z = (wRegionID >> 8) & 0x7f;
    editor._mfoSet.delete(wRegionID);
    if (editor.loader.mapInfo?.setRegionActive) {
        editor.loader.mapInfo.setRegionActive(x, z, false);
        editor.loader._mfoDirty = true;
    }
    editor.loader.markRegionMfoChanged(x, z);
    editor._syncUiState();
    editor._draw();
}

export function deleteRefRegionEditorRegion(editor, wRegionID) {
    if (!confirm(`Delete region ${wRegionID} entirely (will be flushed on save)?`)) return;
    const x = wRegionID & 0xff;
    const z = (wRegionID >> 8) & 0x7f;
    editor._mfoSet.delete(wRegionID);
    editor._assignments.delete(wRegionID);
    editor._regionRows.delete(wRegionID);
    if (editor.loader.mapInfo?.setRegionActive) {
        editor.loader.mapInfo.setRegionActive(x, z, false);
        editor.loader._mfoDirty = true;
    }
    editor.loader.markRegionMfoChanged(x, z);
    if (editor._selectedRegion === wRegionID) editor._selectedRegion = null;
    editor._syncUiState();
    editor._draw();
}

export function updateRefRegionEditorStatus(editor) {
    useRefRegionEditorStore.getState().setUiState({ statusText: editor._statusLabel() });
}

export function addRefRegionEditorContinent(editor) {
    const name = prompt('Continent name:');
    if (!name || !name.trim()) return;
    const trimmed = name.trim();
    if (editor._continents.has(trimmed)) {
        alert(`"${trimmed}" already exists.`);
        return;
    }

    editor._continents.set(trimmed, {
        color: editor._nextColor(),
        assocServer: 1,
    });
    editor._selected = trimmed;
    if (editor._canvas) {
        editor._canvas.style.cursor = editor._getCursor();
    }
    editor._syncUiState();
}
