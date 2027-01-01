'use client';

import { useState } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useObjectStore } from '@/features/editor/map/state/object-store';
import GlassPanel from '../shared/GlassPanel';
import { useT } from '@/shared/i18n/i18n';

const GIZMO_MODES = [
    { key: 'off', labelKey: 'mapEditor.object.gizmoModes.off' },
    { key: 'translate', labelKey: 'mapEditor.object.gizmoModes.move' },
    { key: 'rotate', labelKey: 'mapEditor.object.gizmoModes.rotate' },
];

/**
 * Floating right panel — shows when multi-select mode is active.
 * Bulk offset/rotation, snap, reset, change model and delete for every
 * selected object at once.
 */
export default function MultiObjectPanel() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectAPI = toolAPIs.object;

    const multiMode = useObjectStore((s) => s.multiMode);
    const multiCount = useObjectStore((s) => s.multiCount);
    const multiGizmoMode = useObjectStore((s) => s.multiGizmoMode);

    const [aroundCenter, setAroundCenter] = useState(false);

    if (!multiMode) return null;

    const hasSelection = multiCount > 0;

    return (
        <GlassPanel
            id="multi-object-editor"
            title={t('mapEditor.object.multiTitle')}
            onClose={() => objectAPI?.setMultiMode(false)}
            style={{ position: 'absolute', top: 50, right: 10, width: 220, zIndex: 100 }}
        >
            {/* ── Info ── */}
            <p style={{ fontSize: 12, color: '#e8c547', margin: '0 0 2px', fontWeight: 600 }}>
                {t('mapEditor.object.multiSelectedCount', { count: multiCount })}
            </p>
            <p style={{ fontSize: 11, color: '#999', margin: '2px 0 0', lineHeight: 1.4 }}>
                {t('mapEditor.object.multiHint')}
            </p>

            {/* ── Gizmo ── */}
            <div style={{ marginTop: 10 }}>
                <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.object.gizmo')}</p>
                <div className="camera-toggle" style={{ marginBottom: 6 }}>
                    {GIZMO_MODES.map((m) => (
                        <button
                            key={m.key}
                            className={`btn-toggle ${multiGizmoMode === m.key ? 'active' : ''}`}
                            onClick={() => objectAPI?.setMultiGizmoMode(m.key)}
                        >
                            {t(m.labelKey)}
                        </button>
                    ))}
                </div>
            </div>

            {/* ── Rotation ── */}
            <div style={{ marginTop: 10 }}>
                <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.object.rotation')}</p>
                {[
                    [-90, -45, -5, -2, -1],
                    [1, 2, 5, 45, 90],
                ].map((row) => (
                    <div key={row[0]} style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                        {row.map((deg) => (
                            <button
                                key={deg}
                                className="btn-secondary"
                                style={{ flex: 1, margin: 0, fontSize: 11, padding: '4px 0' }}
                                disabled={!hasSelection}
                                onClick={() => objectAPI?.multiRotateBy(deg, aroundCenter)}
                            >
                                {deg > 0 ? '+' : ''}
                                {deg}&deg;
                            </button>
                        ))}
                    </div>
                ))}
                <label
                    style={{
                        fontSize: 12,
                        color: '#aaa',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                        marginTop: 6,
                    }}
                >
                    <input
                        type="checkbox"
                        checked={aroundCenter}
                        style={{ accentColor: '#e8c547', cursor: 'pointer' }}
                        onChange={(e) => setAroundCenter(e.target.checked)}
                    />{' '}
                    {t('mapEditor.object.multiAroundCenter')}
                </label>
            </div>

            {/* ── Quick Actions ── */}
            <div className="obj-editor-actions" style={{ marginTop: 10 }}>
                <button
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    disabled={!hasSelection}
                    onClick={() => objectAPI?.multiSnapToGround()}
                >
                    {t('mapEditor.object.snapToGround')}
                </button>
                <button
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    disabled={!hasSelection}
                    onClick={() => objectAPI?.multiResetTransforms()}
                >
                    {t('mapEditor.object.resetPosition')}
                </button>
            </div>

            {/* ── Actions ── */}
            <div className="obj-editor-actions">
                <button
                    className="btn-secondary"
                    disabled={!hasSelection}
                    onClick={() => objectAPI?.changeMultiObjects()}
                >
                    {t('mapEditor.object.multiChangeModel')}
                </button>
                <button
                    className="btn-secondary"
                    disabled={!hasSelection}
                    onClick={() => objectAPI?.clearMultiSelection()}
                >
                    {t('mapEditor.object.multiClearSelection')}
                </button>
            </div>

            <div className="editor-shortcuts">
                <p>{t('mapEditor.object.shortcutsLine1')}</p>
                <p>{t('mapEditor.object.shortcutsLine2')}</p>
                <p>{t('mapEditor.object.shortcutsLine3')}</p>
            </div>

            <button
                className="btn-danger"
                disabled={!hasSelection}
                onClick={() => objectAPI?.showDeleteMultiConfirm()}
            >
                {t('mapEditor.object.multiDeleteAll', { count: multiCount })}
            </button>
        </GlassPanel>
    );
}
