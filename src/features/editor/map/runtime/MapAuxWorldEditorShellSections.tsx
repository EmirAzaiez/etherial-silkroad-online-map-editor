'use client';

import { type CSSProperties } from 'react';
import {
    useWorldEditorStore,
    type WorldEditorFlipMode,
    type WorldEditorPopupAction,
    type WorldEditorRotateMode,
} from '@/features/editor/map/state/world-editor-store';
import { useT } from '@/shared/i18n/i18n';

const overlayCenterStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    background: 'rgba(10,10,20,0.85)',
    zIndex: 100,
    display: 'none',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
};

const worldPopupActions: ReadonlyArray<{
    key: WorldEditorPopupAction;
    icon: string;
    labelKey: string;
    danger: boolean;
}> = [
    { key: 'create', icon: '+', labelKey: 'mapEditor.worldEditor.create', danger: false },
    { key: 'enable-mfo', icon: '◉', labelKey: 'mapEditor.worldEditor.enableMfo', danger: false },
    { key: 'disable-mfo', icon: '○', labelKey: 'mapEditor.worldEditor.disableMfo', danger: false },
    { key: 'copy', icon: '⧉', labelKey: 'mapEditor.worldEditor.copy', danger: false },
    { key: 'rotate', icon: '↻', labelKey: 'mapEditor.worldEditor.rotate', danger: false },
    { key: 'flip', icon: '⇋', labelKey: 'mapEditor.worldEditor.flip', danger: false },
    { key: 'generate-minimap', icon: '⬡', labelKey: 'mapEditor.worldEditor.generateMinimap', danger: false },
    { key: 'export', icon: '⤓', labelKey: 'mapEditor.worldEditor.export', danger: false },
    { key: 'delete', icon: '✕', labelKey: 'mapEditor.worldEditor.delete', danger: true },
    { key: 'cancel', icon: '—', labelKey: 'common.cancel', danger: false },
];

export function WorldEditorHeader() {
    const t = useT();
    const coordText = useWorldEditorStore((s) => s.coordText);
    const zoomText = useWorldEditorStore((s) => s.zoomText);
    const statusText = useWorldEditorStore((s) => s.statusText);
    const layers = useWorldEditorStore((s) => s.layers);
    const actions = useWorldEditorStore((s) => s.actions);

    return (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                padding: '6px 12px',
                paddingRight: 40,
                borderBottom: '1px solid #3a3a4a',
                flexShrink: 0,
                gap: 8,
                flexWrap: 'wrap',
            }}
        >
            <span style={{ fontSize: 12, color: '#ccc', fontWeight: 600, marginRight: 4 }}>
                {t('mapEditor.worldEditor.title')}
            </span>
            <span style={{ fontSize: 11, color: '#888' }}>{t('mapEditor.worldEditor.instructions')}</span>
            <span style={{ width: 1, height: 20, background: '#3a3a4a' }} />
            <span style={{ fontSize: 11, color: '#666' }}>{t('mapEditor.worldEditor.layers')}:</span>
            <label style={{ fontSize: 11, cursor: 'pointer' }}>
                <input
                    type="checkbox"
                    id="we-chk-mfo"
                    checked={layers.mfo}
                    onChange={(e) => actions.setLayer?.('mfo', e.target.checked)}
                />{' '}
                <span style={{ color: '#2d5a27' }}>&#9632;</span> MFO
            </label>
            <label style={{ fontSize: 11, cursor: 'pointer' }}>
                <input
                    type="checkbox"
                    id="we-chk-m"
                    checked={layers.m}
                    onChange={(e) => actions.setLayer?.('m', e.target.checked)}
                />{' '}
                <span style={{ color: '#4a7aaa' }}>&#9632;</span> .m
            </label>
            <label style={{ fontSize: 11, cursor: 'pointer' }}>
                <input
                    type="checkbox"
                    id="we-chk-o2"
                    checked={layers.o2}
                    onChange={(e) => actions.setLayer?.('o2', e.target.checked)}
                />{' '}
                <span style={{ color: '#aa6a4a' }}>&#9632;</span> .o2
            </label>
            <label style={{ fontSize: 11, cursor: 'pointer' }}>
                <input
                    type="checkbox"
                    id="we-chk-memory"
                    checked={layers.memory}
                    onChange={(e) => actions.setLayer?.('memory', e.target.checked)}
                />{' '}
                <span style={{ color: '#d4a5e8' }}>&#9632;</span> {t('mapEditor.worldEditor.memory')}
            </label>
            <label style={{ fontSize: 11, cursor: 'pointer' }}>
                <input
                    type="checkbox"
                    id="we-chk-boundary"
                    checked={layers.boundary}
                    onChange={(e) => actions.setLayer?.('boundary', e.target.checked)}
                />{' '}
                {t('mapEditor.worldEditor.border')}
            </label>
            <span style={{ flex: 1 }} />
            <button
                className="btn-secondary"
                style={{ padding: '4px 10px', fontSize: 11 }}
                onClick={() => actions.openImportChunk?.()}
                disabled={!actions.openImportChunk}
                title={t('mapEditor.worldEditor.importChunk')}
            >
                ⤒ {t('mapEditor.worldEditor.importChunk')}
            </button>
            <span id="we-coord" style={{ color: '#888', fontSize: 11, minWidth: 55 }}>
                {coordText}
            </span>
            <span id="we-zoom" style={{ color: '#888', fontSize: 11, minWidth: 35 }}>
                {zoomText}
            </span>
            <span
                id="we-status"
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
        </div>
    );
}

export function WorldEditorLoaderOverlay() {
    const loader = useWorldEditorStore((s) => s.loader);

    return (
        <div
            id="we-loader-overlay"
            style={{
                ...overlayCenterStyle,
                display: loader.visible ? 'flex' : 'none',
            }}
        >
            <div
                style={{
                    width: 40,
                    height: 40,
                    border: '3px solid #3a3a4a',
                    borderTopColor: '#e8c547',
                    borderRadius: '50%',
                    animation: 'we-spin 0.8s linear infinite',
                }}
            />
            <p id="we-loader-text" style={{ color: '#e8c547', fontSize: 14, marginTop: 12 }}>
                {loader.text}
            </p>
            <style>{'@keyframes we-spin{to{transform:rotate(360deg)}}'}</style>
        </div>
    );
}

export function WorldEditorPopupMenu() {
    const t = useT();
    const popup = useWorldEditorStore((s) => s.popup);
    const actions = useWorldEditorStore((s) => s.actions);

    if (!popup.open) return null;

    return (
        <div style={{ position: 'fixed', inset: 0, zIndex: 199 }} onMouseDown={() => actions.dismissPopup?.()}>
            <div
                id="we-context-popup"
                style={{
                    position: 'fixed',
                    left: popup.x,
                    top: popup.y,
                    zIndex: 200,
                    background: '#22223a',
                    border: '1px solid #4a4a6a',
                    borderRadius: 6,
                    padding: 4,
                    boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    minWidth: 100,
                }}
                onMouseDown={(e) => e.stopPropagation()}
            >
                {worldPopupActions.map(({ key, icon, labelKey, danger }) => (
                    <button
                        key={key}
                        style={{
                            background: 'none',
                            border: 'none',
                            color: danger ? '#ff6b6b' : '#ccc',
                            fontSize: 12,
                            padding: '5px 10px',
                            textAlign: 'left',
                            cursor: 'pointer',
                            borderRadius: 4,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                        }}
                        onClick={() => actions.runPopupAction?.(key)}
                    >
                        <span style={{ fontSize: 14, width: 16, textAlign: 'center' }}>{icon}</span>
                        {t(labelKey)}
                    </button>
                ))}
            </div>
        </div>
    );
}

export function WorldEditorCreateDialog() {
    const t = useT();
    const createDialog = useWorldEditorStore((s) => s.createDialog);
    const actions = useWorldEditorStore((s) => s.actions);

    if (!createDialog.open) return null;

    return (
        <div
            style={{
                position: 'absolute',
                inset: 0,
                zIndex: 300,
                background: 'rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
            onMouseDown={(e) => {
                e.stopPropagation();
                if (e.target === e.currentTarget) {
                    actions.closeCreateDialog?.();
                }
            }}
        >
            <div
                style={{
                    background: '#1a1a2e',
                    border: '1px solid #3a3a4a',
                    borderRadius: 8,
                    padding: 20,
                    minWidth: 280,
                    boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
                }}
            >
                <h3 style={{ margin: '0 0 12px 0', color: '#ccc', fontSize: 14 }}>
                    {t('mapEditor.worldEditor.createRegions', {
                        width: createDialog.width,
                        height: createDialog.height,
                    })}
                </h3>
                <div style={{ marginBottom: 10 }}>
                    <label style={{ fontSize: 12, color: '#888', display: 'block', marginBottom: 4 }}>
                        {t('mapEditor.worldEditor.textureId')}
                    </label>
                    <input
                        type="number"
                        min="0"
                        max="511"
                        value={createDialog.textureId}
                        onChange={(e) => actions.updateCreateField?.('textureId', e.target.value)}
                        style={{
                            width: '100%',
                            padding: '4px 8px',
                            background: '#12121a',
                            border: '1px solid #3a3a4a',
                            borderRadius: 4,
                            color: '#fff',
                            fontSize: 12,
                        }}
                    />
                </div>
                <div style={{ marginBottom: 10 }}>
                    <label style={{ fontSize: 12, color: '#888', display: 'block', marginBottom: 4 }}>
                        {t('mapEditor.worldEditor.waterType')}
                    </label>
                    <div style={{ display: 'flex', gap: 0 }}>
                        {(['none', 'water', 'ice'] as const).map((value, index) => (
                            <button
                                key={value}
                                className={`btn-toggle${createDialog.waterType === value ? ' active' : ''}`}
                                style={{
                                    flex: 1,
                                    borderRadius: index === 0 ? '4px 0 0 4px' : index === 2 ? '0 4px 4px 0' : 0,
                                    padding: '4px 8px',
                                    fontSize: 12,
                                }}
                                onClick={() => actions.setCreateWaterType?.(value)}
                            >
                                {value === 'none'
                                    ? t('mapEditor.worldEditor.none')
                                    : value === 'water'
                                      ? t('mapEditor.worldEditor.water')
                                      : t('mapEditor.worldEditor.ice')}
                            </button>
                        ))}
                    </div>
                </div>
                {createDialog.waterType !== 'none' ? (
                    <div id="we-create-water-opts" style={{ marginBottom: 10 }}>
                        <label style={{ fontSize: 12, color: '#888', display: 'block', marginBottom: 4 }}>
                            {t('mapEditor.worldEditor.waterLevel')}
                        </label>
                        <input
                            type="number"
                            step="10"
                            value={createDialog.waterLevel}
                            onChange={(e) => actions.updateCreateField?.('waterLevel', e.target.value)}
                            style={{
                                width: '100%',
                                padding: '4px 8px',
                                background: '#12121a',
                                border: '1px solid #3a3a4a',
                                borderRadius: 4,
                                color: '#fff',
                                fontSize: 12,
                            }}
                        />
                    </div>
                ) : null}
                <div style={{ marginBottom: 10 }}>
                    <label style={{ fontSize: 12, color: '#888', display: 'block', marginBottom: 4 }}>
                        {t('mapEditor.worldEditor.height')}
                    </label>
                    <input
                        type="number"
                        step="10"
                        value={createDialog.heightValue}
                        onChange={(e) => actions.updateCreateField?.('heightValue', e.target.value)}
                        style={{
                            width: '100%',
                            padding: '4px 8px',
                            background: '#12121a',
                            border: '1px solid #3a3a4a',
                            borderRadius: 4,
                            color: '#fff',
                            fontSize: 12,
                        }}
                    />
                </div>
                <div style={{ marginBottom: 10, borderTop: '1px solid #3a3a4a', paddingTop: 10 }}>
                    <label style={{ fontSize: 12, color: '#888', display: 'block', marginBottom: 4 }}>
                        {t('mapEditor.worldEditor.heightmapImage')}{' '}
                        <span style={{ color: '#666' }}>
                            {t('mapEditor.worldEditor.heightmapOptional', {
                                width: createDialog.expectedWidth,
                                height: createDialog.expectedHeight,
                            })}
                        </span>
                    </label>
                    <input
                        type="file"
                        accept="image/*,.raw"
                        style={{ width: '100%', color: '#ccc', fontSize: 11 }}
                        onChange={(e) => actions.loadCreateHeightmapFile?.(e.target.files?.[0] || null)}
                    />
                    <p
                        id="we-create-hm-info"
                        style={{
                            fontSize: 11,
                            color:
                                createDialog.hmInfoTone === 'ok'
                                    ? '#8f8'
                                    : createDialog.hmInfoTone === 'error'
                                      ? '#f88'
                                      : '#666',
                            margin: '4px 0 0 0',
                        }}
                    >
                        {createDialog.hmInfo}
                    </p>
                    {createDialog.hasHeightmap ? (
                        <div id="we-create-hm-opts" style={{ marginTop: 8 }}>
                            <div style={{ display: 'flex', gap: 8 }}>
                                <div style={{ flex: 1 }}>
                                    <label style={{ fontSize: 11, color: '#888', display: 'block', marginBottom: 2 }}>
                                        {t('mapEditor.worldEditor.minHeight')}
                                    </label>
                                    <input
                                        type="number"
                                        step="10"
                                        value={createDialog.hmMin}
                                        onChange={(e) => actions.updateCreateField?.('hmMin', e.target.value)}
                                        style={{
                                            width: '100%',
                                            padding: '4px 6px',
                                            background: '#12121a',
                                            border: '1px solid #3a3a4a',
                                            borderRadius: 4,
                                            color: '#fff',
                                            fontSize: 12,
                                        }}
                                    />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <label style={{ fontSize: 11, color: '#888', display: 'block', marginBottom: 2 }}>
                                        {t('mapEditor.worldEditor.maxHeight')}
                                    </label>
                                    <input
                                        type="number"
                                        step="10"
                                        value={createDialog.hmMax}
                                        onChange={(e) => actions.updateCreateField?.('hmMax', e.target.value)}
                                        style={{
                                            width: '100%',
                                            padding: '4px 6px',
                                            background: '#12121a',
                                            border: '1px solid #3a3a4a',
                                            borderRadius: 4,
                                            color: '#fff',
                                            fontSize: 12,
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                    ) : null}
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                    <button
                        id="we-create-cancel"
                        className="btn-secondary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        onClick={() => actions.closeCreateDialog?.()}
                    >
                        {t('common.cancel')}
                    </button>
                    <button
                        id="we-create-go"
                        className="btn-primary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        onClick={() => actions.submitCreateDialog?.()}
                    >
                        {t('mapEditor.worldEditor.create')}
                    </button>
                </div>
            </div>
        </div>
    );
}

export function WorldEditorExportDialog() {
    const t = useT();
    const exportDialog = useWorldEditorStore((s) => s.exportDialog);
    const actions = useWorldEditorStore((s) => s.actions);

    if (!exportDialog.open) return null;

    const sel = exportDialog.selection;
    const width = sel ? sel.x2 - sel.x1 + 1 : 0;
    const height = sel ? sel.y2 - sel.y1 + 1 : 0;

    return (
        <div
            style={{
                position: 'absolute',
                inset: 0,
                zIndex: 300,
                background: 'rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
            onMouseDown={(e) => {
                e.stopPropagation();
                if (e.target === e.currentTarget && !exportDialog.busy) {
                    actions.closeExportDialog?.();
                }
            }}
        >
            <div
                style={{
                    background: '#1a1a2e',
                    border: '1px solid #3a3a4a',
                    borderRadius: 8,
                    padding: 20,
                    minWidth: 360,
                    maxWidth: 440,
                    boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
                }}
            >
                <h3 style={{ margin: '0 0 14px 0', color: '#ccc', fontSize: 14 }}>
                    {t('mapEditor.worldEditor.exportDialogTitle', { width, height })}
                </h3>
                <div style={{ marginBottom: 12 }}>
                    <label style={{ fontSize: 12, color: '#888', display: 'block', marginBottom: 4 }}>
                        {t('mapEditor.worldEditor.exportName')}
                    </label>
                    <input
                        type="text"
                        value={exportDialog.name}
                        disabled={exportDialog.busy}
                        onChange={(e) => actions.setExportName?.(e.target.value)}
                        style={{
                            width: '100%',
                            padding: '4px 8px',
                            background: '#12121a',
                            border: '1px solid #3a3a4a',
                            borderRadius: 4,
                            color: '#fff',
                            fontSize: 12,
                        }}
                    />
                </div>
                <div style={{ marginBottom: 8 }}>
                    <label
                        style={{
                            fontSize: 12,
                            color: '#ccc',
                            cursor: exportDialog.busy ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                        }}
                    >
                        <input
                            type="checkbox"
                            checked={exportDialog.includeContinentInfo}
                            disabled={exportDialog.busy}
                            onChange={(e) => actions.setExportIncludeContinentInfo?.(e.target.checked)}
                        />
                        {t('mapEditor.worldEditor.exportIncludeContinentInfo')}
                    </label>
                    <p style={{ margin: '4px 0 0 22px', fontSize: 11, color: '#666' }}>
                        {t('mapEditor.worldEditor.exportIncludeContinentInfoHint')}
                    </p>
                </div>
                {exportDialog.status ? (
                    <p
                        style={{
                            margin: '12px 0 0 0',
                            fontSize: 11,
                            color: exportDialog.status.startsWith('Error') ? '#f88' : '#8af',
                        }}
                    >
                        {exportDialog.status}
                    </p>
                ) : null}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                    <button
                        className="btn-secondary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={exportDialog.busy}
                        onClick={() => actions.closeExportDialog?.()}
                    >
                        {t('common.cancel')}
                    </button>
                    <button
                        className="btn-primary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={exportDialog.busy || !exportDialog.name.trim()}
                        onClick={() => actions.submitExportDialog?.()}
                    >
                        {t('mapEditor.worldEditor.exportButton')}
                    </button>
                </div>
            </div>
        </div>
    );
}

export function WorldEditorImportDialog() {
    const t = useT();
    const importDialog = useWorldEditorStore((s) => s.importDialog);
    const actions = useWorldEditorStore((s) => s.actions);

    if (!importDialog.open) return null;

    const conflictAssets = importDialog.assets.filter((a) => a.status === 'conflict');
    const missingAssets = importDialog.assets.filter((a) => a.status === 'missing');

    return (
        <div
            style={{
                position: 'absolute',
                inset: 0,
                zIndex: 300,
                background: 'rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
            onMouseDown={(e) => {
                e.stopPropagation();
                if (e.target === e.currentTarget && !importDialog.busy) {
                    actions.closeImportDialog?.();
                }
            }}
        >
            <div
                style={{
                    background: '#1a1a2e',
                    border: '1px solid #3a3a4a',
                    borderRadius: 8,
                    padding: 20,
                    minWidth: 520,
                    maxWidth: 700,
                    maxHeight: '80vh',
                    display: 'flex',
                    flexDirection: 'column',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
                }}
            >
                <h3 style={{ margin: '0 0 6px 0', color: '#ccc', fontSize: 14 }}>
                    {t('mapEditor.worldEditor.importDialogTitle')}
                </h3>
                <p style={{ margin: '0 0 12px 0', fontSize: 11, color: '#888' }}>
                    {t('mapEditor.worldEditor.importChunkInfo', {
                        name: importDialog.chunkName,
                        width: importDialog.chunkWidth,
                        height: importDialog.chunkHeight,
                    })}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 10 }}>
                    <span style={{ fontSize: 12, color: '#8f8' }}>
                        ✓ {t('mapEditor.worldEditor.importSummaryOk', { count: importDialog.okCount })}
                    </span>
                    {importDialog.conflictCount > 0 ? (
                        <span style={{ fontSize: 12, color: '#fa3' }}>
                            ⚠ {t('mapEditor.worldEditor.importSummaryConflict', { count: importDialog.conflictCount })}
                        </span>
                    ) : null}
                    {importDialog.missingCount > 0 ? (
                        <span style={{ fontSize: 12, color: '#f88' }}>
                            ✕ {t('mapEditor.worldEditor.importSummaryMissing', { count: importDialog.missingCount })}
                        </span>
                    ) : null}
                </div>
                {(conflictAssets.length > 0 || missingAssets.length > 0) ? (
                    <div
                        style={{
                            flex: 1,
                            overflow: 'auto',
                            background: '#12121a',
                            border: '1px solid #3a3a4a',
                            borderRadius: 4,
                            padding: 8,
                            marginBottom: 10,
                            fontSize: 11,
                            fontFamily: 'monospace',
                            color: '#aaa',
                            minHeight: 100,
                            maxHeight: 240,
                        }}
                    >
                        {conflictAssets.map((a) => (
                            <div key={`c-${a.objID}`} style={{ marginBottom: 6, color: '#fa3' }}>
                                <div>⚠ {a.objID}</div>
                                <div style={{ color: '#888', paddingLeft: 16 }}>source: {a.sourcePath}</div>
                                <div style={{ color: '#888', paddingLeft: 16 }}>target: {a.targetPath ?? '?'}</div>
                            </div>
                        ))}
                        {missingAssets.map((a) => (
                            <div key={`m-${a.objID}`} style={{ marginBottom: 4, color: '#f88' }}>
                                ✕ {a.objID} — {a.sourcePath}
                            </div>
                        ))}
                    </div>
                ) : null}
                {importDialog.conflictCount > 0 ? (
                    <p style={{ margin: 0, fontSize: 11, color: '#fa3' }}>
                        ⚠ {t('mapEditor.worldEditor.importWarnConflict')}
                    </p>
                ) : null}
                {importDialog.missingCount > 0 ? (
                    <p style={{ margin: '2px 0 0 0', fontSize: 11, color: '#f88' }}>
                        ⚠ {t('mapEditor.worldEditor.importWarnMissing')}
                    </p>
                ) : null}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
                    <button
                        className="btn-secondary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={importDialog.busy}
                        onClick={() => actions.closeImportDialog?.()}
                    >
                        {t('common.cancel')}
                    </button>
                    <button
                        className="btn-primary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={importDialog.busy}
                        onClick={() => actions.confirmImportDialog?.()}
                    >
                        {t('mapEditor.worldEditor.importAnyway')}
                    </button>
                </div>
            </div>
        </div>
    );
}

const transformDialogOverlayStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    zIndex: 300,
    background: 'rgba(0,0,0,0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
};

const transformDialogFrameStyle: CSSProperties = {
    background: '#1a1a2e',
    border: '1px solid #3a3a4a',
    borderRadius: 8,
    padding: 20,
    minWidth: 320,
    boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
};

const transformOptionButton = (active: boolean, disabled: boolean): CSSProperties => ({
    flex: 1,
    background: active ? '#2a3a5a' : '#12121a',
    border: `1px solid ${active ? '#5a78aa' : '#3a3a4a'}`,
    color: disabled ? '#555' : active ? '#fff' : '#ccc',
    padding: '10px 8px',
    fontSize: 12,
    borderRadius: 4,
    cursor: disabled ? 'not-allowed' : 'pointer',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
});

export function WorldEditorFlipDialog() {
    const t = useT();
    const flipDialog = useWorldEditorStore((s) => s.flipDialog);
    const actions = useWorldEditorStore((s) => s.actions);

    if (!flipDialog.open) return null;

    const sel = flipDialog.selection;
    const width = sel ? sel.x2 - sel.x1 + 1 : 0;
    const height = sel ? sel.y2 - sel.y1 + 1 : 0;

    const options: ReadonlyArray<{ value: WorldEditorFlipMode; icon: string; labelKey: string }> = [
        { value: 'h', icon: '⇆', labelKey: 'mapEditor.worldEditor.flipHorizontal' },
        { value: 'v', icon: '⇅', labelKey: 'mapEditor.worldEditor.flipVertical' },
        { value: 'both', icon: '✛', labelKey: 'mapEditor.worldEditor.flipBoth' },
    ];

    return (
        <div
            style={transformDialogOverlayStyle}
            onMouseDown={(e) => {
                e.stopPropagation();
                if (e.target === e.currentTarget && !flipDialog.busy) {
                    actions.closeFlipDialog?.();
                }
            }}
        >
            <div style={transformDialogFrameStyle}>
                <h3 style={{ margin: '0 0 12px 0', color: '#ccc', fontSize: 14 }}>
                    {t('mapEditor.worldEditor.flipDialogTitle', { width, height })}
                </h3>
                <p style={{ margin: '0 0 14px 0', fontSize: 11, color: '#888' }}>
                    {t('mapEditor.worldEditor.flipDialogHint')}
                </p>
                <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                    {options.map((opt) => (
                        <button
                            key={opt.value}
                            disabled={flipDialog.busy}
                            style={transformOptionButton(flipDialog.mode === opt.value, flipDialog.busy)}
                            onClick={() => actions.setFlipMode?.(opt.value)}
                        >
                            <span style={{ fontSize: 22 }}>{opt.icon}</span>
                            <span>{t(opt.labelKey)}</span>
                        </button>
                    ))}
                </div>
                {flipDialog.status ? (
                    <p
                        style={{
                            margin: '0 0 12px 0',
                            fontSize: 11,
                            color: flipDialog.status.startsWith('Error') ? '#f88' : '#8af',
                        }}
                    >
                        {flipDialog.status}
                    </p>
                ) : null}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button
                        className="btn-secondary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={flipDialog.busy}
                        onClick={() => actions.closeFlipDialog?.()}
                    >
                        {t('common.cancel')}
                    </button>
                    <button
                        className="btn-primary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={flipDialog.busy}
                        onClick={() => actions.submitFlipDialog?.()}
                    >
                        {t('mapEditor.worldEditor.flipApply')}
                    </button>
                </div>
            </div>
        </div>
    );
}

export function WorldEditorRotateDialog() {
    const t = useT();
    const rotateDialog = useWorldEditorStore((s) => s.rotateDialog);
    const actions = useWorldEditorStore((s) => s.actions);

    if (!rotateDialog.open) return null;

    const sel = rotateDialog.selection;
    const width = sel ? sel.x2 - sel.x1 + 1 : 0;
    const height = sel ? sel.y2 - sel.y1 + 1 : 0;
    const isSquare = width === height;

    const options: ReadonlyArray<{
        value: WorldEditorRotateMode;
        icon: string;
        labelKey: string;
        needsSquare: boolean;
    }> = [
        { value: 'cw', icon: '↻', labelKey: 'mapEditor.worldEditor.rotateCw', needsSquare: true },
        { value: 'ccw', icon: '↺', labelKey: 'mapEditor.worldEditor.rotateCcw', needsSquare: true },
        { value: '180', icon: '⤿', labelKey: 'mapEditor.worldEditor.rotate180', needsSquare: false },
    ];

    return (
        <div
            style={transformDialogOverlayStyle}
            onMouseDown={(e) => {
                e.stopPropagation();
                if (e.target === e.currentTarget && !rotateDialog.busy) {
                    actions.closeRotateDialog?.();
                }
            }}
        >
            <div style={transformDialogFrameStyle}>
                <h3 style={{ margin: '0 0 12px 0', color: '#ccc', fontSize: 14 }}>
                    {t('mapEditor.worldEditor.rotateDialogTitle', { width, height })}
                </h3>
                <p style={{ margin: '0 0 14px 0', fontSize: 11, color: '#888' }}>
                    {t('mapEditor.worldEditor.rotateDialogHint')}
                </p>
                <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                    {options.map((opt) => {
                        const disabledByShape = opt.needsSquare && !isSquare;
                        const disabled = rotateDialog.busy || disabledByShape;
                        return (
                            <button
                                key={opt.value}
                                disabled={disabled}
                                title={disabledByShape ? t('mapEditor.worldEditor.rotateNeedsSquare') : undefined}
                                style={transformOptionButton(rotateDialog.mode === opt.value, disabled)}
                                onClick={() => actions.setRotateMode?.(opt.value)}
                            >
                                <span style={{ fontSize: 22 }}>{opt.icon}</span>
                                <span>{t(opt.labelKey)}</span>
                            </button>
                        );
                    })}
                </div>
                {!isSquare ? (
                    <p style={{ margin: '0 0 12px 0', fontSize: 11, color: '#fa3' }}>
                        ⚠ {t('mapEditor.worldEditor.rotateNeedsSquare')}
                    </p>
                ) : null}
                {rotateDialog.status ? (
                    <p
                        style={{
                            margin: '0 0 12px 0',
                            fontSize: 11,
                            color: rotateDialog.status.startsWith('Error') ? '#f88' : '#8af',
                        }}
                    >
                        {rotateDialog.status}
                    </p>
                ) : null}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button
                        className="btn-secondary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={rotateDialog.busy}
                        onClick={() => actions.closeRotateDialog?.()}
                    >
                        {t('common.cancel')}
                    </button>
                    <button
                        className="btn-primary"
                        style={{ padding: '5px 16px', fontSize: 12 }}
                        disabled={
                            rotateDialog.busy ||
                            (options.find((o) => o.value === rotateDialog.mode)?.needsSquare && !isSquare)
                        }
                        onClick={() => actions.submitRotateDialog?.()}
                    >
                        {t('mapEditor.worldEditor.rotateApply')}
                    </button>
                </div>
            </div>
        </div>
    );
}
