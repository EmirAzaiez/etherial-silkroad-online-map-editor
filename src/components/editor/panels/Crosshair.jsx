'use client';

import { useEditorStore } from '@/features/editor/shared/state/editor-store';

export default function Crosshair() {
    const visible = useEditorStore((s) => s.crosshairVisible);

    return <div id="crosshair" style={{ display: visible ? '' : 'none' }} />;
}
