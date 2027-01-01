'use client';

import { useEffect, useRef, useState } from 'react';
import ModalOverlay from '@/components/editor/shared/ModalOverlay';
import TextureThumbCanvas from '@/components/editor/shared/TextureThumbCanvas';
import { ObjectPreview } from '@/features/editor/shared/runtime/object-preview';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useTerrainModalStore } from '@/features/editor/map/state/terrain-modal-store';
import { useT } from '@/shared/i18n/i18n';
import { TILE_TYPES } from '@/shared/game/parsers/tile2d';

function getObjectShortName(path) {
    if (!path) return '';
    return path.split('/').pop() || path;
}

function TerrainObjectPickerDialog({ context }) {
    const t = useT();
    const loader = useEditorStore((s) => s.loader);
    const terrainAPI = useEditorStore((s) => s.toolAPIs.terrain);
    const pickerOpen = useTerrainModalStore((s) => s.objectPickerOpen);
    const pickerContext = useTerrainModalStore((s) => s.objectPickerContext);
    const search = useTerrainModalStore((s) => s.objectPickerSearch);
    const setSearch = useTerrainModalStore((s) => s.setObjectPickerSearch);
    const closePicker = useTerrainModalStore((s) => s.closeObjectPicker);

    const searchRef = useRef(null);
    const previewMountRef = useRef(null);
    const previewRef = useRef(null);

    const [selectedObjID, setSelectedObjID] = useState(null);
    const [previewReady, setPreviewReady] = useState(false);
    const [previewMessage, setPreviewMessage] = useState(t('mapEditor.terrainModals.clickPreview'));
    const [previewTone, setPreviewTone] = useState('#888');

    const visible = pickerOpen && pickerContext === context;
    const objectInfoMap = loader?.objectLoader?.objectInfoMap;

    useEffect(() => {
        if (!visible) return undefined;
        setSelectedObjID(null);
        setPreviewReady(false);
        setPreviewMessage(t('mapEditor.terrainModals.clickPreview'));
        setPreviewTone('#888');
        if (searchRef.current) searchRef.current.focus();
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') closePicker();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [closePicker, visible]);

    useEffect(() => {
        if (!visible || !previewMountRef.current) return undefined;
        const preview = new ObjectPreview(previewMountRef.current);
        previewRef.current = preview;
        return () => {
            preview.dispose();
            previewRef.current = null;
        };
    }, [visible]);

    if (!visible) return null;

    const loweredSearch = search.trim().toLowerCase();
    const entries = [];
    if (objectInfoMap) {
        for (const [objID, info] of objectInfoMap) {
            const path = info.path || '';
            if (
                loweredSearch &&
                !String(objID).includes(loweredSearch) &&
                !path.toLowerCase().includes(loweredSearch)
            ) {
                continue;
            }
            entries.push({ objID, path });
        }
        entries.sort((a, b) => a.objID - b.objID);
    }

    const displayed = entries.slice(0, 200);
    const countText =
        entries.length > 200
            ? t('mapEditor.terrainModals.objectCountLimited', {
                  displayed: displayed.length,
                  total: entries.length,
              })
            : t('mapEditor.terrainModals.objectCount', { count: displayed.length });

    const handleSelectRow = async (entry) => {
        setSelectedObjID(entry.objID);
        setPreviewReady(false);
        setPreviewMessage(t('mapEditor.terrainModals.objectPreview', { id: entry.objID, path: entry.path }));
        setPreviewTone('#ccc');

        const preview = previewRef.current;
        const ok = preview ? await preview.showObject(entry.objID, loader.objectLoader) : false;
        setPreviewReady(Boolean(ok));
        if (!ok) {
            setPreviewMessage(t('mapEditor.terrainModals.objectPreviewMissing', { id: entry.objID }));
            setPreviewTone('#cc4444');
        }
    };

    return (
        <div
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 1000,
                background: 'rgba(4, 6, 12, 0.88)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20,
            }}
            onClick={(event) => {
                if (event.target === event.currentTarget) closePicker();
            }}
        >
            <div
                style={{
                    width: 820,
                    maxWidth: 'calc(100% - 40px)',
                    height: 600,
                    maxHeight: 'calc(100% - 40px)',
                    display: 'flex',
                    gap: 12,
                    padding: 16,
                    borderRadius: 12,
                    background: 'rgba(24, 26, 38, 0.95)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    boxShadow: '0 16px 48px rgba(0,0,0,0.45)',
                }}
            >
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: 10,
                        }}
                    >
                        <h3 style={{ margin: 0, fontSize: 14, color: '#eef2ff' }}>
                            {t('mapEditor.terrainModals.selectObject')}
                        </h3>
                        <button
                            type="button"
                            onClick={closePicker}
                            style={{
                                background: 'none',
                                border: 'none',
                                color: '#888',
                                fontSize: 18,
                                cursor: 'pointer',
                            }}
                        >
                            &times;
                        </button>
                    </div>
                    <input
                        ref={searchRef}
                        type="text"
                        placeholder={t('mapEditor.terrainModals.searchByIdOrPath')}
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        style={{
                            width: '100%',
                            padding: '6px 10px',
                            marginBottom: 8,
                            background: 'rgba(0,0,0,0.24)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: 6,
                            color: '#e0e0e8',
                            fontSize: 12,
                            fontFamily: 'monospace',
                            boxSizing: 'border-box',
                        }}
                    />
                    <div style={{ fontSize: 10, color: '#666', marginBottom: 6 }}>{countText}</div>
                    <div style={{ flex: 1, overflowY: 'auto', border: '1px solid #333', borderRadius: 6 }}>
                        {displayed.map((entry) => {
                            const selected = entry.objID === selectedObjID;
                            return (
                                <button
                                    key={entry.objID}
                                    type="button"
                                    onClick={() => handleSelectRow(entry)}
                                    style={{
                                        width: '100%',
                                        textAlign: 'left',
                                        padding: '6px 8px',
                                        background: selected ? '#2a2a3a' : 'transparent',
                                        border: 'none',
                                        borderBottom: '1px solid #222',
                                        color: '#fff',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <div style={{ fontSize: 12 }}>
                                        <b>{entry.objID}</b>{' '}
                                        <span style={{ color: '#ccc' }}>
                                            {getObjectShortName(entry.path).replace(/\.[^.]+$/, '')}
                                        </span>
                                    </div>
                                    <div style={{ fontSize: 10, color: '#666', wordBreak: 'break-all' }}>
                                        {entry.path}
                                    </div>
                                </button>
                            );
                        })}
                        {displayed.length === 0 ? (
                            <div style={{ padding: 12, fontSize: 11, color: '#666', textAlign: 'center' }}>
                                {t('mapEditor.terrainModals.noObjectsFound')}
                            </div>
                        ) : null}
                    </div>
                </div>

                <div style={{ width: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div
                        ref={previewMountRef}
                        style={{
                            width: 260,
                            height: 260,
                            background: '#12121a',
                            border: '1px solid #333',
                            borderRadius: 6,
                            overflow: 'hidden',
                        }}
                    />
                    <div style={{ fontSize: 11, color: previewTone, wordBreak: 'break-all', minHeight: 32 }}>
                        {previewMessage}
                    </div>
                    <button
                        type="button"
                        disabled={!previewReady}
                        onClick={() => terrainAPI?.confirmTerrainObjectPick?.(selectedObjID)}
                        style={{
                            marginTop: 'auto',
                            padding: '6px 16px',
                            background: previewReady ? '#2a6a3a' : '#2b2b33',
                            border: `1px solid ${previewReady ? '#3a8a4a' : '#444'}`,
                            borderRadius: 6,
                            color: previewReady ? '#fff' : '#666',
                            cursor: previewReady ? 'pointer' : 'not-allowed',
                            fontSize: 12,
                        }}
                    >
                        {t('mapEditor.terrainModals.select')}
                    </button>
                </div>
            </div>
        </div>
    );
}

function AddTextureModal() {
    const t = useT();
    const terrainAPI = useEditorStore((s) => s.toolAPIs.terrain);
    const loader = useEditorStore((s) => s.loader);
    const addTextureOpen = useTerrainModalStore((s) => s.addTextureOpen);
    const addTexture = useTerrainModalStore((s) => s.addTexture);
    const patchAddTexture = useTerrainModalStore((s) => s.patchAddTexture);
    const canConfirm = Boolean(addTexture.name.trim() && addTexture.imageReady && !addTexture.saving);

    if (!addTextureOpen) return null;

    return (
        <ModalOverlay onClose={() => terrainAPI?.closeAddTextureModal?.()}>
            <div
                id="add-texture-modal"
                style={{
                    position: 'relative',
                    width: 520,
                    maxWidth: 'calc(100% - 32px)',
                    background: 'rgba(28, 28, 40, 0.92)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 14,
                    boxShadow: '0 16px 48px rgba(0,0,0,0.45)',
                    overflow: 'hidden',
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderBottom: '1px solid rgba(255,255,255,0.06)',
                    }}
                >
                    <h3
                        style={{
                            margin: 0,
                            fontSize: 12,
                            textTransform: 'uppercase',
                            letterSpacing: 1,
                            color: 'rgba(130,180,255,0.8)',
                        }}
                    >
                        {t('mapEditor.terrainModals.addTextureTitle')}
                    </h3>
                    <button
                        type="button"
                        onClick={() => terrainAPI?.closeAddTextureModal?.()}
                        style={{
                            background: 'none',
                            border: 'none',
                            color: 'rgba(255,255,255,0.3)',
                            fontSize: 16,
                            cursor: 'pointer',
                        }}
                    >
                        &times;
                    </button>
                </div>

                <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div>
                        <label style={{ fontSize: 12, color: '#aaa' }}>{t('mapEditor.terrainModals.textureName')}</label>
                        <input
                            type="text"
                            value={addTexture.name}
                            onChange={(event) => patchAddTexture({ name: event.target.value })}
                            placeholder={t('mapEditor.terrainModals.textureNamePlaceholder')}
                            style={{
                                width: '100%',
                                padding: '7px 9px',
                                marginTop: 4,
                                background: '#12121a',
                                border: '1px solid #3a3a4a',
                                borderRadius: 6,
                                color: '#fff',
                                fontSize: 12,
                                fontFamily: 'monospace',
                                boxSizing: 'border-box',
                            }}
                        />
                    </div>

                    <div>
                        <label style={{ fontSize: 12, color: '#aaa' }}>{t('mapEditor.terrainModals.tileType')}</label>
                        <select
                            value={addTexture.tileType}
                            onChange={(event) => patchAddTexture({ tileType: event.target.value })}
                            style={{
                                width: '100%',
                                padding: '7px 9px',
                                marginTop: 4,
                                background: '#12121a',
                                border: '1px solid #3a3a4a',
                                borderRadius: 6,
                                color: '#fff',
                                fontSize: 12,
                                fontFamily: 'monospace',
                            }}
                        >
                            {TILE_TYPES.map((type) => {
                                const value = `0x${type.value.toString(16).toUpperCase().padStart(8, '0')}`;
                                return (
                                    <option key={value} value={value}>
                                        {type.label}
                                    </option>
                                );
                            })}
                        </select>
                    </div>

                    <div>
                        <label style={{ fontSize: 12, color: '#aaa' }}>{t('mapEditor.terrainModals.jpgFile')}</label>
                        <input
                            type="file"
                            accept=".jpg,.jpeg"
                            onChange={(event) => terrainAPI?.loadAddTextureFile?.(event.target.files?.[0] ?? null)}
                            style={{ marginTop: 6, fontSize: 11, color: '#ccc' }}
                        />
                    </div>

                    <div style={{ display: 'flex', gap: 12, alignItems: 'stretch' }}>
                        <div
                            style={{
                                width: 96,
                                minWidth: 96,
                                height: 96,
                                borderRadius: 8,
                                border: '1px solid rgba(255,255,255,0.08)',
                                background: 'rgba(0,0,0,0.24)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                            }}
                        >
                            {addTexture.previewUrl ? (
                                <img
                                    src={addTexture.previewUrl}
                                    alt={t('mapEditor.terrainModals.texturePreviewAlt')}
                                    style={{
                                        width: '100%',
                                        height: '100%',
                                        objectFit: 'cover',
                                        imageRendering: 'pixelated',
                                    }}
                                />
                            ) : (
                                <span style={{ fontSize: 10, color: '#666' }}>{t('mapEditor.terrainModals.noPreview')}</span>
                            )}
                        </div>
                        <div
                            style={{
                                flex: 1,
                                display: 'flex',
                                flexDirection: 'column',
                                justifyContent: 'center',
                                gap: 4,
                            }}
                        >
                            <div style={{ fontSize: 11, color: '#999' }}>
                                {addTexture.previewSizeText || t('mapEditor.terrainModals.uploadToValidate')}
                            </div>
                            <div style={{ fontSize: 11, color: addTexture.error ? '#ff6666' : '#666', minHeight: 16 }}>
                                {addTexture.error || t('mapEditor.terrainModals.acceptedSizes')}
                            </div>
                        </div>
                    </div>

                    <div>
                        <label style={{ fontSize: 12, color: '#aaa' }}>{t('mapEditor.terrainModals.grassOptional')}</label>
                        <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {addTexture.grassEntries.length === 0 ? (
                                <div style={{ fontSize: 11, color: '#666' }}>{t('mapEditor.terrainModals.noGrassLinked')}</div>
                            ) : (
                                addTexture.grassEntries.map((entry, index) => {
                                    const objPath = loader?.objectLoader?.objectInfoMap?.get(entry.id)?.path || '';
                                    const short = getObjectShortName(objPath);
                                    return (
                                        <div
                                            key={`${entry.id}-${index}`}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 6,
                                                padding: '4px 6px',
                                                background: '#12121a',
                                                borderRadius: 6,
                                            }}
                                        >
                                            <span style={{ fontSize: 11, color: '#aaa', flex: 1 }}>
                                                {t('mapEditor.terrainModals.objectId')}: <b style={{ color: '#fff' }}>{entry.id}</b>
                                                {short ? ` (${short})` : ''} - {t('mapEditor.terrainModals.count')}:{' '}
                                                <b style={{ color: '#fff' }}>{entry.count}</b>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => terrainAPI?.removeAddTextureGrass?.(index)}
                                                style={{
                                                    padding: '1px 6px',
                                                    background: '#5a2a2a',
                                                    border: '1px solid #7a3a3a',
                                                    borderRadius: 4,
                                                    color: '#faa',
                                                    cursor: 'pointer',
                                                    fontSize: 10,
                                                }}
                                            >
                                                &times;
                                            </button>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8 }}>
                            <button
                                type="button"
                                onClick={() => terrainAPI?.openAddTextureGrassPicker?.()}
                                style={{
                                    flex: 1,
                                    padding: '6px 8px',
                                    background: '#2a3a5a',
                                    border: '1px solid #4a5a7a',
                                    borderRadius: 6,
                                    color: addTexture.pickedObjectId === null ? '#aac' : '#fff',
                                    cursor: 'pointer',
                                    fontSize: 11,
                                    textAlign: 'left',
                                }}
                            >
                                {addTexture.pickedObjectLabel}
                            </button>
                            <input
                                type="number"
                                min="1"
                                value={addTexture.grassCount}
                                title={t('mapEditor.terrainModals.grassCountHint')}
                                onChange={(event) =>
                                    patchAddTexture({ grassCount: Math.max(1, Number(event.target.value) || 1) })
                                }
                                style={{
                                    width: 76,
                                    padding: '6px 7px',
                                    background: '#12121a',
                                    border: '1px solid #3a3a4a',
                                    borderRadius: 6,
                                    color: '#fff',
                                    fontSize: 11,
                                    fontFamily: 'monospace',
                                }}
                            />
                            <button
                                type="button"
                                disabled={addTexture.pickedObjectId === null}
                                onClick={() => terrainAPI?.appendAddTextureGrass?.()}
                                style={{
                                    padding: '6px 11px',
                                    background: addTexture.pickedObjectId === null ? '#2b2b33' : '#2a6a3a',
                                    border: `1px solid ${addTexture.pickedObjectId === null ? '#444' : '#3a8a4a'}`,
                                    borderRadius: 6,
                                    color: addTexture.pickedObjectId === null ? '#666' : '#fff',
                                    cursor: addTexture.pickedObjectId === null ? 'not-allowed' : 'pointer',
                                    fontSize: 11,
                                }}
                            >
                                +
                            </button>
                        </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <button
                            type="button"
                            onClick={() => terrainAPI?.closeAddTextureModal?.()}
                            style={{
                                padding: '7px 16px',
                                background: '#333',
                                border: '1px solid #555',
                                borderRadius: 6,
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: 12,
                            }}
                        >
                            {t('common.cancel')}
                        </button>
                        <button
                            type="button"
                            disabled={!canConfirm}
                            onClick={() => terrainAPI?.confirmAddTexture?.()}
                            style={{
                                padding: '7px 16px',
                                background: canConfirm ? '#2a6a3a' : '#2b2b33',
                                border: `1px solid ${canConfirm ? '#3a8a4a' : '#444'}`,
                                borderRadius: 6,
                                color: canConfirm ? '#fff' : '#666',
                                cursor: canConfirm ? 'pointer' : 'not-allowed',
                                fontSize: 12,
                            }}
                        >
                            {addTexture.saving ? t('mapEditor.terrainModals.saving') : t('mapEditor.terrainModals.add')}
                        </button>
                    </div>
                </div>

                <TerrainObjectPickerDialog context="add-texture-grass" />
            </div>
        </ModalOverlay>
    );
}

function GrassEditorModal() {
    const t = useT();
    const terrainAPI = useEditorStore((s) => s.toolAPIs.terrain);
    const loader = useEditorStore((s) => s.loader);
    const grassEditorOpen = useTerrainModalStore((s) => s.grassEditorOpen);
    const grassEditor = useTerrainModalStore((s) => s.grassEditor);
    const patchGrassEditor = useTerrainModalStore((s) => s.patchGrassEditor);

    if (!grassEditorOpen) return null;

    return (
        <ModalOverlay onClose={() => terrainAPI?.closeGrassEditor?.()}>
            <div
                style={{
                    position: 'relative',
                    width: 440,
                    maxWidth: 'calc(100% - 32px)',
                    background: 'rgba(28, 28, 40, 0.92)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 14,
                    boxShadow: '0 16px 48px rgba(0,0,0,0.45)',
                    overflow: 'hidden',
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderBottom: '1px solid rgba(255,255,255,0.06)',
                    }}
                >
                    <div>
                        <h3
                            style={{
                                margin: 0,
                                fontSize: 12,
                                textTransform: 'uppercase',
                                letterSpacing: 1,
                                color: 'rgba(130,180,255,0.8)',
                            }}
                        >
                            {t('mapEditor.terrainModals.grassEditorTitle', { textureId: grassEditor.textureId })}
                        </h3>
                        <p style={{ margin: '4px 0 0 0', fontSize: 11, color: '#888' }}>
                            {grassEditor.textureFilename}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => terrainAPI?.closeGrassEditor?.()}
                        style={{
                            background: 'none',
                            border: 'none',
                            color: 'rgba(255,255,255,0.3)',
                            fontSize: 16,
                            cursor: 'pointer',
                        }}
                    >
                        &times;
                    </button>
                </div>

                <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <TextureThumbCanvas textureId={grassEditor.textureId} size={48} />
                        <span style={{ fontSize: 11, color: '#999' }}>
                            {t('mapEditor.terrainModals.manageGrass')}
                        </span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {grassEditor.entries.length === 0 ? (
                            <div style={{ fontSize: 12, color: '#666' }}>{t('mapEditor.terrainModals.noGrassDefined')}</div>
                        ) : (
                            grassEditor.entries.map((entry, index) => {
                                const objPath = loader?.objectLoader?.objectInfoMap?.get(entry.id)?.path || '';
                                const short = getObjectShortName(objPath);
                                return (
                                    <div
                                        key={`${entry.id}-${index}`}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 6,
                                            padding: '5px 6px',
                                            background: '#12121a',
                                            borderRadius: 6,
                                        }}
                                    >
                                        <span style={{ fontSize: 11, color: '#aaa', flex: 1 }}>
                                            {t('mapEditor.terrainModals.objectId')}: <b style={{ color: '#fff' }}>{entry.id}</b>
                                            {short ? ` (${short})` : ''} - {t('mapEditor.terrainModals.count')}:{' '}
                                            <b style={{ color: '#fff' }}>{entry.count}</b>
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => terrainAPI?.removeGrassEditorEntry?.(index)}
                                            style={{
                                                padding: '1px 6px',
                                                background: '#5a2a2a',
                                                border: '1px solid #7a3a3a',
                                                borderRadius: 4,
                                                color: '#faa',
                                                cursor: 'pointer',
                                                fontSize: 10,
                                            }}
                                        >
                                            &times;
                                        </button>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <button
                            type="button"
                            onClick={() => terrainAPI?.openGrassObjectPicker?.()}
                            style={{
                                flex: 1,
                                padding: '6px 8px',
                                background: '#2a3a5a',
                                border: '1px solid #4a5a7a',
                                borderRadius: 6,
                                color: grassEditor.pickedObjectId === null ? '#aac' : '#fff',
                                cursor: 'pointer',
                                fontSize: 11,
                                textAlign: 'left',
                            }}
                        >
                            {grassEditor.pickedObjectLabel}
                        </button>
                        <input
                            type="number"
                            min="1"
                            value={grassEditor.count}
                            onChange={(event) =>
                                patchGrassEditor({ count: Math.max(1, Number(event.target.value) || 1) })
                            }
                            title={t('mapEditor.terrainModals.grassCountHint')}
                            style={{
                                width: 76,
                                padding: '6px 7px',
                                background: '#12121a',
                                border: '1px solid #3a3a4a',
                                borderRadius: 6,
                                color: '#fff',
                                fontSize: 11,
                                fontFamily: 'monospace',
                            }}
                        />
                        <button
                            type="button"
                            disabled={grassEditor.pickedObjectId === null}
                            onClick={() => terrainAPI?.appendGrassEditorEntry?.()}
                            style={{
                                padding: '6px 11px',
                                background: grassEditor.pickedObjectId === null ? '#2b2b33' : '#2a6a3a',
                                border: `1px solid ${grassEditor.pickedObjectId === null ? '#444' : '#3a8a4a'}`,
                                borderRadius: 6,
                                color: grassEditor.pickedObjectId === null ? '#666' : '#fff',
                                cursor: grassEditor.pickedObjectId === null ? 'not-allowed' : 'pointer',
                                fontSize: 11,
                            }}
                        >
                            +
                        </button>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <button
                            type="button"
                            onClick={() => terrainAPI?.closeGrassEditor?.()}
                            style={{
                                padding: '7px 16px',
                                background: '#333',
                                border: '1px solid #555',
                                borderRadius: 6,
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: 12,
                            }}
                        >
                            {t('common.cancel')}
                        </button>
                        <button
                            type="button"
                            disabled={grassEditor.saving}
                            onClick={() => terrainAPI?.saveGrassEditor?.()}
                            style={{
                                padding: '7px 16px',
                                background: grassEditor.saving ? '#2b2b33' : '#2a6a3a',
                                border: `1px solid ${grassEditor.saving ? '#444' : '#3a8a4a'}`,
                                borderRadius: 6,
                                color: grassEditor.saving ? '#666' : '#fff',
                                cursor: grassEditor.saving ? 'not-allowed' : 'pointer',
                                fontSize: 12,
                            }}
                        >
                            {grassEditor.saving ? t('mapEditor.terrainModals.saving') : t('common.save')}
                        </button>
                    </div>
                </div>

                <TerrainObjectPickerDialog context="grass-editor" />
            </div>
        </ModalOverlay>
    );
}

export default function TerrainToolModals() {
    return (
        <>
            <AddTextureModal />
            <GrassEditorModal />
        </>
    );
}
