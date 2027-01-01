// @ts-nocheck
import { sampleColorGraph } from '@/shared/game/parsers/environment';
import { updateSkyboxColors } from './skybox';

/**
 * Create the environment lighting system (day/night cycle).
 * Runs every frame — applies lighting based on camera position's environment profile.
 */
export function createEnvironmentLighting(loader, camera, scene, lights, getBlockAt) {
    const { ambientLight, dirLight, hemiLight } = lights;

    let _lastEnvID = -1;
    let ENV_TIME = 0.5; // 0.0 = midnight, 0.5 = noon, 1.0 = midnight

    // Movement gate: the env profile only changes when the camera moves into a
    // different block (~320 units wide). Re-running the block lookup + profile
    // sampling every frame while the camera is still is wasted work. We re-check
    // only after the camera has drifted past this threshold (well under a block,
    // so a block crossing is never missed). A pending forced refresh
    // (_lastEnvID === -1, set by setEnvTime/forceRefresh) always re-runs.
    const ENV_RECHECK_DIST_SQ = 50 * 50;
    let _lastCheckX = Infinity;
    let _lastCheckZ = Infinity;
    let _infoEl = null;

    function applyEnvironment() {
        if (!loader.environmentData) return;

        const dx = camera.position.x - _lastCheckX;
        const dz = camera.position.z - _lastCheckZ;
        if (_lastEnvID !== -1 && dx * dx + dz * dz < ENV_RECHECK_DIST_SQ) return;
        _lastCheckX = camera.position.x;
        _lastCheckZ = camera.position.z;

        // Determine which block the camera is over
        const blockInfo = getBlockAt(camera.position.x, camera.position.z);
        let envID = 0; // fallback
        if (blockInfo) {
            const block = blockInfo.regionData.meshData.blocks.find(
                (b) => b.xBlock === blockInfo.xBlock && b.zBlock === blockInfo.zBlock,
            );
            if (block) envID = block.environmentID;
        }

        // Skip if nothing changed
        if (envID === _lastEnvID) return;
        _lastEnvID = envID;

        const profile = loader.environmentData.profiles.get(envID);

        // Default bright daylight values when no profile exists
        const sun = profile ? sampleColorGraph(profile.sunColor, ENV_TIME) : { r: 1, g: 0.96, b: 0.88 };
        const skyTop = profile ? sampleColorGraph(profile.skyTopColor, ENV_TIME) : { r: 0.53, g: 0.81, b: 0.92 };
        const skyBottom = profile ? sampleColorGraph(profile.skyBottomColor, ENV_TIME) : { r: 0.85, g: 0.9, b: 0.95 };
        const objAmbient = profile
            ? sampleColorGraph(profile.objectAmbientColor, ENV_TIME)
            : { r: 0.5, g: 0.5, b: 0.55 };
        const diffuse = profile ? sampleColorGraph(profile.diffuseColor, ENV_TIME) : { r: 0.8, g: 0.8, b: 0.75 };

        // Apply to scene lights
        dirLight.color.setRGB(sun.r, sun.g, sun.b);
        ambientLight.color.setRGB(objAmbient.r, objAmbient.g, objAmbient.b);
        hemiLight.color.setRGB(skyTop.r, skyTop.g, skyTop.b);
        hemiLight.groundColor.setRGB(skyBottom.r, skyBottom.g, skyBottom.b);

        // Modulate directional light intensity from diffuse brightness
        const diffBrightness = (diffuse.r + diffuse.g + diffuse.b) / 3;
        dirLight.intensity = 0.4 + diffBrightness * 1.2;

        // Update skybox colors to match environment
        updateSkyboxColors(skyTop, skyBottom, sun);

        // Fade fog into horizon color so terrain blends with sky
        if (scene.fog) {
            scene.fog.color.setRGB(
                (skyTop.r + skyBottom.r) * 0.5,
                (skyTop.g + skyBottom.g) * 0.5,
                (skyTop.b + skyBottom.b) * 0.5,
            );
        }

        // Update profile info label (cache the element; runs only on env change)
        if (!_infoEl || !_infoEl.isConnected) _infoEl = document.querySelector('#env-profile-info');
        if (_infoEl) _infoEl.textContent = `Profile: ${envID} — ${profile.name}`;
    }

    function forceRefresh() {
        _lastEnvID = -1;
    }

    function getEnvTime() {
        return ENV_TIME;
    }

    function setEnvTime(t) {
        ENV_TIME = t;
        _lastEnvID = -1; // force re-apply
    }

    return { applyEnvironment, forceRefresh, getEnvTime, setEnvTime };
}
