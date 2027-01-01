'use client';

import { useRefClimateStore } from '@/features/database-refs/use-ref-climate';

type Props = {
    value: number;
    onChange: (id: number) => void;
};

export function ClimatePicker({ value, onChange }: Props) {
    const rows = useRefClimateStore((s) => s.rows);
    const status = useRefClimateStore((s) => s.status);

    if (status !== 'ready' || !rows) {
        return (
            <input
                type="number"
                className="rre-prop-input"
                style={{ width: 60 }}
                value={value}
                onChange={(e) => onChange(parseInt(e.target.value, 10) || 0)}
                title="Climate dump unavailable — falling back to numeric input"
            />
        );
    }

    return (
        <select
            className="rre-prop-input"
            value={value}
            onChange={(e) => onChange(parseInt(e.target.value, 10) || 0)}
            style={{ minWidth: 160 }}
        >
            <option value={0}>None (0)</option>
            {rows.map((row) => (
                <option key={row.ID} value={row.ID}>
                    {row.ObjName128 || row.CodeName128 || `#${row.ID}`} ({row.ID})
                </option>
            ))}
        </select>
    );
}
