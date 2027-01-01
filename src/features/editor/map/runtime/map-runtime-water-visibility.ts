// @ts-nocheck

export function createMapRuntimeWaterVisibilityController({ loader, store }) {
    let waterHidden = false;

    function setWaterHidden(hidden) {
        waterHidden = hidden;
        store.setWaterHidden(hidden);
        for (const [, data] of loader.loadedRegions) {
            if (data?.water) data.water.visible = !hidden;
        }
    }

    function isWaterHidden() {
        return waterHidden;
    }

    return {
        isWaterHidden,
        setWaterHidden,
    };
}
