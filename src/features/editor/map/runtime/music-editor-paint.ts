// @ts-nocheck

export function applyMusicEditorPaint(editor, x, z) {
    const id = (z << 8) | x;
    if (!editor._mfoSet.has(id)) return;

    if (editor._paintAction === 'erase') {
        if (!editor._regionToZone.has(id)) return;
        const oldIdx = editor._regionToZone.get(id);
        const zone = editor._zones[oldIdx];
        zone.regions = zone.regions.filter((region) => !(region.rx === x && region.ry === z));
        editor._regionToZone.delete(id);
        editor._draw();
        editor._syncUiState();
        return;
    }

    if (editor._paintAction !== 'paint' || editor._selectedZone === null) return;

    const currentIdx = editor._regionToZone.get(id);
    if (currentIdx === editor._selectedZone) return;

    if (currentIdx !== undefined) {
        const oldZone = editor._zones[currentIdx];
        oldZone.regions = oldZone.regions.filter((region) => !(region.rx === x && region.ry === z));
    }

    editor._zones[editor._selectedZone].regions.push({ rx: x, ry: z, shape: 'ALL' });
    editor._regionToZone.set(id, editor._selectedZone);
    editor._draw();
    editor._syncUiState();
}
