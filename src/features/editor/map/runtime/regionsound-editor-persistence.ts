// @ts-nocheck
import { serializeRegionCode } from '@/shared/game/parsers/regioncode';
import { encodeTextFile } from '@/shared/game/parsers/text-codec';
import { ensureDir, joinPath, writeBinary } from '@/shared/game/engine/fs';
import { useRegionSoundEditorStore } from '@/features/editor/map/state/region-sound-editor-store';

export async function saveRegionSoundEditorToFile(editor) {
    const data = editor.loader.regionCodeData;
    if (!data) {
        alert('No regioncode.txt data loaded.');
        return;
    }

    // The editor only loads assignments whose profile exists in
    // effectenvsnd.txt, so "not assigned here" is not "no sound": only regions
    // the user actually cleared go back to 'xxx', every other row keeps its ref.
    for (const [regionID, entry] of data.entries) {
        const profile = editor._assignments.get(regionID);
        if (profile) entry.soundRef = profile;
        else if (editor._originalAssignments.has(regionID)) entry.soundRef = 'xxx';
    }

    for (const [regionID, profileName] of editor._assignments) {
        if (!data.entries.has(regionID)) {
            data.entries.set(regionID, {
                service: 1,
                regionID,
                codeName: 'xxx',
                soundRef: profileName,
            });
        }
    }

    try {
        const dir = joinPath(editor.loader.rootDirPath, 'Media', 'server_dep', 'silkroad', 'textdata');
        await ensureDir(dir);
        const text = serializeRegionCode(data);
        await writeBinary(joinPath(dir, 'regioncode.txt'), encodeTextFile(text, editor.loader.textFileFormats?.regionCode));

        editor._originalAssignments = new Map();
        for (const [id, name] of editor._assignments) {
            editor._originalAssignments.set(id, name);
        }
        useRegionSoundEditorStore.getState().setUiState({ statusText: `Saved ${data.entries.size} entries!` });
    } catch (err) {
        alert(`Save failed: ${err.message}`);
    }
}
