import * as THREE from 'three';

export function drawEnvLabelsOnCanvas(ctx, blocks, cellPx, getProfileName) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const block of blocks) {
        const envID = block.environmentID;
        const profileName = getProfileName(envID);
        const sub = profileName.length > 10 ? `${profileName.slice(0, 9)}...` : profileName;
        const cx = (5 - block.xBlock) * cellPx + cellPx / 2;
        const cy = block.zBlock * cellPx + cellPx / 2;

        ctx.shadowColor = '#000';
        ctx.shadowBlur = 4;
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.round(cellPx * 0.4)}px monospace`;
        ctx.fillText(`${envID}`, cx, sub ? cy - cellPx * 0.1 : cy);

        if (sub) {
            ctx.font = `${Math.round(cellPx * 0.18)}px sans-serif`;
            ctx.fillStyle = '#ccc';
            ctx.fillText(sub, cx, cy + cellPx * 0.22);
        }
        ctx.shadowBlur = 0;
    }
}

export function createEnvLabelMesh({ data, regionSize, getProfileName }) {
    if (!data.terrain || !data.meshData) return null;

    const cellPx = 96;
    const canvasSize = cellPx * 6;
    const canvas = document.createElement('canvas');
    canvas.width = canvasSize;
    canvas.height = canvasSize;
    const ctx = canvas.getContext('2d');

    drawEnvLabelsOnCanvas(ctx, data.meshData.blocks, cellPx, getProfileName);

    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const geo = new THREE.PlaneGeometry(regionSize, regionSize);
    geo.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.copy(data.terrain.position);
    mesh.position.y += 8;
    mesh.renderOrder = 1001;

    return { mesh, canvas, ctx };
}
