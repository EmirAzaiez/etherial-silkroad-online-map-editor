// @ts-nocheck
/**
 * Music Editor — fullscreen 2D visual editor for regioninfo.txt music zones.
 * Assign music profiles (from effectenvsnd.txt) to map zones/regions.
 * Canvas (left) to visualize and paint music zones.
 * Sidebar (right) with music profile list (showing .ogg filenames), zone details.
 */

import { useMusicEditorStore } from '@/features/editor/map/state/music-editor-store';
import { createMusicEditorState } from '@/features/editor/map/runtime/music-editor-defaults';
import { bindMusicEditorMethods } from '@/features/editor/map/runtime/music-editor-methods';
import { bootMusicEditor } from '@/features/editor/map/runtime/music-editor-boot';

export function createMusicEditor(loader, onClose, options = {}): any {
    useMusicEditorStore.getState().reset();
    const editor = createMusicEditorState(loader, onClose, options);
    bindMusicEditorMethods(editor);
    bootMusicEditor(editor);
    return editor;
}
