'use client';

import { useEffect, useState } from 'react';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useSpawnStore } from '@/features/editor/map/state/spawn-store';
import { useTacticsStore } from '@/features/editor/map/state/tactics-store';
import {
    decodeAdditionOptionFlag,
    decodeAggressType,
    decodeBattleStyle,
    decodeChangeTarget,
    decodeDiversionBasis,
    decodeExecuteCondition,
    decodeFleeType,
    decodeHelp,
    decodeHomingType,
    decodeKeepDistance,
    decodeTraceBoundary,
    decodeTraceType,
    summarizeTactics,
} from '@/shared/game/engine/tactics-decode';
import { useT } from '@/shared/i18n/i18n';

function SliderPair({ label, field, min, max, step = 1, className }) {
    const value = useSpawnStore((s) => s.editFields?.[field] ?? 0);
    const setEditField = useSpawnStore((s) => s.setEditField);
    const spawnAPI = useEditorStore((s) => s.toolAPIs).spawn;

    const onChange = (rawValue) => {
        const nextValue = parseInt(rawValue, 10) || 0;
        setEditField(field, nextValue);
        if (field === 'radius') spawnAPI?.previewRadius(nextValue);
        if (field === 'dir') spawnAPI?.previewDirection(nextValue);
    };

    return (
        <div className="spawn-slider-field">
            <span>{label}</span>
            <div className="spawn-slider-wrap">
                <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.target.value)} />
                <input
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    className={`spawn-input${className ? ` ${className}` : ''}`}
                    onChange={(e) => onChange(e.target.value)}
                />
            </div>
        </div>
    );
}

export default function SpawnInfoPanel() {
    const t = useT();
    const toolAPIs = useEditorStore((s) => s.toolAPIs);
    const nest = useSpawnStore((s) => s.selectedNest);
    const editFields = useSpawnStore((s) => s.editFields);
    const dragPos = useSpawnStore((s) => s.dragPos);
    const dragRegion = useSpawnStore((s) => s.dragRegion);
    const setEditField = useSpawnStore((s) => s.setEditField);
    const spawnAPI = toolAPIs.spawn;

    if (!nest) return null;

    const isNPC = nest.spawnType === 'npc';
    const positionDisplay = dragPos
        ? `${dragPos.x.toFixed(1)}, ${dragPos.y.toFixed(1)}, ${dragPos.z.toFixed(1)}`
        : `${nest.fLocalPosX.toFixed(1)}, ${nest.fLocalPosY.toFixed(1)}, ${nest.fLocalPosZ.toFixed(1)}`;
    const regionDisplay = dragRegion ? `${dragRegion.x}, ${dragRegion.y}` : `${nest.regionX}, ${nest.regionY}`;

    return (
        <div className="spawn-panel">
            <h4 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className={`spawn-type-badge ${isNPC ? 'npc' : 'mob'}`}>
                    {isNPC ? t('mapEditor.spawn.npc') : t('mapEditor.spawn.mob')}
                </span>
                {nest.codeName}
            </h4>

            <div className="spawn-field">
                <span>{t('mapEditor.spawn.object')}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <b style={{ fontSize: 10 }}>{nest.objName || nest.codeName}</b>
                    <button className="btn-sm" title={t('mapEditor.spawn.changeObject')} onClick={() => spawnAPI?.openObjectPicker()}>
                        &hellip;
                    </button>
                </div>
            </div>
            <div className="spawn-field">
                <span>{t('mapEditor.spawn.level')}</span>
                <b>{nest.level}</b>
            </div>
            {nest.maxHP > 0 && (
                <div className="spawn-field">
                    <span>{t('mapEditor.spawn.hp')}</span>
                    <b>{nest.maxHP.toLocaleString()}</b>
                </div>
            )}
            {nest.expToGive > 0 && (
                <div className="spawn-field">
                    <span>{t('mapEditor.spawn.exp')}</span>
                    <b>{nest.expToGive.toLocaleString()}</b>
                </div>
            )}
            <div className="spawn-field">
                <span>{t('mapEditor.spawn.aggro')}</span>
                <select
                    className="spawn-input"
                    style={{ width: 'auto', textAlign: 'left' }}
                    value={editFields?.aggro ?? 0}
                    onChange={(e) => setEditField('aggro', parseInt(e.target.value, 10))}
                >
                    <option value={0}>{t('mapEditor.spawn.passive')}</option>
                    <option value={1}>{t('mapEditor.spawn.aggressive')}</option>
                </select>
            </div>

            <div className="spawn-sep" />

            <div className="spawn-field">
                <span>{t('mapEditor.spawn.region')}</span>
                <b>{regionDisplay}</b>
            </div>
            <div className="spawn-field">
                <span>{t('mapEditor.spawn.position')}</span>
                <b>{positionDisplay}</b>
            </div>
            <SliderPair label={t('mapEditor.spawn.direction')} field="dir" min={-32768} max={32767} />

            <div className="spawn-sep" />

            <SliderPair label={t('mapEditor.spawn.radius')} field="radius" min={0} max={500} />
            <SliderPair label={t('mapEditor.spawn.genRadius')} field="genRadius" min={0} max={500} />
            <SliderPair label={t('mapEditor.spawn.maxCount')} field="maxCount" min={0} max={100} />
            <SliderPair label={t('mapEditor.spawn.delayMin')} field="delayMin" min={0} max={300000} step={1000} />
            <SliderPair label={t('mapEditor.spawn.delayMax')} field="delayMax" min={0} max={300000} step={1000} />
            <SliderPair label={t('mapEditor.spawn.respawn')} field="respawn" min={0} max={10} className="w40" />

            <div className="spawn-sep" />

            <div className="spawn-field">
                <span>{t('mapEditor.spawn.hive')}</span>
                <span style={{ color: '#888', fontSize: 10 }} title={nest.hiveDesc}>
                    {nest.hiveDesc || nest.dwHiveID}
                </span>
            </div>
            <TacticsSection nest={nest} t={t} />

            <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <button
                    className="btn-primary"
                    style={{ flex: 1, fontSize: 11, padding: '5px 8px' }}
                    onClick={() => spawnAPI?.saveNest()}
                >
                    {t('common.save')}
                </button>
                <button
                    className="btn-secondary"
                    style={{ fontSize: 11, padding: '5px 8px', color: '#f66', borderColor: '#733' }}
                    onClick={() => spawnAPI?.deleteNest()}
                >
                    {t('mapEditor.spawn.delete')}
                </button>
            </div>
        </div>
    );
}

function DiversionList({ basis, data1to8 }) {
    const items = data1to8.filter((d) => d != null && d !== 0);
    if (!items.length) return null;
    return (
        <div className="spawn-tactics-divrow">
            <span style={{ color: '#888', fontSize: 10 }}>{decodeDiversionBasis(basis).label}:</span>
            <span style={{ color: '#bbb', fontSize: 10 }}>{items.join(' › ')}</span>
        </div>
    );
}

function TacticsSection({ nest, t }) {
    const tacticsId = nest?.dwTacticsID;
    const detail = useTacticsStore((s) => (tacticsId ? s.cache.get(tacticsId) : null));
    const isLoading = useTacticsStore((s) => (tacticsId ? s.loading.has(tacticsId) : false));
    const error = useTacticsStore((s) => (tacticsId ? s.errorByTactic.get(tacticsId) : null));
    const fetchTactics = useTacticsStore((s) => s.fetchTactics);
    const setCurrent = useTacticsStore((s) => s.setCurrent);
    const [expanded, setExpanded] = useState(false);

    useEffect(() => {
        if (!tacticsId) return;
        setCurrent(tacticsId);
        fetchTactics(tacticsId);
    }, [tacticsId, fetchTactics, setCurrent]);

    if (!tacticsId) return null;

    const tactic = detail?.tactic;
    const headline = tactic ? summarizeTactics(tactic) : nest.tacticsDesc;
    const flags = tactic ? decodeAdditionOptionFlag(tactic.AdditionOptionFlag || 0) : [];

    return (
        <div className="spawn-tactics">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                <button
                    type="button"
                    className="spawn-tactics-toggle"
                    onClick={() => setExpanded((v) => !v)}
                    style={{
                        background: 'transparent',
                        border: 0,
                        color: '#bbb',
                        padding: 0,
                        flex: 1,
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontSize: 10,
                    }}
                >
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <span>{t('mapEditor.spawn.tactics')} #{tacticsId}</span>
                        <span style={{ color: '#666' }}>{expanded ? '▾' : '▸'}</span>
                    </span>
                    <div style={{ color: '#888', fontSize: 10, lineHeight: 1.3, marginTop: 2 }} title={nest.tacticsDesc}>
                        {isLoading && !tactic ? 'Loading…' : error ? `⚠ ${error}` : headline || nest.dwTacticsID}
                    </div>
                </button>
            </div>

            {expanded && tactic && (
                <div className="spawn-tactics-body" style={{ marginTop: 6, fontSize: 10, color: '#bbb' }}>
                    <div className="spawn-tactics-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 6px' }}>
                        <span style={{ color: '#888' }}>Aggro</span>
                        <span>{decodeAggressType(tactic.btAggressType).label}{tactic.btAggressType ? ` (${tactic.AggressData})` : ''}</span>
                        <span style={{ color: '#888' }}>Sight</span>
                        <span>{tactic.nSightRange || '–'}</span>
                        <span style={{ color: '#888' }}>Stamina</span>
                        <span>{tactic.nMaxStamina || '–'}</span>
                        <span style={{ color: '#888' }}>Battle style</span>
                        <span>{decodeBattleStyle(tactic.btBattleStyle).label}</span>
                        <span style={{ color: '#888' }}>Change target</span>
                        <span>{decodeChangeTarget(tactic.btChangeTarget).label}</span>
                        <span style={{ color: '#888' }}>Keep dist.</span>
                        <span>{decodeKeepDistance(tactic.btKeepDistance).label}{tactic.KeepDistanceData ? ` (${tactic.KeepDistanceData})` : ''}</span>
                        <span style={{ color: '#888' }}>Trace</span>
                        <span>{decodeTraceType(tactic.btTraceType).label} / {decodeTraceBoundary(tactic.btTraceBoundary).label}{tactic.TraceData ? ` (${tactic.TraceData})` : ''}</span>
                        <span style={{ color: '#888' }}>Homing</span>
                        <span>{decodeHomingType(tactic.btHomingType).label}{tactic.HomingData ? ` (${tactic.HomingData})` : ''}</span>
                        <span style={{ color: '#888' }}>Flee</span>
                        <span>{decodeFleeType(tactic.btFleeType).label}</span>
                        <span style={{ color: '#888' }}>Help req</span>
                        <span>{decodeHelp(tactic.btHelpRequestTo).label}</span>
                        <span style={{ color: '#888' }}>Help resp</span>
                        <span>{decodeHelp(tactic.btHelpResponseTo).label}</span>
                    </div>

                    <DiversionList
                        basis={tactic.btDiversionBasis}
                        data1to8={[
                            tactic.DiversionBasisData1, tactic.DiversionBasisData2, tactic.DiversionBasisData3, tactic.DiversionBasisData4,
                            tactic.DiversionBasisData5, tactic.DiversionBasisData6, tactic.DiversionBasisData7, tactic.DiversionBasisData8,
                        ]}
                    />
                    <DiversionList
                        basis={tactic.btDiversionKeepBasis}
                        data1to8={[
                            tactic.DiversionKeepBasisData1, tactic.DiversionKeepBasisData2, tactic.DiversionKeepBasisData3, tactic.DiversionKeepBasisData4,
                            tactic.DiversionKeepBasisData5, tactic.DiversionKeepBasisData6, tactic.DiversionKeepBasisData7, tactic.DiversionKeepBasisData8,
                        ]}
                    />

                    {flags.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 4 }}>
                            {flags.map((f) => (
                                <span
                                    key={f}
                                    style={{
                                        background: '#1d2a3a',
                                        border: '1px solid #2a3f5a',
                                        color: '#9bb',
                                        padding: '1px 5px',
                                        borderRadius: 3,
                                        fontSize: 9,
                                    }}
                                >
                                    {f}
                                </span>
                            ))}
                        </div>
                    )}

                    {detail?.aiSkills?.length > 0 && (
                        <div style={{ marginTop: 6 }}>
                            <div style={{ color: '#888', marginBottom: 2 }}>AI skills ({detail.aiSkills.length})</div>
                            <ul style={{ margin: 0, paddingLeft: 12 }}>
                                {detail.aiSkills.map((skill, i) => (
                                    <li key={`${skill.SkillCodeName}:${i}`} style={{ fontSize: 9, color: '#aab' }}>
                                        <code style={{ color: '#cce' }}>{skill.SkillCodeName || '(none)'}</code>
                                        {' · '}
                                        {decodeExecuteCondition(skill.ExcuteConditionType).label}
                                        {skill.ExcuteConditionData ? ` ${skill.ExcuteConditionData}` : ''}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {detail?.usage && (
                        <div style={{ marginTop: 6, color: '#888', fontSize: 9 }}>
                            Used by {detail.usage.nestCount} nest{detail.usage.nestCount === 1 ? '' : 's'} across {detail.usage.hiveCount} hive{detail.usage.hiveCount === 1 ? '' : 's'}
                        </div>
                    )}

                    {detail?.champion && (
                        <div style={{ marginTop: 4, color: '#caa', fontSize: 9 }}>
                            Champion variant #{detail.champion.dwTacticsID}: aggro {decodeAggressType(detail.champion.btAggressType).label.toLowerCase()}, sight {detail.champion.nSightRange || '–'}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
