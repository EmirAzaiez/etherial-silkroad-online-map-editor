'use client';

import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useSpawnStore } from '@/features/editor/map/state/spawn-store';
import { useTacticsStore } from '@/features/editor/map/state/tactics-store';
import SpawnInfoPanel from '@/components/editor/panels/SpawnInfoPanel';
import SpawnFilterPanel from '@/components/editor/panels/SpawnFilterPanel';
import { useT } from '@/shared/i18n/i18n';

export default function SpawnModeSection() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const loaded = useSpawnStore((s) => s.loaded);
    const loadStatus = useSpawnStore((s) => s.loadStatus);
    const loadStatusColor = useSpawnStore((s) => s.loadStatusColor);
    const showFilters = useSpawnStore((s) => s.showFilters);
    const placing = useSpawnStore((s) => s.placing);
    const selectedNest = useSpawnStore((s) => s.selectedNest);
    const spawnAPI = toolAPIs.spawn;

    return (
        <div id="spawn-mode-section" className="ctx-section">
            <button className="btn-primary" style={{ width: '100%', marginBottom: 6 }} onClick={() => spawnAPI?.loadSpawns()}>
                {loaded ? t('mapEditor.spawn.reloadSpawns') : t('mapEditor.spawn.loadSpawns')}
            </button>

            <div style={{ fontSize: 10, color: loadStatusColor, marginBottom: 6 }}>{loadStatus}</div>

            {showFilters && (
                <div>
                    <SpawnFilterPanel onRefresh={() => spawnAPI?.refreshVisuals()} />

                    <button
                        className="btn-primary"
                        style={{
                            width: '100%',
                            marginBottom: 6,
                            background: placing ? 'rgba(255,200,68,0.2)' : 'rgba(68,255,68,0.15)',
                            borderColor: placing ? 'rgba(255,200,68,0.3)' : 'rgba(68,255,68,0.3)',
                            color: placing ? '#fd0' : '#6f6',
                        }}
                        onClick={() => spawnAPI?.togglePlacing()}
                    >
                        {placing ? t('mapEditor.spawn.placing') : t('mapEditor.spawn.addSpawn')}
                    </button>
                </div>
            )}

            {selectedNest && <SpawnInfoPanel />}
        </div>
    );
}
