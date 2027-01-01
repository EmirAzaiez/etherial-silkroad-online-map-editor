// @ts-nocheck
import { serializeEffectEnvSnd } from '@/shared/game/parsers/effectenvsnd';
import { serializeRegionInfo } from '@/shared/game/parsers/regioninfo';
import { encodeTextFile } from '@/shared/game/parsers/text-codec';
import { ensureDir, joinPath, writeBinary } from '@/shared/game/engine/fs';
import { useMusicEditorStore } from '@/features/editor/map/state/music-editor-store';

export async function uploadMusicEditorFile(editor, fileName, data) {
    try {
        const musicDir = joinPath(editor.loader.rootDirPath, 'Music');
        await ensureDir(musicDir);
        await writeBinary(joinPath(musicDir, fileName), data);

        if (!editor._musicFiles.includes(fileName)) {
            editor._musicFiles.push(fileName);
            editor._musicFiles.sort();
        }

        editor.closeModal();
        editor._syncUiState({ statusText: `Uploaded ${fileName}` });
    } catch (err) {
        alert(`Upload failed: ${err.message}`);
    }
}

export async function saveMusicEditorToFile(editor) {
    try {
        editor.loader.regionInfoData = { zones: editor._zones };

        const regionInfoText = serializeRegionInfo(editor.loader.regionInfoData);
        const regionInfoDir = joinPath(editor.loader.rootDirPath, 'Data');
        await ensureDir(regionInfoDir);
        await writeBinary(
            joinPath(regionInfoDir, 'regioninfo.txt'),
            encodeTextFile(regionInfoText, editor.loader.textFileFormats?.regionInfo),
        );

        if (editor._soundProfiles.size > 0) {
            // Patched against the file as last saved: untouched profile blocks
            // stay byte-identical, edited ones are rewritten, new ones appended.
            const soundText = serializeEffectEnvSnd(editor._soundProfiles, editor.loader.effectEnvSndText);
            const soundDir = joinPath(editor.loader.rootDirPath, 'Media', 'server_dep', 'silkroad', 'textdata');
            await ensureDir(soundDir);
            await writeBinary(
                joinPath(soundDir, 'effectenvsnd.txt'),
                encodeTextFile(soundText, editor.loader.textFileFormats?.effectEnvSnd),
            );
            editor.loader.effectEnvSndText = soundText;
        }

        useMusicEditorStore.getState().setUiState({ statusText: `Saved ${editor._zones.length} zones!` });
    } catch (err) {
        alert(`Save failed: ${err.message}`);
    }
}
