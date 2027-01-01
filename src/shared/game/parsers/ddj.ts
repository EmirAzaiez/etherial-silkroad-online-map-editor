// @ts-nocheck
/**
 * Parser for DDJ texture files (JMXVDDJ 1000)
 *
 * DDJ = 20-byte custom header + standard DDS file.
 * All tile textures use DXT1 compression (4bpp, opaque).
 * Returns decoded RGBA pixel data.
 */

const DDJ_HEADER_SIZE = 20;

export function parseDDJ(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new TextDecoder('ascii');

    // DDJ files are usually JMXVDDJ + 20-byte header + DDS, but some
    // extracted media folders contain the DDS payload directly.
    const sig = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    const isRawDds = sig.startsWith('DDS ');
    if (!sig.startsWith('JMXVDDJ') && !isRawDds) {
        throw new Error(`Invalid DDJ signature: "${sig}"`);
    }

    const ddsOffset = isRawDds ? 0 : DDJ_HEADER_SIZE;

    // DDJ custom header (when present): [0..12)=JMXVDDJ 1000, [12..16)=remaining size,
    // [16..20)=format type. The format type is 3 on every stock client texture regardless
    // of pixel format or transparency — it does NOT encode alpha semantics.
    const formatType = isRawDds ? 0 : view.getUint32(16, true);

    // Verify DDS magic
    const ddsMagic = decoder.decode(new Uint8Array(arrayBuffer, ddsOffset, 4));
    if (ddsMagic !== 'DDS ') {
        throw new Error(`Invalid DDS magic: "${ddsMagic}"`);
    }

    // DDS header fields (offsets relative to DDS start)
    const height = view.getUint32(ddsOffset + 12, true);
    const width = view.getUint32(ddsOffset + 16, true);

    // Pixel format flags at DDS offset 80, FourCC at DDS offset 84
    const pfFlags = view.getUint32(ddsOffset + 80, true);
    const fourCC = decoder.decode(new Uint8Array(arrayBuffer, ddsOffset + 84, 4));
    const rgbBitCount = view.getUint32(ddsOffset + 88, true);
    const rMask = view.getUint32(ddsOffset + 92, true);
    const gMask = view.getUint32(ddsOffset + 96, true);
    const bMask = view.getUint32(ddsOffset + 100, true);
    const aMask = view.getUint32(ddsOffset + 104, true);

    // Compressed data starts after DDS header (128 bytes)
    const dataOffset = ddsOffset + 128;
    const data = new Uint8Array(arrayBuffer, dataOffset);

    let rgba;
    const DDPF_FOURCC = 0x4;

    if (pfFlags & DDPF_FOURCC) {
        switch (fourCC) {
            // DXT1 has two per-block modes, selected by the color ordering: c0>c1
            // (4 opaque colors) and c0<=c1 (3 colors + index 3 = transparent).
            // Decode strictly per that spec — the DDJ header's format-type field is
            // a constant (3) on all stock textures and must not influence alpha.
            case 'DXT1':
                rgba = decodeDXT1(data, width, height);
                break;
            // DXT2 has the same block layout as DXT3 (only difference: alpha is
            // pre-multiplied into RGB). Decoding as DXT3 is visually correct for
            // the typical case where the artist relied on the pre-multiply step;
            // un-premultiplying would only matter for further compositing.
            case 'DXT2':
            case 'DXT3':
                rgba = decodeDXT3(data, width, height);
                break;
            // DXT4 = DXT5 with pre-multiplied alpha (same reasoning as DXT2/DXT3).
            case 'DXT4':
            case 'DXT5':
                rgba = decodeDXT5(data, width, height);
                break;
            default:
                throw new Error(`Unsupported FourCC: "${fourCC}"`);
        }
    } else {
        // Uncompressed: read raw pixel data, decoding via the pixel-format bitmasks.
        // Covers BGRA/BGR (32/24bpp), A1R5G5B5 / R5G6B5 / A4R4G4B4 (16bpp) and luminance (8bpp).
        rgba = decodeUncompressed(data, width, height, rgbBitCount, rMask, gMask, bMask, aMask);
    }

    return { width, height, rgba, fourCC: pfFlags & DDPF_FOURCC ? fourCC : 'RAW', pfFlags, formatType };
}

// ─── DXT1 Decoder ───

export { decodeDXT1 };

function rgb565to888(c) {
    return [((((c >> 11) & 0x1f) * 255) / 31) | 0, ((((c >> 5) & 0x3f) * 255) / 63) | 0, (((c & 0x1f) * 255) / 31) | 0];
}

function decodeDXT1(src, width, height) {
    const rgba = new Uint8Array(width * height * 4);
    const blocksX = (width + 3) >> 2;
    const blocksY = (height + 3) >> 2;
    let srcOff = 0;

    for (let by = 0; by < blocksY; by++) {
        for (let bx = 0; bx < blocksX; bx++) {
            const c0raw = src[srcOff] | (src[srcOff + 1] << 8);
            const c1raw = src[srcOff + 2] | (src[srcOff + 3] << 8);
            const [r0, g0, b0] = rgb565to888(c0raw);
            const [r1, g1, b1] = rgb565to888(c1raw);

            // Build color table
            const colors = new Uint8Array(16);
            colors[0] = r0;
            colors[1] = g0;
            colors[2] = b0;
            colors[3] = 255;
            colors[4] = r1;
            colors[5] = g1;
            colors[6] = b1;
            colors[7] = 255;

            if (c0raw > c1raw) {
                colors[8] = ((2 * r0 + r1) / 3) | 0;
                colors[9] = ((2 * g0 + g1) / 3) | 0;
                colors[10] = ((2 * b0 + b1) / 3) | 0;
                colors[11] = 255;
                colors[12] = ((r0 + 2 * r1) / 3) | 0;
                colors[13] = ((g0 + 2 * g1) / 3) | 0;
                colors[14] = ((b0 + 2 * b1) / 3) | 0;
                colors[15] = 255;
            } else {
                colors[8] = (r0 + r1) >> 1;
                colors[9] = (g0 + g1) >> 1;
                colors[10] = (b0 + b1) >> 1;
                colors[11] = 255;
                colors[12] = 0;
                colors[13] = 0;
                colors[14] = 0;
                colors[15] = 0;
            }

            // 4 bytes of 2-bit lookup indices (16 pixels)
            const bits =
                src[srcOff + 4] | (src[srcOff + 5] << 8) | (src[srcOff + 6] << 16) | ((src[srcOff + 7] << 24) >>> 0);

            for (let py = 0; py < 4; py++) {
                for (let px = 0; px < 4; px++) {
                    const pixelX = bx * 4 + px;
                    const pixelY = by * 4 + py;
                    if (pixelX >= width || pixelY >= height) continue;

                    const bitIdx = (py * 4 + px) * 2;
                    const idx = (bits >>> bitIdx) & 0x3;
                    const dstOff = (pixelY * width + pixelX) * 4;

                    rgba[dstOff] = colors[idx * 4];
                    rgba[dstOff + 1] = colors[idx * 4 + 1];
                    rgba[dstOff + 2] = colors[idx * 4 + 2];
                    rgba[dstOff + 3] = colors[idx * 4 + 3];
                }
            }

            srcOff += 8;
        }
    }

    return rgba;
}

// ─── DXT3 Decoder ───

function decodeDXT3(src, width, height) {
    const rgba = new Uint8Array(width * height * 4);
    const blocksX = (width + 3) >> 2;
    const blocksY = (height + 3) >> 2;
    let srcOff = 0;

    for (let by = 0; by < blocksY; by++) {
        for (let bx = 0; bx < blocksX; bx++) {
            // 8 bytes of explicit 4-bit alpha values (16 pixels)
            const alphaBytes = src.subarray(srcOff, srcOff + 8);

            // Color block (8 bytes, same as DXT1)
            const colorOff = srcOff + 8;
            const c0raw = src[colorOff] | (src[colorOff + 1] << 8);
            const c1raw = src[colorOff + 2] | (src[colorOff + 3] << 8);
            const [r0, g0, b0] = rgb565to888(c0raw);
            const [r1, g1, b1] = rgb565to888(c1raw);

            const colors = new Uint8Array(16);
            colors[0] = r0;
            colors[1] = g0;
            colors[2] = b0;
            colors[3] = 255;
            colors[4] = r1;
            colors[5] = g1;
            colors[6] = b1;
            colors[7] = 255;
            colors[8] = ((2 * r0 + r1) / 3) | 0;
            colors[9] = ((2 * g0 + g1) / 3) | 0;
            colors[10] = ((2 * b0 + b1) / 3) | 0;
            colors[11] = 255;
            colors[12] = ((r0 + 2 * r1) / 3) | 0;
            colors[13] = ((g0 + 2 * g1) / 3) | 0;
            colors[14] = ((b0 + 2 * b1) / 3) | 0;
            colors[15] = 255;

            const bits =
                src[colorOff + 4] |
                (src[colorOff + 5] << 8) |
                (src[colorOff + 6] << 16) |
                ((src[colorOff + 7] << 24) >>> 0);

            for (let py = 0; py < 4; py++) {
                for (let px = 0; px < 4; px++) {
                    const pixelX = bx * 4 + px;
                    const pixelY = by * 4 + py;
                    if (pixelX >= width || pixelY >= height) continue;

                    const bitIdx = (py * 4 + px) * 2;
                    const colorIdx = (bits >>> bitIdx) & 0x3;

                    // Extract 4-bit alpha: 2 pixels per byte, low nibble first
                    const alphaPixelIdx = py * 4 + px;
                    const alphaByte = alphaBytes[alphaPixelIdx >> 1];
                    const alpha4 = alphaPixelIdx & 1 ? alphaByte >> 4 : alphaByte & 0x0f;
                    const alpha = alpha4 | (alpha4 << 4); // expand 4-bit to 8-bit

                    const dstOff = (pixelY * width + pixelX) * 4;
                    rgba[dstOff] = colors[colorIdx * 4];
                    rgba[dstOff + 1] = colors[colorIdx * 4 + 1];
                    rgba[dstOff + 2] = colors[colorIdx * 4 + 2];
                    rgba[dstOff + 3] = alpha;
                }
            }

            srcOff += 16;
        }
    }

    return rgba;
}

// ─── DXT5 Decoder ───

function decodeDXT5(src, width, height) {
    const rgba = new Uint8Array(width * height * 4);
    const blocksX = (width + 3) >> 2;
    const blocksY = (height + 3) >> 2;
    let srcOff = 0;

    for (let by = 0; by < blocksY; by++) {
        for (let bx = 0; bx < blocksX; bx++) {
            // Alpha block (8 bytes)
            const a0 = src[srcOff];
            const a1 = src[srcOff + 1];

            // 6 bytes of 3-bit alpha indices (48 bits for 16 pixels)
            // Read as two 24-bit chunks to avoid precision loss
            const alphaLo = src[srcOff + 2] | (src[srcOff + 3] << 8) | (src[srcOff + 4] << 16);
            const alphaHi = src[srcOff + 5] | (src[srcOff + 6] << 8) | (src[srcOff + 7] << 16);

            // Build alpha table
            const alphas = new Uint8Array(8);
            alphas[0] = a0;
            alphas[1] = a1;
            if (a0 > a1) {
                for (let i = 1; i <= 6; i++) alphas[1 + i] = (((7 - i) * a0 + i * a1) / 7) | 0;
            } else {
                for (let i = 1; i <= 4; i++) alphas[1 + i] = (((5 - i) * a0 + i * a1) / 5) | 0;
                alphas[6] = 0;
                alphas[7] = 255;
            }

            // Color block (8 bytes, same as DXT1)
            const colorOff = srcOff + 8;
            const c0raw = src[colorOff] | (src[colorOff + 1] << 8);
            const c1raw = src[colorOff + 2] | (src[colorOff + 3] << 8);
            const [r0, g0, b0] = rgb565to888(c0raw);
            const [r1, g1, b1] = rgb565to888(c1raw);

            const colors = new Uint8Array(16);
            colors[0] = r0;
            colors[1] = g0;
            colors[2] = b0;
            colors[3] = 255;
            colors[4] = r1;
            colors[5] = g1;
            colors[6] = b1;
            colors[7] = 255;
            colors[8] = ((2 * r0 + r1) / 3) | 0;
            colors[9] = ((2 * g0 + g1) / 3) | 0;
            colors[10] = ((2 * b0 + b1) / 3) | 0;
            colors[11] = 255;
            colors[12] = ((r0 + 2 * r1) / 3) | 0;
            colors[13] = ((g0 + 2 * g1) / 3) | 0;
            colors[14] = ((b0 + 2 * b1) / 3) | 0;
            colors[15] = 255;

            const bits =
                src[colorOff + 4] |
                (src[colorOff + 5] << 8) |
                (src[colorOff + 6] << 16) |
                ((src[colorOff + 7] << 24) >>> 0);

            for (let py = 0; py < 4; py++) {
                for (let px = 0; px < 4; px++) {
                    const pixelX = bx * 4 + px;
                    const pixelY = by * 4 + py;
                    if (pixelX >= width || pixelY >= height) continue;

                    const bitIdx = (py * 4 + px) * 2;
                    const colorIdx = (bits >>> bitIdx) & 0x3;

                    const alphaIdx = py * 4 + px;
                    const bitPos = alphaIdx * 3;
                    const alphaSel = bitPos < 24 ? (alphaLo >>> bitPos) & 0x7 : (alphaHi >>> (bitPos - 24)) & 0x7;

                    const dstOff = (pixelY * width + pixelX) * 4;
                    rgba[dstOff] = colors[colorIdx * 4];
                    rgba[dstOff + 1] = colors[colorIdx * 4 + 1];
                    rgba[dstOff + 2] = colors[colorIdx * 4 + 2];
                    rgba[dstOff + 3] = alphas[alphaSel];
                }
            }

            srcOff += 16;
        }
    }

    return rgba;
}

// ─── Uncompressed Decoder ───

function maskToShiftAndScale(mask) {
    if (!mask) return { shift: 0, bits: 0 };
    let shift = 0;
    let m = mask;
    while ((m & 1) === 0) { m >>>= 1; shift++; }
    let bits = 0;
    while (m & 1) { m >>>= 1; bits++; }
    return { shift, bits };
}

function expandChannel(value, bits) {
    if (bits === 0) return 255;
    if (bits >= 8) return value & 0xff;
    // Bit-replication expansion so e.g. 5-bit 0x1f → 0xff, not 0xf8.
    const max = (1 << bits) - 1;
    return (value * 255 / max) | 0;
}

function decodeUncompressed(src, width, height, bitCount, rMask = 0, gMask = 0, bMask = 0, aMask = 0) {
    const rgba = new Uint8Array(width * height * 4);
    const bytesPerPixel = bitCount >> 3;
    let srcOff = 0;

    if (bytesPerPixel === 2 || (bytesPerPixel === 4 && rMask && (rMask | gMask | bMask) !== 0x00ffffff)) {
        // Generic mask-based decode (covers A1R5G5B5, R5G6B5, A4R4G4B4, ARGB2101010, etc.)
        const r = maskToShiftAndScale(rMask);
        const g = maskToShiftAndScale(gMask);
        const b = maskToShiftAndScale(bMask);
        const a = maskToShiftAndScale(aMask);
        const readPixel = bytesPerPixel === 2
            ? (off) => src[off] | (src[off + 1] << 8)
            : (off) => (src[off] | (src[off + 1] << 8) | (src[off + 2] << 16) | (src[off + 3] << 24)) >>> 0;

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const pixel = readPixel(srcOff);
                const dstOff = (y * width + x) * 4;
                rgba[dstOff] = expandChannel((pixel & rMask) >>> r.shift, r.bits);
                rgba[dstOff + 1] = expandChannel((pixel & gMask) >>> g.shift, g.bits);
                rgba[dstOff + 2] = expandChannel((pixel & bMask) >>> b.shift, b.bits);
                rgba[dstOff + 3] = aMask ? expandChannel((pixel & aMask) >>> a.shift, a.bits) : 255;
                srcOff += bytesPerPixel;
            }
        }
        return rgba;
    }

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const dstOff = (y * width + x) * 4;
            if (bytesPerPixel === 4) {
                // BGRA → RGBA
                rgba[dstOff] = src[srcOff + 2];
                rgba[dstOff + 1] = src[srcOff + 1];
                rgba[dstOff + 2] = src[srcOff];
                rgba[dstOff + 3] = src[srcOff + 3];
            } else if (bytesPerPixel === 3) {
                // BGR → RGBA
                rgba[dstOff] = src[srcOff + 2];
                rgba[dstOff + 1] = src[srcOff + 1];
                rgba[dstOff + 2] = src[srcOff];
                rgba[dstOff + 3] = 255;
            } else if (bytesPerPixel === 1) {
                // Luminance
                rgba[dstOff] = rgba[dstOff + 1] = rgba[dstOff + 2] = src[srcOff];
                rgba[dstOff + 3] = 255;
            }
            srcOff += bytesPerPixel;
        }
    }

    return rgba;
}
