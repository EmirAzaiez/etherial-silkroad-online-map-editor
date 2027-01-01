import * as THREE from 'three';
import { ensureDir, joinPath, writeBinary } from '@/shared/game/engine/fs';
import { buildDDJ } from '@/features/editor/map/runtime/world-editor-ddj';

/**
 * Mirror a row-major RGBA buffer left-to-right.
 *
 * The render is horizontally mirrored with respect to the map: SRO places
 * region rx at world X = -(rx - centerX) * regionSize, so the camera's right
 * (world +X) is LOW rx — west. A tile straight out of the render target
 * therefore has east on the left, and both the .ddj written for the client and
 * the composite drawn in the editor need it the other way round.
 */
function mirrorHorizontally(buffer: Uint8Array, size: number): Uint8Array {
    const out = new Uint8Array(buffer.length);
    for (let y = 0; y < size; y++) {
        const row = y * size * 4;
        for (let x = 0; x < size; x++) {
            const from = row + x * 4;
            const to = row + (size - 1 - x) * 4;
            out[to] = buffer[from];
            out[to + 1] = buffer[from + 1];
            out[to + 2] = buffer[from + 2];
            out[to + 3] = buffer[from + 3];
        }
    }
    return out;
}

export async function generateWorldEditorMinimap(editor) {
    if (!editor.renderer || !editor.loader.scene) {
        editor._setStatus('No renderer available');
        return;
    }
    if (!editor._selection) {
        editor._setStatus('Select a zone first');
        return;
    }
    if (editor._generating) return;
    editor._generating = true;

    const { x1, y1, x2, y2 } = editor._selection;
    const toRender = [];
    const toLoad = [];

    for (let ry = y1; ry <= y2; ry++) {
        for (let rx = x1; rx <= x2; rx++) {
            if (rx < 0 || ry < 0 || rx > 255 || ry > 127) continue;
            if (!editor.mapInfo.hasRegion(rx, ry)) continue;
            const key = `${rx},${ry}`;
            toRender.push({ rx, ry, key });
            if (!editor.loader.loadedRegions.has(key)) {
                toLoad.push({ rx, ry, key });
            }
        }
    }

    if (toRender.length === 0) {
        editor._setStatus('No MFO regions in selection');
        editor._generating = false;
        return;
    }

    const renderer = editor.renderer;
    const scene = editor.loader.scene;
    const regionSize = 1920;
    const renderTargetSize = 256;
    const tileSize = 32;

    const renderTarget = new THREE.WebGLRenderTarget(renderTargetSize, renderTargetSize);
    const half = regionSize / 2;
    const ortho = new THREE.OrthographicCamera(-half, half, half, -half, 1, 100000);
    ortho.up.set(0, 0, -1);

    // Everything below mutates the live scene — fog, lights, materials, helper
    // visibility. A throw between here and the restore used to leave the editor
    // with a black background, unlit objects and hidden helpers, and _generating
    // stuck true so the tool refused to run again. Captured before the try, put
    // back in the finally.
    const savedFog = scene.fog;
    const savedBackground = scene.background;
    const hiddenHelpers: { obj: THREE.Object3D; visible: boolean }[] = [];
    const savedLights: any[] = [];
    const savedTerrainFog: { mat: any; density: number }[] = [];
    const swappedObjectMaterials: { mesh: any; original: any; replacement: any }[] = [];
    const generated: { rx: number; ry: number }[] = [];
    let done = 0;
    let skipped = 0;

    try {
        scene.fog = null;
        scene.background = new THREE.Color(0x000000);

        // Hide helpers/overlays so they don't bleed into the minimap.
        scene.traverse((obj) => {
            const isHelper =
                obj instanceof THREE.GridHelper ||
                obj instanceof THREE.AxesHelper ||
                obj instanceof THREE.LineSegments ||
                obj instanceof THREE.Line ||
                (obj as any).isLineSegments ||
                (obj as any).isLine ||
                obj.name === 'brushPreview' ||
                obj.userData?.isHelper === true ||
                obj.userData?.isDebugGrid === true ||
                obj.userData?.isBrushPreview === true;
            if (isHelper && obj.visible) {
                hiddenHelpers.push({ obj, visible: obj.visible });
                obj.visible = false;
            }
        });

        // Override scene lights to a deterministic neutral-noon setup so the
        // minimap doesn't depend on the editor's current time-of-day cycle.
        scene.traverse((obj: any) => {
            if (obj.isAmbientLight) {
                savedLights.push({ obj, type: 'ambient', color: obj.color.clone(), intensity: obj.intensity });
                obj.color.setHex(0xffffff);
                obj.intensity = 0.6;
            } else if (obj.isDirectionalLight) {
                savedLights.push({
                    obj,
                    type: 'directional',
                    color: obj.color.clone(),
                    intensity: obj.intensity,
                    position: obj.position.clone(),
                });
                obj.color.setHex(0xffffff);
                obj.intensity = 1.0;
                obj.position.set(5000, 10000, 5000);
            } else if (obj.isHemisphereLight) {
                savedLights.push({
                    obj,
                    type: 'hemisphere',
                    skyColor: obj.color.clone(),
                    groundColor: obj.groundColor.clone(),
                    intensity: obj.intensity,
                });
                obj.color.setHex(0xffffff);
                obj.groundColor.setHex(0xcccccc);
                obj.intensity = 0.4;
            }
        });

        // Disable terrain shader fog (uFogDensity baked into RawShaderMaterial).
        // At ortho camera y=50000 the fog factor is ~1.0, painting everything dark blue.
        for (const data of editor.loader.loadedRegions.values()) {
            const mat = data?.terrain?.material;
            if (mat?.uniforms?.uFogDensity) {
                savedTerrainFog.push({ mat, density: mat.uniforms.uFogDensity.value });
                mat.uniforms.uFogDensity.value = 0;
            }
        }

        // Swap object materials to unlit MeshBasicMaterial so trees/structures aren't
        // darkened by lambertian shading from a top-down view (vertical surfaces have
        // horizontal normals → weak NdotL with overhead light). Unlit shows the full
        // texture color regardless of angle.
        scene.traverse((obj: any) => {
            if (!obj.isMesh || !obj.material) return;
            if (obj.userData?.isTerrain) return;
            const mat = obj.material;
            if (Array.isArray(mat)) return;
            if (!mat.isMeshLambertMaterial && !mat.isMeshStandardMaterial && !mat.isMeshPhongMaterial) {
                return;
            }
            const replacement = new THREE.MeshBasicMaterial({
                map: mat.map ?? null,
                color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
                side: mat.side,
                transparent: mat.transparent,
                alphaTest: mat.alphaTest,
                opacity: mat.opacity,
            });
            swappedObjectMaterials.push({ mesh: obj, original: mat, replacement });
            obj.material = replacement;
        });

        const compW = editor.rangeX * tileSize;
        const compH = editor.rangeY * tileSize;
        const compCanvas = document.createElement('canvas');
        compCanvas.width = compW;
        compCanvas.height = compH;
        const compCtx = compCanvas.getContext('2d');
        const seedComposite = editor._minimap?._compositeImage ?? editor.compositeImage;
        if (seedComposite) {
            compCtx.drawImage(seedComposite, 0, 0, compW, compH);
        } else {
            compCtx.fillStyle = '#000';
            compCtx.fillRect(0, 0, compW, compH);
        }

        const tmpCanvas = document.createElement('canvas');
        tmpCanvas.width = renderTargetSize;
        tmpCanvas.height = renderTargetSize;
        const tmpCtx = tmpCanvas.getContext('2d');

        const pixelBuffer = new Uint8Array(renderTargetSize * renderTargetSize * 4);

        editor._showLoader(`Loading regions: 0/${toLoad.length}...`);

        let loadCount = 0;
        for (const { rx, ry, key } of toLoad) {
            try {
                await editor.loader.loadRegion(rx, ry);
                const { worldX, worldZ } = editor.loader.regionWorldOffset(rx, ry);
                await editor.loader.objectLoader.loadRegionObjects(rx, ry, worldX, worldZ);
                // Newly loaded region: disable fog on its terrain material too.
                const data = editor.loader.loadedRegions.get(key);
                const mat = data?.terrain?.material;
                if (mat?.uniforms?.uFogDensity && mat.uniforms.uFogDensity.value !== 0) {
                    savedTerrainFog.push({ mat, density: mat.uniforms.uFogDensity.value });
                    mat.uniforms.uFogDensity.value = 0;
                }
            } catch (err) {
                console.warn(`[Minimap] Failed to load ${rx},${ry}:`, err.message);
            }
            loadCount++;
            if (loadCount % 5 === 0 || loadCount === toLoad.length) {
                editor._updateLoader(`Loading regions: ${loadCount}/${toLoad.length}...`);
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        }

        for (const { rx, ry } of toRender) {
            if (toLoad.some((item) => item.rx === rx && item.ry === ry)) continue;
            try {
                const { worldX, worldZ } = editor.loader.regionWorldOffset(rx, ry);
                await editor.loader.objectLoader.loadRegionObjects(rx, ry, worldX, worldZ);
            } catch {
                // Already loaded or failed.
            }
        }

        editor._updateLoader(`Generating minimap: 0/${toRender.length}...`);
        const minimapDir = joinPath(editor.loader.rootDirPath, 'Media', 'minimap');
        await ensureDir(minimapDir);
        const { centerX, centerY } = editor.loader._bounds;

        for (const { rx, ry, key } of toRender) {
            if (!editor.loader.loadedRegions.has(key)) {
                skipped++;
                continue;
            }

            const wx = -(rx - centerX) * regionSize;
            const wz = (ry - centerY) * regionSize;
            ortho.position.set(wx, 50000, wz);
            ortho.lookAt(wx, 0, wz);
            ortho.updateMatrixWorld(true);

            renderer.setRenderTarget(renderTarget);
            renderer.render(scene, ortho);
            renderer.setRenderTarget(null);
            renderer.readRenderTargetPixels(renderTarget, 0, 0, renderTargetSize, renderTargetSize, pixelBuffer);

            // Two axes, two different reasons:
            //  - rows: pixelBuffer row 0 is the bottom of the WebGL viewport,
            //    which with up=(0,0,-1) is world +Z (north). A tile is stored
            //    north-first, so the rows already sit the right way round.
            //  - columns: the render has east on the left (see
            //    mirrorHorizontally), so they have to be flipped.
            // The mirror is applied to the pixels, before the file is written —
            // it used to be applied only when drawing the editor's own preview,
            // which left every generated .ddj mirrored on disk and in game while
            // the editor showed it correctly.
            const oriented = mirrorHorizontally(pixelBuffer, renderTargetSize);

            const ddjBuffer = buildDDJ(renderTargetSize, renderTargetSize, oriented);
            await writeBinary(joinPath(minimapDir, `${rx}x${ry}.ddj`), ddjBuffer);
            generated.push({ rx, ry });

            const imageData = tmpCtx.createImageData(renderTargetSize, renderTargetSize);
            imageData.data.set(oriented);
            tmpCtx.putImageData(imageData, 0, 0);
            const cx = (rx - editor.minX) * tileSize;
            const cy = (editor.maxY - ry) * tileSize;
            compCtx.drawImage(tmpCanvas, cx, cy, tileSize, tileSize);

            done++;
            if (done % 10 === 0 || done === toRender.length) {
                editor._updateLoader(`Generating minimap: ${done}/${toRender.length}...`);
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        }

        editor.compositeImage = await createImageBitmap(compCanvas);
        if (editor._minimap) {
            if (
                editor._minimap._compositeImage &&
                editor._minimap._compositeImage !== editor.compositeImage &&
                editor._minimap._compositeImage.close
            ) {
                editor._minimap._compositeImage.close();
            }
            editor._minimap._compositeImage = editor.compositeImage;
            editor._minimap._texturesLoaded = true;
            editor._minimap.draw?.();

            // Re-read what was just written. Two things come out of it: the
            // preview stops being an in-memory picture that can disagree with
            // the files (an orientation bug would now be visible instead of
            // hidden), and refreshTiles re-saves the cached composite — without
            // it the next session loads the pre-generation cache and the new
            // tiles seem to have vanished.
            if (generated.length > 0 && editor._minimap.refreshTiles) {
                try {
                    await editor._minimap.refreshTiles(generated);
                } catch (err: any) {
                    console.warn('[Minimap] Could not refresh tiles from disk:', err?.message ?? err);
                }
            }
        }

        editor._setStatus(`Minimap: ${done} saved${skipped > 0 ? ` (${skipped} failed)` : ''}`);
        editor._selection = null;
        editor._draw();
    } catch (err: any) {
        console.error('[Minimap] Generation failed:', err);
        editor._setStatus(`Minimap failed after ${done} tile(s): ${err?.message ?? err}`);
    } finally {
        scene.fog = savedFog;
        scene.background = savedBackground;

        for (const { mat, density } of savedTerrainFog) {
            if (mat?.uniforms?.uFogDensity) mat.uniforms.uFogDensity.value = density;
        }

        for (const { mesh, original, replacement } of swappedObjectMaterials) {
            mesh.material = original;
            replacement.dispose();
        }

        for (const saved of savedLights) {
            const { obj, type } = saved;
            if (type === 'ambient') {
                obj.color.copy(saved.color);
                obj.intensity = saved.intensity;
            } else if (type === 'directional') {
                obj.color.copy(saved.color);
                obj.intensity = saved.intensity;
                obj.position.copy(saved.position);
            } else if (type === 'hemisphere') {
                obj.color.copy(saved.skyColor);
                obj.groundColor.copy(saved.groundColor);
                obj.intensity = saved.intensity;
            }
        }

        for (const { obj, visible } of hiddenHelpers) {
            obj.visible = visible;
        }

        renderTarget.dispose();

        // Regions loaded only to be photographed go back out of the scene.
        if (toLoad.length > 0) {
            editor._updateLoader('Cleaning up temporary regions...');
            for (const { rx, ry, key } of toLoad) {
                const data = editor.loader.loadedRegions.get(key);
                if (!data) continue;
                if (data.terrain) {
                    editor.loader.scene.remove(data.terrain);
                    data.terrain.geometry.dispose();
                    if (data.terrain.material.map) data.terrain.material.map.dispose();
                    data.terrain.material.dispose();
                }
                if (data.water) {
                    editor.loader.scene.remove(data.water);
                    data.water.traverse((child) => {
                        if (child.geometry) child.geometry.dispose();
                        if (child.material) child.material.dispose();
                    });
                }
                editor.loader.loadedRegions.delete(key);
                editor.loader.objectLoader.unloadRegionObjects(rx, ry);
            }
        }

        editor._hideLoader();
        editor._generating = false;
    }
}
