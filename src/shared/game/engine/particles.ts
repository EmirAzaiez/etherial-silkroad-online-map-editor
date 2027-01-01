// @ts-nocheck
/**
 * Particle system for EFP effects — billboard quads via InstancedBufferGeometry.
 *
 * Silkroad uses Direct3D 9 RenderPlate (camera-facing textured quads).
 * D3D9 blend states are mapped 1:1 to Three.js CustomBlending factors.
 * Texture stage 0 operation (MODULATE, MODULATE2X, ADD) is respected.
 */
import * as THREE from 'three';

// ─── D3D9 → Three.js Blend Factor Mapping ───

const D3DBLEND_TO_THREE = {
    1: THREE.ZeroFactor, // D3DBLEND_ZERO
    2: THREE.OneFactor, // D3DBLEND_ONE
    3: THREE.SrcColorFactor, // D3DBLEND_SRCCOLOR
    4: THREE.OneMinusSrcColorFactor, // D3DBLEND_INVSRCCOLOR
    5: THREE.SrcAlphaFactor, // D3DBLEND_SRCALPHA
    6: THREE.OneMinusSrcAlphaFactor, // D3DBLEND_INVSRCALPHA
    7: THREE.DstAlphaFactor, // D3DBLEND_DESTALPHA
    8: THREE.OneMinusDstAlphaFactor, // D3DBLEND_INVDESTALPHA
    9: THREE.DstColorFactor, // D3DBLEND_DESTCOLOR
    10: THREE.OneMinusDstColorFactor, // D3DBLEND_INVDESTCOLOR
};

// D3DTEXTUREOP values
const D3DTOP_MODULATE = 4;
const D3DTOP_MODULATE2X = 5;
const D3DTOP_MODULATE4X = 6;
const D3DTOP_ADD = 7;

// ─── Shared Fallback Texture (very subtle white dot) ───

let _fallbackTexture = null;
function getFallbackTexture() {
    if (_fallbackTexture) return _fallbackTexture;
    const size = 32;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.3)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    _fallbackTexture = new THREE.CanvasTexture(c);
    return _fallbackTexture;
}

// ─── Keyframe Interpolation ───

function sampleBlendFloat(blend, t) {
    if (!blend || blend.keys.length === 0) return 1;
    if (blend.keys.length === 1) return blend.keys[0].value;
    const sampleTime = blend.begin + t * (blend.end - blend.begin);
    const keys = blend.keys;
    if (sampleTime <= keys[0].time) return keys[0].value;
    if (sampleTime >= keys[keys.length - 1].time) return keys[keys.length - 1].value;
    for (let i = 0; i < keys.length - 1; i++) {
        if (sampleTime >= keys[i].time && sampleTime <= keys[i + 1].time) {
            const range = keys[i + 1].time - keys[i].time;
            const frac = range > 0 ? (sampleTime - keys[i].time) / range : 0;
            return keys[i].value + (keys[i + 1].value - keys[i].value) * frac;
        }
    }
    return keys[keys.length - 1].value;
}

function sampleBlendColor(blend, t) {
    if (!blend || blend.keys.length === 0) return { r: 255, g: 255, b: 255 };
    if (blend.keys.length === 1) return blend.keys[0].value;
    const sampleTime = blend.begin + t * (blend.end - blend.begin);
    const keys = blend.keys;
    if (sampleTime <= keys[0].time) return keys[0].value;
    if (sampleTime >= keys[keys.length - 1].time) return keys[keys.length - 1].value;
    for (let i = 0; i < keys.length - 1; i++) {
        if (sampleTime >= keys[i].time && sampleTime <= keys[i + 1].time) {
            const range = keys[i + 1].time - keys[i].time;
            const f = range > 0 ? (sampleTime - keys[i].time) / range : 0;
            const a = keys[i].value,
                b = keys[i + 1].value;
            return { r: a.r + (b.r - a.r) * f, g: a.g + (b.g - a.g) * f, b: a.b + (b.b - a.b) * f };
        }
    }
    return keys[keys.length - 1].value;
}

function sampleBlendAlpha(blend, t) {
    if (!blend || blend.keys.length === 0) return 255;
    return sampleBlendFloat(blend, t);
}

// ─── Billboard Quad Shaders ───

// uTexMul: 1.0 = MODULATE, 2.0 = MODULATE2X, 4.0 = MODULATE4X
// uTexAdd: 0.0 = multiply mode, 1.0 = ADD mode (texture + diffuse)
const _billboardVS = `
  attribute vec3 instancePos;
  attribute vec4 instanceColor;
  attribute float instanceScale;
  attribute float instanceFrame;

  uniform float uFrameCols;
  uniform float uFrameRows;
  uniform float uBillboard;

  varying vec2 vUv;
  varying vec4 vColor;

  void main() {
    vColor = instanceColor;

    // Sprite sheet UV: select the correct frame tile
    if (uFrameCols > 1.0 || uFrameRows > 1.0) {
      float col = mod(instanceFrame, uFrameCols);
      float row = floor(instanceFrame / uFrameCols);
      float fw = 1.0 / uFrameCols;
      float fh = 1.0 / uFrameRows;
      vUv = vec2(
        (col + uv.x) * fw,
        1.0 - (row + 1.0 - uv.y) * fh
      );
    } else {
      vUv = uv;
    }

    if (uBillboard > 0.5) {
      // Billboard: camera-facing quad
      vec4 viewCenter = modelViewMatrix * vec4(instancePos, 1.0);
      vec2 corner = position.xy; // -0.5 to 0.5
      viewCenter.xy += corner * instanceScale;
      gl_Position = projectionMatrix * viewCenter;
    } else {
      // Mesh: world-space placement (fire meshes, etc.)
      vec3 pos = instancePos + position * instanceScale;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
  }
`;

const _billboardFS = `
  uniform sampler2D uTexture;
  uniform float uTexMul;
  uniform float uTexAdd;

  varying vec2 vUv;
  varying vec4 vColor;

  void main() {
    // Texture uses LinearSRGBColorSpace → GPU returns raw sRGB values (no decode).
    // vColor.rgb is also raw sRGB (colorGraph values / 255).
    // All math stays in gamma/sRGB space, matching D3D9's pipeline exactly.
    vec4 tex = texture2D(uTexture, vUv);

    // D3D9 texture stage: MODULATE = tex * diffuse, ADD = tex + diffuse
    vec4 col;
    if (uTexAdd > 0.5) {
      col = vec4(tex.rgb + vColor.rgb, tex.a * vColor.a);
    } else {
      col = tex * vColor * uTexMul;
      col.a = tex.a * vColor.a;
    }

    if (col.a < 0.01) discard;
    gl_FragColor = col;
  }
`;

// Shared unit quad geometry
let _quadGeom = null;
function getQuadGeometry() {
    if (_quadGeom) return _quadGeom;
    _quadGeom = new THREE.PlaneGeometry(1, 1);
    return _quadGeom;
}

// ─── Config Extraction from EFP StoredObject ───

function extractCommandsInto(config, commands) {
    for (const cmd of commands) {
        if (!cmd.hasData || !cmd.parameter) continue;
        switch (cmd.commandName) {
            case 'SetVelocity':
                if (!config.velocity) config.velocity = cmd.parameter.vector;
                break;
            case 'SetConeVel':
                if (!config.coneVelLeft) {
                    config.coneVelLeft = cmd.parameter.left;
                    config.coneVelRight = cmd.parameter.right;
                }
                break;
            case 'SetPosition':
            case 'SetSpherePos':
                if (!config.spawnOffset) config.spawnOffset = cmd.parameter.vector;
                break;
            case 'Force':
                config.forces.push(cmd.parameter.vector);
                break;
            case 'TextureSlide':
                // Sprite sheet animation: left.x = cols, left.y = rows, left.z = speed
                if (cmd.parameter.left) {
                    config.frameCols = Math.max(1, Math.round(cmd.parameter.left.x || 1));
                    config.frameRows = Math.max(1, Math.round(cmd.parameter.left.y || 1));
                    config.frameSpeed = cmd.parameter.left.z || 1;
                }
                break;
        }
    }
}

export function extractEmitterConfig(obj, rootScale) {
    const config = {
        name: obj.name || '',
        maxParticles: 50,
        minParticles: 0,
        burstRate: 0,
        spawnRate: 10,
        startDelay: 0,
        isLooping: false,
        particleLifetimeMin: 1.0,
        particleLifetimeMax: 2.0,
        velocity: null,
        coneVelLeft: null,
        coneVelRight: null,
        spawnOffset: null,
        forces: [],
        scaleGraphX: null,
        scaleGraphY: null,
        scaleGraphZ: null,
        colorGraph: null,
        alphaGraph: null,
        texturePath: null,
        // D3D9 blend states
        srcBlend: 5, // D3DBLEND_SRCALPHA
        dstBlend: 6, // D3DBLEND_INVSRCALPHA
        // D3D9 texture stage 0 operation
        srcTextureOP: D3DTOP_MODULATE,
        // Scale
        rootScale: rootScale || 1,
        hasScaleGraph: false,
        defaultScale: 1, // fallback when no ScaleGraph (mesh vertices are already in world units)
        // Sprite sheet (TextureSlide)
        frameCols: 1,
        frameRows: 1,
        frameSpeed: 1,
        // RenderMesh vs RenderPlate
        renderShape: 'RenderPlate',
        meshPath: null,
    };

    for (const ctrl of obj.controllers) {
        switch (ctrl.name) {
            case 'StaticEmit':
                if (ctrl.data) {
                    config.maxParticles = Math.min(ctrl.data.max || 50, 256);
                    config.minParticles = ctrl.data.minParticles || 0;
                    config.burstRate = ctrl.data.burstRate || 0;
                    config.spawnRate = ctrl.data.spawnRate || 0;
                    config.startDelay = (ctrl.data.min || 0) / 30.0;
                }
                break;
            case 'NormalTimeLoopLife':
                config.isLooping = true;
                break;
            case 'NormalTimeLife':
                config.isLooping = false;
                break;
            case 'ScaleGraph':
                if (ctrl.data) {
                    config.scaleGraphX = ctrl.data.blendScaleX;
                    config.scaleGraphY = ctrl.data.blendScaleY;
                    config.scaleGraphZ = ctrl.data.blendScaleZ;
                    config.hasScaleGraph = ctrl.data.blendScaleX?.keys.length > 0;
                }
                break;
            case 'DiffuseGraph':
                if (ctrl.data) {
                    config.alphaGraph = ctrl.data.blendAlpha;
                    config.colorGraph = ctrl.data.blendColor;
                }
                break;
            case 'Shape':
                if (ctrl.data?.renderShape) {
                    config.renderShape = ctrl.data.renderShape;
                }
                if (ctrl.data?.resource) {
                    config.srcBlend = ctrl.data.resource.srcBlend;
                    config.dstBlend = ctrl.data.resource.dstBlend;
                    config.srcTextureOP = ctrl.data.resource.srcTextureOP || D3DTOP_MODULATE;
                    for (const mesh of ctrl.data.resource.meshes) {
                        if (mesh.meshPath && !config.meshPath) {
                            config.meshPath = mesh.meshPath.replace(/\\/g, '/');
                        }
                        for (const tex of mesh.textures) {
                            if (tex && !config.texturePath) {
                                config.texturePath = tex.replace(/\\/g, '/');
                            }
                        }
                    }
                }
                break;
            case 'Program':
                if (ctrl.data?.sources) {
                    extractCommandsInto(config, ctrl.data.sources);
                }
                break;
        }
    }

    // Also check resource at root level
    if (!config.texturePath && obj.resource) {
        for (const mesh of obj.resource.meshes) {
            for (const tex of mesh.textures) {
                if (tex && !config.texturePath) {
                    config.texturePath = tex.replace(/\\/g, '/');
                }
            }
        }
        if (obj.resource.srcBlend) config.srcBlend = obj.resource.srcBlend;
        if (obj.resource.dstBlend) config.dstBlend = obj.resource.dstBlend;
        if (obj.resource.srcTextureOP) config.srcTextureOP = obj.resource.srcTextureOP;
    }

    // Lifetime from lifeTimeCommand
    if (obj.lifeTimeCommand?.hasData) {
        if (obj.lifeTimeCommand.commandName === 'NormalTimeLoop') config.isLooping = true;
        if (obj.lifeTimeCommand.commandName === 'NeverExtinct') config.isLooping = true;
    }

    // Derive particle lifetime from blend curves
    let lifetime = 0;
    if (config.alphaGraph && config.alphaGraph.end > 0) {
        lifetime = Math.max(lifetime, config.alphaGraph.end);
    }
    if (config.scaleGraphX && config.scaleGraphX.end > 0) {
        lifetime = Math.max(lifetime, config.scaleGraphX.end);
    }
    if (lifetime > 0) {
        config.particleLifetimeMin = lifetime * 0.8;
        config.particleLifetimeMax = lifetime * 1.2;
    } else {
        config.particleLifetimeMin = 0.8;
        config.particleLifetimeMax = 1.5;
    }

    // Emitter commands
    extractCommandsInto(config, obj.emitterCommands);
    // Program commands
    extractCommandsInto(config, obj.programCommands);

    return config;
}

// ─── ParticleEmitter (Billboard Quads via InstancedBufferGeometry) ───

const MAX_PARTICLES_CAP = 256;

export class ParticleEmitter {
    constructor(config, texture, meshGeometry) {
        this.config = config;
        this._elapsed = 0;
        this._spawnAccum = 0;
        this._alive = 0;
        this._disposed = false;

        const max = Math.min(config.maxParticles, MAX_PARTICLES_CAP);
        this._max = max;

        // Particle pool (structure of arrays)
        this._posX = new Float32Array(max);
        this._posY = new Float32Array(max);
        this._posZ = new Float32Array(max);
        this._velX = new Float32Array(max);
        this._velY = new Float32Array(max);
        this._velZ = new Float32Array(max);
        this._age = new Float32Array(max);
        this._lifetime = new Float32Array(max);

        // Pre-compute total force
        this._forceX = 0;
        this._forceY = 0;
        this._forceZ = 0;
        for (const f of config.forces) {
            this._forceX += f.x;
            this._forceY += f.y;
            this._forceZ += f.z;
        }

        // InstancedBufferGeometry — use mesh geometry for RenderMesh, quad for RenderPlate
        const isMesh = meshGeometry && config.renderShape === 'RenderMesh';
        this._isBillboard = !isMesh;
        const baseGeom = isMesh ? meshGeometry : getQuadGeometry();
        const geom = new THREE.InstancedBufferGeometry();
        geom.index = baseGeom.index;
        geom.setAttribute('position', baseGeom.getAttribute('position'));
        geom.setAttribute('uv', baseGeom.getAttribute('uv'));
        if (baseGeom.getAttribute('normal')) {
            geom.setAttribute('normal', baseGeom.getAttribute('normal'));
        }

        // Per-instance attributes
        this._instancePos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
        this._instancePos.setUsage(THREE.DynamicDrawUsage);
        this._instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
        this._instanceColor.setUsage(THREE.DynamicDrawUsage);
        this._instanceScale = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
        this._instanceScale.setUsage(THREE.DynamicDrawUsage);
        this._instanceFrame = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
        this._instanceFrame.setUsage(THREE.DynamicDrawUsage);

        geom.setAttribute('instancePos', this._instancePos);
        geom.setAttribute('instanceColor', this._instanceColor);
        geom.setAttribute('instanceScale', this._instanceScale);
        geom.setAttribute('instanceFrame', this._instanceFrame);
        // Start with 0 visible instances
        geom.instanceCount = 0;

        this._geom = geom;

        // D3D9 texture stage operation → shader uniform
        let texMul = 1.0;
        let texAdd = 0.0;
        if (config.srcTextureOP === D3DTOP_MODULATE2X) texMul = 2.0;
        else if (config.srcTextureOP === D3DTOP_MODULATE4X) texMul = 4.0;
        else if (config.srcTextureOP === D3DTOP_ADD) texAdd = 1.0;

        // D3D9 blend states → Three.js CustomBlending with exact factors
        const srcFactor = D3DBLEND_TO_THREE[config.srcBlend] || THREE.SrcAlphaFactor;
        const dstFactor = D3DBLEND_TO_THREE[config.dstBlend] || THREE.OneMinusSrcAlphaFactor;

        // Sprite sheet info
        this._totalFrames = config.frameCols * config.frameRows;
        this._frameSpeed = config.frameSpeed;

        // D3D9 samples textures as raw sRGB bytes — no color space conversion.
        // Three.js with SRGBColorSpace uses GL_SRGB8_ALPHA8 which forces sRGB→linear
        // decode on every sample (cannot be disabled in WebGL2).
        // Fix: set LinearSRGBColorSpace → Three.js uses GL_RGBA8 → no decode.
        // This keeps texture values in gamma/sRGB space, matching D3D9 exactly.
        // Clone to avoid mutating the shared texture cache.
        let tex = texture || getFallbackTexture();
        if (tex && tex.colorSpace !== THREE.LinearSRGBColorSpace) {
            tex = tex.clone();
            tex.colorSpace = THREE.LinearSRGBColorSpace;
            tex.needsUpdate = true;
        }

        this._mat = new THREE.ShaderMaterial({
            uniforms: {
                uTexture: { value: tex },
                uTexMul: { value: texMul },
                uFrameCols: { value: config.frameCols },
                uFrameRows: { value: config.frameRows },
                uBillboard: { value: this._isBillboard ? 1.0 : 0.0 },
                uTexAdd: { value: texAdd },
            },
            vertexShader: _billboardVS,
            fragmentShader: _billboardFS,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            side: THREE.DoubleSide,
            // Exact D3D9 blend equation: result = srcFactor * src + dstFactor * dst
            blending: THREE.CustomBlending,
            blendEquation: THREE.AddEquation,
            blendSrc: srcFactor,
            blendDst: dstFactor,
            // Alpha blending uses same factors
            blendSrcAlpha: srcFactor,
            blendDstAlpha: dstFactor,
        });

        this._mesh = new THREE.Mesh(geom, this._mat);
        this._mesh.frustumCulled = false;
        this._mesh.userData._particleEmitter = this;
    }

    getObject3D() {
        return this._mesh;
    }

    _spawnParticle() {
        if (this._alive >= this._max) return;
        const i = this._alive++;
        const cfg = this.config;

        // Position
        let px = 0,
            py = 0,
            pz = 0;
        if (cfg.spawnOffset) {
            px = cfg.spawnOffset.x + (Math.random() - 0.5) * 2;
            py = cfg.spawnOffset.y + (Math.random() - 0.5) * 2;
            pz = cfg.spawnOffset.z + (Math.random() - 0.5) * 2;
        }
        this._posX[i] = px;
        this._posY[i] = py;
        this._posZ[i] = pz;

        // Velocity
        let vx = 0,
            vy = 0,
            vz = 0;
        if (cfg.coneVelLeft) {
            const baseX = cfg.coneVelLeft.x;
            const baseY = cfg.coneVelLeft.y;
            const coneAngleDeg = cfg.coneVelLeft.z || 30;
            const coneAngle = (coneAngleDeg * Math.PI) / 180;
            const speed = Math.sqrt(baseX * baseX + baseY * baseY) || 1;

            const angle = Math.random() * coneAngle;
            const azimuth = Math.random() * Math.PI * 2;
            const sinA = Math.sin(angle);
            const cosA = Math.cos(angle);

            // Cone around up vector (0,1,0)
            vx = sinA * Math.cos(azimuth) * speed;
            vy = cosA * speed;
            vz = sinA * Math.sin(azimuth) * speed;

            if (Math.abs(baseX) > 0.01) {
                vx += baseX * (0.5 + Math.random() * 0.5);
            }
        } else if (cfg.velocity) {
            vx = cfg.velocity.x;
            vy = cfg.velocity.y;
            vz = cfg.velocity.z;
            const spread = 0.15;
            vx += (Math.random() - 0.5) * spread * Math.abs(vx || 1);
            vy += (Math.random() - 0.5) * spread * Math.abs(vy || 1);
            vz += (Math.random() - 0.5) * spread * Math.abs(vz || 1);
        }
        this._velX[i] = vx;
        this._velY[i] = vy;
        this._velZ[i] = vz;

        // Lifetime
        const ltMin = cfg.particleLifetimeMin;
        const ltMax = cfg.particleLifetimeMax;
        this._lifetime[i] = ltMin + Math.random() * (ltMax - ltMin);
        this._age[i] = 0;
    }

    _killParticle(i) {
        const last = this._alive - 1;
        if (i !== last) {
            this._posX[i] = this._posX[last];
            this._posY[i] = this._posY[last];
            this._posZ[i] = this._posZ[last];
            this._velX[i] = this._velX[last];
            this._velY[i] = this._velY[last];
            this._velZ[i] = this._velZ[last];
            this._age[i] = this._age[last];
            this._lifetime[i] = this._lifetime[last];
        }
        this._alive--;
    }

    update(delta) {
        if (this._disposed) return;

        this._elapsed += delta;
        const cfg = this.config;

        if (this._elapsed < (cfg.startDelay || 0)) return;

        // Spawn
        if (cfg.spawnRate > 0) {
            this._spawnAccum += cfg.spawnRate * delta;
            let toSpawn = Math.floor(this._spawnAccum);
            this._spawnAccum -= toSpawn;
            toSpawn = Math.min(toSpawn, this._max - this._alive);
            for (let s = 0; s < toSpawn; s++) this._spawnParticle();
        }
        if (this._alive < cfg.minParticles && cfg.burstRate > 0) {
            const toSpawn = Math.min(cfg.burstRate, this._max - this._alive);
            for (let s = 0; s < toSpawn; s++) this._spawnParticle();
        }

        // Update alive particles
        const posArr = this._instancePos.array;
        const colArr = this._instanceColor.array;
        const scaleArr = this._instanceScale.array;
        const hasForce = this._forceX !== 0 || this._forceY !== 0 || this._forceZ !== 0;

        // Scale: ScaleGraph values are in world units. Multiply by rootScale only.
        // When no ScaleGraph, use defaultScale * rootScale.
        const rs = cfg.rootScale;

        let i = 0;
        while (i < this._alive) {
            this._age[i] += delta;

            if (this._age[i] >= this._lifetime[i]) {
                this._killParticle(i);
                continue;
            }

            // Physics
            if (hasForce) {
                this._velX[i] += this._forceX * delta;
                this._velY[i] += this._forceY * delta;
                this._velZ[i] += this._forceZ * delta;
            }
            this._posX[i] += this._velX[i] * delta;
            this._posY[i] += this._velY[i] * delta;
            this._posZ[i] += this._velZ[i] * delta;

            const t = this._age[i] / this._lifetime[i];

            // Position
            const idx3 = i * 3;
            posArr[idx3] = this._posX[i];
            posArr[idx3 + 1] = this._posY[i];
            posArr[idx3 + 2] = this._posZ[i];

            // Scale: ScaleGraph key values ARE the size in world units.
            // No baseScale multiplication — that was double-counting.
            if (cfg.hasScaleGraph) {
                const sx = sampleBlendFloat(cfg.scaleGraphX, t);
                scaleArr[i] = Math.abs(sx) * rs;
            } else {
                scaleArr[i] = cfg.defaultScale * rs;
            }

            // Color / Alpha
            const idx4 = i * 4;
            if (cfg.colorGraph) {
                const c = sampleBlendColor(cfg.colorGraph, t);
                colArr[idx4] = c.r / 255;
                colArr[idx4 + 1] = c.g / 255;
                colArr[idx4 + 2] = c.b / 255;
            } else {
                colArr[idx4] = 1;
                colArr[idx4 + 1] = 1;
                colArr[idx4 + 2] = 1;
            }

            if (cfg.alphaGraph) {
                colArr[idx4 + 3] = sampleBlendAlpha(cfg.alphaGraph, t) / 255;
            } else {
                colArr[idx4 + 3] = 1.0 - t * 0.7;
            }

            // Sprite sheet frame index
            if (this._totalFrames > 1) {
                const frameArr = this._instanceFrame.array;
                frameArr[i] = Math.floor(t * this._totalFrames * this._frameSpeed) % this._totalFrames;
            }

            i++;
        }

        // Upload to GPU
        this._instancePos.needsUpdate = true;
        this._instanceColor.needsUpdate = true;
        this._instanceScale.needsUpdate = true;
        if (this._totalFrames > 1) this._instanceFrame.needsUpdate = true;
        this._geom.instanceCount = this._alive;
    }

    dispose() {
        this._disposed = true;
        this._geom.dispose();
        this._mat.dispose();
        if (this._mesh.parent) this._mesh.parent.remove(this._mesh);
    }
}

// ─── ParticleManager (Singleton) ───

class ParticleManagerClass {
    constructor() {
        this._emitters = new Set();
        this._scale = 935.0;
    }

    register(emitter) {
        this._emitters.add(emitter);
    }
    unregister(emitter) {
        this._emitters.delete(emitter);
    }
    setScale(s) {
        this._scale = s;
    }

    update(delta, camera = null) {
        for (const emitter of this._emitters) {
            const obj = emitter.getObject3D();
            if (emitter._disposed || !obj.parent) {
                emitter.dispose();
                this._emitters.delete(emitter);
                continue;
            }
            // Distance cull: skip the per-particle simulation + buffer re-upload
            // (and drawing) for emitters far from the camera. They're fogged out
            // well before this range, so freezing them is invisible. When the
            // camera returns they simply resume from their last state.
            if (camera) {
                obj.getWorldPosition(_emitterWorldPos);
                const farAway = _emitterWorldPos.distanceToSquared(camera.position) > _PARTICLE_CULL_DIST_SQ;
                obj.visible = !farAway;
                if (farAway) continue;
            }
            emitter.update(delta);
        }
    }

    clear() {
        for (const emitter of this._emitters) emitter.dispose();
        this._emitters.clear();
    }
}

export const particleManager = new ParticleManagerClass();

// ─── Factory: Create emitters from full EFP data ───

export function createEmittersFromEFP(efpData, textures, meshGeometries) {
    const emitters = [];
    const rootScale = efpData.rootScale || 1;

    function walk(obj) {
        const hasShape = obj.controllers.some((c) => c.name === 'Shape');
        const hasEmit = obj.controllers.some((c) => c.name === 'StaticEmit');

        if (hasShape && hasEmit) {
            const config = extractEmitterConfig(obj, rootScale);
            let tex = null;
            if (config.texturePath && textures) {
                const key = 'particles/' + config.texturePath.toLowerCase();
                tex = textures.get(key) || textures.get(config.texturePath.toLowerCase()) || null;
            }
            // Look up pre-loaded mesh geometry for RenderMesh effects
            let meshGeo = null;
            if (config.meshPath && meshGeometries) {
                const meshKey = 'particles/' + config.meshPath.toLowerCase();
                meshGeo = meshGeometries.get(meshKey) || meshGeometries.get(config.meshPath.toLowerCase()) || null;
            }
            const emitter = new ParticleEmitter(config, tex, meshGeo);
            emitter.sourceNode = obj;
            emitters.push(emitter);
        }

        for (const child of obj.children) walk(child);
    }

    walk(efpData.rootObject);
    return emitters;
}

// ─── Update function called from render loop ───

const _activeSprites = new Set();
export function registerParticleSprite(sprite) {
    _activeSprites.add(sprite);
}
export function unregisterParticleSprite(sprite) {
    _activeSprites.delete(sprite);
}

// Beyond this distance an emitter is essentially fully fogged out (scene fog
// density 0.00008), so its simulation can be frozen with no visible difference.
const _PARTICLE_CULL_DIST = 25000;
const _PARTICLE_CULL_DIST_SQ = _PARTICLE_CULL_DIST * _PARTICLE_CULL_DIST;
const _emitterWorldPos = new THREE.Vector3();

export function updateParticles(scene, delta, camera, renderer) {
    particleManager.update(delta, camera);

    // Legacy sprite system
    for (const sprite of _activeSprites) {
        const fx = sprite.userData._particleSprite;
        if (!fx) continue;
        if (!sprite.parent) {
            _activeSprites.delete(sprite);
            continue;
        }
        fx.time += delta;
        const pulse = 1 + Math.sin(fx.time * (fx.speed || 1.5)) * (fx.amplitude || 0.1);
        const s = fx.baseScale * pulse;
        sprite.scale.set(s, s, 1);
        if (fx.drift && fx.basePos) {
            const ds = fx.driftSpeed || 1;
            const da = fx.driftAmplitude || 2;
            sprite.position.x = fx.basePos.x + Math.sin(fx.time * ds) * da;
            sprite.position.y = fx.basePos.y + Math.sin(fx.time * ds * 0.7 + 1.3) * da * 0.5;
            sprite.position.z = fx.basePos.z + Math.cos(fx.time * ds * 0.9) * da;
        }
    }
}

// ─── Backward Compat Exports ───

export function extractEFPLayers(efpData) {
    const root = efpData.rootObject;
    const layers = [];
    function extractLayer(obj) {
        let texturePath = null;
        let srcBlend = 5,
            dstBlend = 6;
        if (obj.resource) {
            for (const mesh of obj.resource.meshes) {
                for (const tex of mesh.textures) {
                    if (tex && !texturePath) texturePath = tex.replace(/\\/g, '/');
                }
            }
            if (obj.resource.srcBlend) srcBlend = obj.resource.srcBlend;
            if (obj.resource.dstBlend) dstBlend = obj.resource.dstBlend;
        }
        for (const ctrl of obj.controllers) {
            if (ctrl.name === 'Shape' && ctrl.data?.resource) {
                for (const mesh of ctrl.data.resource.meshes) {
                    for (const tex of mesh.textures) {
                        if (tex && !texturePath) texturePath = tex.replace(/\\/g, '/');
                    }
                }
                if (ctrl.data.resource.srcBlend) srcBlend = ctrl.data.resource.srcBlend;
                if (ctrl.data.resource.dstBlend) dstBlend = ctrl.data.resource.dstBlend;
            }
        }
        let scale = 5,
            color = { r: 255, g: 255, b: 255 },
            alpha = 0.6;
        for (const ctrl of obj.controllers) {
            if (ctrl.name === 'ScaleGraph' && ctrl.data?.blendScaleX?.keys.length > 0) {
                let sum = 0;
                for (const k of ctrl.data.blendScaleX.keys) sum += Math.abs(k.value);
                scale = sum / ctrl.data.blendScaleX.keys.length;
            }
            if (ctrl.name === 'DiffuseGraph' && ctrl.data) {
                if (ctrl.data.blendColor?.keys.length > 0) {
                    let rS = 0,
                        gS = 0,
                        bS = 0;
                    for (const k of ctrl.data.blendColor.keys) {
                        rS += k.value.r;
                        gS += k.value.g;
                        bS += k.value.b;
                    }
                    color = {
                        r: rS / ctrl.data.blendColor.keys.length,
                        g: gS / ctrl.data.blendColor.keys.length,
                        b: bS / ctrl.data.blendColor.keys.length,
                    };
                }
                if (ctrl.data.blendAlpha?.keys.length > 0) {
                    let s = 0;
                    for (const k of ctrl.data.blendAlpha.keys) s += k.value;
                    alpha = s / ctrl.data.blendAlpha.keys.length / 255;
                }
            }
        }
        if (texturePath || scale > 1) {
            scale = Math.max(1, Math.min(scale, 60));
            layers.push({ texturePath, color, alpha, scale, srcBlend, dstBlend });
        }
        for (const child of obj.children) extractLayer(child);
    }
    extractLayer(root);
    if (layers.length === 0)
        layers.push({
            texturePath: null,
            color: { r: 255, g: 255, b: 255 },
            alpha: 0.6,
            scale: 5,
            srcBlend: 5,
            dstBlend: 6,
        });
    return layers;
}

export function extractEFPParams(efpData) {
    const layers = extractEFPLayers(efpData);
    let best = layers[0];
    for (const l of layers) if (l.scale > best.scale) best = l;
    return {
        texturePaths: layers.map((l) => l.texturePath).filter(Boolean),
        color: best.color,
        alpha: best.alpha,
        scale: best.scale,
        srcBlend: best.srcBlend,
        dstBlend: best.dstBlend,
    };
}

export function createParticleSprites() {
    return [];
}
export function createParticleSystem() {
    return null;
}
