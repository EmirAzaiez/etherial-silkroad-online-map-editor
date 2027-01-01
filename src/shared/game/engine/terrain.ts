// @ts-nocheck
import * as THREE from 'three';
import '@/shared/game/engine/bvh'; // patches THREE for accelerated (BVH) raycasting
import { extractHeightmap } from '@/shared/game/parsers/mesh';
import { buildTerrainIndex } from '@/shared/game/engine/terrain-triangulation';

// Each region in Silkroad is 1920 game units wide (6 blocks * 16 tiles * 20 units)
const REGION_SIZE = 1920;
const GRID_SIZE = 97; // 6*16 + 1 vertices per side

/**
 * Creates a Three.js mesh from parsed terrain data for one region.
 * @param {object} meshData - Parsed .m file data
 * @param {number} regionX - Region X offset (centered)
 * @param {number} regionY - Region Y offset (centered)
 * @param {HTMLCanvasElement|null} textureCanvas - Composite texture canvas, or null for vertex-color fallback
 */
export function createTerrainMesh(meshData, regionX, regionY, textureCanvas = null) {
    const { heights, size } = extractHeightmap(meshData);

    const geometry = new THREE.PlaneGeometry(
        REGION_SIZE,
        REGION_SIZE,
        size - 1,
        size - 1, // 96 segments
    );

    // Rotate plane to be horizontal (XZ plane)
    geometry.rotateX(-Math.PI / 2);
    // The game's checkerboard diagonals instead of PlaneGeometry's uniform ones.
    geometry.setIndex(new THREE.BufferAttribute(buildTerrainIndex(size), 1));

    // Apply heightmap
    const positions = geometry.attributes.position.array;
    for (let i = 0; i < size * size; i++) {
        positions[i * 3 + 1] = heights[i]; // Y = height
    }

    // Mirror X axis (Silkroad uses opposite X convention)
    geometry.scale(-1, 1, 1);

    geometry.computeVertexNormals();
    geometry.attributes.position.needsUpdate = true;

    // BVH for fast cursor/collision raycasts (refit on edit via terrain-utils).
    geometry.computeBoundsTree();

    // Water detection for this region
    const hasWater = meshData.blocks.some((b) => b.waterType >= 0);

    let material;

    if (textureCanvas) {
        const texture = new THREE.CanvasTexture(textureCanvas);
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.colorSpace = THREE.SRGBColorSpace;

        material = new THREE.MeshLambertMaterial({
            map: texture,
            side: THREE.DoubleSide,
        });
    } else {
        // Fallback: color vertices by height
        const colors = new Float32Array(size * size * 3);
        let minH = Infinity,
            maxH = -Infinity;
        for (let i = 0; i < heights.length; i++) {
            if (heights[i] < minH) minH = heights[i];
            if (heights[i] > maxH) maxH = heights[i];
        }
        const range = maxH - minH || 1;

        for (let i = 0; i < size * size; i++) {
            const t = (heights[i] - minH) / range;
            colors[i * 3 + 0] = 0.15 + t * 0.45;
            colors[i * 3 + 1] = 0.35 + (1 - t) * 0.3;
            colors[i * 3 + 2] = 0.1 + t * 0.15;
        }

        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

        material = new THREE.MeshLambertMaterial({
            vertexColors: true,
            side: THREE.DoubleSide,
        });
    }

    const mesh = new THREE.Mesh(geometry, material);

    // Position in world space (negate X for Silkroad coordinate system)
    mesh.position.x = -regionX * REGION_SIZE;
    mesh.position.z = regionY * REGION_SIZE;

    mesh.userData = { regionX, regionY, hasWater, isTerrain: true };

    return mesh;
}

/**
 * GPU-accelerated terrain mesh with full-resolution tile textures.
 * Uses DataArrayTexture + custom shaders for pixel-perfect rendering.
 */
export function createTerrainMeshGPU(meshData, regionX, regionY, gpuData) {
    const { heights, size } = extractHeightmap(meshData);

    const geometry = new THREE.PlaneGeometry(REGION_SIZE, REGION_SIZE, size - 1, size - 1);
    geometry.rotateX(-Math.PI / 2);
    // The game's checkerboard diagonals instead of PlaneGeometry's uniform ones.
    geometry.setIndex(new THREE.BufferAttribute(buildTerrainIndex(size), 1));

    const positions = geometry.attributes.position.array;
    for (let i = 0; i < size * size; i++) {
        positions[i * 3 + 1] = heights[i];
    }
    geometry.scale(-1, 1, 1);
    geometry.computeVertexNormals();
    geometry.attributes.position.needsUpdate = true;

    // BVH for fast cursor/collision raycasts (refit on edit via terrain-utils).
    geometry.computeBoundsTree();

    // Build DataArrayTexture from GPU data
    const { arrayData, layerCount, indexMapData, brightnessData, texSize, gridSize, lightmapRGBA, lightmapSize } =
        gpuData;

    const tileTexArray = new THREE.DataArrayTexture(arrayData, texSize, texSize, layerCount);
    tileTexArray.format = THREE.RGBAFormat;
    tileTexArray.type = THREE.UnsignedByteType;
    tileTexArray.minFilter = THREE.LinearMipmapLinearFilter;
    tileTexArray.magFilter = THREE.LinearFilter;
    tileTexArray.wrapS = THREE.RepeatWrapping;
    tileTexArray.wrapT = THREE.RepeatWrapping;
    tileTexArray.generateMipmaps = true;
    tileTexArray.colorSpace = THREE.SRGBColorSpace;
    tileTexArray.needsUpdate = true;

    // Index map: 97×97 texture, each pixel = layer index (R8)
    const indexTex = new THREE.DataTexture(indexMapData, gridSize, gridSize, THREE.RedFormat, THREE.UnsignedByteType);
    indexTex.minFilter = THREE.NearestFilter;
    indexTex.magFilter = THREE.NearestFilter;
    indexTex.needsUpdate = true;

    // Brightness map: 97×97 texture (R8), sampled with LINEAR for smooth interpolation
    const brightTex = new THREE.DataTexture(
        brightnessData,
        gridSize,
        gridSize,
        THREE.RedFormat,
        THREE.UnsignedByteType,
    );
    brightTex.minFilter = THREE.LinearFilter;
    brightTex.magFilter = THREE.LinearFilter;
    brightTex.needsUpdate = true;

    // Baked lightmap from the .t file (512×512 RGBA). Falls back to a 1×1 white texture if missing.
    let lightTex;
    if (lightmapRGBA && lightmapSize > 0) {
        lightTex = new THREE.DataTexture(
            lightmapRGBA,
            lightmapSize,
            lightmapSize,
            THREE.RGBAFormat,
            THREE.UnsignedByteType,
        );
        lightTex.minFilter = THREE.LinearFilter;
        lightTex.magFilter = THREE.LinearFilter;
        lightTex.wrapS = THREE.ClampToEdgeWrapping;
        lightTex.wrapT = THREE.ClampToEdgeWrapping;
        lightTex.needsUpdate = true;
    } else {
        lightTex = new THREE.DataTexture(
            new Uint8Array([255, 255, 255, 255]),
            1,
            1,
            THREE.RGBAFormat,
            THREE.UnsignedByteType,
        );
        lightTex.needsUpdate = true;
    }

    const material = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: {
            uTileTextures: { value: tileTexArray },
            uIndexMap: { value: indexTex },
            uBrightnessMap: { value: brightTex },
            uLightmap: { value: lightTex },
            uGridSize: { value: gridSize }, // 97
            uTileCount: { value: gridSize - 1 }, // 96
            uFogColor: { value: new THREE.Color(0x1a1a2e) },
            uFogDensity: { value: 0.00008 },
        },
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.x = -regionX * REGION_SIZE;
    mesh.position.z = regionY * REGION_SIZE;
    mesh.userData = { regionX, regionY, hasWater: meshData.blocks.some((b) => b.waterType >= 0), isTerrain: true };

    return mesh;
}

const TERRAIN_VERT = /* glsl */ `
precision highp float;

in vec3 position;
in vec3 normal;
in vec2 uv;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat3 normalMatrix;

out vec2 vUv;
out vec3 vNormal;
out float vFogDepth;

void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vFogDepth = -mvPos.z;
  gl_Position = projectionMatrix * mvPos;
}
`;

const TERRAIN_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2DArray;
precision highp sampler2D;

uniform sampler2DArray uTileTextures;
uniform sampler2D uIndexMap;
uniform sampler2D uBrightnessMap;
uniform sampler2D uLightmap;
uniform float uGridSize;  // 97
uniform float uTileCount; // 96
uniform vec3 uFogColor;
uniform float uFogDensity;

in vec2 vUv;
in vec3 vNormal;
in float vFogDepth;

out vec4 fragColor;

// Sample tile texture at the correct layer with tiled UV
vec4 sampleTile(vec2 tiledUV, float layerIdx) {
  return texture(uTileTextures, vec3(tiledUV, layerIdx));
}

void main() {
  // Grid position in tile space (0 to 96)
  // vUv.y is flipped relative to grid Z: grid z=0 is at vUv.y=1
  vec2 gridPos = vec2(vUv.x * uTileCount, (1.0 - vUv.y) * uTileCount);

  // Clamp to valid range
  gridPos = clamp(gridPos, vec2(0.0), vec2(uTileCount));

  // Tile position and fractional position within tile
  vec2 tile0 = floor(gridPos);
  vec2 frac = gridPos - tile0;

  // Clamp tile corners to valid range
  float x0 = tile0.x;
  float z0 = tile0.y;
  float x1 = min(x0 + 1.0, uTileCount);
  float z1 = min(z0 + 1.0, uTileCount);

  // Fetch 4 corner texture indices from the index map
  // DataTexture pixel (px, py): UV = ((px+0.5)/width, (py+0.5)/height)
  float invGrid = 1.0 / uGridSize;
  float idxTL = texture(uIndexMap, vec2((x0 + 0.5) * invGrid, (z0 + 0.5) * invGrid)).r * 255.0;
  float idxTR = texture(uIndexMap, vec2((x1 + 0.5) * invGrid, (z0 + 0.5) * invGrid)).r * 255.0;
  float idxBL = texture(uIndexMap, vec2((x0 + 0.5) * invGrid, (z1 + 0.5) * invGrid)).r * 255.0;
  float idxBR = texture(uIndexMap, vec2((x1 + 0.5) * invGrid, (z1 + 0.5) * invGrid)).r * 255.0;

  // Tiled UV: texture repeats every 8 tiles
  vec2 tiledUV = gridPos / 8.0;

  // Sample textures for each corner
  vec4 colTL = sampleTile(tiledUV, idxTL);
  vec4 colTR = sampleTile(tiledUV, idxTR);
  vec4 colBL = sampleTile(tiledUV, idxBL);
  vec4 colBR = sampleTile(tiledUV, idxBR);

  // Bilinear blend
  vec4 color = mix(
    mix(colTL, colTR, frac.x),
    mix(colBL, colBR, frac.x),
    frac.y
  );

  // Subtle directional lighting (slight relief)
  vec3 lightDir = normalize(vec3(0.4, 0.8, 0.3));
  float NdotL = max(dot(vNormal, lightDir), 0.0);
  float lighting = 0.75 + 0.25 * NdotL;
  color.rgb *= lighting;

  // Baked lightmap from the .t file (stored top-down, so flip V).
  vec3 shadow = texture(uLightmap, vec2(vUv.x, 1.0 - vUv.y)).rgb;
  color.rgb *= shadow;

  // Fog (exponential squared, matching scene fog)
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  fogFactor = clamp(fogFactor, 0.0, 1.0);
  color.rgb = mix(color.rgb, uFogColor, fogFactor);

  // Linear → sRGB output (RawShaderMaterial doesn't do this automatically)
  color.rgb = pow(color.rgb, vec3(1.0 / 2.2));

  fragColor = vec4(color.rgb, 1.0);
}
`;

// Shared water materials (2 variants: water and ice)
let _waterMat = null;
let _iceMat = null;
function getWaterMaterial(isIce) {
    if (isIce) {
        if (!_iceMat) {
            _iceMat = new THREE.MeshLambertMaterial({
                color: 0xaaddff,
                transparent: true,
                opacity: 0.5,
                side: THREE.DoubleSide,
            });
        }
        return _iceMat;
    }
    if (!_waterMat) {
        _waterMat = new THREE.MeshLambertMaterial({
            color: 0x2288cc,
            transparent: true,
            opacity: 0.5,
            side: THREE.DoubleSide,
        });
    }
    return _waterMat;
}

/**
 * Creates water for a region — merges all water blocks into a single mesh
 * to minimize draw calls (1 draw call instead of up to 36).
 */
export function createWaterMesh(meshData, regionX, regionY) {
    const waterBlocks = meshData.blocks.filter((b) => b.waterType >= 0);
    if (waterBlocks.length === 0) return null;

    // Separate ice blocks from water blocks (different materials)
    const iceBlocks = waterBlocks.filter((b) => b.waterType === 1);
    const normalBlocks = waterBlocks.filter((b) => b.waterType !== 1);

    const group = new THREE.Group();
    const blockSize = REGION_SIZE / 6;

    // Helper: merge blocks into one geometry
    function mergeBlocks(blocks, isIce) {
        if (blocks.length === 0) return;
        const positions = [];
        const normals = [];
        const uvs = [];
        const indices = [];

        for (const block of blocks) {
            const cx = -(regionX * REGION_SIZE + block.xBlock * blockSize + blockSize / 2 - REGION_SIZE / 2);
            const cy = block.waterHeight;
            const cz = regionY * REGION_SIZE + block.zBlock * blockSize + blockSize / 2 - REGION_SIZE / 2;
            const hw = blockSize / 2;
            const baseIdx = positions.length / 3;

            // 4 vertices for a horizontal quad
            positions.push(cx - hw, cy, cz - hw, cx + hw, cy, cz - hw, cx + hw, cy, cz + hw, cx - hw, cy, cz + hw);
            normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
            uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
            indices.push(
                baseIdx,
                baseIdx + 1,
                baseIdx + 2,
                baseIdx,
                baseIdx + 2,
                baseIdx + 3,
                // Double-sided via reversed winding
                baseIdx,
                baseIdx + 2,
                baseIdx + 1,
                baseIdx,
                baseIdx + 3,
                baseIdx + 2,
            );
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);

        const mesh = new THREE.Mesh(geo, getWaterMaterial(isIce));
        mesh.userData = { isWater: true, regionX, regionY };
        group.add(mesh);
    }

    mergeBlocks(normalBlocks, false);
    mergeBlocks(iceBlocks, true);

    // Store per-block data on group for editor access
    group.userData._waterBlocks = waterBlocks.map((b) => ({
        xBlock: b.xBlock,
        zBlock: b.zBlock,
        waterType: b.waterType,
        waterHeight: b.waterHeight,
    }));

    return group;
}
