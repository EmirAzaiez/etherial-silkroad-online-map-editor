// @ts-nocheck

function buildEmptyRegionRow(id, x, z) {
    return {
        wRegionID: id,
        X: x,
        Z: z,
        ContinentName: '',
        AreaName: '',
        IsBattleField: 0,
        Climate: 0,
        MaxCapacity: 200,
        AssocObjID: 0,
        AssocServer: 0,
        AssocFile256: '',
        LinkedRegion_1: 0,
        LinkedRegion_2: 0,
        LinkedRegion_3: 0,
        LinkedRegion_4: 0,
        LinkedRegion_5: 0,
        LinkedRegion_6: 0,
        LinkedRegion_7: 0,
        LinkedRegion_8: 0,
        LinkedRegion_9: 0,
        LinkedRegion_10: 0,
    };
}

function buildRowFromContinent(id, x, z, continentName) {
    return {
        ...buildEmptyRegionRow(id, x, z),
        ContinentName: continentName,
        AreaName: continentName.toLowerCase(),
    };
}

export function enableRefRegionEditorRegion(editor, wRegionID) {
    const id = wRegionID & 0xffff;
    const x = id & 0xff;
    const z = (id >> 8) & 0x7f;
    if (!editor._mfoSet.has(id)) {
        editor._mfoSet.add(id);
        if (editor.loader.mapInfo?.setRegionActive) {
            editor.loader.mapInfo.setRegionActive(x, z, true);
            editor.loader._mfoDirty = true;
        }
        editor.loader.markRegionMfoChanged(x, z);
        if (x < editor._minX) editor._minX = x;
        if (x > editor._maxX) editor._maxX = x;
        if (z < editor._minZ) editor._minZ = z;
        if (z > editor._maxZ) editor._maxZ = z;
    }
    if (!editor._regionRows.has(id)) {
        editor._regionRows.set(id, buildEmptyRegionRow(id, x, z));
    }
    editor._selectedRegion = id;
    editor._draw();
    editor._syncUiState();
}

export function applyRefRegionEditorPaint(editor, x, z) {
    if (x < 0 || x > 255 || z < 0 || z > 127) return;
    const id = (z << 8) | x;

    if (editor._mode === 'region') {
        if (editor._paintAction !== 'paint') return;
        editor._selectedRegion = editor._selectedRegion === id ? null : id;
        editor._draw();
        editor._syncUiState();
        return;
    }

    // Continent mode: every map action (paint or erase, left or right click)
    // requires a continent to be selected. Without one, clicks are no-ops.
    if (!editor._selected) return;
    if (!editor._mfoSet.has(id)) return;

    if (editor._paintAction === 'erase') {
        // Right-click only erases cells that belong to the currently selected
        // continent — clicking on another continent's territory is a no-op.
        if (editor._assignments.get(id) !== editor._selected) return;
        editor._assignments.delete(id);
        editor._regionRows.delete(id);
        editor._draw();
        editor._syncUiState();
        return;
    }

    if (editor._paintAction !== 'paint') return;

    const continentName = editor._selected;
    const current = editor._assignments.get(id);

    // Lock gesture intent on first cell: if the initial cell is already mine,
    // the whole drag unassigns own cells; otherwise the whole drag paints.
    // Without this lock, dragging across own cells would toggle them mid-stroke.
    if (!editor._gestureLocked) {
        editor._gestureLocked = current === continentName ? 'unassign' : 'assign';
    }

    if (editor._gestureLocked === 'unassign') {
        if (current !== continentName) return;
        editor._assignments.delete(id);
        editor._regionRows.delete(id);
        editor._draw();
        editor._syncUiState();
        return;
    }

    if (current === continentName) return;

    // Painting over another continent's cell — ask once per gesture before
    // overwriting. The answer is locked for the rest of the drag so we don't
    // spam confirms on every traversed cell.
    if (current && current !== continentName) {
        if (editor._gestureOverwriteAnswer === 'block') return;
        if (editor._gestureOverwriteAnswer !== 'allow') {
            const ok = confirm(
                `You're going to replace cells from continent "${current}" with "${continentName}". Are you sure?\n\nIt's better to disable the region (set its AssocServer to 0) before repainting.`,
            );
            editor._gestureOverwriteAnswer = ok ? 'allow' : 'block';
            if (!ok) return;
        }
    }

    editor._assignments.set(id, continentName);

    const existing = editor._regionRows.get(id);
    if (existing) {
        // A row enabled in region mode has no AreaName yet; give it the same
        // default a freshly painted row gets (AreaName is NOT NULL in _RefRegion).
        editor._regionRows.set(id, {
            ...existing,
            ContinentName: continentName,
            AreaName: existing.AreaName || continentName.toLowerCase(),
        });
    } else {
        editor._regionRows.set(id, buildRowFromContinent(id, x, z, continentName));
    }

    editor._draw();
    editor._syncUiState();
}
