export async function loadTerrainTextureDraft(file) {
    const previewUrl = URL.createObjectURL(file);

    try {
        const bitmap = await createImageBitmap(file);
        const width = bitmap.width;
        const height = bitmap.height;

        if (width !== height || (width !== 512 && width !== 256)) {
            bitmap.close();
            return {
                ok: false,
                previewUrl,
                width,
                height,
                error: `Image must be 512x512 (or 256x256). Got ${width}x${height}`,
            };
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();

        const imageData = ctx.getImageData(0, 0, width, height);
        return {
            ok: true,
            previewUrl,
            width,
            height,
            rgba: new Uint8Array(imageData.data.buffer.slice(0)),
        };
    } catch {
        return {
            ok: false,
            previewUrl,
            width: 0,
            height: 0,
            error: 'Failed to load image',
        };
    }
}

export function createTerrainTextureCanvas(rgba, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const imageData = new ImageData(new Uint8ClampedArray(rgba.buffer.slice(0)), width, height);
    ctx.putImageData(imageData, 0, 0);
    return canvas;
}

export async function loadHeightmapLuminosity(file) {
    const bitmap = await createImageBitmap(file);
    const width = bitmap.width;
    const height = bitmap.height;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    const pixels = ctx.getImageData(0, 0, width, height).data;
    const luminosity = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) {
        const offset = i * 4;
        luminosity[i] = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3;
    }

    return { width, height, luminosity };
}
