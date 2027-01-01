'use client';

import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useT } from '@/shared/i18n/i18n';

const MODE_LABEL_KEYS = {
    object: 'mapEditor.modes.object',
    spawn: 'mapEditor.modes.spawn',
    teleport: 'mapEditor.modes.teleport',
    terrain: 'mapEditor.modes.terrain',
    water: 'mapEditor.modes.water',
    navmesh: 'mapEditor.modes.navmesh',
    env: 'mapEditor.modes.environment',
    shadow: 'mapEditor.modes.shadow',
    region: 'mapEditor.modes.region',
    compose: 'mapEditor.modes.compose',
    path: 'mapEditor.modes.path',
    biome: 'mapEditor.modes.biome',
};

const MODE_LABEL_FALLBACKS = {
    region: 'Region',
};

/**
 * Editor mode selector buttons.
 * Only renders buttons for the modes passed via props.
 * The Compose family (compose/path/biome) lives in the standalone ComposerPanel.
 */
export default function ModeSelector({ modes = [] }) {
    const t = useT();
    const editorMode = useEditorStore((s) => s.editorMode);
    const runtimeActions = useMapRuntimeStore((s) => s.runtimeActions);

    const renderButton = (mode) => (
        <button
            key={mode}
            id={`btn-mode-${mode}`}
            className={`btn-toggle ${editorMode === mode ? 'active' : ''}`}
            onClick={() => runtimeActions.setEditorMode?.(mode)}
        >
            {(() => {
                if (!MODE_LABEL_KEYS[mode]) return mode;
                const label = t(MODE_LABEL_KEYS[mode]);
                return label === MODE_LABEL_KEYS[mode] ? MODE_LABEL_FALLBACKS[mode] || mode : label;
            })()}
        </button>
    );

    return (
        <div id="editor-mode-section" className="ctx-section">
            <div className="camera-toggle" style={{ flexWrap: 'wrap' }}>
                {modes.map(renderButton)}
            </div>
        </div>
    );
}
