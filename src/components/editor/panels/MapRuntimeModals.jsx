'use client';

import MapImportHeightmapModal from './MapImportHeightmapModal';
import MapStartupConfigModal from './MapStartupConfigModal';

export default function MapRuntimeModals() {
    return (
        <>
            <MapStartupConfigModal />
            <MapImportHeightmapModal />
        </>
    );
}
