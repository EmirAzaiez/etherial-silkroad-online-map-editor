'use client';

import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import GlassPanel from '../shared/GlassPanel';
import ModeSelector from './ModeSelector';
import WaterModeSection from './WaterModeSection';
import NavmeshEditSection from './NavmeshEditSection';
import EnvEditSection from './EnvEditSection';
import TerrainBrushSection from './TerrainBrushSection';
import ShadowBrushSection from './ShadowBrushSection';
import ObjectToolsSection from './ObjectToolsSection';
import SpawnModeSection from './SpawnModeSection';
import RegionToolsSection from './RegionToolsSection';
import { useT } from '@/shared/i18n/i18n';

/**
 * Floating left context panel — shows mode selector + active mode tools.
 * Only renders sections for modes passed via props.
 * All tool sections are now migrated to React (Phase 2A-2I complete).
 */
export default function ContextPanel({ modes = [] }) {
    const t = useT();
    const editorActive = useEditorStore((s) => s.editorActive);
    const editorMode = useEditorStore((s) => s.editorMode);
    const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
    const runtimeModes = useMapRuntimeStore((s) => s.runtimeModes);
    const runtimeActions = useMapRuntimeStore((s) => s.runtimeActions);

    const modesSet = new Set(modes);
    const visible = editorActive && activeWorkspace === 'map' && runtimeModes.editor;

    return (
        <GlassPanel
            id="context-panel"
            title={t('mapEditor.contextPanel.tools')}
            onClose={() => runtimeActions.toggleRuntimeMode?.('editor')}
            style={{
                position: 'absolute',
                top: 50,
                left: 10,
                width: 264,
                zIndex: 100,
                display: visible ? '' : 'none',
            }}
        >
            <ModeSelector modes={modes} />

            {/* Migrated React sections — render based on active mode */}
            {modesSet.has('water') && editorMode === 'water' && <WaterModeSection />}
            {modesSet.has('navmesh') && editorMode === 'navmesh' && <NavmeshEditSection />}
            {modesSet.has('env') && editorMode === 'env' && <EnvEditSection />}
            {modesSet.has('terrain') && editorMode === 'terrain' && <TerrainBrushSection />}
            {modesSet.has('shadow') && editorMode === 'shadow' && <ShadowBrushSection />}
            {modesSet.has('object') && editorMode === 'object' && <ObjectToolsSection />}
            {modesSet.has('spawn') && editorMode === 'spawn' && <SpawnModeSection />}
            {modesSet.has('region') && editorMode === 'region' && <RegionToolsSection />}
        </GlassPanel>
    );
}
