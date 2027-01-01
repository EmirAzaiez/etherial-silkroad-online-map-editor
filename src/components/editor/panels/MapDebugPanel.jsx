'use client';

import GlassPanel from '../shared/GlassPanel';
import { useEditorStore } from '@/features/editor/shared/state/editor-store';
import { useMapRuntimeStore } from '@/features/editor/map/state/map-runtime-store';
import { useT } from '@/shared/i18n/i18n';
import { openExternal } from '@/shared/platform/open-external';
import { DISCORD_URL } from '@/shared/platform/links';

export default function MapDebugPanel() {
    const t = useT();
    const editorActive = useEditorStore((s) => s.editorActive);
    const activeWorkspace = useEditorStore((s) => s.activeWorkspace);
    const debugVisible = useEditorStore((s) => s.debugVisible);
    const setDebugVisible = useEditorStore((s) => s.setDebugVisible);
    const debugInfo = useMapRuntimeStore((s) => s.debugInfo);

    return (
        <GlassPanel
            id="debug-panel"
            title={t('mapEditor.debugPanel.title')}
            onClose={() => setDebugVisible(false)}
            headerId="debug-panel-header"
            bodyId="debug-panel-body"
            style={{
                position: 'absolute',
                bottom: 40,
                left: 12,
                zIndex: 50,
                minWidth: 200,
                userSelect: 'none',
                display: editorActive && activeWorkspace === 'map' && debugVisible ? '' : 'none',
            }}
        >
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.regionId')}:</span>{' '}
                <span id="dp-regionid">{debugInfo.regionID}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.region')}:</span>{' '}
                <span id="dp-regionxy">{debugInfo.regionXY}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.map')}:</span>{' '}
                <span id="dp-mappath">{debugInfo.mapPath}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.nvm')}:</span>{' '}
                <span id="dp-nvm">{debugInfo.nvm}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.localPos')}:</span>{' '}
                <span id="dp-localpos">{debugInfo.localPos}</span>
            </div>
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', margin: '4px 0' }} />
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.continent')}:</span>{' '}
                <span id="dp-continent">{debugInfo.continent}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.area')}:</span>{' '}
                <span id="dp-area">{debugInfo.area}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.climate')}:</span>{' '}
                <span id="dp-climate">{debugInfo.climate}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.battlefield')}:</span>{' '}
                <span id="dp-battlefield">{debugInfo.battlefield}</span>
            </div>
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', margin: '4px 0' }} />
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.zone')}:</span>{' '}
                <span id="dp-zone">{debugInfo.zone}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.music')}:</span>{' '}
                <span id="dp-music">{debugInfo.music}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.envProfile')}:</span>{' '}
                <span id="dp-envprofile">{debugInfo.envProfile}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.dayBgm')}:</span>{' '}
                <span id="dp-daybgm">{debugInfo.dayBGM}</span>
            </div>
            <div>
                <span className="dp-label">{t('mapEditor.debugPanel.nightBgm')}:</span>{' '}
                <span id="dp-nightbgm">{debugInfo.nightBGM}</span>
            </div>
            <div className="dp-community">
                <a
                    id="dp-discord"
                    href={DISCORD_URL}
                    className="dp-discord-btn"
                    onClick={(event) => {
                        event.preventDefault();
                        openExternal(DISCORD_URL);
                    }}
                >
                    &#127918; {t('mapEditor.debugPanel.discordNews')}
                </a>
            </div>
        </GlassPanel>
    );
}
