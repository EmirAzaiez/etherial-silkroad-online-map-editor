// @ts-nocheck
export function buildObjectToolFolderOptions(state, filteredEntries) {
    const prefix = state.folderFilter.length > 0 ? `${state.folderFilter.join('/')}/` : '';
    const subFolders = new Map();

    for (const entry of filteredEntries) {
        const rest = entry.path.substring(prefix.length);
        const slashIdx = rest.indexOf('/');
        if (slashIdx > 0) {
            const folder = rest.substring(0, slashIdx);
            subFolders.set(folder, (subFolders.get(folder) || 0) + 1);
        }
    }

    return [...subFolders.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }));
}

export function getFilteredObjectToolEntries(state, loader, objectAddModalStore) {
    const objectInfoMap = loader.objectLoader.objectInfoMap;
    if (!objectInfoMap) return [];

    const searchText = (objectAddModalStore.getState().searchText || '').toLowerCase();
    const folderPrefix = state.folderFilter.length > 0 ? `${state.folderFilter.join('/')}/` : '';
    const dataIndex = loader.objectLoader.dataIndex;
    const entries = [];

    for (const [objID, info] of objectInfoMap) {
        const pathStr = info.path || '';
        if (dataIndex && !dataIndex.get(pathStr)) continue;
        if (folderPrefix && !pathStr.startsWith(folderPrefix)) continue;
        if (searchText && !String(objID).includes(searchText) && !pathStr.includes(searchText)) continue;
        if (state.collisionFilterOn) {
            const cached = loader.objectLoader._collisionInfoCache.get(objID);
            if (!cached || !cached.hasCollision) continue;
        }
        entries.push({ objID, path: pathStr });
    }

    return entries;
}

export function syncObjectToolAddEntries(state, objectAddModalStore, entries, countTextOverride = null) {
    objectAddModalStore.getState().setUiState({
        entries: entries.map((entry) => ({
            objID: entry.objID,
            name: entry.path
                .split('/')
                .pop()
                .replace(/\.[^.]+$/, ''),
            path: entry.path,
            selected: entry.objID === state.selectedAddObjID,
        })),
        countText: countTextOverride || `${entries.length} object${entries.length !== 1 ? 's' : ''}`,
        folderFilter: [...state.folderFilter],
        folderOptions: buildObjectToolFolderOptions(state, entries),
        selectedObjID: state.selectedAddObjID,
    });
}

export function refreshObjectToolList(state, loader, objectAddModalStore) {
    syncObjectToolAddEntries(
        state,
        objectAddModalStore,
        getFilteredObjectToolEntries(state, loader, objectAddModalStore),
    );
}

export function setObjectToolSearch(state, objectAddModalStore, refreshObjectList, value) {
    objectAddModalStore.getState().setUiState({ searchText: value });
    clearTimeout(state.addSearchTimer);
    state.addSearchTimer = setTimeout(() => refreshObjectList(), 150);
}

export function setObjectToolFolderFilter(state, refreshObjectList, nextFilter) {
    state.folderFilter = [...nextFilter];
    refreshObjectList();
}

export function pushObjectToolFolder(state, refreshObjectList, folder) {
    state.folderFilter.push(folder);
    refreshObjectList();
}

export async function startObjectToolCollisionScan(
    state,
    loader,
    objectAddModalStore,
    refreshObjectList,
    syncAddObjectMeta,
) {
    state.collisionScanRunning = true;
    syncAddObjectMeta({ collisionScanRunning: true });
    const objectInfoMap = loader.objectLoader.objectInfoMap;
    if (!objectInfoMap) {
        state.collisionScanRunning = false;
        syncAddObjectMeta({ collisionScanRunning: false });
        return;
    }

    const ids = [...objectInfoMap.keys()];
    const batchSize = 50;
    for (let i = 0; i < ids.length; i += batchSize) {
        const batch = ids.slice(i, i + batchSize);
        await Promise.all(batch.map((id) => loader.objectLoader.getBSRCollisionInfo(id)));
        if (state.collisionFilterOn) {
            refreshObjectList();
            objectAddModalStore.getState().setUiState({
                countText: `Scanning... ${Math.min(i + batchSize, ids.length)}/${ids.length}`,
            });
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    state.collisionScanDone = true;
    state.collisionScanRunning = false;
    syncAddObjectMeta({ collisionScanDone: true, collisionScanRunning: false });
    if (state.collisionFilterOn) refreshObjectList();
}

export function toggleObjectToolCollisionOnly(
    state,
    loader,
    objectAddModalStore,
    refreshObjectList,
    syncAddObjectMeta,
) {
    state.collisionFilterOn = !state.collisionFilterOn;
    syncAddObjectMeta({ collisionOnly: state.collisionFilterOn });
    if (state.collisionFilterOn && !state.collisionScanDone && !state.collisionScanRunning) {
        startObjectToolCollisionScan(state, loader, objectAddModalStore, refreshObjectList, syncAddObjectMeta);
        return;
    }
    refreshObjectList();
}
