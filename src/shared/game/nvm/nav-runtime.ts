/**
 * The game server's navigation runtime, ported from the C++ of
 * JMX_Library/NavMesh_new (RTNavMeshTerrain.cpp, RTNavMeshObj.cpp, RTNavEdge.cpp,
 * RTNavEdgeGlobal.cpp, RTNavCellTri.cpp, RegionManagerBody.cpp, RegionID.cpp,
 * MapLoader.cpp, EngineCommon/EngineMath.cpp).
 *
 * Pure module: no three.js, no file system. The caller hands it parsed .nvm data
 * (parseNVM) and BMS buffers, and a NavWorld that returns the terrain mesh of a
 * region ID ((z << 8) | x).
 *
 * All coordinates are the game's: region-local x / z in 0 .. 1920, y up.
 *
 * Differences with the binary (deliberate, see the notes at each place):
 *  - JS doubles instead of x87 / float32 stores: results can differ in the last
 *    float bits.
 *  - Event zones (DispatchEdgeEvent / DispatchZoneEvent) are not dispatched: they
 *    need the game's zone callbacks; they count as "not refused" (0).
 *  - Dungeon instances (mesh type 3) and missing object meshes have no mesh here:
 *    the instance is skipped (the binary would assert / crash).
 *  - Out-of-range indexes that would throw (at()) or read past an array in the
 *    binary give null / "blocked" instead.
 *  - g_vNavObjEdgeHit (only read by CanSee) is not kept.
 */

import { applyNavmeshPlane, sampleTerrainHeight } from '@/shared/game/engine/terrain-triangulation';

// ─── Constants ───────────────────────────────────────────────────────────────

export const REGION_SIZE = 1920; // dbl_B45AD0
const TILE_COUNT = 96;
const HEIGHT_COUNT = 97;

/** ResolveMove result bits (RegionManagerBody.h / RTNavMeshTerrain.h). */
export const NAV_COLLIDED = 0x1; // a wall stopped the move short
export const NAV_LINK_EDGE = 0x2; // object mesh: left over a linked outline edge (kind 8)
export const NAV_ENTERED = 0x4; // object mesh: entered from the terrain (FindEdgeCross)
export const NAV_WALL = 0x10; // object mesh: left over an open edge (onto the terrain)
export const NAV_OUT_OF_CROSSINGS = 0x20; // SNavMoveContext::nLimit ran out
export const NAV_BLOCKED = 0x10000000; // refused: the place is not taken
export const NAV_OUT_OF_INSTANCE = 0x20000000;

// flt_B462F0 / flt_B45DF8 (RTNavMeshTerrain.cpp): the clamp of a global edge crossing.
const NAVTERRAIN_EDGE_MAX = Math.fround(1919.99);
const NAVTERRAIN_EDGE_MIN = Math.fround(0.01);
// dbl_B45DE8 (CRTNavCellQuad::StepTowardCenter) and 0.2f (CRTNavCellTri::StepToCenter).
const QUAD_STEP = 0.199999988079071;
const TRI_STEP = Math.fround(0.2);
// The wall step of MoveAcrossCells (0.01 as a double, 0.009999999776482582).
const WALL_STEP = 0.009999999776482582;
const FIND_EDGE_STEP = Math.fround(0.01);
// CMapLoader::InitDirectionTable: 256 directions, 2 pi / 256 apart.
const DIRECTION_STEP = 0.02454360015690327;

// ─── Basic types ─────────────────────────────────────────────────────────────

export interface Pt {
    x: number;
    z: number;
}

export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

export interface Line2D {
    p0: Pt;
    p1: Pt;
}

/** The place of an object on the navigation mesh (NavPlace, RegionID.h). */
export interface NavPlace {
    /** dw00: the cell (terrain quad or object triangle), null when none. */
    cell: NavCell | null;
    /** dw04: the object instance the place stands on, null on the terrain. */
    inst: NavInstance | null;
    /** wRegionID: (z << 8) | x. */
    region: number;
    x: number;
    y: number;
    z: number;
}

/** SNavMoveContext (RegionManagerBody.h), the parts the move reads. */
export interface NavMoveContext {
    dw00: number;
    nLimit: number;
    hitEdge: NavEdgeObj | null;
}

export interface NavWorld {
    /** CRegionManagerBody::GetRegionMesh: the loaded terrain mesh of the region, or null. */
    getRegionMesh(regionID: number): NavMeshTerrain | null;
}

export type NavCell = NavCellQuad | NavCellTri;

export function makePlace(region: number, x: number, y: number, z: number): NavPlace {
    return { cell: null, inst: null, region, x, y, z };
}

export function clonePlace(p: NavPlace): NavPlace {
    return { cell: p.cell, inst: p.inst, region: p.region, x: p.x, y: p.y, z: p.z };
}

function copyPlace(dst: NavPlace, src: NavPlace): void {
    dst.cell = src.cell;
    dst.inst = src.inst;
    dst.region = src.region;
    dst.x = src.x;
    dst.y = src.y;
    dst.z = src.z;
}

// ─── EngineMath ──────────────────────────────────────────────────────────────

/** Line2D_Intersect (EngineMath.cpp): t along B, s along A; *pOut is written whenever the
 *  lines are not parallel (even when the result is not 2). */
export function line2DIntersect(a: Line2D, out: Pt | null, b: Line2D): number {
    const fBZ0 = b.p0.z - a.p0.z;
    const fAX = a.p1.x - a.p0.x;
    const fBX0 = b.p0.x - a.p0.x;
    const fAZ = a.p1.z - a.p0.z;
    const fBX = b.p1.x - b.p0.x;
    const fBZ = b.p1.z - b.p0.z;
    const fNum = fAX * fBZ0 - fAZ * fBX0;
    const fDen = fAZ * fBX - fAX * fBZ;
    if (fDen === 0) return fNum === 0 ? 0 : 5;
    const fT = fNum / fDen;
    const fS = (fBZ0 * fBX - fBX0 * fBZ) / fDen;
    if (out) {
        out.x = fBX * fT + b.p0.x;
        out.z = fBZ * fT + b.p0.z;
    }
    // The tests in the binary's order (a NaN parameter counts as inside for t, outside for s).
    if (!(fT < 0 || fT > 1)) {
        if (fS >= 0) {
            if (fS <= 1) return 2;
            if (fS >= 0 && fS <= 1) return 3;
        }
    } else if (fS >= 0 && fS <= 1) {
        return 3;
    }
    if (fT < 0 || 1 < fT) return 1;
    return 4;
}

/** NavEdgeLine::Normalize (sub_9A77A0). */
function normalize2(v: Pt): void {
    const fLen = Math.sqrt(v.z * v.z + v.x * v.x);
    const fInv = fLen > 0 ? 1 / fLen : 0;
    v.x *= fInv;
    v.z *= fInv;
}

/** NavEdgeLine (RTNavEdgeGlobal.h): the 2D line of an edge with its cached normal. */
class NavEdgeLine {
    line: Line2D;
    private nx = 0;
    private nz = 0;
    private hasNormal = false;

    constructor(p0x: number, p0z: number, p1x: number, p1z: number) {
        this.line = { p0: { x: p0x, z: p0z }, p1: { x: p1x, z: p1z } };
    }

    /** NavEdgeLine::ComputeNormal (sub_9A7750). */
    private computeNormal(): void {
        const n = { x: this.line.p1.x - this.line.p0.x, z: this.line.p1.z - this.line.p0.z };
        normalize2(n);
        this.nx = n.z;
        this.nz = -n.x;
        this.hasNormal = true;
    }

    /** NavEdgeLine::Classify (sub_9A76D0): 2 above fEpsilon, 1 below -fEpsilon, else 0. */
    classify(p: Pt, eps: number): number {
        if (!this.hasNormal) this.computeNormal();
        const fDist = this.nz * (p.z - this.line.p0.z) + this.nx * (p.x - this.line.p0.x);
        if (eps < fDist) return 2;
        return -eps > fDist ? 1 : 0;
    }
}

// ─── Terrain cells and edges ─────────────────────────────────────────────────

/** CRTNavEdgeInternal / CRTNavEdgeGlobal (RTNavEdge.h). */
export class NavEdgeTerrain {
    readonly mesh: NavMeshTerrain;
    readonly isGlobal: boolean;
    readonly line: NavEdgeLine;
    readonly flag: number;
    readonly sideA: number;
    readonly sideB: number;
    readonly cellAIndex: number;
    readonly cellBIndex: number;
    readonly regionA: number;
    readonly regionB: number;
    cellA: NavCellQuad | null = null;
    private linkedCellB: NavCellQuad | null = null;

    constructor(
        mesh: NavMeshTerrain,
        isGlobal: boolean,
        src: { min: Pt; max: Pt; flag: number; dirs: number[]; cells: number[]; regions?: number[] },
    ) {
        this.mesh = mesh;
        this.isGlobal = isGlobal;
        // The parser names the two ends of the 16-byte line min / max.
        this.line = new NavEdgeLine(src.min.x, src.min.z, src.max.x, src.max.z);
        this.flag = src.flag & 0xff;
        this.sideA = src.dirs[0] & 0xff;
        this.sideB = src.dirs[1] & 0xff;
        this.cellAIndex = src.cells[0] & 0xffff;
        this.cellBIndex = src.cells[1] & 0xffff;
        this.regionA = isGlobal && src.regions ? src.regions[0] & 0xffff : 0xffff;
        this.regionB = isGlobal && src.regions ? src.regions[1] & 0xffff : 0xffff;
    }

    /** CRTNavEdge::IsBorder (sub_9A7810): flag bits 0 / 1, the edge has one cell only. */
    isBorder(): boolean {
        return (this.flag & 3) !== 0;
    }

    /** CRTNavEdgeInternal::LinkCells (0x9C0A40). */
    linkInternal(): void {
        this.cellA = this.mesh.getCell(this.cellAIndex);
        if (this.cellA) this.cellA.addEdge(this.sideA, this);
        if ((this.flag & 3) === 0) {
            this.linkedCellB = this.mesh.getCell(this.cellBIndex);
            if (this.linkedCellB) this.linkedCellB.addEdge(this.sideB, this);
        }
    }

    /** CRTNavEdgeGlobal::LinkCells (0x9C0B10): only the own cell gets the edge in its side
     *  list. The other region's cell is looked up when needed (the server links once after
     *  every region is loaded, CRegionManagerBody::VisitMeshes; the editor loads regions
     *  as you go, so the link is lazy). */
    linkGlobal(): void {
        this.cellA = this.mesh.getCell(this.cellAIndex);
        if (this.cellA) this.cellA.addEdge(this.sideA, this);
    }

    get cellB(): NavCellQuad | null {
        if (!this.isGlobal) return this.linkedCellB;
        if ((this.flag & 3) !== 0) return null;
        const other = this.mesh.world.getRegionMesh(this.regionB);
        return other ? other.getCell(this.cellBIndex) : null;
    }

    /** CRTNavEdge::GetOtherCell (sub_9C0A30). */
    getOtherCell(cell: NavCellQuad): NavCellQuad | null {
        if (this.cellA === cell) return this.cellB;
        return this.cellA;
    }
}

/** CRTNavCellQuad (RTNavEdge.h): an axis-aligned rectangle of the region. */
export class NavCellQuad {
    readonly isTri = false as const;
    readonly mesh: NavMeshTerrain;
    readonly index: number;
    readonly minX: number;
    readonly minZ: number;
    readonly maxX: number;
    readonly maxZ: number;
    readonly centerX: number;
    readonly centerZ: number;
    readonly objects: NavInstance[] = [];
    readonly sides: NavEdgeTerrain[][] = [[], [], [], []];
    edgeCount = 0;

    constructor(mesh: NavMeshTerrain, index: number, minX: number, minZ: number, maxX: number, maxZ: number) {
        this.mesh = mesh;
        this.index = index;
        this.minX = minX;
        this.minZ = minZ;
        this.maxX = maxX;
        this.maxZ = maxZ;
        // CRTNavCellQuad::Load (vf10)
        this.centerX = (minX + maxX) * 0.5;
        this.centerZ = 0.5 * (maxZ + minZ);
    }

    addEdge(side: number, edge: NavEdgeTerrain): void {
        // A side byte above 3 would write past m_avecEdge[4] in the binary: not linked here,
        // still counted like the binary does.
        if (side < 4) this.sides[side].push(edge);
        this.edgeCount++;
    }

    /** CRTNavCellQuad::ContainsPoint (sub_9C14B0). */
    containsPoint(p: Pt): boolean {
        return this.minX <= p.x && p.x < this.maxX && this.minZ <= p.z && p.z < this.maxZ;
    }

    /** CRTNavCellQuad::ContainsLine (sub_9C1460). */
    containsLine(l: Line2D): boolean {
        return this.containsPoint(l.p0) && this.containsPoint(l.p1);
    }

    /** CRTNavCellQuad::StepTowardCenter (sub_9C1050): at most 0.2 towards the centre. */
    stepTowardCenter(p: Pt): void {
        const v = { x: this.centerX - p.x, z: this.centerZ - p.z };
        const fLen = Math.sqrt(v.z * v.z + v.x * v.x);
        if (fLen > QUAD_STEP) {
            normalize2(v);
            v.x *= QUAD_STEP;
            v.z *= QUAD_STEP;
        }
        p.x += v.x;
        p.z += v.z;
    }

    /** CRTNavCellQuad::CrossEdge (vf09, 0x9C10E0): 2 with the crossed edge (out.edge), the
     *  cell behind it (out.next) and the crossing (cross); else 1 when the segment lies in
     *  the rectangle for every edge, 0 otherwise. */
    crossEdge(line: Line2D, out: { next: NavCellQuad | null; edge: NavEdgeTerrain | null }, cross: Pt): number {
        let nInside = 0;
        for (let side = 0; side < 4; side++) {
            const edges = this.sides[side];
            for (let i = 0; i < edges.length; i++) {
                const edge = edges[i];
                const nSign1 = 2 * (edge.line.classify(line.p1, 0) === 2 ? 1 : 0) - 1;
                const nSign0 = 2 * (edge.line.classify(line.p0, 0) === 2 ? 1 : 0) - 1;
                if (nSign0 * nSign1 >= 0) {
                    if (this.containsLine(line)) nInside++;
                } else {
                    const n = line2DIntersect(edge.line.line, cross, line);
                    if (n === 2 || n === 3) {
                        out.next = edge.getOtherCell(this);
                        out.edge = edge;
                        return 2;
                    }
                }
            }
        }
        return nInside === this.edgeCount ? 1 : 0;
    }
}

// ─── Object meshes ───────────────────────────────────────────────────────────

/** SNavObjVertex: the position and the direction of the map loader's table (cos, -sin). */
export interface NavObjVertex {
    x: number;
    y: number;
    z: number;
    dirX: number;
    dirZ: number;
}

/** SNavBuildRecord3C: an edge of an object mesh. */
export class NavEdgeObj {
    readonly kind: number;
    readonly v0: NavObjVertex;
    readonly v1: NavObjVertex;
    readonly cell0: NavCellTri | null;
    readonly cell1: NavCellTri | null;
    readonly used: number;
    /** Index in its vector (outline: the index the .nvm link table uses). */
    readonly index: number;
    readonly outline: boolean;
    private cachedLine: Line2D | null = null;

    constructor(
        kind: number,
        v0: NavObjVertex,
        v1: NavObjVertex,
        cell0: NavCellTri | null,
        cell1: NavCellTri | null,
        used: number,
        index: number,
        outline: boolean,
    ) {
        this.kind = kind;
        this.v0 = v0;
        this.v1 = v1;
        this.cell0 = cell0;
        this.cell1 = cell1;
        this.used = used;
        this.index = index;
        this.outline = outline;
    }

    /** SNavBuildRecord3C::GetLine (sub_9C00C0). */
    getLine(): Line2D {
        if (!this.cachedLine) {
            this.cachedLine = { p0: { x: this.v0.x, z: this.v0.z }, p1: { x: this.v1.x, z: this.v1.z } };
        }
        return this.cachedLine;
    }

    /** SNavBuildRecord3C::GetOtherCell (sub_9C04B0). */
    getOtherCell(cell: NavCellTri | null): NavCellTri | null {
        if (this.cell0 === cell) return this.cell1;
        return this.cell0;
    }
}

/** CRTNavCellTri (RTNavCellTri.h): a triangle cell of an object mesh. */
export class NavCellTri {
    readonly isTri = true as const;
    readonly mesh: NavMeshObj;
    readonly index: number;
    readonly v: [NavObjVertex, NavObjVertex, NavObjVertex];
    readonly centerX: number;
    readonly centerZ: number;
    readonly w20: number;
    /** m_adw28: the edges of the sides, in load order (outline edges first). */
    readonly sides: NavEdgeObj[] = [];
    private sideCount = 0;
    event = 0;
    // NavTriangle::ComputePlane / Plane::FromPoints (the same plane).
    private planeReady = false;
    private nx = 0;
    private ny = 0;
    private nz = 0;
    private pd = 0;

    constructor(mesh: NavMeshObj, index: number, v0: NavObjVertex, v1: NavObjVertex, v2: NavObjVertex, w20: number) {
        this.mesh = mesh;
        this.index = index;
        this.v = [v0, v1, v2];
        this.w20 = w20;
        // CRTNavCellTri::Init (sub_9C01D0)
        this.centerX = (v0.x + v1.x + v2.x) / 3;
        this.centerZ = (v0.z + v1.z + v2.z) / 3;
    }

    /** CRTNavCellTri::AddSide (sub_9C0300). BUG(GS-2770): a 4th side goes past the array
     *  into the triangle cache, which GetTriangle overwrites; dropped here. */
    addSide(edge: NavEdgeObj): void {
        if (this.sideCount <= 3) {
            if (this.sideCount < 3) this.sides.push(edge);
            this.sideCount++;
        }
    }

    private ensurePlane(): void {
        if (this.planeReady) return;
        const [a, b, c] = this.v;
        const e1x = c.x - a.x;
        const e1y = c.y - a.y;
        const e1z = c.z - a.z;
        const e2x = b.x - a.x;
        const e2y = b.y - a.y;
        const e2z = b.z - a.z;
        let nx = e1z * e2y - e2z * e1y;
        let ny = e2z * e1x - e1z * e2x;
        let nz = e1y * e2x - e1x * e2y;
        // Vector3::Normalize: a zero vector stays zero.
        const len = Math.sqrt(ny * ny + nx * nx + nz * nz);
        const s = len > 0 ? 1 / len : 0;
        nx *= s;
        ny *= s;
        nz *= s;
        this.nx = nx;
        this.ny = ny;
        this.nz = nz;
        this.pd = -(nx * a.x + a.y * ny + a.z * nz);
        this.planeReady = true;
    }

    /** CRTNavCellTri::CalcHeight (sub_9C0350): y on the plane (0 for a vertical plane). */
    calcHeight(pos: Vec3): void {
        this.ensurePlane();
        let y = 0;
        if (this.ny !== 0) y = -((this.nz * pos.z + this.nx * pos.x + this.pd) / this.ny);
        pos.y = y;
    }

    /** One edge of NavTriangle::ProjectContains (ProjectEdgeSide). */
    private edgeSide(from: NavObjVertex, to: NavObjVertex, pos: Vec3): number {
        const ex = to.x - from.x;
        const ey = to.y - from.y;
        const ez = to.z - from.z;
        const sx = ez * this.ny - this.nz * ey;
        const sy = this.nz * ex - ez * this.nx;
        const sz = ey * this.nx - ex * this.ny;
        return (pos.y - from.y) * sy + (pos.x - from.x) * sx + (pos.z - from.z) * sz;
    }

    /** CRTNavCellTri::ProjectContains (sub_9C0330, NavTriangle::ProjectContains 0x9C0620):
     *  pos.y on the plane, and whether x / z lie in the triangle. */
    projectContains(pos: Vec3): boolean {
        this.calcHeight(pos);
        const [a, b, c] = this.v;
        if (this.edgeSide(a, b, pos) < 0) return false;
        if (this.edgeSide(b, c, pos) < 0) return false;
        return !(this.edgeSide(c, a, pos) < 0);
    }

    /** CRTNavCellTri::ClassifyPointXZ (sub_9B58D0): -1 outside, 1 strictly inside, 0 on an edge. */
    classifyPointXZ(p: Pt): number {
        const [a, b, c] = this.v;
        const side = (v0: NavObjVertex, v1: NavObjVertex): number => {
            const fNormX = v1.z - v0.z;
            const fNormZ = -(v1.x - v0.x);
            return (p.z - v0.z) * fNormZ + (p.x - v0.x) * fNormX;
        };
        const s0 = side(a, b);
        if (s0 < 0) return -1;
        const s1 = side(b, c);
        if (s1 < 0) return -1;
        const s2 = side(c, a);
        if (s2 < 0) return -1;
        return s0 !== 0 && s1 !== 0 && s2 !== 0 ? 1 : 0;
    }

    /** CRTNavCellTri::StepToCenter (sub_9C0270): at most 0.2 towards the centre. */
    stepToCenter(p: Pt): void {
        const dir = { x: this.centerX - p.x, z: this.centerZ - p.z };
        const len = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
        if (len > TRI_STEP) {
            normalize2(dir);
            dir.x *= TRI_STEP;
            dir.z *= TRI_STEP;
        }
        p.x += dir.x;
        p.z += dir.z;
    }
}

/** A mutable flag word passed by pointer in the binary. */
interface Flags {
    v: number;
}

/** CRTNavMeshObj (RTNavMeshObj.h): the navigation mesh of an object (BMS nav section). */
export class NavMeshObj {
    readonly vertices: NavObjVertex[] = [];
    readonly cells: NavCellTri[] = [];
    /** m_avecEdge[0] (outline) and m_avecEdge[1] (inline). */
    readonly outline: NavEdgeObj[] = [];
    readonly inline: NavEdgeObj[] = [];
    gridOriginX = 0;
    gridOriginZ = 0;
    gridWidth = 0;
    gridHeight = 0;
    readonly grid: NavEdgeObj[][] = [];
    readonly eventNames: string[] = [];
    /** m_by94: one event named "event" on a mesh of two cells. */
    by94 = false;
    /** m_dwFlags98: the BMS nav flags. */
    flags98 = 0;

    /**
     * CMapLoader::LoadBmsMesh (sub_9AB5D0) + CRTNavMeshObj::Load (sub_9B36A0) + SNavObjGrid::Load
     * (sub_9B3270): the nav section of a BMS file (offset in the header at +0x28, flags at
     * +0x38). Null without a nav section or on a read error.
     */
    static fromBMS(buffer: ArrayBuffer): NavMeshObj | null {
        if (buffer.byteLength < 0x3c) return null;
        const view = new DataView(buffer);
        const navOffset = view.getUint32(0x28, true);
        if (!navOffset || navOffset >= buffer.byteLength) return null;
        const flags = view.getUint32(0x38, true);
        try {
            return NavMeshObj.parseNav(view, navOffset, flags);
        } catch {
            return null;
        }
    }

    private static parseNav(view: DataView, start: number, flags: number): NavMeshObj {
        let off = start;
        const u8 = () => view.getUint8(off++);
        const u16 = () => {
            const v = view.getUint16(off, true);
            off += 2;
            return v;
        };
        const u32 = () => {
            const v = view.getUint32(off, true);
            off += 4;
            return v;
        };
        const i32 = () => {
            const v = view.getInt32(off, true);
            off += 4;
            return v;
        };
        const f32 = () => {
            const v = view.getFloat32(off, true);
            off += 4;
            return v;
        };
        const at = <T>(arr: T[], i: number): T => {
            if (i < 0 || i >= arr.length) throw new RangeError('index');
            return arr[i];
        };

        const mesh = new NavMeshObj();
        mesh.flags98 = flags;

        const vertexCount = u32();
        for (let i = 0; i < vertexCount; i++) {
            const x = f32();
            const y = f32();
            const z = f32();
            const dir = u8();
            // CMapLoader::GetDirection / InitDirectionTable
            const angle = Math.fround(dir * DIRECTION_STEP);
            mesh.vertices.push({ x, y, z, dirX: Math.fround(Math.cos(angle)), dirZ: Math.fround(-Math.sin(angle)) });
        }

        const cellCount = u32();
        for (let i = 0; i < cellCount; i++) {
            const a = u16();
            const b = u16();
            const c = u16();
            const w20 = u16();
            const cell = new NavCellTri(mesh, i, at(mesh.vertices, a), at(mesh.vertices, b), at(mesh.vertices, c), w20);
            if (flags & 2) cell.event = u8();
            mesh.cells.push(cell);
        }

        for (let vec = 0; vec < 2; vec++) {
            const count = u32();
            const list = vec === 0 ? mesh.outline : mesh.inline;
            for (let i = 0; i < count; i++) {
                const va = u16();
                const vb = u16();
                const ca = u16();
                const cb = u16();
                const kind = u8();
                const used = flags & 1 ? u8() : 0;
                const cell0 = at(mesh.cells, ca);
                const cell1 = cb !== 0xffff ? at(mesh.cells, cb) : null;
                const edge = new NavEdgeObj(kind, at(mesh.vertices, va), at(mesh.vertices, vb), cell0, cell1, used, i, vec === 0);
                cell0.addSide(edge);
                if (cell1) cell1.addSide(edge);
                list.push(edge);
            }
        }

        if (flags & 4) {
            const eventCount = i32();
            const decoder = new TextDecoder('latin1');
            for (let i = 0; i < eventCount; i++) {
                const len = u32();
                if (off + len > view.byteLength) throw new RangeError('event name');
                mesh.eventNames.push(decoder.decode(new Uint8Array(view.buffer, view.byteOffset + off, len)));
                off += len;
            }
            const last = mesh.eventNames[mesh.eventNames.length - 1];
            if (eventCount === 1 && cellCount === 2 && (last === 'event' || last === 'EVENT')) mesh.by94 = true;
        }

        // SNavObjGrid::Load: the entries index the outline edges.
        mesh.gridOriginX = f32();
        mesh.gridOriginZ = f32();
        mesh.gridWidth = i32();
        mesh.gridHeight = i32();
        const gridCells = u32();
        for (let i = 0; i < gridCells; i++) {
            const n = u32();
            const list: NavEdgeObj[] = [];
            for (let j = 0; j < n; j++) list.push(at(mesh.outline, u16()));
            mesh.grid.push(list);
        }
        return mesh;
    }

    /** CRTNavMeshObj::FindHeight (vf01, 0x9B4A90): the first cell holding x / z sets y. */
    findHeight(pos: Vec3): boolean {
        for (const cell of this.cells) if (cell.projectContains(pos)) return true;
        return false;
    }

    /** CRTNavMeshObj::ContainsPoint (sub_9B4C50). */
    containsPoint(pos: Vec3): boolean {
        const v = { x: pos.x, y: pos.y, z: pos.z };
        let result = false;
        for (const cell of this.cells) if (cell.projectContains(v)) result = true;
        return result;
    }

    /** CRTNavMeshObj::FindCell (sub_9B4B00): the cell holding x / z whose height is nearest
     *  to pos.y; pos becomes the position on it. (The cell event is not dispatched.) */
    findCell(pos: Vec3): NavCellTri | null {
        let fBest = -1;
        let best: NavCellTri | null = null;
        let bx = pos.x;
        let by = pos.y;
        let bz = pos.z;
        const v = { x: pos.x, y: pos.y, z: pos.z };
        for (const cell of this.cells) {
            if (!cell.projectContains(v)) continue;
            const fDist = Math.abs(v.y - pos.y);
            if (fDist < fBest || !(fBest >= 0)) {
                fBest = fDist;
                best = cell;
                bx = v.x;
                by = v.y;
                bz = v.z;
            }
        }
        pos.x = bx;
        pos.y = by;
        pos.z = bz;
        return best;
    }

    /** CRTNavMeshObj::EnterByEdge (sub_9B5800): the cell of outline edge nEdge, the position
     *  pulled onto it (the side crossed by the line from the cell's centre) and its y. */
    enterByEdge(nEdge: number, pos: Vec3): NavCellTri | null {
        const edge = this.outline[nEdge];
        if (!edge) return null; // at() throws in the binary
        const cell = edge.getOtherCell(null);
        if (!cell) return null;
        const cross = { x: pos.x, z: pos.z };
        const line: Line2D = { p0: { x: cell.centerX, z: cell.centerZ }, p1: { x: cross.x, z: cross.z } };
        for (let i = 0; i < 3; i++) {
            const side = cell.sides[i];
            if (!side) continue;
            if (line2DIntersect(side.getLine(), cross, line) === 2) {
                cell.stepToCenter(cross);
                pos.x = cross.x;
                pos.z = cross.z;
                break;
            }
        }
        cell.projectContains(pos);
        return cell;
    }

    /** The CLAMP() of FindEdgeCross (lines 720 .. 724). */
    private static clampGrid(value: number, count: number): number {
        if (count - 1 >= 0) {
            if (value < 0) return 0;
        } else {
            value = 0;
        }
        if (value >= count - 1) value = count - 1;
        return value;
    }

    /**
     * CRTNavMeshObj::FindEdgeCross (sub_9B4D30): the outline edge of the grid cells between
     * from and to that the segment to -> from crosses nearest to `to` (kind 0x10 skipped).
     * Kind 1 with nMode 1: `to` past the nearer corner, flag 1, the given cell. Else flag 4,
     * `to` the crossing stepped into the edge's first cell, that cell.
     */
    findEdgeCross(from: Vec3, cell: NavCell | null, to: Vec3, flags: Flags, nMode: number): NavCell | null {
        let nMinX = Math.trunc((to.x - this.gridOriginX) / 100);
        let nMinZ = Math.trunc((to.z - this.gridOriginZ) / 100);
        let nMaxX = Math.trunc((from.x - this.gridOriginX) / 100);
        let nMaxZ = Math.trunc((from.z - this.gridOriginZ) / 100);
        nMinX = NavMeshObj.clampGrid(nMinX, this.gridWidth);
        nMinZ = NavMeshObj.clampGrid(nMinZ, this.gridHeight);
        nMaxX = NavMeshObj.clampGrid(nMaxX, this.gridWidth);
        nMaxZ = NavMeshObj.clampGrid(nMaxZ, this.gridHeight);
        if (nMinX > nMaxX) [nMinX, nMaxX] = [nMaxX, nMinX];
        if (nMinZ > nMaxZ) [nMinZ, nMaxZ] = [nMaxZ, nMinZ];

        let best: NavEdgeObj | null = null;
        let fBest = 0;
        const ptBest = { x: 0, z: 0 };
        const segment: Line2D = { p0: { x: to.x, z: to.z }, p1: { x: from.x, z: from.z } };
        const hit = { x: 0, z: 0 };
        for (let z = nMinZ; z <= nMaxZ; z++) {
            for (let x = nMinX; x <= nMaxX; x++) {
                if (x < 0 || z < 0 || x >= this.gridWidth || z >= this.gridHeight) continue;
                const idx = x + z * this.gridWidth;
                if (idx >= this.grid.length) continue;
                for (const edge of this.grid[idx]) {
                    if (edge.kind & 0x10) continue;
                    if (line2DIntersect(edge.getLine(), hit, segment) !== 2) continue;
                    const dx = to.x - hit.x;
                    const dz = to.z - hit.z;
                    const fDist = dz * dz + dx * dx;
                    if (!best || fBest > fDist) {
                        fBest = fDist;
                        best = edge;
                        ptBest.x = hit.x;
                        ptBest.z = hit.z;
                    }
                }
            }
        }
        if (!best) return cell;

        const cell0 = best.cell0;
        // (edge / cell events: not dispatched)
        if (best.kind & 0x80) {
            flags.v |= 0x80;
            if (this.flags98 & 8) flags.v |= 0x100;
        }
        if (best.kind & 0x20) flags.v |= 8;
        if (best.kind & 1 && nMode === 1) {
            const d0x = best.v0.x - ptBest.x;
            const d0z = best.v0.z - ptBest.z;
            const d1x = best.v1.x - ptBest.x;
            const d1z = best.v1.z - ptBest.z;
            const corner = d1z * d1z + d1x * d1x <= d0z * d0z + d0x * d0x ? best.v1 : best.v0;
            to.x = ptBest.x + corner.dirX * FIND_EDGE_STEP;
            to.z = ptBest.z + FIND_EDGE_STEP * corner.dirZ;
            flags.v |= 1;
            return cell;
        }
        if (!cell0) return cell; // the binary dereferences it
        flags.v |= 4;
        cell0.stepToCenter(ptBest);
        to.x = ptBest.x;
        to.z = ptBest.z;
        return cell0;
    }

    /**
     * CRTNavMeshObj::MoveAcrossCells (sub_9B5380, recursive in the binary, a loop here: the
     * recursion is a tail call). The segment from -> *to across the cell sides; the cell where
     * the move ends, or null when it left the mesh over a wall / open edge (flag 0x10).
     */
    moveAcrossCells(
        startCell: NavCellTri,
        startFrom: Pt,
        to: Pt,
        flags: Flags,
        nMode: number,
        ctx: NavMoveContext,
        startSkip: NavEdgeObj | null,
    ): NavCellTri | null {
        let cell = startCell;
        let from = { x: startFrom.x, z: startFrom.z };
        let skip = startSkip;
        for (;;) {
            const line: Line2D = { p0: { x: from.x, z: from.z }, p1: { x: to.x, z: to.z } };
            const cross = { x: 0, z: 0 };
            let edge: NavEdgeObj | null = null;
            let i: number;
            for (i = 0; i < 3; i++) {
                edge = cell.sides[i] ?? null;
                if (!edge) continue; // a missing side: the binary dereferences 0
                if (edge !== skip && line2DIntersect(edge.getLine(), cross, line) === 2) break;
            }
            if (i >= 3 || !edge) return cell;
            ctx.hitEdge = edge;
            if (!ctx.nLimit) {
                flags.v |= 0x20;
                return cell;
            }
            ctx.nLimit--;
            const other = edge.getOtherCell(cell);
            // (edge / cell events: not dispatched)

            const kind = edge.kind;
            if (kind & 0x80) {
                flags.v |= 0x80;
                if (this.flags98 & 8) flags.v |= 0x100;
            }
            if (kind & 0x20) flags.v |= 8;

            if (kind & 4) {
                // A passable edge: on into the other cell unless it is one-way against the move.
                if (kind & 2 && edge.cell0 === cell) flags.v |= 1;
                if (!(flags.v & 1) && kind & 1 && edge.cell1 === cell) flags.v |= 1;
                if (flags.v & 1 || !other) {
                    // (!other: the binary dereferences it)
                    cell.stepToCenter(cross);
                    to.x = cross.x;
                    to.z = cross.z;
                    return cell;
                }
                other.stepToCenter(cross);
                cell = other;
                from = cross;
                skip = edge;
                continue;
            }

            if (kind & 8) {
                flags.v |= 2;
                // SNavBuildRecord3C::IndexOf: -1 (0xFFFF) for an edge outside m_avecEdge[0].
                ctx.dw00 = edge.outline ? edge.index & 0xffff : 0xffff;
            }
            if (nMode && kind & 0x12) {
                flags.v |= 1;
                cell.stepToCenter(cross);
                to.x = cross.x;
                to.z = cross.z;
                return cell;
            }

            // A wall / open edge: *to becomes the crossing moved past the nearer corner.
            flags.v |= 0x10;
            const d0x = edge.v0.x - cross.x;
            const d0z = edge.v0.z - cross.z;
            const d1x = edge.v1.x - cross.x;
            const d1z = edge.v1.z - cross.z;
            const corner = d1z * d1z + d1x * d1x <= d0x * d0x + d0z * d0z ? edge.v1 : edge.v0;
            to.x = cross.x + corner.dirX * WALL_STEP;
            to.z = cross.z + WALL_STEP * corner.dirZ;
            return null;
        }
    }

    /**
     * CRTNavMeshObj::ResolveMove (vf02, 0x9B5A80). A place on a cell of this mesh moves across
     * the cells; a place from another mesh (the terrain) looks for the crossed outline edge.
     */
    resolveMove(nArg1: number, nArg2: number, cur: NavPlace, nw: NavPlace, ctx: NavMoveContext): number {
        void nArg1;
        const flags: Flags = { v: 0 };
        const cell = cur.cell;
        nw.cell = cell;
        if (cell && cell.isTri && cell.mesh === this) {
            const from = { x: cur.x, z: cur.z };
            const to = { x: nw.x, z: nw.z };
            const side = cell.classifyPointXZ(from);
            if (side === 0) {
                cell.stepToCenter(from);
            } else if (side === -1) {
                // Line2D_Intersect writes `from` for every side tested (as in the binary).
                const line: Line2D = { p0: { x: from.x, z: from.z }, p1: { x: cell.centerX, z: cell.centerZ } };
                for (let i = 0; i < 3; i++) {
                    const s = cell.sides[i];
                    if (!s) continue;
                    if (line2DIntersect(s.getLine(), from, line) === 2) {
                        cell.stepToCenter(from);
                        break;
                    }
                }
            }
            const result = this.moveAcrossCells(cell, from, to, flags, nArg2, ctx, null);
            nw.x = to.x;
            nw.z = to.z;
            if (result) result.calcHeight(nw);
            nw.cell = result;
            return flags.v;
        }

        const vTo = { x: cur.x, y: cur.y, z: cur.z };
        const result = this.findEdgeCross(nw, cell, vTo, flags, nArg2);
        if (flags.v & 5) {
            nw.x = vTo.x;
            nw.z = vTo.z;
            if (!result) {
                nw.y = vTo.y;
                nw.cell = cur.cell;
                return flags.v;
            }
            if (result.isTri && result.mesh === this) {
                result.calcHeight(nw);
                nw.cell = result;
                return flags.v;
            }
        }
        nw.cell = result;
        return flags.v;
    }
}

// ─── Object instances ────────────────────────────────────────────────────────

/** SNavMeshInst (RTNavMeshTerrain.h): an object placed in a region. */
export class NavInstance {
    readonly terrain: NavMeshTerrain;
    readonly mesh: NavMeshObj | null;
    readonly objIndex: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    /** MAKELONG(wUID, wIDHigh): the ID FindObject looks for in a neighbour region. */
    readonly id: number;
    /** m_vecLink: aw[0] the linked instance (index in the region), aw[1] its edge, aw[2] own edge. */
    readonly links: [number, number, number][];
    // Matrix44_RotationY (CMapLoader::LoadInstance): _11 cos, _13 sin, _31 -sin, _33 cos.
    private readonly c: number;
    private readonly s: number;

    constructor(
        terrain: NavMeshTerrain,
        mesh: NavMeshObj | null,
        src: {
            id: number;
            position: Vec3;
            yaw: number;
            uid: number;
            regionID: number;
            links: { linkedObjID: number; linkedObjEdgeID: number; edgeID: number }[];
        },
    ) {
        this.terrain = terrain;
        this.mesh = mesh;
        this.objIndex = src.id >>> 0;
        this.x = src.position.x;
        this.y = src.position.y;
        this.z = src.position.z;
        this.yaw = src.yaw;
        this.id = ((src.uid & 0xffff) | ((src.regionID & 0xffff) << 16)) >>> 0;
        this.links = (src.links || []).map((l) => [l.linkedObjID & 0xffff, l.linkedObjEdgeID & 0xffff, l.edgeID & 0xffff]);
        this.c = Math.fround(Math.cos(src.yaw));
        this.s = Math.fround(Math.sin(src.yaw));
    }

    /** Vector3::TransformCoord by m_matInvWorld (region -> instance space). */
    toLocal(p: Vec3): void {
        const dx = p.x - this.x;
        const dz = p.z - this.z;
        const lx = this.c * dx + this.s * dz;
        const lz = -this.s * dx + this.c * dz;
        p.x = lx;
        p.y = p.y - this.y;
        p.z = lz;
    }

    /** Vector3::TransformCoord by m_matWorld (instance -> region space). */
    toWorld(p: Vec3): void {
        const wx = p.x * this.c - p.z * this.s + this.x;
        const wz = p.x * this.s + p.z * this.c + this.z;
        p.x = wx;
        p.y = p.y + this.y;
        p.z = wz;
    }

    /** SNavMeshInst::ContainsPoint (sub_99FCF0): -1 without an object mesh (dungeon). */
    containsPoint(pos: Vec3): number {
        if (!this.mesh) return -1;
        const v = { x: pos.x, y: pos.y, z: pos.z };
        this.toLocal(v);
        return this.mesh.containsPoint(v) ? 1 : 0;
    }

    /** SNavMeshInst::FindCell (sub_99FC30): the cell under pos; only pos.y changes (the
     *  height found, back in region space). */
    findCell(pos: Vec3): NavCellTri | null {
        if (!this.mesh) return null;
        const v = { x: pos.x, y: pos.y, z: pos.z };
        this.toLocal(v);
        const cell = this.mesh.findCell(v);
        if (!cell) return null;
        this.toWorld(v);
        pos.y = v.y;
        return cell;
    }
}

// ─── Terrain mesh ────────────────────────────────────────────────────────────

/** The parsed .nvm fields this module reads (parseNVM, serialize-nvm.ts). */
export interface NvmSource {
    nvmObjects: {
        id: number;
        position: Vec3;
        yaw: number;
        uid: number;
        regionID: number;
        links: { linkedObjID: number; linkedObjEdgeID: number; edgeID: number }[];
    }[];
    cells: { min: Pt; max: Pt; objIndices: number[] }[];
    globalEdges: { min: Pt; max: Pt; flag: number; dirs: number[]; cells: number[]; regions: number[] }[];
    internalEdges: { min: Pt; max: Pt; flag: number; dirs: number[]; cells: number[] }[];
    cellIDs: ArrayLike<number>;
    tileFlags: ArrayLike<number>;
    heightMap: ArrayLike<number>;
    planeTypeMap: ArrayLike<number>;
    planeHeightMap: ArrayLike<number>;
}

/** StepIndex (RTNavMeshTerrain.cpp): one index byte of the region, without carry. */
function stepIndex(region: number, shift: number, step: number): number {
    const b = (((region >> shift) & 0xff) + step) & 0xff;
    return ((region & ~(0xff << shift)) | (b << shift)) & 0xffff;
}

/** NavPlace::StepRegion (sub_99FFB0): one region step per axis when x / z left 0 .. 1920. */
export function stepRegion(p: NavPlace): boolean {
    let stepped = false;
    if (p.x >= 0) {
        if (p.x >= REGION_SIZE) {
            p.region = stepIndex(p.region, 0, 1);
            p.x -= REGION_SIZE;
            stepped = true;
        }
    } else {
        p.region = stepIndex(p.region, 0, -1);
        p.x += REGION_SIZE;
        stepped = true;
    }
    if (p.z >= 0) {
        if (p.z < REGION_SIZE) return stepped;
        p.z -= REGION_SIZE;
        p.region = stepIndex(p.region, 8, 1);
        return true;
    }
    p.z = REGION_SIZE + p.z;
    p.region = stepIndex(p.region, 8, -1);
    return true;
}

/** ShiftToRegion (RTNavMeshTerrain.cpp): x / z re-expressed in another region. */
function shiftToRegion(p: NavPlace, region: number): void {
    const nDX = (p.region & 0xff) - (region & 0xff);
    const nDZ = (p.region >> 8) - (region >> 8);
    p.region = region;
    p.x = nDX * REGION_SIZE + p.x;
    p.z = REGION_SIZE * nDZ + p.z;
}

/** ClampGlobalCross (RTNavMeshTerrain.cpp). */
function clampGlobalCross(v: number): number {
    if (v < NAVTERRAIN_EDGE_MAX) {
        if (v <= NAVTERRAIN_EDGE_MIN) return NAVTERRAIN_EDGE_MAX;
        return v;
    }
    return 0;
}

function newContext(): NavMoveContext {
    return { dw00: 0, nLimit: 0x7fffffff, hitEdge: null };
}

/** CRTNavMeshTerrain (RTNavMeshTerrain.h): the navigation mesh of a field region. */
export class NavMeshTerrain {
    readonly regionID: number;
    readonly world: NavWorld;
    readonly source: NvmSource;
    readonly objects: NavInstance[] = [];
    readonly cells: NavCellQuad[] = [];
    readonly internalEdges: NavEdgeTerrain[] = [];
    readonly globalEdges: NavEdgeTerrain[] = [];
    /** m_pSkipInst (+44). */
    skipInst: NavInstance | null = null;

    /**
     * CRTNavMeshTerrain::Load (sub_99F370) from parsed .nvm data, then LinkEdges(1) and the
     * global part of CRegionManagerBody::VisitMeshes (LinkEdges(0), cell B lazy).
     * getObjMesh(objIndex) returns the object mesh of an object.ifo index (null: none).
     */
    constructor(regionID: number, nvm: NvmSource, world: NavWorld, getObjMesh: (objIndex: number) => NavMeshObj | null) {
        this.regionID = regionID & 0xffff;
        this.world = world;
        this.source = nvm;
        for (const o of nvm.nvmObjects) this.objects.push(new NavInstance(this, getObjMesh(o.id >>> 0), o));
        nvm.cells.forEach((c, i) => {
            const cell = new NavCellQuad(this, i, c.min.x, c.min.z, c.max.x, c.max.z);
            for (const idx of c.objIndices) {
                const inst = this.objects[idx];
                if (inst) cell.objects.push(inst); // at() throws in the binary
            }
            this.cells.push(cell);
        });
        for (const e of nvm.internalEdges) this.internalEdges.push(new NavEdgeTerrain(this, false, e));
        for (const e of nvm.globalEdges) this.globalEdges.push(new NavEdgeTerrain(this, true, e));
        for (const e of this.internalEdges) e.linkInternal();
        for (const e of this.globalEdges) e.linkGlobal();
    }

    /** CRTNavMeshTerrain::GetCell (0x9C0F90; at(): null out of range here). */
    getCell(index: number): NavCellQuad | null {
        return this.cells[index] ?? null;
    }

    /** CRTNavMeshTerrain::FindObject (sub_99FBB0). */
    findObject(id: number): NavInstance | null {
        for (const o of this.objects) if (o.id === id) return o;
        return null;
    }

    /** CRTNavMeshTerrain::FindHeight (vf01, 0x9A1150), with the block (ice) plane lift.
     *  Same triangles as terrain-triangulation.ts (which clamps x / z into the region). */
    findHeight(pos: Vec3): boolean {
        const h = this.source.heightMap;
        const y = sampleTerrainHeight((gx, gz) => h[gz * HEIGHT_COUNT + gx], pos.x, pos.z);
        pos.y = applyNavmeshPlane(y, pos.x, pos.z, this.source.planeTypeMap, this.source.planeHeightMap);
        return true;
    }

    /** CRTNavMeshTerrain::GetTileValue (sub_99F820): the low WORD (flags) of the tile value.
     *  The binary has no range check; a position outside the region counts as blocked. */
    getTileValue(pos: Vec3): number {
        const nIndex = Math.trunc(pos.x / -20) + TILE_COUNT * Math.trunc(pos.z / -20);
        const tile = -nIndex;
        if (!(tile >= 0 && tile < TILE_COUNT * TILE_COUNT) || pos.x < 0 || pos.z < 0) return 1;
        return this.source.tileFlags[tile] ?? 1;
    }

    /** CRTNavMeshTerrain::FindCell (sub_99FF00): the cell of the tile (pos.y the height);
     *  null outside 0 .. 1920. */
    findCell(pos: Vec3): NavCellQuad | null {
        if (!(0 <= pos.x) || !(pos.x < REGION_SIZE)) return null;
        if (!(0 <= pos.z) || !(pos.z < REGION_SIZE)) return null;
        const nRow = Math.trunc(pos.z / -20) * TILE_COUNT;
        const nIndex = Math.trunc(pos.x / 20) - nRow;
        const wCell = this.source.cellIDs[nIndex] & 0xffff;
        this.findHeight(pos);
        return this.getCell(wCell);
    }

    /** CRTNavMeshTerrain::ResolveCell (vf03, 0x99FD90): the terrain cell, or the object
     *  cell nearest in height to place.y; a blocked tile (bit 0) gives no cell. */
    resolveCell(place: NavPlace): void {
        const fOrigY = place.y;
        const saved = { x: place.x, y: place.y, z: place.z };
        const cell = this.findCell(saved);
        place.cell = cell;
        place.inst = null;
        if (!cell) return;
        let fBestDY = saved.y - fOrigY;
        for (const inst of cell.objects) {
            // pos.y is the last hit's height for the next instance (as in the binary).
            const hit = inst.findCell(place);
            if (hit) {
                const fDY = place.y - fOrigY;
                if (Math.abs(fDY) < Math.abs(fBestDY)) {
                    fBestDY = fDY;
                    place.cell = hit;
                    place.inst = inst;
                }
            }
        }
        if (!place.inst) {
            place.x = saved.x;
            place.y = saved.y;
            place.z = saved.z;
        }
        place.y = fBestDY + fOrigY;
        if (!place.inst && this.getTileValue(place) & 1) place.cell = null;
    }

    /**
     * CRTNavMeshTerrain::MoveInInstance (sub_9A0030): the move inside the instance's object
     * mesh (its space). A failed move restores both positions when bRestore; a move over a
     * linked outline edge (flag 2) enters the linked instance (the .nvm link table); a place
     * that leaves the region takes the neighbour's mesh and the same instance there; a place
     * off the object meshes takes the terrain cell (blocked tile: NAV_BLOCKED).
     * Dungeon instances are not ported (no mesh: 0).
     */
    moveInInstance(
        cur: NavPlace,
        startInst: NavInstance,
        nArg1: number,
        bRestore: number,
        nArg2: number,
        nw: NavPlace,
        ctx: NavMoveContext,
    ): number {
        let inst = startInst;
        const mesh = inst.mesh;
        if (!mesh) return 0;
        const curSaved = { x: cur.x, y: cur.y, z: cur.z };
        const newSaved = { x: nw.x, y: nw.y, z: nw.z };
        inst.toLocal(cur);
        inst.toLocal(nw);

        const result = mesh.resolveMove(nArg1, nArg2, cur, nw, ctx);
        if (!result && bRestore) {
            cur.x = curSaved.x;
            cur.y = curSaved.y;
            cur.z = curSaved.z;
            nw.x = newSaved.x;
            nw.y = newSaved.y;
            nw.z = newSaved.z;
            return 0;
        }
        // cur stays in the instance's space from here on (as in the binary).
        if (result & 4) nw.inst = inst;
        inst.toWorld(nw);

        if (result & 2) {
            // Left over the linked outline edge ctx.dw00: its link names the instance (index
            // in this region) and its edge where the move goes on.
            const nEdge = ctx.dw00;
            if (nEdge < 0 || nEdge >= 0xffff) return NAV_BLOCKED;
            const link = inst.links.find((l) => l[2] === nEdge);
            if (!link) return NAV_BLOCKED;
            if (link[0] === 0xffff) return NAV_BLOCKED;
            const target = this.objects[link[0]];
            if (!target || !target.mesh) return NAV_BLOCKED; // dungeon target: asserts in the binary
            target.toLocal(nw);
            nw.cell = target.mesh.enterByEdge(link[1], nw);
            target.toWorld(nw);
            nw.inst = target;
            inst = target;
        }

        let terrain: NavMeshTerrain = this;
        let onTerrain = false;
        if (stepRegion(nw)) {
            // The place left the region: the neighbour's mesh and the same instance there.
            const next = this.world.getRegionMesh(nw.region);
            if (!next) return NAV_BLOCKED;
            terrain = next;
            if (!nw.cell) {
                onTerrain = true;
            } else {
                const obj = terrain.findObject(inst.id);
                if (!obj) return NAV_BLOCKED;
                const before = { x: nw.x, y: nw.y, z: nw.z };
                const objCell = obj.findCell(nw);
                nw.cell = objCell;
                if (!objCell) return obj.containsPoint(nw) !== 0 ? NAV_BLOCKED : NAV_OUT_OF_INSTANCE;
                const dx = before.x - nw.x;
                const dy = before.y - nw.y;
                const dz = before.z - nw.z;
                if (dx * dx + dy * dy + dz * dz > 1) return NAV_BLOCKED;
                nw.inst = obj;
            }
        }
        if (!onTerrain) {
            // A triangle cell (slot 2 false) keeps the place.
            const c = nw.cell;
            if (c && c.isTri) return result;
        }
        if (terrain.getTileValue(nw) & 1) return NAV_BLOCKED;
        terrain.findHeight(nw);
        nw.cell = terrain.findCell(nw);
        nw.inst = null;
        return result;
    }

    /** CRTNavMeshTerrain::HitsCellInstance (sub_9A05A0): the move from -> to hits one of the
     *  instances over the cell of `from` (skip excepted). */
    hitsCellInstance(to: NavPlace, from: NavPlace, nArg1: number, skip: NavInstance | null): boolean {
        const ctx = newContext();
        if (!from.cell || from.cell.isTri) return false;
        const cell = from.cell as NavCellQuad;
        for (const inst of cell.objects) {
            if (inst === skip) continue;
            const f = clonePlace(from);
            const t = clonePlace(to);
            if (this.moveInInstance(f, inst, nArg1, 1, 1, t, ctx)) return true;
        }
        return false;
    }

    /**
     * CRTNavMeshTerrain::ResolveMove (vf02, 0x9A0710). A pass: the instances over the cell of
     * cur try the move (the hit ending nearest to cur wins). Then from the cell of cur: an end
     * inside the cell takes the cell; else the segment against the cell's edges: a border edge
     * stops the move short of it (NAV_COLLIDED), an internal edge moves cur into the next cell
     * (another pass), a global edge hands the rest of the move to the next region's mesh.
     */
    resolveMove(nArg1: number, nArg2: number, pCur: NavPlace, pNew: NavPlace, ctx: NavMoveContext): number {
        let dwBest = 0;
        if (!pCur.inst) {
            for (;;) {
                const cur = clonePlace(pCur);
                const next = clonePlace(pNew);
                dwBest = 0;
                let fBestDist = 0;
                if (!cur.cell || cur.cell.isTri) return NAV_BLOCKED; // the binary dereferences it
                const start = cur.cell as NavCellQuad;
                for (const inst of start.objects) {
                    if (this.skipInst === inst) continue;
                    const curTry = clonePlace(cur);
                    const newTry = clonePlace(next);
                    const r = this.moveInInstance(curTry, inst, nArg1, 1, nArg2, newTry, ctx);
                    if (!r || r === NAV_OUT_OF_INSTANCE) continue;
                    const dx = cur.x - newTry.x;
                    const dy = cur.y - newTry.y;
                    const dz = cur.z - newTry.z;
                    const fDist = dx * dx + dy * dy + dz * dz;
                    if (dwBest && !(fDist < fBestDist)) continue;
                    fBestDist = fDist;
                    copyPlace(pNew, newTry);
                    dwBest = r;
                    copyPlace(pCur, curTry);
                }
                if (dwBest) {
                    if (dwBest & NAV_BLOCKED || !(dwBest & 1) || !(nArg1 & 1)) return dwBest;
                    if (this.hitsCellInstance(pNew, cur, nArg1, null)) return NAV_BLOCKED;
                    copyPlace(pCur, cur);
                }

                pNew.inst = null;
                const cell = pCur.cell as NavCellQuad;
                if (cell.minX <= pNew.x && cell.maxX > pNew.x && cell.minZ <= pNew.z && cell.maxZ > pNew.z) {
                    pNew.cell = cell;
                    this.findHeight(pNew);
                    return dwBest;
                }
                const line: Line2D = { p0: { x: pCur.x, z: pCur.z }, p1: { x: pNew.x, z: pNew.z } };
                const out: { next: NavCellQuad | null; edge: NavEdgeTerrain | null } = { next: cell, edge: null };
                let cross = { x: 0, z: 0 };
                const nCross = cell.crossEdge(line, out, cross);
                if (nCross === 0) {
                    // No edge crossed: the end is cur, nudged towards the centre of its cell.
                    cross = { x: pCur.x, z: pCur.z };
                    cell.stepTowardCenter(cross);
                    pNew.x = cross.x;
                    pNew.z = cross.z;
                    this.findHeight(pNew);
                    pNew.cell = pCur.cell;
                    return dwBest;
                }
                if (nCross === 1) {
                    pNew.cell = out.next;
                    return dwBest;
                }
                // nCross === 2
                if (!ctx.nLimit) return 0x20;
                ctx.nLimit--;
                const edge = out.edge as NavEdgeTerrain;
                const nextCell = out.next;
                if (edge.isBorder()) {
                    // A border edge: the end stays in the cell, short of the edge.
                    cell.stepTowardCenter(cross);
                    pNew.x = cross.x;
                    pNew.z = cross.z;
                    pNew.cell = pCur.cell;
                    if (this.hitsCellInstance(pNew, pCur, nArg1, null)) {
                        pNew.x = pCur.x;
                        pNew.y = pCur.y;
                        pNew.z = pCur.z;
                    } else {
                        this.findHeight(pNew);
                    }
                    return 1;
                }
                if (edge.isGlobal) {
                    // A global edge: the next region's mesh resolves the rest of the move.
                    pCur.x = cross.x;
                    pCur.z = cross.z;
                    if (!nextCell) return NAV_BLOCKED;
                    const nextRegion = nextCell.mesh.regionID;
                    const curRegion = cell.mesh.regionID;
                    // CRegionManagerBody::GetRegionOffset
                    const offX = ((nextRegion & 0xff) - (curRegion & 0xff)) * REGION_SIZE;
                    const offZ = REGION_SIZE * ((nextRegion >> 8) - (curRegion >> 8));
                    if (Math.abs(offX) > 1) cross.x = clampGlobalCross(cross.x);
                    if (Math.abs(offZ) > 1) cross.z = clampGlobalCross(cross.z);
                    const target = clonePlace(pNew);
                    nextCell.stepTowardCenter(cross);
                    pNew.x = cross.x;
                    pNew.z = cross.z;
                    const region = nextCell.mesh.regionID;
                    pNew.cell = nextCell;
                    pNew.region = region;
                    if (region !== target.region) shiftToRegion(target, region);
                    const nextMesh = this.world.getRegionMesh(region);
                    if (!nextMesh) return 0xffff;
                    if (nArg1 & 1) {
                        const from = clonePlace(pCur);
                        from.cell = nextCell;
                        if (from.region !== pNew.region) shiftToRegion(from, pNew.region);
                        if (nextMesh.hitsCellInstance(pNew, from, nArg1, null)) return NAV_BLOCKED;
                    }
                    const r = nextMesh.resolveMove(nArg1, nArg2, pNew, target, ctx);
                    copyPlace(pNew, target);
                    return r;
                }
                // An internal edge: cur moves into the next cell and the pass starts again.
                if (!nextCell) return NAV_BLOCKED; // at() throws in the binary
                nextCell.stepTowardCenter(cross);
                pCur.x = cross.x;
                pCur.z = cross.z;
                if (nArg1 & 1 && this.hitsCellInstance(pCur, cur, nArg1, this.skipInst)) return NAV_BLOCKED;
                pCur.cell = nextCell;
                if (pCur.inst) break;
            }
        }

        // cur lies on an object instance.
        const inst = pCur.inst as NavInstance;
        if (!inst.mesh || !inst.mesh.by94) return this.moveInInstance(pCur, inst, nArg1, 0, nArg2, pNew, ctx);
        // m_by94: the move is first tried on the terrain under the instance (that instance
        // skipped, a copy of the context); a blocked or colliding move stops here.
        const from = clonePlace(pCur);
        const to = clonePlace(pNew);
        from.cell = this.findCell(from);
        from.inst = null;
        const ctx2: NavMoveContext = { ...ctx };
        this.skipInst = inst;
        let r: number;
        try {
            r = this.resolveMove(nArg1, nArg2, from, to, ctx2);
        } finally {
            this.skipInst = null;
        }
        if (r & 0x10000001) return NAV_BLOCKED;
        return this.moveInInstance(pCur, inst, nArg1, 0, nArg2, pNew, ctx);
    }
}

// ─── Region manager ──────────────────────────────────────────────────────────

/** CRegionManagerBody (RegionManagerBody.cpp): the entry points over the region meshes. */
export class NavRegionManager {
    readonly world: NavWorld;

    constructor(world: NavWorld) {
        this.world = world;
    }

    /** CRegionManagerBody::ResolveCell (vf11, 0x98B1D0), field regions: one region step per
     *  axis, then the region's mesh resolves the cell. False without a cell or a mesh. */
    resolveCell(place: NavPlace): boolean {
        if (!(place.region & 0x8000)) {
            if (place.x < 0) {
                place.region = stepIndex(place.region, 0, -1);
                place.x += REGION_SIZE;
            }
            if (place.z < 0) {
                place.region = stepIndex(place.region, 8, -1);
                place.z += REGION_SIZE;
            }
            if (place.x >= REGION_SIZE) {
                place.region = stepIndex(place.region, 0, 1);
                place.x -= REGION_SIZE;
            }
            if (place.z >= REGION_SIZE) {
                place.region = stepIndex(place.region, 8, 1);
                place.z -= REGION_SIZE;
            }
        }
        const mesh = this.world.getRegionMesh(place.region);
        if (!mesh) return false;
        mesh.resolveCell(place);
        return place.cell !== null;
    }

    /**
     * CRegionManagerBody::ResolveMove (vf12, 0x98B300): the move from cur to nw, step by step
     * over the meshes (at most 7 steps). NAV_BLOCKED: refused (keep cur); NAV_COLLIDED: a
     * wall stopped it (nw is where it stopped). nw gets the place reached.
     * The game server moves a player with nPCorCOS 1 and dwArg 1 (CGObj::MoveToPlace).
     */
    resolveMove(nPCorCOS: number, dwArg: number, cur: NavPlace, nw: NavPlace, limit?: number): number {
        if (cur.region === nw.region && nw.x === cur.x && nw.y === cur.y && nw.z === cur.z) {
            copyPlace(nw, cur);
            return 0;
        }
        const ctx = newContext();
        if (limit !== undefined) ctx.nLimit = limit;

        let from = clonePlace(cur);
        if (nw.region !== from.region) {
            const nDX = (nw.region & 0xff) - (cur.region & 0xff);
            const nDZ = (nw.region >> 8) - (cur.region >> 8);
            nw.x = nDX * REGION_SIZE + nw.x;
            nw.z = nDZ * REGION_SIZE + nw.z;
            nw.region = cur.region;
        }
        if (ctx.nLimit > 10) {
            if (nw.x - cur.x > REGION_SIZE) return NAV_BLOCKED;
            if (nw.z - cur.z > REGION_SIZE) return NAV_BLOCKED;
        }

        const target = clonePlace(nw);
        let nStep = 0;
        let result = 0;
        for (;;) {
            const cell = from.cell;
            if (!cell) return NAV_BLOCKED; // the binary dereferences it
            nStep++;
            nw.cell = from.cell;
            nw.inst = from.inst;
            if (cell.isTri) {
                // An object mesh: its linked mesh resolves the move, the terrain of the
                // place's instance (+0xB0) for a field place.
                const terrain = from.inst ? from.inst.terrain : null;
                if (!terrain) return NAV_BLOCKED;
                result = terrain.resolveMove(nPCorCOS, dwArg, from, nw, ctx);
            } else {
                result = cell.mesh.resolveMove(nPCorCOS, dwArg, from, nw, ctx);
            }
            if (result & 0x10000001) break;
            if (!(result & 0x14)) break;
            const dx = target.x - from.x;
            const dy = target.y - from.y;
            const dz = target.z - from.z;
            if (dy * dy + dx * dx + dz * dz < 25) break;
            // The place reached is the start of the next step towards the target.
            from = clonePlace(nw);
            copyPlace(nw, target);
            if (nw.region !== from.region) {
                const nDZ = (nw.region >> 8) - (from.region >> 8);
                const nDX = (nw.region & 0xff) - (from.region & 0xff);
                nw.region = from.region;
                nw.x = nDX * REGION_SIZE + nw.x;
                nw.z = REGION_SIZE * nDZ + nw.z;
            }
            if (nStep > 6) return NAV_BLOCKED;
        }
        if (!(result & NAV_BLOCKED) && !(nw.region & 0x8000)) {
            if (nw.x < REGION_SIZE && nw.z < REGION_SIZE && nw.x >= 0 && nw.z >= 0) {
                if (!nw.cell) return NAV_BLOCKED;
                return result;
            }
            return NAV_BLOCKED;
        }
        return result;
    }
}
