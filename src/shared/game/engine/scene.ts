// @ts-nocheck
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlyControls } from './flycontrols';
import { WalkControls } from './walkcontrols';

/**
 * Core Three.js scene setup for the map editor.
 * Supports both Orbit and Fly camera modes.
 */
export function createScene(canvas) {
    // Renderer
    const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x1a1a2e);

    // Scene
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1a1a2e, 0.00008);

    // Camera
    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 100000);
    camera.position.set(0, 2000, 3000);
    camera.lookAt(0, 0, 0);

    // Orbit Controls
    const orbitControls = new OrbitControls(camera, renderer.domElement);
    orbitControls.enableDamping = true;
    orbitControls.dampingFactor = 0.08;
    orbitControls.maxDistance = 50000;
    orbitControls.minDistance = 50;
    orbitControls.maxPolarAngle = Math.PI / 2.05;

    // Fly Controls (Minecraft-style with collision)
    const flyControls = new FlyControls(camera, canvas, scene);

    // Walk Controls (third-person WoW-style)
    const walkControls = new WalkControls(camera, canvas, scene);

    // Camera mode: 'orbit', 'fly', or 'walk'
    let cameraMode = 'fly';
    orbitControls.enabled = false;

    function setCameraMode(mode) {
        // Disable previous mode
        orbitControls.enabled = false;
        flyControls.enabled = true;
        if (cameraMode === 'walk') walkControls.disable();

        cameraMode = mode;

        if (mode === 'orbit') {
            orbitControls.enabled = true;
            flyControls.enabled = false;
            const dir = new THREE.Vector3();
            camera.getWorldDirection(dir);
            orbitControls.target.copy(camera.position).add(dir.multiplyScalar(2000));
            orbitControls.update();
        } else if (mode === 'walk') {
            flyControls.enabled = false;
            walkControls.enable();
        }
    }

    // Lighting
    const ambientLight = new THREE.AmbientLight(0x404060, 0.6);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xfff4e0, 1.2);
    dirLight.position.set(5000, 8000, 3000);
    scene.add(dirLight);

    const hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x556b2f, 0.4);
    scene.add(hemiLight);

    // Grid helper at origin for reference
    const gridHelper = new THREE.GridHelper(10000, 50, 0x444444, 0x333333);
    scene.add(gridHelper);

    // Animation loop with delta time
    const clock = new THREE.Clock();
    let animationId;
    let onBeforeRender = null;

    function animate() {
        animationId = requestAnimationFrame(animate);
        const delta = clock.getDelta();

        if (cameraMode === 'orbit') {
            orbitControls.update();
        } else if (cameraMode === 'walk') {
            walkControls.update(delta);
        } else {
            flyControls.update(delta);
        }

        if (onBeforeRender) onBeforeRender(delta);

        try {
            renderer.render(activeScene || scene, camera);
        } catch {
            /* shader compile error — skip frame */
        }
    }

    let activeScene = null;

    return {
        renderer,
        scene,
        camera,
        orbitControls,
        flyControls,
        walkControls,
        ambientLight,
        dirLight,
        hemiLight,
        animate,
        setCameraMode,
        getCameraMode() {
            return cameraMode;
        },
        setOnBeforeRender(fn) {
            onBeforeRender = fn;
        },
        getOnBeforeRender() {
            return onBeforeRender;
        },
        stop() {
            cancelAnimationFrame(animationId);
        },
        /** Override which scene the render loop draws. Pass null to restore the default map scene. */
        setActiveScene(s) {
            activeScene = s;
        },
    };
}
