#!/usr/bin/env node
/**
 * nvm-tool — decode and compare Silkroad .nvm files, field by field, in the
 * order the game reads them (CRTNavMeshTerrain::Load,
 * JMX_Library/NavMesh_new/RTNavMeshTerrain.cpp).
 *
 *   node tools/nvm-tool.mjs dump <file.nvm> [--full]
 *   node tools/nvm-tool.mjs diff <a.nvm> <b.nvm> [--max N]
 *   node tools/nvm-tool.mjs diff-dir <dirA> <dirB> [--max N]
 *
 * `diff` compares what the game actually uses; a difference in a field the game
 * never reads is reported as "unused".
 */
import fs from 'node:fs';
import path from 'node:path';

const TILES = 96;
const GRID = 97;

export function decodeNvm(buf) {
    // Some stock files stop early (regions never loaded by the server): keep
    // what was read, zero the rest, and say where it stopped.
    const out = emptyNvm();
    try {
        decodeInto(buf, out);
    } catch (err) {
        if (!(err instanceof RangeError)) throw err;
        out.truncatedAt = out._off;
    }
    delete out._off;
    return out;
}

function emptyNvm() {
    return {
        signature: '', objects: [], cellCount: 0, openCount: 0, cells: [], globalEdges: [], internalEdges: [],
        tileCell: new Uint16Array(TILES * TILES), tileW02: new Uint16Array(TILES * TILES),
        tileFlag: new Uint16Array(TILES * TILES), tileTex: new Uint16Array(TILES * TILES),
        heights: new Float32Array(GRID * GRID), blockFlag: new Uint8Array(36), blockHeight: new Float32Array(36),
        trailingBytes: 0, truncatedAt: null, _off: 0,
    };
}

function decodeInto(buf, n) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let off = 0;
    const u8 = () => { const v = view.getUint8(off); off += 1; n._off = off; return v; };
    const u16 = () => { const v = view.getUint16(off, true); off += 2; n._off = off; return v; };
    const i32 = () => { const v = view.getInt32(off, true); off += 4; n._off = off; return v; };
    const u32 = () => { const v = view.getUint32(off, true); off += 4; n._off = off; return v; };
    const f32 = () => { const v = view.getFloat32(off, true); off += 4; n._off = off; return v; };

    // 12-byte header, skipped unchecked by the game (CMapLoader, MapLoader.cpp)
    n.signature = Buffer.from(buf.subarray(0, 12)).toString('latin1');
    off = 12;

    // Objects: WORD count, 30-byte SNvmObjEntry, WORD link count, 6-byte links
    const objects = n.objects;
    const objectCount = u16();
    for (let i = 0; i < objectCount; i++) {
        const o = {
            objIndex: u32(),
            x: f32(), y: f32(), z: f32(),
            w10: u16(),
            yaw: f32(),
            uid: u16(),
            w18: u16(), // never read by the game
            b1A: u8(),
            b1B: u8(),
            regionID: u16(),
            links: [],
        };
        const linkCount = u16();
        for (let j = 0; j < linkCount; j++) o.links.push([u16(), u16(), u16()]);
        objects.push(o);
    }

    // Cells: int total, int open (stored, never used), then per cell rect + BYTE count + WORD indices
    const cellCount = (n.cellCount = i32());
    n.openCount = i32();
    const cells = n.cells;
    for (let i = 0; i < cellCount; i++) {
        const c = { minX: f32(), minZ: f32(), maxX: f32(), maxZ: f32(), objs: [] };
        const n = u8();
        for (let j = 0; j < n; j++) c.objs.push(u16());
        cells.push(c);
    }

    const readEdge = (global) => {
        const e = {
            x0: f32(), z0: f32(), x1: f32(), z1: f32(),
            flag: u8(), sideA: u8(), sideB: u8(), cellA: u16(), cellB: u16(),
        };
        if (global) { e.regionA = u16(); e.regionB = u16(); }
        return e;
    };
    const globalEdges = n.globalEdges;
    for (let i = 0, n = i32(); i < n; i++) globalEdges.push(readEdge(true));
    const internalEdges = n.internalEdges;
    for (let i = 0, n = i32(); i < n; i++) internalEdges.push(readEdge(false));

    // Tiles: WORD cell, WORD unused, DWORD value (low WORD flags, high WORD tile2d.ifo index)
    const { tileCell, tileW02, tileFlag, tileTex, heights, blockFlag, blockHeight } = n;
    for (let i = 0; i < TILES * TILES; i++) {
        tileCell[i] = u16(); tileW02[i] = u16(); tileFlag[i] = u16(); tileTex[i] = u16();
    }
    for (let i = 0; i < GRID * GRID; i++) heights[i] = f32();
    for (let i = 0; i < 36; i++) blockFlag[i] = u8();
    for (let i = 0; i < 36; i++) blockHeight[i] = f32();

    n.trailingBytes = buf.byteLength - off;
}

function summary(n) {
    const count = (arr, f) => arr.reduce((k, x) => k + (f(x) ? 1 : 0), 0);
    const flagHist = (edges) => {
        const h = {};
        for (const e of edges) h[e.flag] = (h[e.flag] || 0) + 1;
        return h;
    };
    return {
        signature: n.signature,
        objects: n.objects.length,
        objectLinks: n.objects.reduce((k, o) => k + o.links.length, 0),
        cells: n.cellCount,
        openCells: n.openCount,
        maxObjectsPerCell: n.cells.reduce((m, c) => Math.max(m, c.objs.length), 0),
        globalEdges: n.globalEdges.length,
        globalEdgeFlags: flagHist(n.globalEdges),
        internalEdges: n.internalEdges.length,
        internalEdgeFlags: flagHist(n.internalEdges),
        blockedTiles: count(n.tileFlag, (f) => f & 1),
        tilesFlag2: count(n.tileFlag, (f) => f & 2),
        tilesW02NonZero: count(n.tileW02, (w) => w !== 0),
        blockFlags: [...n.blockFlag],
        trailingBytes: n.trailingBytes,
        truncatedAt: n.truncatedAt,
    };
}

// ─── diff ──────────────────────────────────────────────────────────────────
function diffNvm(a, b, max = 10) {
    const out = [];
    const push = (section, msg, unused = false) => out.push({ section, unused, msg });

    if (a.truncatedAt !== null || b.truncatedAt !== null) {
        push('header', `truncated file: A at ${a.truncatedAt ?? '-'}, B at ${b.truncatedAt ?? '-'} (rest read as zeros)`);
    }
    if (a.signature !== b.signature) push('header', `signature "${a.signature}" vs "${b.signature}"`, true);

    // Objects (matched by identity: home region + uid + object.ifo index)
    const key = (o) => `${o.regionID}:${o.uid}:${o.objIndex}`;
    const bByKey = new Map(b.objects.map((o, i) => [key(o), i]));
    const aByKey = new Map(a.objects.map((o, i) => [key(o), i]));
    let shown = 0;
    // Stock files carry stray entries placed tens of thousands of units away
    // (objects of far regions, leftovers of Joymax's tool): no cell can reach
    // them, so they change nothing in game.
    const stray = (o) => o.x < -1920 || o.x > 3840 || o.z < -1920 || o.z > 3840;
    const onlyIn = (side, i, k, o) => {
        if (stray(o)) push('objects', `only in ${side}: #${i} ${k} (stray, at ${o.x.toFixed(0)},${o.z.toFixed(0)})`, true);
        else if (shown++ < max) push('objects', `only in ${side}: #${i} ${k}`);
    };
    for (const [k, ia] of aByKey) {
        if (!bByKey.has(k)) { onlyIn('A', ia, k, a.objects[ia]); continue; }
        const oa = a.objects[ia], ob = b.objects[bByKey.get(k)];
        const d = [];
        for (const f of ['x', 'y', 'z', 'yaw']) if (Math.abs(oa[f] - ob[f]) > 1e-3) d.push(`${f} ${oa[f]} vs ${ob[f]}`);
        if (oa.w10 !== ob.w10) d.push(`w10 ${oa.w10} vs ${ob.w10}`);
        const ua = [];
        if (oa.w18 !== ob.w18) ua.push(`w18 ${oa.w18} vs ${ob.w18}`);
        if (oa.b1A !== ob.b1A) ua.push(`b1A ${oa.b1A} vs ${ob.b1A}`);
        if (oa.b1B !== ob.b1B) ua.push(`b1B ${oa.b1B} vs ${ob.b1B}`);
        // Links: compare as (own edge → linked object KEY, linked edge), sentinels apart
        const linkSet = (n, o) => new Set(o.links.filter((l) => l[0] !== 0xFFFF)
            .map((l) => `${l[2]}->${n.objects[l[0]] ? key(n.objects[l[0]]) : '?' + l[0]}/${l[1]}`));
        const la = linkSet(a, oa), lb = linkSet(b, ob);
        const missing = [...la].filter((x) => !lb.has(x)), extra = [...lb].filter((x) => !la.has(x));
        if (missing.length || extra.length) d.push(`links only A [${missing.join(' ')}] only B [${extra.join(' ')}]`);
        if (d.length && shown++ < max) push('objects', `${k}: ${d.join('; ')}`);
        if (ua.length && shown++ < max) push('objects', `${k}: ${ua.join('; ')}`, true);
    }
    for (const [k, ib] of bByKey) if (!aByKey.has(k)) onlyIn('B', ib, k, b.objects[ib]);

    // Cells and edges: the layouts are compared as the game resolves them, per tile
    if (a.cellCount !== b.cellCount || a.openCount !== b.openCount) {
        push('cells', `count ${a.cellCount}/${a.openCount} open vs ${b.cellCount}/${b.openCount} open`);
    }
    const cellRect = (n, i) => { const c = n.cells[i]; return c ? `${c.minX},${c.minZ}-${c.maxX},${c.maxZ}` : 'none'; };
    let tileDiff = 0, tileShown = 0;
    for (let i = 0; i < TILES * TILES; i++) {
        const ra = cellRect(a, a.tileCell[i]), rb = cellRect(b, b.tileCell[i]);
        if (ra !== rb) {
            tileDiff++;
            if (tileShown++ < max) push('cells', `tile (${i % TILES},${(i / TILES) | 0}) in cell ${ra} vs ${rb}`);
        }
    }
    if (tileDiff) push('cells', `${tileDiff} tile(s) in a differently shaped cell`);

    const blockedA = (i) => a.tileFlag[i] & 1, blockedB = (i) => b.tileFlag[i] & 1;
    let blockDiff = 0;
    const blockSample = [];
    for (let i = 0; i < TILES * TILES; i++) {
        if (blockedA(i) !== blockedB(i)) { blockDiff++; if (blockSample.length < max) blockSample.push(`(${i % TILES},${(i / TILES) | 0}) ${blockedA(i)}/${blockedB(i)}`); }
    }
    if (blockDiff) push('tiles', `${blockDiff} tile(s) differ on bit 0 (blocked): ${blockSample.join(' ')}`);
    let flagDiff = 0, texDiff = 0, w02Diff = 0;
    for (let i = 0; i < TILES * TILES; i++) {
        if ((a.tileFlag[i] & ~1) !== (b.tileFlag[i] & ~1)) flagDiff++;
        if (a.tileTex[i] !== b.tileTex[i]) texDiff++;
        if (a.tileW02[i] !== b.tileW02[i]) w02Diff++;
    }
    if (texDiff) push('tiles', `${texDiff} tile(s) differ on texture (tile2d index)`);
    if (flagDiff) push('tiles', `${flagDiff} tile(s) differ on flag bits other than 0`, true);
    if (w02Diff) push('tiles', `${w02Diff} tile(s) differ on the WORD after the cell`, true);

    const edgeSig = (e) => {
        const p = [[e.x0, e.z0], [e.x1, e.z1]].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
        return `${p[0]}:${p[1]}|${e.flag & 3 ? 'blocked' : 'open'}`;
    };
    for (const [name, ea, eb] of [['globalEdges', a.globalEdges, b.globalEdges], ['internalEdges', a.internalEdges, b.internalEdges]]) {
        const sa = new Set(ea.map(edgeSig)), sb = new Set(eb.map(edgeSig));
        const onlyA = [...sa].filter((x) => !sb.has(x)), onlyB = [...sb].filter((x) => !sa.has(x));
        if (onlyA.length || onlyB.length) {
            push(name, `${ea.length} vs ${eb.length}; ${onlyA.length} only in A, ${onlyB.length} only in B` +
                (onlyA.length ? ` e.g. A ${onlyA.slice(0, 3).join(' ')}` : '') +
                (onlyB.length ? ` e.g. B ${onlyB.slice(0, 3).join(' ')}` : ''));
        }
    }

    let hDiff = 0, hMax = 0;
    for (let i = 0; i < GRID * GRID; i++) {
        const d = Math.abs(a.heights[i] - b.heights[i]);
        if (d > 1e-3) { hDiff++; hMax = Math.max(hMax, d); }
    }
    if (hDiff) push('heights', `${hDiff} height(s) differ, max ${hMax.toFixed(3)}`);
    for (let i = 0; i < 36; i++) {
        if ((a.blockFlag[i] & 2) !== (b.blockFlag[i] & 2)) push('blocks', `block ${i % 6},${(i / 6) | 0} ice bit ${a.blockFlag[i] & 2} vs ${b.blockFlag[i] & 2}`);
        else if (a.blockFlag[i] !== b.blockFlag[i]) push('blocks', `block ${i % 6},${(i / 6) | 0} flag ${a.blockFlag[i]} vs ${b.blockFlag[i]}`, true);
        if ((a.blockFlag[i] & 2) && Math.abs(a.blockHeight[i] - b.blockHeight[i]) > 1e-3) {
            push('blocks', `block ${i % 6},${(i / 6) | 0} ice height ${a.blockHeight[i]} vs ${b.blockHeight[i]}`);
        }
    }
    return out;
}

function printDiff(name, diffs, showUnused) {
    const used = diffs.filter((d) => !d.unused);
    const unused = diffs.filter((d) => d.unused);
    console.log(`== ${name}: ${used.length} difference(s) the game uses, ${unused.length} in unused fields`);
    for (const d of used) console.log(`  [${d.section}] ${d.msg}`);
    if (showUnused) for (const d of unused) console.log(`  (unused) [${d.section}] ${d.msg}`);
}

function main() {
    const [cmd, ...rest] = process.argv.slice(2);
    const opt = (name, def) => { const i = rest.indexOf(name); return i >= 0 ? rest.splice(i, 2)[1] : def; };
    const flag = (name) => { const i = rest.indexOf(name); if (i >= 0) { rest.splice(i, 1); return true; } return false; };
    const max = Number(opt('--max', 10));
    const read = (p) => decodeNvm(fs.readFileSync(p));

    if (cmd === 'dump' && rest[0]) {
        const full = flag('--full');
        const n = read(rest[0]);
        if (!full) { console.log(JSON.stringify(summary(n), null, 2)); return; }
        const plain = { ...n };
        for (const k of ['tileCell', 'tileW02', 'tileFlag', 'tileTex', 'heights', 'blockFlag', 'blockHeight']) plain[k] = [...n[k]];
        console.log(JSON.stringify(plain, null, 1));
        return;
    }
    if (cmd === 'diff' && rest[1]) {
        const showUnused = flag('--unused');
        printDiff(`${rest[0]} vs ${rest[1]}`, diffNvm(read(rest[0]), read(rest[1]), max), showUnused);
        return;
    }
    if (cmd === 'diff-dir' && rest[1]) {
        const showUnused = flag('--unused');
        const names = fs.readdirSync(rest[0]).filter((f) => /^nv_[0-9a-f]{4}\.nvm$/i.test(f));
        let same = 0, missing = 0;
        for (const f of names) {
            const pb = path.join(rest[1], f);
            if (!fs.existsSync(pb)) { missing++; continue; }
            const diffs = diffNvm(read(path.join(rest[0], f)), read(pb), max);
            if (!diffs.some((d) => !d.unused)) { same++; if (!showUnused) continue; }
            printDiff(f, diffs, showUnused);
        }
        console.log(`\n${names.length} file(s): ${same} identical for the game, ${missing} missing in ${rest[1]}`);
        return;
    }
    console.log('usage:\n  nvm-tool dump <file.nvm> [--full]\n  nvm-tool diff <a.nvm> <b.nvm> [--max N] [--unused]\n  nvm-tool diff-dir <dirA> <dirB> [--max N] [--unused]');
    process.exitCode = 1;
}

// Run only as a script, not when imported.
if (/nvm-tool\.mjs$/.test(process.argv[1] || '')) main();
