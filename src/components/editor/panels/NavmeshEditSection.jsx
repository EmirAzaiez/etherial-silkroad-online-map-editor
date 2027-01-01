'use client';

import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useNavmeshStore } from '@/features/editor/map/state/navmesh-store';
import { useT } from '@/shared/i18n/i18n';

/**
 * NavMesh editor section inside the context panel.
 */
export default function NavmeshEditSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const objectsHidden = useEditorStore((s) => s.objectsHidden);
    const paintMode = useNavmeshStore((s) => s.paintMode);
    const brushRadius = useNavmeshStore((s) => s.brushRadius);
    const setPaintMode = useNavmeshStore((s) => s.setPaintMode);
    const setBrushRadius = useNavmeshStore((s) => s.setBrushRadius);
    const navmeshAPI = toolAPIs.navmesh;

    return (
        <div id="navmesh-edit-section" className="ctx-section">
            <h3>{t('mapEditor.navmesh.title')}</h3>
            <p style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>{t('mapEditor.navmesh.paintMode')}</p>
            <div className="camera-toggle" style={{ marginBottom: 4 }}>
                <button
                    id="btn-nvm-walkable"
                    className={`btn-toggle ${paintMode === 'walkable' ? 'active' : ''}`}
                    onClick={() => {
                        setPaintMode('walkable');
                        navmeshAPI?.setPaintMode('walkable');
                    }}
                >
                    {t('mapEditor.navmesh.walkable')}
                </button>
                <button
                    id="btn-nvm-blocked"
                    className={`btn-toggle ${paintMode === 'blocked' ? 'active' : ''}`}
                    onClick={() => {
                        setPaintMode('blocked');
                        navmeshAPI?.setPaintMode('blocked');
                    }}
                >
                    {t('mapEditor.navmesh.blocked')}
                </button>
            </div>
            <div style={{ marginBottom: 10 }}>
                <button
                    id="btn-nvm-forced"
                    className={`btn-toggle ${paintMode === 'forced' ? 'active' : ''}`}
                    style={{ width: '50%' }}
                    onClick={() => {
                        setPaintMode('forced');
                        navmeshAPI?.setPaintMode('forced');
                    }}
                >
                    {t('mapEditor.navmesh.forcedWalkable')}
                </button>
            </div>
            <div className="load-controls">
                <label>
                    {t('mapEditor.navmesh.radius')}:{' '}
                    <input
                        type="range"
                        id="nvm-brush-radius"
                        min={1}
                        max={20}
                        value={brushRadius}
                        onChange={(e) => setBrushRadius(Number(e.target.value))}
                    />
                    <span id="nvm-brush-radius-value">{brushRadius}</span>
                </label>
            </div>
            <p className="hint" dangerouslySetInnerHTML={{ __html: t('mapEditor.navmesh.hint') }} />
            <button
                id="btn-hide-objects-nvm"
                className={`btn-toggle ${objectsHidden ? 'active' : ''}`}
                style={{ width: '100%', marginTop: 10 }}
                onClick={() => navmeshAPI?.toggleObjectsHidden()}
            >
                {objectsHidden ? t('mapEditor.navmesh.showObjects') : t('mapEditor.navmesh.hideObjects')}
            </button>
        </div>
    );
}
