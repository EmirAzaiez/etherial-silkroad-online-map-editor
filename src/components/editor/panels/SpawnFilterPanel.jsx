'use client';

// The spawn filter card.
//
// The 3D map is only useful if it shows the spawns you are working on, so this
// is the control that makes the spawn editor usable on a live world: kind, level
// band, aggression, hive/tactics isolation, and a searchable per-mob list with
// live counts. Every change goes through the store and asks the tool to redraw.
import { useMemo, useState } from 'react';
import { useSpawnStore } from '@/features/editor/map/state/spawn-store';
import { isSpawnFilterActive } from '@/features/editor/map/state/spawn-filters';

const TYPE_LABELS = { monster: 'Mobs', npc: 'NPCs', pet: 'Pets' };

const box = {
    background: 'rgba(0,0,0,0.25)',
    border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: 6,
    padding: 6,
    marginBottom: 6,
};

const inputStyle = {
    width: '100%',
    background: 'rgba(0,0,0,0.35)',
    border: '1px solid rgba(255,255,255,0.12)',
    borderRadius: 4,
    color: '#dfe8f6',
    fontSize: 11,
    padding: '4px 6px',
};

function numOrNull(value) {
    const trimmed = String(value).trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
}

export default function SpawnFilterPanel({ onRefresh }) {
    const filters = useSpawnStore((s) => s.filters);
    const spawnIndex = useSpawnStore((s) => s.spawnIndex);
    const counts = useSpawnStore((s) => s.spawnCounts);
    const [mobQuery, setMobQuery] = useState('');
    const [expanded, setExpanded] = useState(false);

    const apply = (fn) => {
        fn();
        onRefresh?.();
    };

    const allCodeNames = useMemo(() => spawnIndex.map((e) => e.codeName), [spawnIndex]);

    // The mob list follows the type switches, so unchecking "NPCs" also empties
    // the NPCs out of the list rather than offering rows that can never show.
    const listed = useMemo(() => {
        const q = mobQuery.trim().toLowerCase();
        return spawnIndex
            .filter((e) => filters.types[e.spawnType] !== false)
            .filter((e) => (q ? `${e.codeName} ${e.objName}`.toLowerCase().includes(q) : true))
            .slice(0, expanded ? 4000 : 60);
    }, [spawnIndex, filters.types, mobQuery, expanded]);

    const isolated = filters.codeNames;
    const checkedCount = isolated ? isolated.length : allCodeNames.length;
    const active = isSpawnFilterActive(filters);

    return (
        <div style={{ marginBottom: 6 }}>
            {/* Kinds */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                {Object.keys(TYPE_LABELS).map((type) => (
                    <label key={type} className="bsr-check">
                        <input
                            type="checkbox"
                            checked={filters.types[type] !== false}
                            onChange={(e) =>
                                apply(() => useSpawnStore.getState().toggleSpawnType(type, e.target.checked))
                            }
                        />{' '}
                        {TYPE_LABELS[type]}
                    </label>
                ))}
            </div>

            {/* Text search over everything on the map */}
            <input
                style={{ ...inputStyle, marginBottom: 6 }}
                placeholder="Search name / codename / nest id…"
                value={filters.query}
                onChange={(e) => apply(() => useSpawnStore.getState().setFilter('query', e.target.value))}
            />

            <div style={box}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 10, color: '#8fa9d6', minWidth: 34 }}>Level</span>
                    <input
                        style={inputStyle}
                        type="number"
                        placeholder="min"
                        value={filters.levelMin ?? ''}
                        onChange={(e) =>
                            apply(() => useSpawnStore.getState().setFilter('levelMin', numOrNull(e.target.value)))
                        }
                    />
                    <input
                        style={inputStyle}
                        type="number"
                        placeholder="max"
                        value={filters.levelMax ?? ''}
                        onChange={(e) =>
                            apply(() => useSpawnStore.getState().setFilter('levelMax', numOrNull(e.target.value)))
                        }
                    />
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 10, color: '#8fa9d6', minWidth: 34 }}>Hive</span>
                    <input
                        style={inputStyle}
                        type="number"
                        placeholder="any"
                        value={filters.hiveId ?? ''}
                        onChange={(e) =>
                            apply(() => useSpawnStore.getState().setFilter('hiveId', numOrNull(e.target.value)))
                        }
                    />
                    <span style={{ fontSize: 10, color: '#8fa9d6', minWidth: 44 }}>Tactics</span>
                    <input
                        style={inputStyle}
                        type="number"
                        placeholder="any"
                        value={filters.tacticsId ?? ''}
                        onChange={(e) =>
                            apply(() => useSpawnStore.getState().setFilter('tacticsId', numOrNull(e.target.value)))
                        }
                    />
                </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                <label className="bsr-check">
                    <input
                        type="checkbox"
                        checked={filters.aggressiveOnly}
                        onChange={(e) =>
                            apply(() => useSpawnStore.getState().setFilter('aggressiveOnly', e.target.checked))
                        }
                    />{' '}
                    Aggressive only
                </label>
                <label className="bsr-check">
                    <input
                        type="checkbox"
                        checked={filters.hideZones}
                        onChange={(e) => apply(() => useSpawnStore.getState().setFilter('hideZones', e.target.checked))}
                    />{' '}
                    Hide radius
                </label>
                <label className="bsr-check">
                    <input
                        type="checkbox"
                        checked={filters.hideModels}
                        onChange={(e) => apply(() => useSpawnStore.getState().setFilter('hideModels', e.target.checked))}
                    />{' '}
                    Hide 3D models
                </label>
            </div>

            {/* Per-mob isolation */}
            <div style={box}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
                    <span style={{ fontSize: 10, color: '#8fa9d6' }}>
                        Mobs {checkedCount}/{spawnIndex.length}
                    </span>
                    <button
                        className="btn-mini"
                        style={{ marginLeft: 'auto' }}
                        onClick={() => apply(() => useSpawnStore.getState().setCodeNames(null))}
                    >
                        All
                    </button>
                    <button
                        className="btn-mini"
                        onClick={() => apply(() => useSpawnStore.getState().setCodeNames([]))}
                    >
                        None
                    </button>
                </div>

                <input
                    style={{ ...inputStyle, marginBottom: 5 }}
                    placeholder="Filter this list…"
                    value={mobQuery}
                    onChange={(e) => setMobQuery(e.target.value)}
                />

                <div style={{ maxHeight: 190, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {spawnIndex.length === 0 && (
                        <div style={{ fontSize: 10, color: '#6f86b0' }}>Load spawns to list the mobs.</div>
                    )}
                    {listed.map((entry) => {
                        const checked = !isolated || isolated.includes(entry.codeName);
                        return (
                            <div key={entry.codeName} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                <label className="bsr-check" style={{ flex: 1, minWidth: 0 }}>
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) =>
                                            apply(() =>
                                                useSpawnStore
                                                    .getState()
                                                    .toggleCodeName(entry.codeName, e.target.checked, allCodeNames),
                                            )
                                        }
                                    />{' '}
                                    <span
                                        title={`${entry.codeName} · lvl ${entry.level}`}
                                        style={{
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                            display: 'inline-block',
                                            maxWidth: 138,
                                            verticalAlign: 'bottom',
                                        }}
                                    >
                                        {entry.objName || entry.codeName}
                                    </span>
                                </label>
                                {/* One click to work on a single mob — the common case. */}
                                <button
                                    className="btn-mini"
                                    title="Show only this one"
                                    onClick={() => apply(() => useSpawnStore.getState().setCodeNames([entry.codeName]))}
                                >
                                    only
                                </button>
                                <span style={{ fontSize: 10, color: '#6f86b0', minWidth: 26, textAlign: 'right' }}>
                                    {entry.count}
                                </span>
                            </div>
                        );
                    })}
                </div>

                {!expanded && spawnIndex.length > listed.length && (
                    <button className="btn-mini" style={{ marginTop: 5 }} onClick={() => setExpanded(true)}>
                        Show all {spawnIndex.length}
                    </button>
                )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, color: '#8fa9d6' }}>
                <span>
                    {counts.visible}/{counts.inRange} shown in loaded regions
                    {counts.total ? ` · ${counts.total} total` : ''}
                </span>
                {active && (
                    <button
                        className="btn-mini"
                        style={{ marginLeft: 'auto' }}
                        onClick={() => apply(() => useSpawnStore.getState().resetFilters())}
                    >
                        Reset
                    </button>
                )}
            </div>
        </div>
    );
}
