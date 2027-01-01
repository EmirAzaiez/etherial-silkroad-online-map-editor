'use client';

import { useEffect, useState } from 'react';
import { getBrowserFileSystemAccessSupport } from '@/shared/game/engine/fs';
import { useT } from '@/shared/i18n/i18n';

type BrowserCompatibilityGateProps = {
    children: React.ReactNode;
};

export default function BrowserCompatibilityGate({ children }: BrowserCompatibilityGateProps) {
    const t = useT();
    const [support, setSupport] = useState(() => getBrowserFileSystemAccessSupport());

    useEffect(() => {
        setSupport(getBrowserFileSystemAccessSupport());
    }, []);

    if (support.supported) {
        return <>{children}</>;
    }

    return (
        <div
            style={{
                minHeight: '100%',
                height: '100%',
                display: 'grid',
                placeItems: 'center',
                padding: 32,
                background: 'radial-gradient(circle at top, rgba(37,99,235,0.12), transparent 45%), #0a0f1a',
            }}
        >
            <div
                style={{
                    width: 'min(560px, 100%)',
                    background: 'rgba(15, 23, 42, 0.92)',
                    border: '1px solid rgba(148, 163, 184, 0.22)',
                    borderRadius: 18,
                    padding: 28,
                    boxShadow: '0 22px 70px rgba(0, 0, 0, 0.35)',
                    color: '#e2e8f0',
                }}
            >
                <div
                    style={{
                        fontSize: 12,
                        letterSpacing: '0.12em',
                        textTransform: 'uppercase',
                        color: '#93c5fd',
                        marginBottom: 10,
                    }}
                >
                    {t('browser.browserRequired')}
                </div>
                <h1 style={{ margin: 0, fontSize: 28, lineHeight: 1.1, color: '#f8fafc' }}>
                    {t('browser.useChromium')}
                </h1>
                <p style={{ margin: '14px 0 0', lineHeight: 1.6, color: '#cbd5e1' }}>
                    {t('browser.browserExplanation')}
                </p>
                <p style={{ margin: '12px 0 0', lineHeight: 1.6, color: '#94a3b8' }}>
                    {t('browser.recommendation')}
                </p>
            </div>
        </div>
    );
}
