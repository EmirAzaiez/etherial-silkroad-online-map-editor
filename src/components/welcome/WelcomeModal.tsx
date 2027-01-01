import { useEffect, useState } from 'react';
import { useT } from '@/shared/i18n/i18n';
import { openExternal } from '@/shared/platform/open-external';
import { DISCORD_URL, DONATION_URL, ONLINE_VERSION_URL } from '@/shared/platform/links';

/**
 * Shown on every launch. It is Emir talking to whoever just opened the editor:
 * this build is free, anyone who charged for it was scamming, and here is where
 * to find the hosted edition, the Discord and the tip jar.
 */
export default function WelcomeModal() {
    const t = useT();
    const [open, setOpen] = useState(true);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open]);

    if (!open) return null;

    return (
        <div
            id="welcome-modal"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) setOpen(false);
            }}
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 100000,
                display: 'grid',
                placeItems: 'center',
                padding: 24,
                background: 'rgba(2, 6, 16, 0.72)',
                backdropFilter: 'blur(6px)',
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="welcome-modal-title"
                style={{
                    position: 'relative',
                    width: 'min(580px, 100%)',
                    maxHeight: 'calc(100vh - 48px)',
                    overflowY: 'auto',
                    background:
                        'radial-gradient(120% 90% at 0% 0%, rgba(150, 120, 220, 0.14), transparent 55%), rgba(15, 23, 42, 0.97)',
                    border: '1px solid rgba(148, 163, 184, 0.22)',
                    borderRadius: 20,
                    padding: '30px 30px 26px',
                    boxShadow: '0 22px 70px rgba(0, 0, 0, 0.45)',
                    color: '#e2e8f0',
                }}
            >
                <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label={t('welcome.close')}
                    style={{
                        position: 'absolute',
                        top: 14,
                        right: 14,
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        border: '1px solid rgba(148, 163, 184, 0.18)',
                        background: 'transparent',
                        color: '#94a3b8',
                        fontSize: 16,
                        lineHeight: 1,
                        cursor: 'pointer',
                    }}
                >
                    ×
                </button>

                <div
                    style={{
                        fontSize: 12,
                        letterSpacing: '0.12em',
                        textTransform: 'uppercase',
                        color: '#a78bfa',
                        marginBottom: 10,
                    }}
                >
                    {t('welcome.badge')}
                </div>
                <h1 id="welcome-modal-title" style={{ margin: 0, fontSize: 28, lineHeight: 1.15, color: '#f8fafc' }}>
                    {t('welcome.title')}
                </h1>

                <p style={{ margin: '16px 0 0', lineHeight: 1.65, fontSize: 15, color: '#e2e8f0' }}>
                    {t('welcome.intro')}
                </p>

                <p style={{ margin: '14px 0 0', lineHeight: 1.65, color: '#cbd5e1' }}>{t('welcome.free')}</p>

                <p style={{ margin: '14px 0 0', lineHeight: 1.65, color: '#cbd5e1' }}>
                    {t('welcome.paid')}{' '}
                    <a
                        href={ONLINE_VERSION_URL}
                        onClick={(event) => {
                            event.preventDefault();
                            openExternal(ONLINE_VERSION_URL);
                        }}
                        style={{ color: '#93c5fd', fontWeight: 600, whiteSpace: 'nowrap' }}
                    >
                        sromap.emir.dev
                    </a>
                </p>

                <p style={{ margin: '14px 0 0', lineHeight: 1.65, color: '#94a3b8' }}>{t('welcome.donation')}</p>

                <div
                    style={{
                        margin: '18px 0 0',
                        textAlign: 'right',
                        fontStyle: 'italic',
                        fontSize: 14,
                        letterSpacing: '0.02em',
                        color: '#a78bfa',
                    }}
                >
                    {t('welcome.signature')}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '20px 0 0' }}>
                    <ModalLinkButton
                        id="btn-welcome-online"
                        label={t('welcome.onlineVersion')}
                        url={ONLINE_VERSION_URL}
                        tone="primary"
                    />
                    <ModalLinkButton id="btn-welcome-discord" label={t('welcome.discord')} url={DISCORD_URL} />
                    <ModalLinkButton
                        id="btn-welcome-donate"
                        label={t('welcome.donate')}
                        url={DONATION_URL}
                        tone="violet"
                    />
                </div>

                <button
                    type="button"
                    id="btn-welcome-continue"
                    onClick={() => setOpen(false)}
                    style={{
                        display: 'block',
                        margin: '18px auto 0',
                        padding: 0,
                        border: 'none',
                        background: 'transparent',
                        color: '#64748b',
                        fontSize: 13,
                        cursor: 'pointer',
                    }}
                >
                    {t('welcome.continue')} →
                </button>
            </div>
        </div>
    );
}

const TONES = {
    primary: { border: 'rgba(59, 130, 246, 0.55)', background: 'rgba(37, 99, 235, 0.85)', color: '#f8fafc' },
    violet: { border: 'rgba(150, 120, 220, 0.5)', background: 'rgba(120, 90, 200, 0.18)', color: '#c4b5fd' },
    plain: { border: 'rgba(148, 163, 184, 0.22)', background: 'rgba(148, 163, 184, 0.08)', color: '#cbd5e1' },
};

function ModalLinkButton({
    id,
    label,
    url,
    tone = 'plain',
}: {
    id: string;
    label: string;
    url: string;
    tone?: keyof typeof TONES;
}) {
    const palette = TONES[tone];
    return (
        <button
            type="button"
            id={id}
            onClick={() => openExternal(url)}
            style={{
                flex: '1 1 150px',
                padding: '11px 14px',
                borderRadius: 10,
                border: `1px solid ${palette.border}`,
                background: palette.background,
                color: palette.color,
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
            }}
        >
            {label}
        </button>
    );
}
