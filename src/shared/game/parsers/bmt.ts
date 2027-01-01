// @ts-nocheck
/**
 * Parser for JMXVBMT 0102 (.bmt material files)
 *
 * Each BMT file contains one or more material definitions.
 * Each material references a DDJ texture file and contains color properties.
 */

import { ByteStringDecoder } from '@/shared/game/parsers/byte-string';

export function parseBMT(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const decoder = new ByteStringDecoder();
    let offset = 0;

    function readUint32() {
        const v = view.getUint32(offset, true);
        offset += 4;
        return v;
    }
    function readUint16() {
        const v = view.getUint16(offset, true);
        offset += 2;
        return v;
    }
    function readUint8() {
        const v = view.getUint8(offset);
        offset += 1;
        return v;
    }
    function readFloat() {
        const v = view.getFloat32(offset, true);
        offset += 4;
        return v;
    }
    function readString() {
        const len = readUint32();
        if (len === 0 || len > 10000) return '';
        const str = decoder.decode(new Uint8Array(arrayBuffer, offset, len));
        offset += len;
        return str;
    }

    // Signature
    const signature = decoder.decode(new Uint8Array(arrayBuffer, 0, 12));
    if (!signature.startsWith('JMXVBMT')) {
        throw new Error(`Invalid BMT signature: "${signature}"`);
    }
    offset = 12;

    const count = readUint32();
    const materials = [];

    for (let i = 0; i < count; i++) {
        const name = readString();

        // 16 color floats: diffuse(4) + ambient(4) + specular(4) + emissive(4) RGBA
        const diffuse = [readFloat(), readFloat(), readFloat(), readFloat()];
        const ambient = [readFloat(), readFloat(), readFloat(), readFloat()];
        const specular = [readFloat(), readFloat(), readFloat(), readFloat()];
        const emissive = [readFloat(), readFloat(), readFloat(), readFloat()];

        const specPow = readFloat();
        const flags = readUint32();
        const textureFile = readString();
        const texParam = readFloat();

        // 3 trailing bytes (C# ref: PrimMtrl)
        const unkByte01 = readUint8(); // render/blend mode: 0x18=opaque, 0x20=alpha
        const unkByte02 = readUint8(); // usually 0
        const isAbsolutePath = readUint8(); // bool: texture path is absolute from data root

        // Conditional normal map (flags bit14 = 0x2000)
        let normalMapPath = '';
        let normalMapUint = 0;
        if (flags & 0x2000) {
            normalMapPath = readString();
            normalMapUint = readUint32();
        }

        materials.push({
            name,
            diffuse,
            ambient,
            specular,
            emissive,
            specPow,
            flags,
            textureFile,
            texParam,
            unkByte01,
            unkByte02,
            isAbsolutePath,
            normalMapPath,
            normalMapUint,
        });
    }

    return { signature, materials };
}
