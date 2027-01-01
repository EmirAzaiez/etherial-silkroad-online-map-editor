import * as THREE from 'three';

export function createDebugRegionLabelSprite(title, titleColor, lines) {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    const canvasHeight = 44 + lines.length * 24 + 8;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.roundRect(0, 0, 320, canvasHeight, 8);
    ctx.fill();

    ctx.fillStyle = titleColor;
    ctx.font = 'bold 30px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(title, 160, 8);

    ctx.font = '18px monospace';
    let y = 44;
    for (const line of lines) {
        ctx.fillStyle = line.color;
        ctx.fillText(line.text, 160, y);
        y += 24;
    }

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.2, 0.2 * (canvasHeight / 320), 1);
    sprite.renderOrder = 1000;
    return sprite;
}
