'use client';

import { useEffect } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import GlassPanel from '../shared/GlassPanel';
import ComposeToolsSection from './ComposeToolsSection';
import PathToolsSection from './PathToolsSection';
import ComposeBiomeToolsSection from './ComposeBiomeToolsSection';
import { useT } from '@/shared/i18n/i18n';

const COMPOSER_MODES = [
    { key: 'compose', labelKey: 'mapEditor.composer.objects', fallback: 'Objects' },
    { key: 'path', labelKey: 'mapEditor.composer.path', fallback: 'Path' },
    { key: 'biome', labelKey: 'mapEditor.composer.biome', fallback: 'Biome' },
];

const COMPOSE_FAMILY = new Set(['compose', 'path', 'biome']);

/**
 * Standalone Composer panel — the semantic authoring tools (Objects/Path/Biome)
 * live here, outside the Tools context panel. Toggled from the toolbar like
 * Editor/Grid/NVM, shown by default, closable via the header × icon.
 */
export default function ComposerPanel() {
    const t = useT();
    const editorActive = useEditorStore((s) => s.editorActive);
    const editorMode = useEditorStore((s) => s.editorMode);
    const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
    const composerVisible = useEditorStore((s) => s.composerVisible);
    const setComposerVisible = useEditorStore((s) => s.setComposerVisible);
    const runtimeModes = useMapRuntimeStore((s) => s.runtimeModes);
    const runtimeActions = useMapRuntimeStore((s) => s.runtimeActions);

    const inComposeMode = COMPOSE_FAMILY.has(editorMode);
    const visible = editorActive && activeWorkspace === 'map' && runtimeModes.editor && composerVisible;

    // Hiding the panel while a compose mode is active would leave its tool
    // running with no UI — fall back to object mode.
    useEffect(() => {
        if (!composerVisible && editorActive && inComposeMode) {
            runtimeActions.setEditorMode?.('object');
        }
    }, [composerVisible, editorActive, inComposeMode, runtimeActions]);

    return (
        <GlassPanel
            id="composer-panel"
            title={t('mapEditor.toolbar.composer')}
            onClose={() => setComposerVisible(false)}
            style={{
                position: 'absolute',
                top: 50,
                left: 284,
                width: 264,
                zIndex: 100,
                display: visible ? '' : 'none',
            }}
        >
            <div className="ctx-section">
                <div className="camera-toggle" style={{ flexWrap: 'wrap' }}>
                    {COMPOSER_MODES.map(({ key, labelKey, fallback }) => (
                        <button
                            key={key}
                            id={`btn-mode-${key}`}
                            className={`btn-toggle ${editorMode === key ? 'active' : ''}`}
                            onClick={() => runtimeActions.setEditorMode?.(key)}
                        >
                            {(() => {
                                const label = t(labelKey);
                                return label === labelKey ? fallback : label;
                            })()}
                        </button>
                    ))}
                </div>
            </div>

            {editorMode === 'compose' && <ComposeToolsSection />}
            {editorMode === 'path' && <PathToolsSection />}
            {editorMode === 'biome' && <ComposeBiomeToolsSection />}
        </GlassPanel>
    );
}
