// @ts-nocheck

export function createMapRuntimeObjectVisibilityController({ loader, store }) {
    let objectsHidden = false;

    function setObjectsHidden(hidden) {
        objectsHidden = hidden;
        store.setObjectsHidden(hidden);
        for (const [, group] of loader.objectLoader.regionObjects) {
            group.visible = !hidden;
        }
    }

    function isObjectsHidden() {
        return objectsHidden;
    }

    return {
        isObjectsHidden,
        setObjectsHidden,
    };
}
