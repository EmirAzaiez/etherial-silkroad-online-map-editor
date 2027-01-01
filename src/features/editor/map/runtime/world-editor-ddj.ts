export function buildDDJ(width, height, rgbaPixels) {
    const dxt1Data = encodeDXT1(rgbaPixels, width, height);
    const linearSize = dxt1Data.length;

    const ddjHeaderSize = 20;
    const ddsSize = 4 + 124 + linearSize;
    const totalSize = ddjHeaderSize + ddsSize;
    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);

    const signature = [0x4a, 0x4d, 0x58, 0x56, 0x44, 0x44, 0x4a, 0x20, 0x31, 0x30, 0x30, 0x30];
    for (let i = 0; i < 12; i++) bytes[i] = signature[i];
    view.setUint32(12, totalSize - 12, true);
    view.setUint32(16, 3, true);

    const ddsOffset = ddjHeaderSize;
    bytes[ddsOffset] = 0x44;
    bytes[ddsOffset + 1] = 0x44;
    bytes[ddsOffset + 2] = 0x53;
    bytes[ddsOffset + 3] = 0x20;

    const headerOffset = ddsOffset + 4;
    view.setUint32(headerOffset, 124, true);
    // CAPS | HEIGHT | WIDTH | PIXELFORMAT | LINEARSIZE. The last one, with the
    // compressed byte count below, is what a strict DDS reader looks for on a
    // block-compressed surface; leaving it out makes the file valid only for
    // readers that infer the size from the format.
    view.setUint32(headerOffset + 4, 0x1007 | 0x80000, true);
    view.setUint32(headerOffset + 8, height, true);
    view.setUint32(headerOffset + 12, width, true);
    view.setUint32(headerOffset + 16, linearSize, true);

    const pixelFormatOffset = headerOffset + 72;
    view.setUint32(pixelFormatOffset, 32, true);
    view.setUint32(pixelFormatOffset + 4, 0x4, true);
    bytes[pixelFormatOffset + 8] = 0x44;
    bytes[pixelFormatOffset + 9] = 0x58;
    bytes[pixelFormatOffset + 10] = 0x54;
    bytes[pixelFormatOffset + 11] = 0x31;

    view.setUint32(headerOffset + 104, 0x1000, true);
    bytes.set(dxt1Data, ddsOffset + 128);

    return buffer;
}

// 8-bit RGB → the 5:6:5 word a decoder actually stores, and back again.
// Encoding has to reason about the colors that come *back out* of the file:
// picking indices against the original 8-bit values means choosing between
// four colors that will never be produced.
function pack565(r: number, g: number, b: number): number {
    return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
}

function unpack565(c: number): [number, number, number] {
    return [
        ((((c >> 11) & 0x1f) * 255) / 31) | 0,
        ((((c >> 5) & 0x3f) * 255) / 63) | 0,
        (((c & 0x1f) * 255) / 31) | 0,
    ];
}

function encodeDXT1(rgba, width, height) {
    const blocksX = (width + 3) >> 2;
    const blocksY = (height + 3) >> 2;
    const out = new Uint8Array(blocksX * blocksY * 8);
    let outOffset = 0;

    for (let by = 0; by < blocksY; by++) {
        for (let bx = 0; bx < blocksX; bx++) {
            let minR = 255;
            let minG = 255;
            let minB = 255;
            let maxR = 0;
            let maxG = 0;
            let maxB = 0;
            const block = new Uint8Array(48);

            for (let py = 0; py < 4; py++) {
                for (let px = 0; px < 4; px++) {
                    const sx = Math.min(bx * 4 + px, width - 1);
                    const sy = Math.min(by * 4 + py, height - 1);
                    const sourceIndex = (sy * width + sx) * 4;
                    const blockIndex = (py * 4 + px) * 3;
                    const r = rgba[sourceIndex];
                    const g = rgba[sourceIndex + 1];
                    const b = rgba[sourceIndex + 2];
                    block[blockIndex] = r;
                    block[blockIndex + 1] = g;
                    block[blockIndex + 2] = b;
                    if (r < minR) minR = r;
                    if (r > maxR) maxR = r;
                    if (g < minG) minG = g;
                    if (g > maxG) maxG = g;
                    if (b < minB) minB = b;
                    if (b > maxB) maxB = b;
                }
            }

            let color0 = pack565(maxR, maxG, maxB);
            let color1 = pack565(minR, minG, minB);

            if (color0 < color1) {
                const swapColor = color0;
                color0 = color1;
                color1 = swapColor;
            }

            // A block that quantizes to a single 565 word used to have color0
            // bumped by one, to keep it in the c0 > c1 (opaque) mode. That bump
            // is an increment of the *packed word*, so a colour with the blue
            // channel at max carries into green: solid water (0,0,255) packs to
            // 31, becomes 32, and decodes to (0,4,0) — near-black. Nothing
            // needed the bump: with every index 0 the decoder returns color0
            // exactly, in either mode. So leave the endpoints equal.
            const uniform = color0 === color1;

            // The palette the decoder will build, from the endpoints as they
            // come back out of the file — not from the 8-bit min/max, which are
            // not colors this block can reproduce.
            const [r0, g0, b0] = unpack565(color0);
            const [r1, g1, b1] = unpack565(color1);
            const colors = [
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

            let indices = 0;
            if (!uniform) {
                for (let i = 0; i < 16; i++) {
                    const blockIndex = i * 3;
                    const r = block[blockIndex];
                    const g = block[blockIndex + 1];
                    const b = block[blockIndex + 2];
                    let bestDistance = Infinity;
                    let bestIndex = 0;

                    for (let colorIndex = 0; colorIndex < 4; colorIndex++) {
                        const paletteIndex = colorIndex * 3;
                        const dr = r - colors[paletteIndex];
                        const dg = g - colors[paletteIndex + 1];
                        const db = b - colors[paletteIndex + 2];
                        const distance = dr * dr + dg * dg + db * db;
                        if (distance < bestDistance) {
                            bestDistance = distance;
                            bestIndex = colorIndex;
                        }
                    }

                    indices |= bestIndex << (i * 2);
                }
            }

            out[outOffset] = color0 & 0xff;
            out[outOffset + 1] = (color0 >>> 8) & 0xff;
            out[outOffset + 2] = color1 & 0xff;
            out[outOffset + 3] = (color1 >>> 8) & 0xff;
            out[outOffset + 4] = indices & 0xff;
            out[outOffset + 5] = (indices >>> 8) & 0xff;
            out[outOffset + 6] = (indices >>> 16) & 0xff;
            out[outOffset + 7] = (indices >>> 24) & 0xff;
            outOffset += 8;
        }
    }

    return out;
}
