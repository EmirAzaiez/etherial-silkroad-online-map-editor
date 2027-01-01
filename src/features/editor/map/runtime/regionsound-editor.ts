// @ts-nocheck
/**
 * RegionSound Editor — fullscreen 2D visual editor for regioncode.txt.
 * Assign sound profiles (from effectenvsnd.txt) to map regions.
 * Canvas (left) to paint regions by sound profile.
 * Sidebar (right) with profile list, eraser, and selected profile details.
 */

import { useRegionSoundEditorStore } from '@/features/editor/map/state/region-sound-editor-store';
import { createRegionSoundEditorState } from '@/features/editor/map/runtime/regionsound-editor-defaults';
import { bindRegionSoundEditorMethods } from '@/features/editor/map/runtime/regionsound-editor-methods';
import { bootRegionSoundEditor } from '@/features/editor/map/runtime/regionsound-editor-boot';

export function createRegionSoundEditor(loader, onClose, options = {}): any {
    useRegionSoundEditorStore.getState().reset();
    const editor = createRegionSoundEditorState(loader, onClose, options);
    bindRegionSoundEditorMethods(editor);
    bootRegionSoundEditor(editor);
    return editor;
}
