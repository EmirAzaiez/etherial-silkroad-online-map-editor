// @ts-nocheck
import * as THREE from 'three';
import { parseBSR } from '@/shared/game/parsers/bsr';
import { parseBMS } from '@/shared/game/parsers/bms';

export async function loadMapRuntimeWalkCharacter(loader, walkControls) {
    try {
        const charPaths = ['res/char/china/chinawoman_assassin.bsr', 'res/char/china/chinaman_warrior.bsr'];

        for (const charPath of charPaths) {
            if (!loader.dataIndex.has(charPath)) continue;

            const buffer = await loader.objectLoader._readFile(charPath);
            if (!buffer) continue;

            const bsrData = parseBSR(buffer);
            if (bsrData.meshPaths.length === 0) continue;

            const materialMap = await loader.objectLoader._buildMaterialMap(bsrData.materialPaths);
            const meshData = [];

            for (const meshPath of bsrData.meshPaths) {
                const bmsBuffer = await loader.objectLoader._readFile(meshPath);
                if (!bmsBuffer) continue;

                try {
                    const bmsData = parseBMS(bmsBuffer);
                    if (bmsData.vertexCount === 0) continue;

                    const geometry = new THREE.BufferGeometry();
                    geometry.setAttribute('position', new THREE.BufferAttribute(bmsData.positions, 3));
                    geometry.setAttribute('normal', new THREE.BufferAttribute(bmsData.normals, 3));
                    geometry.setAttribute('uv', new THREE.BufferAttribute(bmsData.uvs, 2));
                    geometry.setIndex(new THREE.BufferAttribute(bmsData.indices, 1));

                    const ddjPath = materialMap.get((bmsData.material || '').toLowerCase()) || null;
                    const material = await loader.objectLoader._getMaterial(ddjPath);
                    meshData.push({ geometry, material });
                } catch (error) {
                    console.warn(`[Walk] BMS error: ${meshPath}`, error.message);
                }
            }

            if (meshData.length > 0) {
                walkControls.setCharacterModel(meshData);
                console.log(`[Walk] Character loaded: ${charPath} (${meshData.length} meshes)`);
                return;
            }
        }

        console.log('[Walk] No character BSR found, using placeholder');
    } catch (error) {
        console.warn('[Walk] Character load failed:', error.message);
    }
}
