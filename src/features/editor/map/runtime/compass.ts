// @ts-nocheck
/**
 * Simple 2D compass — flat top-down view, rotates with camera yaw.
 * Drawn on a plain 2D canvas, no Three.js overhead.
 */
export class Compass {
    constructor(canvas) {
        if (!canvas) throw new Error('Compass requires a React-owned canvas.');
        const size = 64;
        this._size = size;
        this.canvas = canvas;
        this.canvas.width = size * 2;
        this.canvas.height = size * 2;
        Object.assign(this.canvas.style, {
            position: 'absolute',
            bottom: '40px',
            right: '14px',
            width: size + 'px',
            height: size + 'px',
            pointerEvents: 'none',
            zIndex: '1000',
        });
        this._ctx = this.canvas.getContext('2d');
        this._lastAngle = null;
    }

    update(camera) {
        // Extract yaw from camera direction projected onto XZ plane
        const dx = -camera.matrixWorld.elements[8]; // forward X
        const dz = -camera.matrixWorld.elements[10]; // forward Z
        const angle = Math.atan2(dx, dz); // yaw: 0 = looking toward +Z

        // Skip redraw if angle barely changed
        if (this._lastAngle !== null && Math.abs(angle - this._lastAngle) < 0.005) return;
        this._lastAngle = angle;

        const s = this._size * 2; // canvas pixel size (retina)
        const cx = s / 2;
        const cy = s / 2;
        const r = s * 0.38; // needle radius
        const ctx = this._ctx;

        ctx.clearRect(0, 0, s, s);

        // Background disc
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.44, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(12, 12, 20, 0.55)';
        ctx.fill();

        // Ring
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.43, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Tick marks (every 45 degrees)
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-angle);
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            const inner = i % 2 === 0 ? s * 0.35 : s * 0.38;
            const outer = s * 0.42;
            ctx.beginPath();
            ctx.moveTo(Math.sin(a) * inner, -Math.cos(a) * inner);
            ctx.lineTo(Math.sin(a) * outer, -Math.cos(a) * outer);
            ctx.strokeStyle = 'rgba(255,255,255,0.2)';
            ctx.lineWidth = i % 2 === 0 ? 1.5 : 1;
            ctx.stroke();
        }

        // North needle (triangle pointing up = toward N)
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(-5, 4);
        ctx.lineTo(5, 4);
        ctx.closePath();
        ctx.fillStyle = '#e04040';
        ctx.fill();

        // South needle
        ctx.beginPath();
        ctx.moveTo(0, r);
        ctx.lineTo(-5, -4);
        ctx.lineTo(5, -4);
        ctx.closePath();
        ctx.fillStyle = 'rgba(200,200,200,0.35)';
        ctx.fill();

        // East needle
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(-4, -4);
        ctx.lineTo(-4, 4);
        ctx.closePath();
        ctx.fillStyle = 'rgba(200,200,200,0.25)';
        ctx.fill();

        // West needle
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.lineTo(4, -4);
        ctx.lineTo(4, 4);
        ctx.closePath();
        ctx.fillStyle = 'rgba(200,200,200,0.25)';
        ctx.fill();

        // Center dot
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fill();

        // Labels
        const labelR = r + 12;
        const labels = [
            { text: 'N', angle: 0, color: '#e04040' },
            { text: 'S', angle: Math.PI, color: 'rgba(200,200,200,0.5)' },
            { text: 'E', angle: Math.PI / 2, color: 'rgba(200,200,200,0.5)' },
            { text: 'W', angle: -Math.PI / 2, color: 'rgba(200,200,200,0.5)' },
        ];
        ctx.font = 'bold 13px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const l of labels) {
            const lx = Math.sin(l.angle) * labelR;
            const ly = -Math.cos(l.angle) * labelR;
            // Counter-rotate text so it stays upright
            ctx.save();
            ctx.translate(lx, ly);
            ctx.rotate(angle);
            ctx.fillStyle = l.color;
            ctx.fillText(l.text, 0, 0);
            ctx.restore();
        }

        ctx.restore();
    }

    dispose() {
        this._ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
}
