'use client';

import EnvProfilePicker from '@/components/editor/shared/EnvProfilePicker';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useEnvStore } from '@/features/editor/map/state/env-store';
import { useT } from '@/shared/i18n/i18n';

/**
 * Environment editor section inside the context panel.
 */
export default function EnvEditSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectsHidden = useEditorStore((s) => s.objectsHidden);
    const selectionCount = useEnvStore((s) => s.selectionCount);
    const currentProfile = useEnvStore((s) => s.currentProfile);
    const brushSize = useEnvStore((s) => s.brushSize);
    const labelsVisible = useEnvStore((s) => s.labelsVisible);
    const profiles = useEnvStore((s) => s.profiles);
    const setBrushSize = useEnvStore((s) => s.setBrushSize);
    const setLabelsVisible = useEnvStore((s) => s.setLabelsVisible);
    const envAPI = toolAPIs.env;

    return (
        <div id="env-edit-section" className="ctx-section">
            <h3>{t('mapEditor.environment.title')}</h3>
            <p id="env-selection-count" style={{ fontSize: 12, color: '#e8c547', marginBottom: 8 }}>
                {selectionCount > 0
                    ? t(
                          selectionCount === 1
                              ? 'mapEditor.environment.blockSelected'
                              : 'mapEditor.environment.blocksSelected',
                          { count: selectionCount },
                      )
                    : t('mapEditor.environment.noBlocksSelected')}
            </p>
            <p style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>{t('mapEditor.environment.currentProfile')}</p>
            <p id="env-current-profile" style={{ fontSize: 12, color: '#ccc', marginBottom: 8 }}>
                {currentProfile || '—'}
            </p>
            <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.environment.assignProfile')}</p>
            <div id="env-profile-list" style={{ marginBottom: 8 }}>
                <EnvProfilePicker
                    profiles={profiles}
                    selectedId={profiles.find((p) => p.selected)?.id ?? null}
                    onSelect={(id) => envAPI?.selectProfile(id)}
                />
            </div>
            <div className="camera-toggle" style={{ marginBottom: 8 }}>
                <button
                    id="btn-apply-env-profile"
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => envAPI?.applyProfile()}
                >
                    {t('mapEditor.environment.apply')}
                </button>
                <button
                    id="btn-clear-env-selection"
                    className="btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => envAPI?.clearSelection()}
                >
                    {t('mapEditor.environment.clear')}
                </button>
            </div>
            <div className="load-controls">
                <label>
                    {t('mapEditor.environment.brush')}:{' '}
                    <input
                        type="range"
                        id="env-brush-size"
                        min={1}
                        max={6}
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                    />
                    <span id="env-brush-size-value">{brushSize}</span>
                </label>
            </div>
            <p className="hint" dangerouslySetInnerHTML={{ __html: t('mapEditor.environment.hint') }} />
            <label
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    marginTop: 10,
                    fontSize: 12,
                    color: '#888',
                    cursor: 'pointer',
                }}
            >
                <input
                    type="checkbox"
                    id="chk-env-labels"
                    checked={labelsVisible}
                    onChange={(e) => {
                        setLabelsVisible(e.target.checked);
                        envAPI?.setLabelsVisible(e.target.checked);
                    }}
                />
                {t('mapEditor.environment.showEnvIds')}
            </label>
            <button
                id="btn-hide-objects-env"
                className={`btn-toggle ${objectsHidden ? 'active' : ''}`}
                style={{ width: '100%', marginTop: 8 }}
                onClick={() => envAPI?.toggleObjectsHidden()}
            >
                {objectsHidden ? t('mapEditor.environment.showObjects') : t('mapEditor.environment.hideObjects')}
            </button>
        </div>
    );
}
