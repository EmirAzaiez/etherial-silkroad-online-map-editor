import { useEffect } from 'react';
import BrowserCompatibilityGate from '@/components/browser/BrowserCompatibilityGate';
import WelcomeModal from '@/components/welcome/WelcomeModal';
import UpdateNotice from '@/components/updates/UpdateNotice';
import EditorToolbar from '@/components/editor/panels/EditorToolbar';
import KeyTooltip from '@/components/editor/panels/KeyTooltip';
import MinimapFloat from '@/components/editor/panels/MinimapFloat';
import MapRuntimeModals from '@/components/editor/panels/MapRuntimeModals';
import StatusBar from '@/components/editor/panels/StatusBar';
import ContextPanel from '@/components/editor/panels/ContextPanel';
import ComposerPanel from '@/components/editor/panels/ComposerPanel';
import Crosshair from '@/components/editor/panels/Crosshair';
import ObjectEditorPanel from '@/components/editor/panels/ObjectEditorPanel';
import MultiObjectPanel from '@/components/editor/panels/MultiObjectPanel';
import ObjectToolModals from '@/components/editor/panels/ObjectToolModals';
import RegionObjectListPanel from '@/components/editor/panels/RegionObjectListPanel';
import MapDebugPanel from '@/components/editor/panels/MapDebugPanel';
import TerrainToolModals from '@/components/editor/panels/TerrainToolModals';
import MapAuxEditorHost from '@/features/editor/map/runtime/MapAuxEditorHost';
import MapEditorRuntime from '@/features/editor/map/runtime/MapEditorRuntime';

export default function App() {
    useEffect(() => {
        // Re-open the client folder picked in a previous session, if the browser
        // still holds permission for the handle. Upstream this lived in the
        // route layout; here it is the app's only mount-time side effect.
        import('@/shared/game/engine/fs').then(({ tryRestoreHandle }: any) => tryRestoreHandle());
    }, []);

    return (
        <>
            <WelcomeModal />
            <UpdateNotice />
            <BrowserCompatibilityGate>
                <MapEditorRuntime>
                    <EditorToolbar />
                    <ContextPanel modes={['object', 'terrain', 'shadow', 'water', 'navmesh', 'env', 'region']} />
                    <ComposerPanel />
                    <Crosshair />
                    <ObjectEditorPanel />
                    <MultiObjectPanel />
                    <ObjectToolModals />
                    <RegionObjectListPanel />
                    <TerrainToolModals />
                    <MapDebugPanel />
                    <MapAuxEditorHost />
                    <MinimapFloat />
                    <KeyTooltip />
                    <MapRuntimeModals />
                    <StatusBar />
                </MapEditorRuntime>
            </BrowserCompatibilityGate>
        </>
    );
}
