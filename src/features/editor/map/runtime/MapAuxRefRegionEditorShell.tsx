'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRefRegionEditorStore } from '@/features/editor/map/state/ref-region-editor-store';
import { closeButtonStyle, type ShellProps } from '@/features/editor/map/runtime/map-aux-editor-shell-shared';
import { useT } from '@/shared/i18n/i18n';
import { ClimatePicker } from '@/features/database-refs/ClimatePicker';
import { useRefClimateAutoLoad } from '@/features/database-refs/use-ref-climate';

export function RefRegionEditorShell({ rootRef, canvasRef }: ShellProps) {
    const t = useT();
    const coordText = useRefRegionEditorStore((s) => s.coordText);
    const zoomText = useRefRegionEditorStore((s) => s.zoomText);
    const statusText = useRefRegionEditorStore((s) => s.statusText);
    const actions = useRefRegionEditorStore((s) => s.actions);
    useRefClimateAutoLoad();

    return (
        <div ref={rootRef} id="refregion-editor-modal">
            <div className="rre-layout">
                <div className="rre-header">
                    <span style={{ fontSize: 12, color: '#ccc', fontWeight: 600, marginRight: 8 }}>
                        {t('mapEditor.refRegionEditor.title')}
                    </span>
                    <span style={{ fontSize: 11, color: '#888' }}>{t('mapEditor.refRegionEditor.instructions')}</span>
                    <ModeToggle />
                    <span style={{ flex: 1 }} />
                    <span id="rre-coord" style={{ color: '#888', fontSize: 11, minWidth: 70 }}>
                        {coordText}
                    </span>
                    <span id="rre-zoom" style={{ color: '#888', fontSize: 11, minWidth: 35 }}>
                        {zoomText}
                    </span>
                    <button
                        id="rre-save"
                        className="btn-save"
                        style={{ padding: '3px 12px', fontSize: 12 }}
                        onClick={() => actions.save?.()}
                        disabled={!actions.save}
                    >
                        {t('mapEditor.refRegionEditor.saveToFile')}
                    </button>
                    <span
                        id="rre-status"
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
                        id="rre-close"
                        style={closeButtonStyle}
                        onClick={() => actions.close?.()}
                        disabled={!actions.close}
                    >
                        &times;
                    </button>
                </div>
                <div className="rre-body">
                    <div className="rre-canvas-wrap">
                        <canvas
                            ref={canvasRef}
                            id="rre-canvas"
                            style={{ display: 'block', width: '100%', height: '100%' }}
                        />
                    </div>
                    <div className="rre-sidebar">
                        <RefRegionSidebar />
                    </div>
                </div>
                <RefRegionToast />
            </div>
        </div>
    );
}

function RefRegionToast() {
    const toast = useRefRegionEditorStore((s) => s.toast);
    const dismissToast = useRefRegionEditorStore((s) => s.dismissToast);

    useEffect(() => {
        if (!toast) return;
        const id = toast.id;
        const timer = window.setTimeout(() => dismissToast(id), 3200);
        return () => window.clearTimeout(timer);
    }, [toast, dismissToast]);

    if (!toast) return null;

    const palette: Record<string, { bg: string; border: string; color: string }> = {
        success: { bg: 'rgba(46, 125, 50, 0.95)', border: '#66bb6a', color: '#fff' },
        error: { bg: 'rgba(180, 50, 50, 0.95)', border: '#ef5350', color: '#fff' },
        info: { bg: 'rgba(40, 53, 147, 0.95)', border: '#5c6bc0', color: '#fff' },
    };
    const style = palette[toast.tone] || palette.success;

    return (
        <div
            role="status"
            aria-live="polite"
            onClick={() => dismissToast(toast.id)}
            style={{
                position: 'absolute',
                left: '50%',
                bottom: 24,
                transform: 'translateX(-50%)',
                padding: '10px 18px',
                fontSize: 12,
                fontWeight: 600,
                background: style.bg,
                color: style.color,
                border: `1px solid ${style.border}`,
                borderRadius: 8,
                boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
                cursor: 'pointer',
                zIndex: 50,
                maxWidth: '70%',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                animation: 'rre-toast-in 200ms ease-out',
            }}
        >
            {toast.message}
        </div>
    );
}

function ModeToggle() {
    const mode = useRefRegionEditorStore((s) => s.mode);
    const setMode = useRefRegionEditorStore((s) => s.actions.setMode);
    const wrapStyle: React.CSSProperties = {
        display: 'inline-flex',
        marginLeft: 16,
        padding: 3,
        background: '#1a1a2a',
        border: '1px solid #2a2a3e',
        borderRadius: 8,
        gap: 2,
    };
    const baseBtn: React.CSSProperties = {
        padding: '6px 16px',
        fontSize: 12,
        fontWeight: 600,
        background: 'transparent',
        color: '#888',
        border: 'none',
        borderRadius: 6,
        cursor: 'pointer',
        transition: 'background 120ms, color 120ms',
        letterSpacing: 0.3,
    };
    const activeBtn: React.CSSProperties = {
        ...baseBtn,
        background: 'linear-gradient(180deg, #5c6bc0, #3f51b5)',
        color: '#fff',
        boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
    };
    return (
        <div style={wrapStyle}>
            <button
                style={mode === 'continent' ? activeBtn : baseBtn}
                onClick={() => setMode?.('continent')}
                disabled={!setMode}
                title="Edit shared attributes per continent"
            >
                CONTINENT
            </button>
            <button
                style={mode === 'region' ? activeBtn : baseBtn}
                onClick={() => setMode?.('region')}
                disabled={!setMode}
                title="Edit one region at a time"
            >
                REGION
            </button>
        </div>
    );
}

function RefRegionSidebar() {
    const mode = useRefRegionEditorStore((s) => s.mode);
    if (mode === 'region') {
        return <RegionModeSidebar />;
    }
    return <ContinentModeSidebar />;
}

function ContinentModeSidebar() {
    const t = useT();
    const continents = useRefRegionEditorStore((s) => s.continents);
    const selectedContinent = useRefRegionEditorStore((s) => s.selectedContinent);
    const actions = useRefRegionEditorStore((s) => s.actions);

    return (
        <>
            <div className="rre-sidebar-title">{t('mapEditor.refRegionEditor.continents')}</div>
            <RefRegionProperties />
            <div id="rre-continent-list" className="rre-continent-list">
                {continents.map((continent) => {
                    const disabled = continent.assocServer === 0;
                    return (
                    <div
                        key={continent.name}
                        className={`rre-continent-item${selectedContinent === continent.name ? ' active' : ''}`}
                        onClick={() => actions.selectContinent?.(continent.name)}
                        style={{ opacity: disabled ? 0.5 : 1 }}
                        title={
                            disabled
                                ? 'Disabled — not bound to any server (AssocServer = 0)'
                                : `Bound to AssocServer ${continent.assocServer}`
                        }
                    >
                        <span
                            className="rre-color-swatch"
                            style={{
                                background: continent.color,
                                filter: disabled ? 'grayscale(0.85)' : 'none',
                            }}
                            onClick={(e) => {
                                e.stopPropagation();
                                actions.cycleContinentColor?.(continent.name);
                            }}
                        />
                        <span
                            className="rre-continent-name"
                            style={{ textDecoration: disabled ? 'line-through' : 'none' }}
                        >
                            {continent.name}
                        </span>
                        <span
                            style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: 4,
                                color: disabled ? '#f87171' : '#7dd3fc',
                                background: disabled ? 'rgba(248,113,113,0.12)' : 'rgba(125,211,252,0.12)',
                                border: `1px solid ${disabled ? 'rgba(248,113,113,0.4)' : 'rgba(125,211,252,0.35)'}`,
                            }}
                            title={disabled ? 'Disabled' : 'AssocServer'}
                        >
                            {disabled ? '✕' : `S${continent.assocServer}`}
                        </span>
                        <span className="rre-continent-count">{continent.count}</span>
                        <button
                            className="rre-continent-del"
                            title={t('mapEditor.refRegionEditor.delete')}
                            onClick={(e) => {
                                e.stopPropagation();
                                actions.deleteContinent?.(continent.name);
                            }}
                        >
                            &times;
                        </button>
                    </div>
                    );
                })}
            </div>
            <div className="rre-sidebar-actions">
                <button
                    id="rre-add-continent"
                    className="btn-primary"
                    style={{ flex: 1, padding: '6px 10px', fontSize: 12, fontWeight: 600 }}
                    onClick={() => actions.addContinent?.()}
                    disabled={!actions.addContinent}
                >
                    + Create Continent
                </button>
            </div>
        </>
    );
}

function RefRegionProperties() {
    const t = useT();
    const continents = useRefRegionEditorStore((s) => s.continents);
    const selectedContinent = useRefRegionEditorStore((s) => s.selectedContinent);
    const actions = useRefRegionEditorStore((s) => s.actions);
    const selectedDetails = useMemo(
        () => continents.find((continent) => continent.name === selectedContinent) || null,
        [continents, selectedContinent],
    );
    const [nameDraft, setNameDraft] = useState('');

    useEffect(() => {
        setNameDraft(selectedDetails?.name || '');
    }, [selectedDetails?.name]);

    const commitRename = () => {
        if (!selectedDetails) return;
        actions.renameContinent?.(selectedDetails.name, nameDraft);
    };

    if (!selectedDetails) {
        return <div id="rre-props" className="rre-props" style={{ display: 'none' }} />;
    }

    return (
        <div id="rre-props" className="rre-props" style={{ display: '' }}>
            <div className="rre-props-title">{t('mapEditor.refRegionEditor.properties')}</div>
            <label className="rre-prop-row">
                <span>{t('mapEditor.refRegionEditor.fields.name')}</span>
                <input
                    type="text"
                    className="rre-prop-input"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.currentTarget.blur();
                        }
                    }}
                />
            </label>
            <div
                className="rre-prop-row"
                style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 6 }}
                title="Server binding written to _RefRegionBindAssocServer. Disable = 0 (greyed on map)."
            >
                <span>AssocServer</span>
                <AssocServerPicker
                    value={selectedDetails.assocServer}
                    onChange={(v) => actions.setContinentAssocServer?.(selectedDetails.name, v)}
                />
            </div>
            <button
                id="rre-p-export-sql"
                onClick={() => actions.exportContinentSQL?.(selectedDetails.name)}
                disabled={!actions.exportContinentSQL}
                title={`Generate SQL for "${selectedDetails.name}" and copy to clipboard`}
                style={{
                    marginTop: 10,
                    padding: '6px 10px',
                    fontSize: 11,
                    fontWeight: 600,
                    width: '100%',
                    background: 'linear-gradient(180deg, #3f51b5, #303f9f)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 6,
                    cursor: 'pointer',
                }}
            >
                Export SQL ({selectedDetails.name})
            </button>
        </div>
    );
}

function AssocServerPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
    const options = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {options.map((v) => {
                const selected = value === v;
                const isDisable = v === 0;
                const baseColor = isDisable ? '#f87171' : '#7dd3fc';
                return (
                    <button
                        key={v}
                        type="button"
                        onClick={() => onChange(v)}
                        title={isDisable ? 'Disable — not bound to any server' : `AssocServer = ${v}`}
                        style={{
                            minWidth: isDisable ? 64 : 28,
                            padding: '4px 8px',
                            fontSize: 11,
                            fontWeight: 700,
                            color: selected ? '#0e0e1a' : baseColor,
                            background: selected ? baseColor : 'transparent',
                            border: `1px solid ${selected ? baseColor : `${baseColor}66`}`,
                            borderRadius: 4,
                            cursor: 'pointer',
                            transition: 'background 0.12s, color 0.12s',
                        }}
                    >
                        {isDisable ? 'Disable' : v}
                    </button>
                );
            })}
        </div>
    );
}

function RegionModeSidebar() {
    const selectedRegion = useRefRegionEditorStore((s) => s.selectedRegion);
    const updateRegionField = useRefRegionEditorStore((s) => s.actions.updateRegionField);
    const enableRegion = useRefRegionEditorStore((s) => s.actions.enableRegion);
    const disableRegion = useRefRegionEditorStore((s) => s.actions.disableRegion);

    if (!selectedRegion) {
        return (
            <>
                <div className="rre-sidebar-title">Region Details</div>
                <div style={{ padding: 12, color: '#888', fontSize: 12, lineHeight: 1.5 }}>
                    Click a region on the map to edit its per-region attributes.
                </div>
            </>
        );
    }

    const id = selectedRegion.wRegionID;
    const isInactive = !selectedRegion.active || !selectedRegion.hasRow;
    const setNum = (field: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
        updateRegionField?.(id, field, parseInt(e.target.value, 10) || 0);
    const setStr = (field: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
        updateRegionField?.(id, field, e.target.value);

    if (isInactive) {
        return (
            <>
                <div className="rre-sidebar-title">
                    Region {id} ({selectedRegion.X}, {selectedRegion.Z})
                </div>
                <div style={{ padding: 12, color: '#aaa', fontSize: 12, lineHeight: 1.5 }}>
                    <div style={{ marginBottom: 12 }}>
                        This region is{' '}
                        <span style={{ color: '#e74c3c', fontWeight: 600 }}>
                            {!selectedRegion.active ? 'not in MFO' : 'has no refregion data'}
                        </span>
                        . Activating will set the MFO bit and create an empty refregion entry you can fill in.
                    </div>
                    <button
                        style={{
                            width: '100%',
                            padding: '8px 12px',
                            fontSize: 12,
                            fontWeight: 600,
                            background: 'linear-gradient(180deg, #66bb6a, #43a047)',
                            color: '#fff',
                            border: 'none',
                            borderRadius: 6,
                            cursor: 'pointer',
                        }}
                        onClick={() => enableRegion?.(id)}
                        disabled={!enableRegion}
                    >
                        Activate region
                    </button>
                </div>
            </>
        );
    }

    return (
        <>
            <div className="rre-sidebar-title">
                Region {id} ({selectedRegion.X}, {selectedRegion.Z})
            </div>
            <div className="rre-props" style={{ display: '' }}>
                <div className="rre-props-title" style={{ marginTop: 0 }}>
                    Continent: <span style={{ color: '#fff' }}>{selectedRegion.ContinentName || '—'}</span>
                </div>
                <label className="rre-prop-row">
                    <span>AreaName</span>
                    <input
                        type="text"
                        className="rre-prop-input"
                        value={selectedRegion.AreaName}
                        onChange={setStr('AreaName')}
                    />
                </label>
                <label className="rre-prop-row">
                    <span>IsBattleField</span>
                    <input
                        type="number"
                        min="0"
                        max="1"
                        className="rre-prop-input"
                        style={{ width: 50 }}
                        value={selectedRegion.IsBattleField}
                        onChange={setNum('IsBattleField')}
                    />
                </label>
                <label className="rre-prop-row">
                    <span>Climate</span>
                    <ClimatePicker
                        value={selectedRegion.Climate}
                        onChange={(climateId) => updateRegionField?.(id, 'Climate', climateId)}
                    />
                </label>
                <label className="rre-prop-row">
                    <span>MaxCapacity</span>
                    <input
                        type="number"
                        className="rre-prop-input"
                        value={selectedRegion.MaxCapacity}
                        onChange={setNum('MaxCapacity')}
                    />
                </label>
                <button
                    style={{
                        marginTop: 12,
                        padding: '6px 10px',
                        fontSize: 11,
                        width: '100%',
                        background: '#e74c3c',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 4,
                        cursor: 'pointer',
                    }}
                    onClick={() => disableRegion?.(id)}
                    disabled={!disableRegion}
                >
                    Disable region (remove from MFO)
                </button>
            </div>
        </>
    );
}
