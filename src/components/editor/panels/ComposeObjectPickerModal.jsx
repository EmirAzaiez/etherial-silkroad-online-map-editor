'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ObjectPreview } from '@/features/editor/shared/runtime/object-preview';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useT } from '@/shared/i18n/i18n';

function shortName(path) {
    if (!path) return '';
    return (path.split('/').pop() || path).replace(/\.[^.]+$/, '');
}

export default function ComposeObjectPickerModal({ open, onClose, onConfirm }) {
    const t = useT();
    const loader = useEditorStore((s) => s.loader);
    const searchRef = useRef(null);
    const previewMountRef = useRef(null);
    const previewRef = useRef(null);

    const [search, setSearch] = useState('');
    const [selectedObjID, setSelectedObjID] = useState(null);
    const [previewReady, setPreviewReady] = useState(false);
    const [previewMessage, setPreviewMessage] = useState('');
    const [previewTone, setPreviewTone] = useState('#888');

    const objectInfoMap = loader?.objectLoader?.objectInfoMap;

    useEffect(() => {
        if (!open) return undefined;
        setSelectedObjID(null);
        setPreviewReady(false);
        setPreviewMessage(t('mapEditor.terrainModals.clickPreview') || 'Click an object to preview');
        setPreviewTone('#888');
        if (searchRef.current) searchRef.current.focus();
        const onKey = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose, t]);

    useEffect(() => {
        if (!open || !previewMountRef.current) return undefined;
        const preview = new ObjectPreview(previewMountRef.current);
        previewRef.current = preview;
        return () => {
            preview.dispose();
            previewRef.current = null;
        };
    }, [open]);

    const entries = useMemo(() => {
        if (!open || !objectInfoMap) return [];
        const q = search.trim().toLowerCase();
        const out = [];
        for (const [objID, info] of objectInfoMap) {
            const path = info.path || '';
            if (q && !String(objID).includes(q) && !path.toLowerCase().includes(q)) continue;
            out.push({ objID, path });
        }
        out.sort((a, b) => a.objID - b.objID);
        return out;
    }, [open, search, objectInfoMap]);

    if (!open) return null;

    const displayed = entries.slice(0, 200);
    const countText =
        entries.length > 200
            ? `${displayed.length} / ${entries.length}`
            : `${displayed.length}`;

    const handleSelectRow = async (entry) => {
        setSelectedObjID(entry.objID);
        setPreviewReady(false);
        setPreviewMessage(`#${entry.objID} ${entry.path}`);
        setPreviewTone('#ccc');
        const preview = previewRef.current;
        const ok = preview ? await preview.showObject(entry.objID, loader.objectLoader) : false;
        setPreviewReady(Boolean(ok));
        if (!ok) {
            setPreviewMessage(`Preview unavailable for #${entry.objID}`);
            setPreviewTone('#cc4444');
        }
    };

    const handleConfirm = () => {
        if (selectedObjID == null) return;
        onConfirm?.(selectedObjID);
        onClose?.();
    };

    return (
        <div
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 1000,
                background: 'rgba(4, 6, 12, 0.88)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20,
            }}
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose?.();
            }}
        >
            <div
                style={{
                    width: 820,
                    maxWidth: 'calc(100% - 40px)',
                    height: 600,
                    maxHeight: 'calc(100% - 40px)',
                    display: 'flex',
                    gap: 12,
                    padding: 16,
                    borderRadius: 12,
                    background: 'rgba(24, 26, 38, 0.95)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    boxShadow: '0 16px 48px rgba(0,0,0,0.45)',
                }}
            >
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: 10,
                        }}
                    >
                        <h3 style={{ margin: 0, fontSize: 14, color: '#eef2ff' }}>
                            {t('mapEditor.compose.pickObjectTitle') || 'Select an object to scatter'}
                        </h3>
                        <button
                            type="button"
                            onClick={() => onClose?.()}
                            style={{
                                background: 'none',
                                border: 'none',
                                color: '#888',
                                fontSize: 18,
                                cursor: 'pointer',
                            }}
                        >
                            &times;
                        </button>
                    </div>
                    <input
                        ref={searchRef}
                        type="text"
                        placeholder={t('mapEditor.compose.searchObject') || 'Search by ID or path…'}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        style={{
                            width: '100%',
                            padding: '6px 10px',
                            marginBottom: 8,
                            background: 'rgba(0,0,0,0.24)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: 6,
                            color: '#e0e0e8',
                            fontSize: 12,
                            fontFamily: 'monospace',
                            boxSizing: 'border-box',
                        }}
                    />
                    <div style={{ fontSize: 10, color: '#666', marginBottom: 6 }}>{countText}</div>
                    <div style={{ flex: 1, overflowY: 'auto', border: '1px solid #333', borderRadius: 6 }}>
                        {displayed.map((entry) => {
                            const selected = entry.objID === selectedObjID;
                            return (
                                <button
                                    key={entry.objID}
                                    type="button"
                                    onClick={() => handleSelectRow(entry)}
                                    style={{
                                        width: '100%',
                                        textAlign: 'left',
                                        padding: '6px 8px',
                                        background: selected ? '#2a2a3a' : 'transparent',
                                        border: 'none',
                                        borderBottom: '1px solid #222',
                                        color: '#fff',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <div style={{ fontSize: 12 }}>
                                        <b>{entry.objID}</b>{' '}
                                        <span style={{ color: '#ccc' }}>{shortName(entry.path)}</span>
                                    </div>
                                    <div style={{ fontSize: 10, color: '#666', wordBreak: 'break-all' }}>
                                        {entry.path}
                                    </div>
                                </button>
                            );
                        })}
                        {displayed.length === 0 && (
                            <div style={{ padding: 12, fontSize: 11, color: '#666', textAlign: 'center' }}>
                                No objects found.
                            </div>
                        )}
                    </div>
                </div>

                <div style={{ width: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div
                        ref={previewMountRef}
                        style={{
                            width: 260,
                            height: 260,
                            background: '#12121a',
                            border: '1px solid #333',
                            borderRadius: 6,
                            overflow: 'hidden',
                        }}
                    />
                    <div style={{ fontSize: 11, color: previewTone, wordBreak: 'break-all', minHeight: 32 }}>
                        {previewMessage}
                    </div>
                    <button
                        type="button"
                        disabled={!previewReady}
                        onClick={handleConfirm}
                        style={{
                            marginTop: 'auto',
                            padding: '6px 16px',
                            background: previewReady ? '#2a6a3a' : '#2b2b33',
                            border: `1px solid ${previewReady ? '#3a8a4a' : '#444'}`,
                            borderRadius: 6,
                            color: previewReady ? '#fff' : '#666',
                            cursor: previewReady ? 'pointer' : 'not-allowed',
                            fontSize: 12,
                        }}
                    >
                        {t('mapEditor.compose.select') || 'Select'}
                    </button>
                </div>
            </div>
        </div>
    );
}
