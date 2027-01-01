'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Modal for creating (or editing) a path biome — name + 4 band fields + width.
// Mirrors the placement & style of ComposeObjectPickerModal so the Compose /
// Path tools feel like a matched pair.

function InfoTip({ text }) {
    const iconRef = useRef(null);
    const [pos, setPos] = useState(null);
    if (!text) return null;
    const onEnter = () => {
        const rect = iconRef.current?.getBoundingClientRect();
        if (!rect) return;
        setPos({ left: rect.right + 6, top: rect.top + rect.height / 2 });
    };
    const onLeave = () => setPos(null);
    return (
        <>
            <span
                ref={iconRef}
                onMouseEnter={onEnter}
                onMouseLeave={onLeave}
                aria-label={text}
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 13,
                    height: 13,
                    marginLeft: 4,
                    borderRadius: '50%',
                    background: '#2a3a5a',
                    color: '#cdd',
                    fontSize: 9,
                    fontWeight: 700,
                    fontStyle: 'italic',
                    fontFamily: 'serif',
                    cursor: 'help',
                    userSelect: 'none',
                    flex: '0 0 auto',
                }}
            >
                i
            </span>
            {pos && typeof document !== 'undefined' && createPortal(
                <div
                    role="tooltip"
                    style={{
                        position: 'fixed',
                        left: pos.left,
                        top: pos.top,
                        transform: 'translateY(-50%)',
                        maxWidth: 280,
                        padding: '6px 10px',
                        background: 'rgba(18, 22, 34, 0.98)',
                        border: '1px solid #3a5a8a',
                        borderRadius: 5,
                        color: '#e0e6f0',
                        fontSize: 11,
                        lineHeight: 1.4,
                        boxShadow: '0 4px 14px rgba(0,0,0,0.5)',
                        zIndex: 10100,
                        pointerEvents: 'none',
                        whiteSpace: 'normal',
                    }}
                >
                    {text}
                </div>,
                document.body,
            )}
        </>
    );
}

const inputStyle = {
    width: '100%',
    boxSizing: 'border-box',
    background: '#1a2030',
    border: '1px solid #2a3a5a',
    color: '#cdd',
    fontSize: 12,
    padding: '4px 6px',
    borderRadius: 2,
    fontFamily: 'inherit',
};
const labelStyle = { fontSize: 11, color: '#8aa', marginBottom: 2, display: 'flex', alignItems: 'center' };

function BandField({ label, info, color, value, onChange, placeholder, required }) {
    return (
        <div style={{ marginBottom: 8 }}>
            <label style={labelStyle}>
                <span style={{ color }}>{label}</span>{required ? <span style={{ color: '#caa', marginLeft: 4 }}>*</span> : null}
                <InfoTip text={info} />
            </label>
            <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                style={{ ...inputStyle, color }}
                placeholder={placeholder}
            />
        </div>
    );
}

export default function PathBiomeEditorModal({ initial, onClose, onSave, title = 'Create path biome' }) {
    const [name, setName] = useState(initial?.name || '');
    const [description, setDescription] = useState(initial?.description || '');
    const [main, setMain] = useState((initial?.main || []).join(', '));
    const [submain, setSubmain] = useState((initial?.submain || []).join(', '));
    const [border, setBorder] = useState((initial?.border || []).join(', '));
    const [subborder, setSubborder] = useState((initial?.subborder || []).join(', '));
    const [widthCells, setWidthCells] = useState(initial?.widthCells || 4);
    const [borderCells, setBorderCells] = useState(initial?.borderCells ?? 1);

    const canSave = name.trim().length > 0 && main.trim().length > 0;

    const submit = () => {
        if (!canSave) return;
        onSave({ name, description, main, submain, border, subborder, widthCells, borderCells });
    };

    return createPortal(
        <div
            style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.55)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10001,
            }}
            onClick={onClose}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: 440,
                    maxWidth: '90vw',
                    background: '#12182a',
                    border: '1px solid #3a5a8a',
                    borderRadius: 6,
                    padding: 14,
                    color: '#e0e6f0',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
                }}
            >
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: '#e8c547' }}>
                    {title}
                </div>

                <div style={{ marginBottom: 8 }}>
                    <label style={labelStyle}>Name</label>
                    <input value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} placeholder="My biome road" />
                </div>

                <div style={{ marginBottom: 8 }}>
                    <label style={labelStyle}>Description (optional)</label>
                    <input value={description} onChange={(e) => setDescription(e.target.value)} style={inputStyle} placeholder="Short note shown under the dropdown" />
                </div>

                <div style={{ height: 1, background: '#2a3a5a', margin: '10px 0 8px' }} />
                <div style={{ fontSize: 11, color: '#8aa', marginBottom: 6 }}>
                    Bands — comma-separated texture IDs. Multiple IDs in a band share the area equitably.
                </div>

                <BandField
                    label="Main"
                    required
                    info="Dominant texture(s) of the road center. With multiple IDs, each cell randomly picks one — they share the area evenly."
                    color="#e8c547"
                    value={main}
                    onChange={setMain}
                    placeholder="e.g. 11"
                />
                <BandField
                    label="Submain"
                    info="Sprinkled into the main area as patches. Use to mix a second texture inside the road without making its own ring."
                    color="#6ad88f"
                    value={submain}
                    onChange={setSubmain}
                    placeholder="e.g. 4, 7  (leave empty if none)"
                />
                <BandField
                    label="Border"
                    info="Last cell(s) of the corridor on each side, where the road meets the surrounding terrain."
                    color="#8ab4f8"
                    value={border}
                    onChange={setBorder}
                    placeholder="e.g. 9  (leave empty for a hard edge)"
                />
                <BandField
                    label="Subborder"
                    info="One extra ring of cells outside the corridor, painted sparsely (stippled into the existing terrain)."
                    color="#c4a3e8"
                    value={subborder}
                    onChange={setSubborder}
                    placeholder="leave empty if none"
                />

                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                    <div style={{ flex: 1 }}>
                        <label style={labelStyle}>Default width (cells)</label>
                        <input
                            type="number"
                            min={1}
                            max={12}
                            value={widthCells}
                            onChange={(e) => setWidthCells(Number(e.target.value) || 4)}
                            style={inputStyle}
                        />
                    </div>
                    <div style={{ flex: 1 }}>
                        <label style={labelStyle}>
                            Border thickness (cells)
                            <InfoTip text="How thick the border ring is on each side. 1 = single ring (default), 2+ = chunkier border that eats into main." />
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={6}
                            value={borderCells}
                            onChange={(e) => setBorderCells(Number(e.target.value) || 0)}
                            style={inputStyle}
                        />
                    </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button
                        type="button"
                        onClick={onClose}
                        style={{
                            padding: '5px 12px',
                            background: '#1a2030',
                            border: '1px solid #2a3a5a',
                            color: '#cdd',
                            fontSize: 12,
                            borderRadius: 3,
                            cursor: 'pointer',
                        }}
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        disabled={!canSave}
                        onClick={submit}
                        className="btn-primary"
                        style={{
                            padding: '5px 14px',
                            fontSize: 12,
                            opacity: canSave ? 1 : 0.4,
                            cursor: canSave ? 'pointer' : 'not-allowed',
                        }}
                    >
                        Save
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
