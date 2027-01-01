'use client';

import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useObjectStore } from '@/features/editor/map/state/object-store';
import { useRegionObjectListStore } from '@/features/editor/map/state/region-object-list-store';
import { useT } from '@/shared/i18n/i18n';

/**
 * Object mode context section — "Add Object", "Multi-Select" + "Region Objects" buttons.
 */
export default function ObjectToolsSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectAPI = toolAPIs.object;
    const listVisible = useRegionObjectListStore((s) => s.visible);
    const multiMode = useObjectStore((s) => s.multiMode);
    const debugInfo = useMapRuntimeStore((s) => s.debugInfo);

    const openRegionList = () => {
        const match = debugInfo.regionXY?.match(/X:\s*(\d+)\s+Y:\s*(\d+)/);
        if (!match) return;
        const key = `${match[1]},${match[2]}`;
        objectAPI?.listRegionObjects(key);
    };

    return (
        <div id="object-tools-section" className="ctx-section">
            <button
                id="btn-add-object"
                className="btn-secondary"
                style={{ width: '100%', margin: 0 }}
                onClick={() => objectAPI?.openAddObjectModal()}
            >
                {t('mapEditor.object.addObject')}
            </button>
            <button
                className={`btn-toggle ${multiMode ? 'active' : ''}`}
                style={{ width: '100%', marginTop: 4 }}
                onClick={() => objectAPI?.setMultiMode(!multiMode)}
            >
                {t('mapEditor.object.multiSelect')}
            </button>
            <button
                className={`btn-toggle ${listVisible ? 'active' : ''}`}
                style={{ width: '100%', marginTop: 4 }}
                onClick={listVisible ? () => useRegionObjectListStore.getState().hide() : openRegionList}
            >
                {listVisible ? t('mapEditor.object.hideObjectList') : t('mapEditor.object.showObjectList')}
            </button>
        </div>
    );
}
