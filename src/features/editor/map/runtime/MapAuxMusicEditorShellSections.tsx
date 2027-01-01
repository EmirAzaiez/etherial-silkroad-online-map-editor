'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import ModalOverlay from '@/components/editor/shared/ModalOverlay';
import { useMusicEditorStore } from '@/features/editor/map/state/music-editor-store';
import { useT } from '@/shared/i18n/i18n';

export function MusicEditorSidebar() {
    const t = useT();
    const zones = useMusicEditorStore((s) => s.zones);
    const selectedZoneIndex = useMusicEditorStore((s) => s.selectedZoneIndex);
    const eraseMode = useMusicEditorStore((s) => s.eraseMode);
    const actions = useMusicEditorStore((s) => s.actions);
    const [search, setSearch] = useState('');

    const filteredZones = useMemo(() => {
        const filter = search.trim().toLowerCase();
        if (!filter) return zones;
        return zones.filter((zone) => {
            const haystack = `${zone.music} ${zone.name} ${zone.folder} ${zone.type}`.toLowerCase();
            return haystack.includes(filter);
        });
    }, [zones, search]);

    const selectedZone = useMemo(() => {
        if (selectedZoneIndex === null) return null;
        return zones.find((zone) => zone.index === selectedZoneIndex) || null;
    }, [zones, selectedZoneIndex]);

    return (
        <>
            <div className="rse-sidebar-title">{t('mapEditor.musicEditor.title')}</div>
            <div className="rse-sidebar-search">
                <input
                    id="me-search"
                    type="text"
                    placeholder={t('mapEditor.musicEditor.searchPlaceholder')}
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
            <div id="me-zone-list" className="rse-profile-list">
                {filteredZones.map((zone) => (
                    <div
                        key={zone.index}
                        className={`rse-profile-item${selectedZoneIndex === zone.index ? ' active' : ''}`}
                        onClick={() => actions.selectZone?.(zone.index)}
                    >
                        <span
                            className="rse-color-swatch"
                            style={{ background: zone.color }}
                            onClick={(e) => {
                                e.stopPropagation();
                                actions.cycleZoneColor?.(zone.index);
                            }}
                        />
                        <div className="rse-profile-info">
                            <span className="rse-profile-name">{zone.music || t('mapEditor.musicEditor.noMusic')}</span>
                            <span className="rse-profile-music">
                                {zone.type} — {zone.folder || zone.name}
                            </span>
                        </div>
                        <span className="rse-profile-count">{zone.count}</span>
                    </div>
                ))}
            </div>
            <div className="rse-sidebar-actions">
                <button
                    id="me-eraser"
                    className={`btn-toggle${eraseMode ? ' active' : ''}`}
                    style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                    onClick={() => actions.toggleEraser?.()}
                    disabled={!actions.toggleEraser}
                >
                    {t('mapEditor.musicEditor.eraser')}
                </button>
                <button
                    id="me-add-zone"
                    className="btn-toggle"
                    style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                    onClick={() => actions.openNewZoneModal?.()}
                    disabled={!actions.openNewZoneModal}
                >
                    {t('mapEditor.musicEditor.newZone')}
                </button>
                <button
                    id="me-upload-music"
                    className="btn-toggle"
                    style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                    onClick={() => actions.openUploadMusicModal?.()}
                    disabled={!actions.openUploadMusicModal}
                >
                    {t('mapEditor.musicEditor.uploadMusic')}
                </button>
            </div>
            <div id="me-zone-details" className="rse-profile-details" style={{ display: selectedZone ? '' : 'none' }}>
                {selectedZone ? (
                    <>
                        <div className="rse-details-title">
                            {selectedZone.type}: {selectedZone.name}
                        </div>
                        <div className="rse-details-row">
                            <span>{t('mapEditor.musicEditor.music')}</span>
                            <span className="rse-details-value">{selectedZone.music || '—'}</span>
                        </div>
                        <div className="rse-details-row">
                            <span>{t('mapEditor.musicEditor.folder')}</span>
                            <span className="rse-details-value">{selectedZone.folder || '—'}</span>
                        </div>
                        <div className="rse-details-row">
                            <span>{t('mapEditor.musicEditor.regions')}</span>
                            <span className="rse-details-value">{selectedZone.count}</span>
                        </div>
                        <div style={{ marginTop: 8 }}>
                            <button
                                id="me-change-music"
                                className="btn-toggle"
                                style={{ width: '100%', padding: '4px 8px', fontSize: 11 }}
                                onClick={() => actions.openChangeMusicModal?.(selectedZone.index)}
                                disabled={!actions.openChangeMusicModal}
                            >
                                {t('mapEditor.musicEditor.changeMusic')}
                            </button>
                        </div>
                        <div style={{ marginTop: 4 }}>
                            <button
                                id="me-delete-zone"
                                className="btn-toggle"
                                style={{ width: '100%', padding: '4px 8px', fontSize: 11, color: '#ff6b6b' }}
                                onClick={() => actions.deleteZone?.(selectedZone.index)}
                                disabled={!actions.deleteZone}
                            >
                                {t('mapEditor.musicEditor.deleteZone')}
                            </button>
                        </div>
                        {selectedZone.periods.map((period) => (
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
                                        {t('mapEditor.musicEditor.noAmbients')}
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

function modalCardStyle(): CSSProperties {
    return {
        background: '#1e1e2e',
        border: '1px solid #3a3a4a',
        borderRadius: 8,
        padding: 20,
        minWidth: 360,
        color: '#e2e8f0',
    };
}

function fieldStyle(): CSSProperties {
    return {
        width: '100%',
        padding: 6,
        background: '#141420',
        border: '1px solid #3a3a4a',
        borderRadius: 4,
        color: '#e2e8f0',
        fontSize: 12,
        boxSizing: 'border-box',
    };
}

function labelStyle(): CSSProperties {
    return {
        fontSize: 11,
        color: '#64748b',
        display: 'block',
        marginBottom: 3,
    };
}

export function MusicEditorModalHost() {
    const t = useT();
    const modal = useMusicEditorStore((s) => s.modal);
    const zones = useMusicEditorStore((s) => s.zones);
    const musicFiles = useMusicEditorStore((s) => s.musicFiles);
    const actions = useMusicEditorStore((s) => s.actions);
    const changeMusicZoneIndex = 'zoneIndex' in modal ? modal.zoneIndex : null;

    const selectedZone = useMemo(() => {
        if (changeMusicZoneIndex === null) return null;
        return zones.find((zone) => zone.index === changeMusicZoneIndex) || null;
    }, [changeMusicZoneIndex, zones]);

    const [newZoneType, setNewZoneType] = useState('#FIELD');
    const [newZoneName, setNewZoneName] = useState('');
    const [newZoneFolder, setNewZoneFolder] = useState('');
    const [newZoneMusic, setNewZoneMusic] = useState('');

    useEffect(() => {
        if (modal.kind === 'new-zone') {
            setNewZoneType('#FIELD');
            setNewZoneName('');
            setNewZoneFolder('');
            setNewZoneMusic('');
        }
    }, [modal.kind]);

    const [changeMusic, setChangeMusic] = useState('');

    useEffect(() => {
        if (modal.kind === 'change-music') {
            setChangeMusic(selectedZone?.music || '');
        }
    }, [modal.kind, selectedZone?.music]);

    const [uploadFile, setUploadFile] = useState<File | null>(null);

    useEffect(() => {
        if (modal.kind === 'upload-music') {
            setUploadFile(null);
        }
    }, [modal.kind]);

    if (modal.kind === null) return null;

    if (modal.kind === 'new-zone') {
        return (
            <ModalOverlay onClose={() => actions.closeModal?.()}>
                <div style={modalCardStyle()}>
                    <h3 style={{ margin: '0 0 12px', fontSize: 14, color: '#94a3b8' }}>
                        {t('mapEditor.musicEditor.createNewZone')}
                    </h3>
                    <div style={{ marginBottom: 10 }}>
                        <label style={labelStyle()}>{t('mapEditor.musicEditor.zoneType')}</label>
                        <select
                            value={newZoneType}
                            onChange={(e) => setNewZoneType(e.target.value)}
                            style={fieldStyle()}
                        >
                            <option value="#FIELD">#FIELD</option>
                            <option value="#TOWN">#TOWN</option>
                        </select>
                    </div>
                    <div style={{ marginBottom: 10 }}>
                        <label style={labelStyle()}>{t('mapEditor.musicEditor.zoneName')}</label>
                        <input
                            value={newZoneName}
                            onChange={(e) => setNewZoneName(e.target.value)}
                            placeholder={t('mapEditor.musicEditor.zoneNamePlaceholder')}
                            style={fieldStyle()}
                        />
                    </div>
                    <div style={{ marginBottom: 10 }}>
                        <label style={labelStyle()}>{t('mapEditor.musicEditor.folderOptional')}</label>
                        <input
                            value={newZoneFolder}
                            onChange={(e) => setNewZoneFolder(e.target.value)}
                            placeholder={t('mapEditor.musicEditor.folderPlaceholder')}
                            style={fieldStyle()}
                        />
                    </div>
                    <div style={{ marginBottom: 14 }}>
                        <label style={labelStyle()}>{t('mapEditor.musicEditor.musicFile')}</label>
                        <select
                            value={newZoneMusic}
                            onChange={(e) => setNewZoneMusic(e.target.value)}
                            style={fieldStyle()}
                        >
                            <option value="">{t('mapEditor.musicEditor.none')}</option>
                            {musicFiles.map((file) => (
                                <option key={file} value={file}>
                                    {file}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button
                            className="btn-secondary"
                            style={{ padding: '5px 16px', fontSize: 12 }}
                            onClick={() => actions.closeModal?.()}
                        >
                            {t('common.cancel')}
                        </button>
                        <button
                            className="btn-save"
                            style={{ padding: '5px 16px', fontSize: 12 }}
                            onClick={() =>
                                actions.createZone?.({
                                    type: newZoneType,
                                    name: newZoneName,
                                    folder: newZoneFolder,
                                    music: newZoneMusic,
                                })
                            }
                        >
                            {t('mapEditor.musicEditor.create')}
                        </button>
                    </div>
                </div>
            </ModalOverlay>
        );
    }

    if (modal.kind === 'change-music' && selectedZone) {
        return (
            <ModalOverlay onClose={() => actions.closeModal?.()}>
                <div style={modalCardStyle()}>
                    <h3 style={{ margin: '0 0 12px', fontSize: 14, color: '#94a3b8' }}>
                        {t('mapEditor.musicEditor.changeMusicFor', { name: selectedZone.name })}
                    </h3>
                    <div style={{ marginBottom: 6, fontSize: 11, color: '#64748b' }}>
                        {t('mapEditor.musicEditor.currentMusic', {
                            music: selectedZone.music || t('mapEditor.musicEditor.none'),
                        })}
                    </div>
                    <div style={{ marginBottom: 14 }}>
                        <select
                            value={changeMusic}
                            onChange={(e) => setChangeMusic(e.target.value)}
                            style={fieldStyle()}
                        >
                            <option value="">{t('mapEditor.musicEditor.none')}</option>
                            {musicFiles.map((file) => (
                                <option key={file} value={file}>
                                    {file}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button
                            className="btn-secondary"
                            style={{ padding: '5px 16px', fontSize: 12 }}
                            onClick={() => actions.closeModal?.()}
                        >
                            {t('common.cancel')}
                        </button>
                        <button
                            className="btn-save"
                            style={{ padding: '5px 16px', fontSize: 12 }}
                            onClick={() => actions.changeZoneMusic?.(selectedZone.index, changeMusic)}
                        >
                            {t('mapEditor.musicEditor.apply')}
                        </button>
                    </div>
                </div>
            </ModalOverlay>
        );
    }

    if (modal.kind === 'upload-music') {
        return (
            <ModalOverlay onClose={() => actions.closeModal?.()}>
                <div style={modalCardStyle()}>
                    <h3 style={{ margin: '0 0 12px', fontSize: 14, color: '#94a3b8' }}>
                        {t('mapEditor.musicEditor.uploadMusicTitle')}
                    </h3>
                    <div style={{ marginBottom: 14 }}>
                        <label style={labelStyle()}>{t('mapEditor.musicEditor.selectOggFile')}</label>
                        <input
                            type="file"
                            accept=".ogg"
                            style={{ color: '#e2e8f0', fontSize: 12 }}
                            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                        />
                    </div>
                    {uploadFile ? (
                        <div style={{ marginBottom: 14 }}>
                            <span style={{ fontSize: 11, color: '#81c784' }}>{uploadFile.name}</span>
                        </div>
                    ) : null}
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button
                            className="btn-secondary"
                            style={{ padding: '5px 16px', fontSize: 12 }}
                            onClick={() => actions.closeModal?.()}
                        >
                            {t('common.cancel')}
                        </button>
                        <button
                            className="btn-save"
                            style={{ padding: '5px 16px', fontSize: 12 }}
                            disabled={!uploadFile}
                            onClick={async () => {
                                if (!uploadFile) return;
                                const data = await uploadFile.arrayBuffer();
                                await actions.uploadMusicFile?.(uploadFile.name, data);
                            }}
                        >
                            {t('mapEditor.musicEditor.upload')}
                        </button>
                    </div>
                </div>
            </ModalOverlay>
        );
    }

    return null;
}
