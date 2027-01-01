'use client';

import { useMemo, useCallback, useEffect, useRef } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useObjectStore } from '@/features/editor/map/state/object-store';
import { useRegionObjectListStore } from '@/features/editor/map/state/region-object-list-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import GlassPanel from '../shared/GlassPanel';
import { useT } from '@/shared/i18n/i18n';

function getCurrentRegionKey(debugInfo) {
    const match = debugInfo.regionXY?.match(/X:\s*(\d+)\s+Y:\s*(\d+)/);
    return match ? `${match[1]},${match[2]}` : null;
}

export default function RegionObjectListPanel() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectAPI = toolAPIs.object;
    const editorMode = useEditorStore((s) => s.editorMode);

    const debugInfo = useMapRuntimeStore((s) => s.debugInfo);
    const visible = useRegionObjectListStore((s) => s.visible);
    const regionKey = useRegionObjectListStore((s) => s.regionKey);
    const objects = useRegionObjectListStore((s) => s.objects);
    const filter = useRegionObjectListStore((s) => s.filter);

    // Derive selection from the actual scene selection (object store)
    const selectedObjID = useObjectStore((s) => s.objID);
    const selectedUid = useObjectStore((s) => s.uid);
    const selectedRegionID = useObjectStore((s) => s.regionID);
    const objectSelected = useObjectStore((s) => s.selected);

    const currentRegion = getCurrentRegionKey(debugInfo);
    const listRef = useRef(null);

    const filtered = useMemo(() => {
        if (!filter) return objects;
        const q = filter.toLowerCase();
        return objects.filter(
            (o) => String(o.objID).includes(q) || String(o.uid).includes(q) || o.path.toLowerCase().includes(q),
        );
    }, [objects, filter]);

    const refresh = useCallback(() => {
        const key = currentRegion;
        if (!key) return;
        objectAPI?.listRegionObjects(key);
    }, [currentRegion, objectAPI]);

    useEffect(() => {
        if (!visible || !currentRegion || !objectAPI) return;
        if (regionKey === currentRegion) return;
        objectAPI.listRegionObjects(currentRegion);
    }, [visible, currentRegion, regionKey, objectAPI]);

    // Auto-scroll to selected item
    useEffect(() => {
        if (!objectSelected || !visible || !listRef.current) return;
        const el = listRef.current.querySelector('[data-selected="true"]');
        if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [objectSelected, selectedUid, selectedObjID, visible]);

    if (editorMode !== 'object') return null;
    if (!visible) return null;

    const close = () => useRegionObjectListStore.getState().hide();

    return (
        <GlassPanel
            id="region-object-list"
            title={t('mapEditor.object.objectsTitle', { region: regionKey })}
            onClose={close}
            style={{
                position: 'absolute',
                top: 50,
                left: 290,
                width: 320,
                maxHeight: 'calc(100vh - 120px)',
                zIndex: 100,
            }}
        >
            <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
                <input
                    type="text"
                    placeholder={t('mapEditor.object.filterByIdUidPath')}
                    value={filter}
                    onChange={(e) => useRegionObjectListStore.getState().setFilter(e.target.value)}
                    style={{
                        flex: 1,
                        fontSize: 11,
                        padding: '4px 6px',
                        background: 'rgba(255,255,255,0.06)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 4,
                        color: '#ccc',
                    }}
                />
                <button
                    className="btn-secondary"
                    style={{ margin: 0, fontSize: 10, padding: '3px 8px' }}
                    onClick={refresh}
                    title={t('mapEditor.object.refreshList')}
                >
                    {t('mapEditor.object.refresh')}
                </button>
            </div>

            <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>
                {t(filtered.length === 1 ? 'mapEditor.object.objectCount' : 'mapEditor.object.objectsCount', {
                    count: filtered.length,
                })}
                {filter ? ` ${t('mapEditor.object.totalSuffix', { count: objects.length })}` : ''}
            </div>

            <div ref={listRef} style={{ maxHeight: 400, overflowY: 'auto', overflowX: 'hidden' }}>
                {filtered.map((obj, i) => {
                    const isSelected =
                        objectSelected &&
                        obj.uid === selectedUid &&
                        obj.objID === selectedObjID &&
                        obj.regionID === selectedRegionID;
                    const shortPath = obj.path !== '?' ? obj.path.split('/').pop() : '?';
                    return (
                        <div
                            key={`${obj.regionID}-${obj.uid}-${obj.objID}-${i}`}
                            data-selected={isSelected || undefined}
                            onClick={() => {
                                objectAPI?.selectObjectByUid(regionKey, obj.uid, obj.objID, obj.regionID);
                            }}
                            style={{
                                padding: '4px 6px',
                                marginBottom: 2,
                                borderRadius: 3,
                                cursor: 'pointer',
                                background: isSelected ? 'rgba(232, 197, 71, 0.15)' : 'rgba(255,255,255,0.03)',
                                border: isSelected ? '1px solid rgba(232, 197, 71, 0.4)' : '1px solid transparent',
                                transition: 'background 0.15s',
                            }}
                            onMouseEnter={(e) => {
                                if (!isSelected) e.currentTarget.style.background = 'rgba(255,255,255,0.07)';
                            }}
                            onMouseLeave={(e) => {
                                if (!isSelected)
                                    e.currentTarget.style.background = isSelected
                                        ? 'rgba(232, 197, 71, 0.15)'
                                        : 'rgba(255,255,255,0.03)';
                            }}
                        >
                            <div
                                style={{
                                    fontSize: 11,
                                    color: '#ddd',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                }}
                            >
                                <span>
                                    <b>{obj.objID}</b> — {shortPath}
                                </span>
                                <span style={{ color: '#777' }}>{t('mapEditor.object.uidLabel', { uid: obj.uid })}</span>
                            </div>
                            <div style={{ fontSize: 10, color: '#666', marginTop: 1 }}>
                                {t('mapEditor.object.positionShort')}: {obj.position.x.toFixed(0)}, {obj.position.y.toFixed(0)},{' '}
                                {obj.position.z.toFixed(0)}
                                {obj.isStatic ? ` | ${t('mapEditor.object.staticTag')}` : ''}
                                {obj.isBig ? ` | ${t('mapEditor.object.bigTag')}` : ''}
                            </div>
                        </div>
                    );
                })}
            </div>
        </GlassPanel>
    );
}
