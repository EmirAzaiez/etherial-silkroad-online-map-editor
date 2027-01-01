'use client';

import TextureThumbCanvas from '@/components/editor/shared/TextureThumbCanvas';
import { useT } from '@/shared/i18n/i18n';

/**
 * Shared texture-picker UI used by the terrain brush panel and any tool that
 * needs to choose a texture from the loaded tile2d table. Pure presentation —
 * state and callbacks come from the parent.
 *
 * @param entries   {{ id: number, filename: string }[]} filtered texture list
 * @param filter    current search string
 * @param selectedId currently highlighted texture id (or null)
 * @param onFilterChange (value: string) => void
 * @param onSelect  (id: number) => void
 * @param maxHeight container max-height in px (default 220)
 * @param columns   number of columns in the grid (default 7)
 */
export default function TexturePickerGrid({
    entries,
    filter,
    selectedId,
    onFilterChange,
    onSelect,
    maxHeight = 220,
    columns = 7,
}) {
    const t = useT();

    return (
        <>
            <input
                type="text"
                placeholder={t('mapEditor.terrain.searchTexture')}
                value={filter ?? ''}
                style={{
                    width: '100%',
                    padding: '4px 8px',
                    marginBottom: 6,
                    background: '#12121a',
                    border: '1px solid #3a3a4a',
                    borderRadius: 4,
                    color: '#fff',
                    fontSize: 11,
                    fontFamily: 'monospace',
                    boxSizing: 'border-box',
                }}
                onChange={(e) => onFilterChange?.(e.target.value)}
            />
            <div
                style={{
                    maxHeight,
                    overflowY: 'auto',
                    border: '1px solid #333',
                    borderRadius: 4,
                    padding: 4,
                }}
            >
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 3 }}>
                    {entries.map((entry) => (
                        <button
                            key={entry.id}
                            type="button"
                            className={`tex-grid-cell${entry.id === selectedId ? ' active' : ''}`}
                            title={`${entry.id} - ${entry.filename}`}
                            onClick={() => onSelect?.(entry.id)}
                            style={{ padding: 0, background: 'transparent' }}
                        >
                            <TextureThumbCanvas textureId={entry.id} size={32} />
                        </button>
                    ))}
                </div>
            </div>
        </>
    );
}
