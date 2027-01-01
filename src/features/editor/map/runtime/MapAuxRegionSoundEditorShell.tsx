'use client';

import { useMemo, useState } from 'react';
import { useRegionSoundEditorStore } from '@/features/editor/map/state/region-sound-editor-store';
import { closeButtonStyle, type ShellProps } from '@/features/editor/map/runtime/map-aux-editor-shell-shared';
import { useT } from '@/shared/i18n/i18n';

export function RegionSoundEditorShell({ rootRef, canvasRef }: ShellProps) {
    const t = useT();
    const coordText = useRegionSoundEditorStore((s) => s.coordText);
    const zoomText = useRegionSoundEditorStore((s) => s.zoomText);
    const statusText = useRegionSoundEditorStore((s) => s.statusText);
    const actions = useRegionSoundEditorStore((s) => s.actions);

    return (
        <div ref={rootRef} id="regionsound-editor-modal">
            <div className="rse-layout">
                <div className="rse-main">
                    <div className="rse-header">
                        <span style={{ fontSize: 12, color: '#ccc', fontWeight: 600, marginRight: 8 }}>
                            {t('mapEditor.regionSoundEditor.title')}
                        </span>
                        <span style={{ fontSize: 11, color: '#888' }}>{t('mapEditor.regionSoundEditor.instructions')}</span>
                        <span style={{ flex: 1 }} />
                        <span id="rse-coord" style={{ color: '#888', fontSize: 11, minWidth: 70 }}>
                            {coordText}
                        </span>
                        <span id="rse-zoom" style={{ color: '#888', fontSize: 11, minWidth: 35 }}>
                            {zoomText}
                        </span>
                        <button
                            id="rse-save"
                            className="btn-save"
                            style={{ padding: '3px 12px', fontSize: 12 }}
                            onClick={() => actions.save?.()}
                            disabled={!actions.save}
                        >
                            {t('mapEditor.regionSoundEditor.saveToFile')}
                        </button>
                        <span
                            id="rse-status"
                            style={{
                                color: '#e8c547',
                                fontSize: 11,
                                maxWidth: 250,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {statusText}
                        </span>
                        <button
                            id="rse-close"
                            style={closeButtonStyle}
                            onClick={() => actions.close?.()}
                            disabled={!actions.close}
                        >
                            &times;
                        </button>
                    </div>
                    <div className="rse-canvas-wrap">
                        <canvas
                            ref={canvasRef}
                            id="rse-canvas"
                            style={{ display: 'block', width: '100%', height: '100%' }}
                        />
                    </div>
                </div>
                <div className="rse-sidebar">
                    <RegionSoundSidebar />
                </div>
            </div>
        </div>
    );
}

function RegionSoundSidebar() {
    const t = useT();
    const profiles = useRegionSoundEditorStore((s) => s.profiles);
    const selectedProfile = useRegionSoundEditorStore((s) => s.selectedProfile);
    const eraseMode = useRegionSoundEditorStore((s) => s.eraseMode);
    const actions = useRegionSoundEditorStore((s) => s.actions);
    const [search, setSearch] = useState('');

    const filteredProfiles = useMemo(() => {
        const filter = search.trim().toLowerCase();
        if (!filter) return profiles;
        return profiles.filter(
            (profile) => profile.name.toLowerCase().includes(filter) || profile.music.toLowerCase().includes(filter),
        );
    }, [profiles, search]);

    const selectedDetails = useMemo(() => {
        if (!selectedProfile) return null;
        return profiles.find((profile) => profile.name === selectedProfile) || null;
    }, [profiles, selectedProfile]);

    return (
        <>
            <div className="rse-sidebar-title">{t('mapEditor.regionSoundEditor.soundProfiles')}</div>
            <div className="rse-sidebar-search">
                <input
                    id="rse-search"
                    type="text"
                    placeholder={t('mapEditor.regionSoundEditor.searchProfiles')}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{
                        width: '100%',
                        padding: '4px 8px',
                        background: 'rgba(255,255,255,0.05)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 4,
                        color: '#e2e8f0',
                        fontSize: 11,
                        outline: 'none',
                    }}
                />
            </div>
            <div id="rse-profile-list" className="rse-profile-list">
                {filteredProfiles.map((profile) => (
                    <div
                        key={profile.name}
                        className={`rse-profile-item${selectedProfile === profile.name ? ' active' : ''}`}
                        onClick={() => actions.selectProfile?.(profile.name)}
                    >
                        <span
                            className="rse-color-swatch"
                            style={{ background: profile.color }}
                            onClick={(e) => {
                                e.stopPropagation();
                                actions.cycleProfileColor?.(profile.name);
                            }}
                        />
                        <div className="rse-profile-info">
                            <span className="rse-profile-name">{profile.name}</span>
                            <span className="rse-profile-music">{profile.music || '—'}</span>
                        </div>
                        <span className="rse-profile-count">{profile.count}</span>
                    </div>
                ))}
            </div>
            <div className="rse-sidebar-actions">
                <button
                    id="rse-eraser"
                    className={`btn-toggle${eraseMode ? ' active' : ''}`}
                    style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                    onClick={() => actions.toggleEraser?.()}
                    disabled={!actions.toggleEraser}
                >
                    {t('mapEditor.regionSoundEditor.eraser')}
                </button>
            </div>
            <div
                id="rse-profile-details"
                className="rse-profile-details"
                style={{ display: selectedDetails ? '' : 'none' }}
            >
                {selectedDetails ? (
                    <>
                        <div className="rse-details-title">
                            {t('mapEditor.regionSoundEditor.profileLabel', { name: selectedDetails.name })}
                        </div>
                        <div className="rse-details-row">
                            <span>{t('mapEditor.regionSoundEditor.music')}</span>
                            <span className="rse-details-value">{selectedDetails.music || '—'}</span>
                        </div>
                        {selectedDetails.periods.map((period) => (
                            <div className="rse-period-section" key={period.name}>
                                <div className="rse-period-name">{period.name}</div>
                                {period.ambients.length > 0 ? (
                                    period.ambients.map((ambient, index) => (
                                        <div
                                            className="rse-ambient-item"
                                            key={`${period.name}-${ambient.wav}-${index}`}
                                        >
                                            {ambient.wav} <span style={{ color: '#64748b' }}>{ambient.range}</span>
                                        </div>
                                    ))
                                ) : (
                                    <div className="rse-ambient-item" style={{ color: '#64748b' }}>
                                        {t('mapEditor.regionSoundEditor.noAmbients')}
                                    </div>
                                )}
                            </div>
                        ))}
                    </>
                ) : null}
            </div>
        </>
    );
}
