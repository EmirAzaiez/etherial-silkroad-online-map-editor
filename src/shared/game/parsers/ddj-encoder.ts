// @ts-nocheck
/**
 * Encode RGBA pixel data into DDJ format (20-byte header + DDS with DXT1 compression).
 * Silkroad tile textures are 512x512 DXT1 with 10 mipmap levels.
 *
 * DDJ header (20 bytes):
 *   0-11:  Signature "JMXVDDJ 1000"
 *   12-15: Remaining size (totalSize - 12) [uint32 LE]
 *   16-19: Format type (3 = DXT1) [uint32 LE]
 */

/**
 * Encode RGBA image data to a DDJ ArrayBuffer with full mipmaps.
 * @param {Uint8Array} rgba - RGBA pixel data
 * @param {number} width
 * @param {number} height
 * @returns {ArrayBuffer}
 */
export function encodeDDJ(rgba, width, height) {
    // Generate all mipmap levels
    const mipmaps = generateMipmaps(rgba, width, height);

    // Encode each level to DXT1
    const compressedLevels = [];
    let totalCompressedSize = 0;
    for (const mip of mipmaps) {
        const dxt1 = encodeDXT1(mip.rgba, mip.width, mip.height);
        compressedLevels.push(dxt1);
        totalCompressedSize += dxt1.length;
    }

    const mipCount = mipmaps.length;
    const ddsSize = 128 + totalCompressedSize; // DDS header + all mip data
    const totalSize = 20 + ddsSize; // DDJ header + DDS

    const buf = new ArrayBuffer(totalSize);
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);

    // ── DDJ header (20 bytes) ──
    const sig = new TextEncoder().encode('JMXVDDJ 1000');
    bytes.set(sig, 0);
    view.setUint32(12, totalSize - 12, true); // remaining size
    view.setUint32(16, 3, true); // format type (3 = DXT1)

    // ── DDS file at offset 20 ──
    const ddsOff = 20;

    // Magic: "DDS "
    bytes.set(new TextEncoder().encode('DDS '), ddsOff);

    // DDS_HEADER (124 bytes at offset ddsOff+4)
    view.setUint32(ddsOff + 4, 124, true); // dwSize
    // dwFlags: CAPS | HEIGHT | WIDTH | PIXELFORMAT | MIPMAPCOUNT
    view.setUint32(ddsOff + 8, 0x1 | 0x2 | 0x4 | 0x1000 | 0x20000, true);
    view.setUint32(ddsOff + 12, height, true); // dwHeight
    view.setUint32(ddsOff + 16, width, true); // dwWidth
    // dwPitchOrLinearSize: 0 (real Silkroad files leave this at 0)
    // dwDepth: 0
    view.setUint32(ddsOff + 28, mipCount, true); // dwMipMapCount
    // dwReserved1[11]: zeros (already zeroed)

    // DDS_PIXELFORMAT at offset ddsOff + 76
    const pfOff = ddsOff + 76;
    view.setUint32(pfOff, 32, true); // dwSize
    view.setUint32(pfOff + 4, 0x4, true); // dwFlags = DDPF_FOURCC
    bytes.set(new TextEncoder().encode('DXT1'), pfOff + 8); // dwFourCC

    // dwCaps: COMPLEX | TEXTURE | MIPMAP
    view.setUint32(ddsOff + 108, 0x1000 | 0x8 | 0x400000, true);

    // ── Compressed data (all mipmap levels) ──
    let dataOff = ddsOff + 128;
    for (const level of compressedLevels) {
        bytes.set(level, dataOff);
        dataOff += level.length;
    }

    return buf;
}

/**
 * Generate mipmap chain from RGBA data.
 * Returns array of { rgba, width, height } from largest to 1x1.
 */
function generateMipmaps(rgba, width, height) {
    const levels = [{ rgba, width, height }];

    let w = width,
        h = height;
    let src = rgba;

    while (w > 1 || h > 1) {
        const newW = Math.max(1, w >> 1);
        const newH = Math.max(1, h >> 1);
        const dst = new Uint8Array(newW * newH * 4);

        for (let y = 0; y < newH; y++) {
            for (let x = 0; x < newW; x++) {
                const sx = x * 2,
                    sy = y * 2;
                const sx1 = Math.min(sx + 1, w - 1);
                const sy1 = Math.min(sy + 1, h - 1);

                // Average 2x2 block
                const i00 = (sy * w + sx) * 4;
                const i10 = (sy * w + sx1) * 4;
                const i01 = (sy1 * w + sx) * 4;
                const i11 = (sy1 * w + sx1) * 4;

                const di = (y * newW + x) * 4;
                dst[di] = (src[i00] + src[i10] + src[i01] + src[i11] + 2) >> 2;
                dst[di + 1] = (src[i00 + 1] + src[i10 + 1] + src[i01 + 1] + src[i11 + 1] + 2) >> 2;
                dst[di + 2] = (src[i00 + 2] + src[i10 + 2] + src[i01 + 2] + src[i11 + 2] + 2) >> 2;
                dst[di + 3] = 255;
            }
        }

        levels.push({ rgba: dst, width: newW, height: newH });
        src = dst;
        w = newW;
        h = newH;
    }

    return levels;
}

/**
 * Encode RGBA to DXT1 compressed data.
 */
export function encodeDXT1(rgba, width, height) {
    const blocksX = Math.max(1, (width + 3) >> 2);
    const blocksY = Math.max(1, (height + 3) >> 2);
    const out = new Uint8Array(blocksX * blocksY * 8);
    let outOff = 0;

    for (let by = 0; by < blocksY; by++) {
        for (let bx = 0; bx < blocksX; bx++) {
            // Extract 4x4 block of RGB pixels
            const block = new Uint8Array(48); // 16 pixels * 3 channels
            for (let py = 0; py < 4; py++) {
                for (let px = 0; px < 4; px++) {
                    const x = Math.min(bx * 4 + px, width - 1);
                    const y = Math.min(by * 4 + py, height - 1);
                    const srcOff = (y * width + x) * 4;
                    const dstOff = (py * 4 + px) * 3;
                    block[dstOff] = rgba[srcOff];
                    block[dstOff + 1] = rgba[srcOff + 1];
                    block[dstOff + 2] = rgba[srcOff + 2];
                }
            }

            // Find min/max colors (bounding box)
            let minR = 255,
                minG = 255,
                minB = 255;
            let maxR = 0,
                maxG = 0,
                maxB = 0;
            for (let i = 0; i < 16; i++) {
                const r = block[i * 3],
                    g = block[i * 3 + 1],
                    b = block[i * 3 + 2];
                if (r < minR) minR = r;
                if (r > maxR) maxR = r;
                if (g < minG) minG = g;
                if (g > maxG) maxG = g;
                if (b < minB) minB = b;
                if (b > maxB) maxB = b;
            }

            // Inset bounding box for better quality
            const insetR = (maxR - minR) >> 4;
            const insetG = (maxG - minG) >> 4;
            const insetB = (maxB - minB) >> 4;
            minR = Math.min(255, minR + insetR);
            minG = Math.min(255, minG + insetG);
            minB = Math.min(255, minB + insetB);
            maxR = Math.max(0, maxR - insetR);
            maxG = Math.max(0, maxG - insetG);
            maxB = Math.max(0, maxB - insetB);

            let c0 = rgb888to565(maxR, maxG, maxB);
            let c1 = rgb888to565(minR, minG, minB);

            // Ensure c0 > c1 for opaque mode
            if (c0 < c1) {
                const tmp = c0;
                c0 = c1;
                c1 = tmp;
            }
            // Equal endpoints would decode in 3-colour mode (c0 <= c1), where
            // index 3 is transparent. Keep c0 strictly greater: for pure black
            // (0 == 0) that means c0 = 1, c1 = 0 — the old `c1 = 1` left
            // c0 < c1 and punched transparent pixels into black blocks.
            if (c0 === c1) {
                if (c0 > 0) c1 = c0 - 1;
                else c0 = 1;
            }

            const [r0, g0, b0] = rgb565to888(c0);
            const [r1, g1, b1] = rgb565to888(c1);
            const palette = [
                r0,
                g0,
                b0,
                r1,
                g1,
                b1,
                ((2 * r0 + r1) / 3) | 0,
                ((2 * g0 + g1) / 3) | 0,
                ((2 * b0 + b1) / 3) | 0,
                ((r0 + 2 * r1) / 3) | 0,
                ((g0 + 2 * g1) / 3) | 0,
                ((b0 + 2 * b1) / 3) | 0,
            ];

            // Find best index for each pixel
            let indices = 0;
            for (let i = 0; i < 16; i++) {
                const r = block[i * 3],
                    g = block[i * 3 + 1],
                    b = block[i * 3 + 2];
                let bestDist = Infinity,
                    bestIdx = 0;
                for (let j = 0; j < 4; j++) {
                    const dr = r - palette[j * 3];
                    const dg = g - palette[j * 3 + 1];
                    const db = b - palette[j * 3 + 2];
                    const dist = dr * dr + dg * dg + db * db;
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestIdx = j;
                    }
                }
                indices |= bestIdx << (i * 2);
            }

            out[outOff] = c0 & 0xff;
            out[outOff + 1] = (c0 >> 8) & 0xff;
            out[outOff + 2] = c1 & 0xff;
            out[outOff + 3] = (c1 >> 8) & 0xff;
            out[outOff + 4] = indices & 0xff;
            out[outOff + 5] = (indices >> 8) & 0xff;
            out[outOff + 6] = (indices >> 16) & 0xff;
            out[outOff + 7] = (indices >>> 24) & 0xff;

            outOff += 8;
        }
    }

    return out;
}

function rgb888to565(r, g, b) {
    return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
}

function rgb565to888(c) {
    return [((((c >> 11) & 0x1f) * 255) / 31) | 0, ((((c >> 5) & 0x3f) * 255) / 63) | 0, (((c & 0x1f) * 255) / 31) | 0];
}
