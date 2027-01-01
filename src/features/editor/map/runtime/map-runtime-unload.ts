// @ts-nocheck
export function unloadMapRuntimeTerrain(loader) {
    if (!loader || !loader.scene) return;

    for (const [key, data] of loader.loadedRegions) {
        const [rx, ry] = key.split(',').map(Number);

        if (data.terrain) {
            loader.scene.remove(data.terrain);
            data.terrain.geometry.dispose();
            const material = data.terrain.material;
            if (material.map) material.map.dispose();
            if (material.uniforms) {
                if (material.uniforms.uTileTextures?.value) material.uniforms.uTileTextures.value.dispose();
                if (material.uniforms.uIndexMap?.value) material.uniforms.uIndexMap.value.dispose();
                if (material.uniforms.uBrightnessMap?.value) material.uniforms.uBrightnessMap.value.dispose();
            }
            material.dispose();
        }

        if (data.water) {
            loader.scene.remove(data.water);
            data.water.traverse((child) => {
                if (child.geometry) child.geometry.dispose();
                if (child.material) child.material.dispose();
            });
        }

        loader.objectLoader?.unloadRegionObjects(rx, ry);
    }

    loader.loadedRegions.clear();
    if (loader._preservedRegions) loader._preservedRegions.clear();
    if (loader.loading) loader.loading.clear();
    if (loader.failedRegions) loader.failedRegions.clear();
}
