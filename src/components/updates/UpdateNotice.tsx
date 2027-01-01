import { useEffect, useState } from 'react';
import { useT } from '@/shared/i18n/i18n';
import { checkForUpdate, type UpdateInfo } from '@/shared/platform/updates';

type Phase = 'idle' | 'installing' | 'failed';

/**
 * A quiet bar offering the new version when one is published. It is a no-op in
 * the browser build, where checkForUpdate always resolves to null.
 */
export default function UpdateNotice() {
    const t = useT();
    const [update, setUpdate] = useState<UpdateInfo | null>(null);
    const [phase, setPhase] = useState<Phase>('idle');
    const [dismissed, setDismissed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        void checkForUpdate().then((found) => {
            if (!cancelled) setUpdate(found);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    if (!update || dismissed) return null;

    const install = async () => {
        setPhase('installing');
        try {
            await update.install();
        } catch {
            setPhase('failed');
        }
    };

    return (
        <div
            id="update-notice"
            style={{
                position: 'fixed',
                left: '50%',
                bottom: 24,
                transform: 'translateX(-50%)',
                zIndex: 99998,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                padding: '11px 14px 11px 18px',
                borderRadius: 12,
                border: '1px solid rgba(150, 120, 220, 0.45)',
                background: 'rgba(15, 23, 42, 0.97)',
                boxShadow: '0 18px 50px rgba(0, 0, 0, 0.45)',
                color: '#e2e8f0',
                fontSize: 14,
            }}
        >
            <span>
                {phase === 'failed'
                    ? t('updates.failed')
                    : t('updates.available').replace('{version}', update.version)}
            </span>
            <button
                type="button"
                id="btn-update-install"
                onClick={install}
                disabled={phase === 'installing'}
                style={{
                    padding: '8px 14px',
                    borderRadius: 9,
                    border: '1px solid rgba(150, 120, 220, 0.5)',
                    background: 'rgba(120, 90, 200, 0.25)',
                    color: '#c4b5fd',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: phase === 'installing' ? 'default' : 'pointer',
                    opacity: phase === 'installing' ? 0.6 : 1,
                }}
            >
                {phase === 'installing' ? t('updates.installing') : t('updates.install')}
            </button>
            <button
                type="button"
                onClick={() => setDismissed(true)}
                aria-label={t('updates.later')}
                style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#64748b',
                    fontSize: 13,
                    cursor: 'pointer',
                }}
            >
                {t('updates.later')}
            </button>
        </div>
    );
}
