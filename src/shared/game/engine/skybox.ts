// @ts-nocheck
import * as THREE from 'three';
import { parseDDJ } from '@/shared/game/parsers/ddj';
import { readBinary, joinPath } from './fs';

/**
 * Silkroad-style skybox: a large inverted sphere with cloud texture
 * that follows the camera position.
 */

let _skyGroup = null;
let _skySphere = null;
let _cloudSphere = null;
let _glowSphere = null;

/**
 * Load skybox textures from Map/skybox/ and create the sky dome.
 * @param {THREE.Scene} scene
 * @param {string} mapDirPath - e.g. "C:/Users/.../VSRO_Client/Map"
 */
export async function loadSkybox(scene, mapDirPath) {
    // Remove old skybox if reloading
    if (_skyGroup) {
        scene.remove(_skyGroup);
        _skyGroup.traverse((c) => {
            if (c.geometry) c.geometry.dispose();
            if (c.material) c.material.dispose();
        });
        _skyGroup = null;
    }

    _skyGroup = new THREE.Group();
    _skyGroup.renderOrder = -1000; // render first (behind everything)

    const radius = 45000;

    // Load cloud texture
    let cloudTex = null;
    try {
        const cloudPath = joinPath(mapDirPath, 'skybox', 'cloud1.ddj');
        const buf = await readBinary(cloudPath);
        if (buf) cloudTex = ddjToTexture(buf);
    } catch {
        /* ignore */
    }

    // Load glow texture (sun glow)
    let glowTex = null;
    try {
        const glowPath = joinPath(mapDirPath, 'skybox', 'glow.ddj');
        const buf = await readBinary(glowPath);
        if (buf) glowTex = ddjToTexture(buf);
    } catch {
        /* ignore */
    }

    // Sky dome (gradient sphere)
    const skyGeo = new THREE.SphereGeometry(radius, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
            topColor: { value: new THREE.Color(0x4488cc) },
            bottomColor: { value: new THREE.Color(0xc8dde8) },
            horizonColor: { value: new THREE.Color(0xe8dcc8) },
            offset: { value: 0.0 },
            exponent: { value: 0.6 },
        },
        vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
        fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform vec3 horizonColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        // Blend: bottom -> horizon (at h=0) -> top
        if (h < 0.0) {
          float t = pow(clamp(-h, 0.0, 1.0), 0.5);
          gl_FragColor = vec4(mix(horizonColor, bottomColor, t), 1.0);
        } else {
          float t = pow(clamp(h + offset, 0.0, 1.0), exponent);
          gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
        }
      }
    `,
    });

    _skySphere = new THREE.Mesh(skyGeo, skyMat);
    _skyGroup.add(_skySphere);

    // Cloud layer (slightly smaller sphere with cloud texture)
    if (cloudTex) {
        cloudTex.wrapS = THREE.RepeatWrapping;
        cloudTex.wrapT = THREE.RepeatWrapping;
        cloudTex.repeat.set(3, 1.5);

        const cloudGeo = new THREE.SphereGeometry(radius * 0.95, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.55); // upper hemisphere only
        const cloudMat = new THREE.MeshBasicMaterial({
            map: cloudTex,
            side: THREE.BackSide,
            transparent: true,
            opacity: 0.35,
            depthWrite: false,
        });
        _cloudSphere = new THREE.Mesh(cloudGeo, cloudMat);
        _skyGroup.add(_cloudSphere);
    }

    // Glow layer (sun direction glow)
    if (glowTex) {
        const glowGeo = new THREE.PlaneGeometry(radius * 0.5, radius * 0.5);
        const glowMat = new THREE.MeshBasicMaterial({
            map: glowTex,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.25,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        _glowSphere = new THREE.Mesh(glowGeo, glowMat);
        // Position glow in sun direction
        _glowSphere.position
            .set(5000, 8000, 3000)
            .normalize()
            .multiplyScalar(radius * 0.85);
        _glowSphere.lookAt(0, 0, 0);
        _skyGroup.add(_glowSphere);
    }

    scene.add(_skyGroup);
    // Remove scene background color so sky shows through
    scene.background = null;

    return _skyGroup;
}

/**
 * Update skybox position to follow camera (call each frame).
 */
export function updateSkybox(camera) {
    if (!_skyGroup) return;
    _skyGroup.position.copy(camera.position);
}

/**
 * Update skybox colors from environment profile data.
 */
export function updateSkyboxColors(skyTop, skyBottom, sunColor) {
    if (!_skySphere) return;
    const u = _skySphere.material.uniforms;
    u.topColor.value.setRGB(skyTop.r, skyTop.g, skyTop.b);
    // Horizon = blend of sky top and bottom
    u.horizonColor.value.setRGB(
        (skyTop.r + skyBottom.r) * 0.5,
        (skyTop.g + skyBottom.g) * 0.5,
        (skyTop.b + skyBottom.b) * 0.5,
    );
    u.bottomColor.value.setRGB(skyBottom.r, skyBottom.g, skyBottom.b);

    // Tint glow to sun color
    if (_glowSphere) {
        _glowSphere.material.color.setRGB(sunColor.r, sunColor.g, sunColor.b);
    }
}

/**
 * Animate cloud rotation (call with delta).
 */
export function animateSkybox(delta) {
    if (_cloudSphere) {
        _cloudSphere.rotation.y += delta * 0.003; // slow cloud rotation
    }
}

/**
 * Remove skybox from scene.
 */
export function disposeSkybox(scene) {
    if (_skyGroup) {
        scene.remove(_skyGroup);
        _skyGroup.traverse((c) => {
            if (c.geometry) c.geometry.dispose();
            if (c.material) {
                if (c.material.map) c.material.map.dispose();
                c.material.dispose();
            }
        });
        _skyGroup = null;
        _skySphere = null;
        _cloudSphere = null;
        _glowSphere = null;
    }
}

/** Convert DDJ buffer to THREE.CanvasTexture */
function ddjToTexture(buffer) {
    const { width, height, rgba } = parseDDJ(buffer);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const imageData = new ImageData(
        new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength),
        width,
        height,
    );
    ctx.putImageData(imageData, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
