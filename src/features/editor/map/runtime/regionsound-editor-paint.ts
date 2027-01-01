// @ts-nocheck

export function applyRegionSoundEditorPaint(editor, x, z) {
    const id = (z << 8) | x;
    if (!editor._mfoSet.has(id)) return;

    if (editor._paintAction === 'erase') {
        if (!editor._assignments.has(id)) return;
        editor._assignments.delete(id);
        editor._draw();
        editor._syncUiState();
        return;
    }

    if (editor._paintAction !== 'paint' || !editor._selected) return;

    const current = editor._assignments.get(id);
    if (current === editor._selected) return;

    editor._assignments.set(id, editor._selected);
    editor._draw();
    editor._syncUiState();
}
