'use client';

/**
 * Shared env-profile list picker. Used by the env edit panel (paint mode)
 * and by the region "Set environment" modal. Pure presentation — selection
 * state and callbacks come from the parent.
 *
 * @param profiles   {{ id: number, name: string }[]}
 * @param selectedId currently highlighted profile id (or null)
 * @param onSelect   (id: number) => void
 * @param maxHeight  scroll-area max-height in px (default 200)
 */
export default function EnvProfilePicker({ profiles, selectedId, onSelect, maxHeight = 200 }) {
    return (
        <div
            style={{
                maxHeight,
                overflowY: 'auto',
                border: '1px solid #333',
                borderRadius: 4,
            }}
        >
            {profiles.length === 0 ? (
                <div style={{ padding: 12, fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>
                    No environment profile loaded.
                </div>
            ) : (
                profiles.map((p) => {
                    const isSel = p.id === selectedId;
                    const colors = p.colors || [];
                    return (
                        <div
                            key={p.id}
                            className={`env-profile-row ${isSel ? 'selected' : ''}`}
                            data-profileid={p.id}
                            onClick={() => onSelect?.(p.id)}
                            style={{
                                padding: '4px 8px',
                                cursor: 'pointer',
                                fontSize: 11,
                                background: isSel ? 'rgba(232,197,71,0.15)' : 'transparent',
                                borderBottom: '1px solid rgba(255,255,255,0.04)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                            }}
                        >
                            <span style={{ color: '#e8c547', width: 22, flexShrink: 0 }}>{p.id}</span>
                            <span style={{ display: 'inline-flex', gap: 2, flexShrink: 0 }}>
                                {colors.map((c, i) => (
                                    <span
                                        key={i}
                                        style={{
                                            display: 'inline-block',
                                            width: 12,
                                            height: 12,
                                            background: c,
                                            border: '1px solid rgba(0,0,0,0.4)',
                                        }}
                                    />
                                ))}
                            </span>
                            <span style={{ color: '#ccc' }}>{p.name}</span>
                        </div>
                    );
                })
            )}
        </div>
    );
}
