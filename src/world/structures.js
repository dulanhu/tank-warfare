import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { place } from "./GeometryBatch.js";
import { makeBox, makeCircle } from "../systems/Collision.js";

// Buildings for the newer maps: stone farmhouses and a village church,
// log houses, houses on stilts, an old stone shrine, factory halls,
// chimneys, shipping containers, railway wagons, a mine headframe and
// more. All original designs built from simple boxes.

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const TAPER = new THREE.CylinderGeometry(0.62, 1, 1, 14);
const PYRAMID = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4);
const DARK = new THREE.Color(0x1e1c1a);

// Triangle prism for gable ends: base width 1 on y = 0, ridge at y = 1,
// running along z from -0.5 to 0.5.
const GABLE = (() => {
    const p = [];
    const tri = (a, b, c) => p.push(...a, ...b, ...c);
    const L = [-0.5, 0, -0.5], R = [0.5, 0, -0.5], T = [0, 1, -0.5];
    const L2 = [-0.5, 0, 0.5], R2 = [0.5, 0, 0.5], T2 = [0, 1, 0.5];
    tri(L, T, R); tri(L2, R2, T2);
    tri(L, L2, T2); tri(L, T2, T);
    tri(R, T, T2); tri(R, T2, R2);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return g;
})();

export class Structures {
    constructor(world, kit) {
        this.world = world;
        this.kit = kit;
        this.terrain = world.terrain;
        this.random = world.random;
        this.walls = world.batches.walls;
        this.trim = world.batches.trim;
        this.colliders = world.colliders;
    }

    range(a, b) {
        return a + this.random() * (b - a);
    }

    pick(list) {
        return list[Math.floor(this.random() * list.length)];
    }

    ground(x, z) {
        return this.terrain.getHeightAt(x, z);
    }

    // Placement in a building's own frame (x right, z front, y up).
    frame(x, z, yaw, w, d) {
        const g = this.kit.lowestGround(x, z, w / 2 + 0.5, d / 2 + 0.5, yaw);
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const put = (batch, geometry, colour, lx, ly, lz, sx, sy, sz, ry = 0, rx = 0, rz = 0) =>
            batch.add(geometry, place(x + lx * c + lz * s, g + ly, z - lx * s + lz * c, sx, sy, sz, yaw + ry, rx, rz), colour);
        const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
        return { g, put, at };
    }

    block(x, z, yaw, w, d, bottom, top) {
        this.colliders.push(makeBox(x, z, w, d, yaw, bottom, top, true));
        this.kit.reserve(x, z, Math.hypot(w, d) / 2 + 1);
    }

    // Pitched roof: gable ends in the wall colour, two sloping planes of
    // roofing with an overhang.
    roof(put, w, d, top, rise, wallColour, roofColour, overhang = 0.5) {
        put(this.walls, GABLE, wallColour, 0, top, 0, w, rise, d);
        const slope = Math.atan2(rise, w / 2);
        const drop = overhang * Math.tan(slope);
        const run = w / 2 + overhang;
        const len = Math.hypot(run, rise + drop);
        const midY = top + (rise - drop) / 2 + 0.1;
        for (const side of [-1, 1]) {
            put(this.trim, BOX, roofColour, side * run / 2, midY, 0, len, 0.18, d + overhang * 2, 0, 0, -side * slope);
        }
        put(this.trim, BOX, roofColour.clone().multiplyScalar(0.8), 0, top + rise + 0.1, 0, 0.3, 0.16, d + overhang * 2);
    }

    // Windows (dark panes with frames) along one face.
    windows(put, face, w, d, rows, frame, shutter = null, door = null) {
        const along = face < 2 ? w : d;
        const out = (face < 2 ? d : w) / 2 + 0.04;
        const sign = face === 0 || face === 2 ? 1 : -1;
        const turn = face < 2 ? 0 : Math.PI / 2;
        const slots = Math.max(1, Math.floor(along / 3.2));
        const doorSlot = door ? Math.floor(this.random() * slots) : -1;
        for (let i = 0; i < slots; i++) {
            const t = -along / 2 + along * (i + 0.5) / slots;
            for (const y of rows) {
                const spot = (sx, sy, depth, colour, dy = 0, dt = 0) => {
                    if (face < 2) put(this.trim, BOX, colour, t + dt, y + dy, sign * out, sx, sy, depth);
                    else put(this.trim, BOX, colour, sign * out, y + dy, t + dt, sx, sy, depth, turn);
                };
                if (i === doorSlot && y === rows[0]) {
                    spot(1.3, 2.2, 0.1, door, 1.1 - y + 0.05);
                    continue;
                }
                if (this.random() < 0.12) continue;
                spot(1.05, 1.25, 0.1, frame);
                spot(0.85, 1.05, 0.14, DARK);
                if (shutter) {
                    spot(0.5, 1.2, 0.12, shutter, 0, -0.8);
                    spot(0.5, 1.2, 0.12, shutter, 0, 0.8);
                }
            }
        }
    }

    // --- Normandy -------------------------------------------------------

    // Stone farmhouse or village house with a steep slate or tile roof.
    cottage(x, z, yaw, o = {}) {
        const w = o.w ?? this.range(8, 12);
        const d = o.d ?? this.range(6.5, 8);
        const h = o.h ?? this.pick([3.4, 5.8, 6.2]);
        const { g, put, at } = this.frame(x, z, yaw, w, d);
        const stone = new THREE.Color(o.stone ?? this.pick([0xc8bba2, 0xbdb096, 0xd2c6ae, 0xb5a68a])).multiplyScalar(this.range(0.92, 1.04));
        const roof = new THREE.Color(o.roof ?? this.pick([0x4a4e56, 0x545a62, 0x7a4636, 0x5e4a40]));
        const shutter = new THREE.Color(this.pick([0x5d7a8a, 0x7a8a6a, 0xe6e0d0, 0x8a4a3a]));
        put(this.walls, BOX, stone, 0, (h - 2) / 2, 0, w, h + 2, d);
        // Dressed stone quoins at the corners.
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            put(this.walls, BOX, stone.clone().multiplyScalar(1.08), sx * (w / 2 - 0.2), h / 2, sz * (d / 2 - 0.2), 0.5, h, 0.5);
        }
        const rows = h > 5 ? [1.6, 4.3] : [1.6];
        this.windows(put, 0, w, d, rows, new THREE.Color(0xe6e2d8), shutter, new THREE.Color(0x5a4232));
        this.windows(put, 1, w, d, rows, new THREE.Color(0xe6e2d8), shutter);
        this.windows(put, 2, w, d, rows.slice(0, 1), new THREE.Color(0xe6e2d8));
        let top = h;
        if (o.ruined) {
            // Shelled: the roof has fallen in, the walls are broken.
            for (let i = 0; i < 5; i++) {
                put(this.walls, BOX, stone.clone().multiplyScalar(0.9), this.range(-w / 3, w / 3), h + this.range(0, 1.2), this.range(-d / 3, d / 3),
                    this.range(1, 3), this.range(0.6, 1.8), this.range(0.6, 1.4), this.range(0, 3), this.range(-0.3, 0.3));
            }
            for (let i = 0; i < 4; i++) {
                put(this.trim, BOX, new THREE.Color(0x3a2e24), this.range(-w / 3, w / 3), h * 0.6, this.range(-d / 3, d / 3), 0.2, 0.2, this.range(3, 6),
                    this.range(0, 3), this.range(-0.8, 0.8));
            }
        } else {
            const rise = w * 0.42;
            this.roof(put, w, d, h, rise, stone, roof);
            // Chimney on the ridge.
            put(this.walls, BOX, stone.clone().multiplyScalar(0.9), w * 0.3, h + rise * 0.7, 0, 0.8, rise + 1.4, 1.0);
            top = h + rise;
        }
        this.block(x, z, yaw, w + 0.3, d + 0.3, g - 2, g + top + 0.5);
        return { g, at };
    }

    // A village church: nave with a steep roof, a square bell tower with
    // a spire at the west end, buttresses along the sides.
    church(x, z, yaw) {
        const w = 11;
        const d = 24;
        const h = 8;
        const { g, put, at } = this.frame(x, z, yaw, w + 6, d + 8);
        const stone = new THREE.Color(0xcfc3a8);
        const roof = new THREE.Color(0x4c5058);
        put(this.walls, BOX, stone, 0, (h - 2) / 2, 0, w, h + 2, d);
        this.roof(put, w, d, h, 6.5, stone, roof, 0.4);
        // Buttresses and tall arched windows.
        for (let i = 0; i < 5; i++) {
            const lz = -d / 2 + 2.5 + i * (d - 5) / 4;
            for (const side of [-1, 1]) {
                put(this.walls, BOX, stone.clone().multiplyScalar(0.95), side * (w / 2 + 0.4), 2.5, lz, 0.9, 5, 1.1);
                if (i < 4) {
                    put(this.trim, BOX, DARK, side * (w / 2 + 0.04), 4.6, lz + (d - 5) / 8, 0.12, 3.6, 1.2);
                    put(this.trim, BOX, new THREE.Color(0x6a7a8a), side * (w / 2 + 0.05), 4.6, lz + (d - 5) / 8, 0.1, 3.2, 0.9);
                }
            }
        }
        // Rounded east end (apse).
        const [ax, az] = at(0, -d / 2 - 2.5);
        this.walls.add(CYL, place(ax, g + 3, az, 4.6, 8, 4.6, yaw), stone);
        this.trim.add(new THREE.ConeGeometry(1, 1, 12), place(ax, g + 8.4, az, 5.0, 2.8, 5.0, yaw), roof);
        // Tower and spire.
        const tz = d / 2 + 3;
        put(this.walls, BOX, stone.clone().multiplyScalar(1.03), 0, 10, tz, 6.5, 22, 6.5);
        put(this.trim, BOX, DARK, 0, 16.5, tz + 3.28, 1.3, 2.4, 0.1);
        put(this.trim, BOX, DARK, 3.28, 16.5, tz, 0.1, 2.4, 1.3);
        put(this.trim, BOX, DARK, -3.28, 16.5, tz, 0.1, 2.4, 1.3);
        put(this.trim, BOX, new THREE.Color(0x5a4232), 0, 1.6, tz + 3.28, 1.8, 3.2, 0.12);
        put(this.trim, PYRAMID, roof, 0, 21 + 5.5, tz, 7.2, 11, 7.2);
        put(this.trim, BOX, new THREE.Color(0x2a2a2a), 0, 33, tz, 0.12, 2, 0.12);
        put(this.trim, BOX, new THREE.Color(0x2a2a2a), 0, 33.3, tz, 1.0, 0.12, 0.12);
        this.block(x, z, yaw, w + 1.8, d, g - 2, g + h + 6.5);
        const [cx, cz] = at(0, tz);
        this.colliders.push(makeBox(cx, cz, 6.6, 6.6, yaw, g - 2, g + 32, true));
        this.colliders.push(makeCircle(ax, az, 4.7, g - 2, g + 9, true));
        this.kit.reserve(cx, cz, 6);
        this.kit.reserve(ax, az, 5);
        return { g, at };
    }

    // Stone barn with a big doorway and a timber lean-to.
    stoneBarn(x, z, yaw) {
        const w = 16;
        const d = 9;
        const h = 5;
        const { g, put } = this.frame(x, z, yaw, w, d);
        const stone = new THREE.Color(0xb8aa8e);
        put(this.walls, BOX, stone, 0, (h - 2) / 2, 0, w, h + 2, d);
        this.roof(put, w, d, h, 4.2, stone, new THREE.Color(0x6e4434));
        put(this.trim, BOX, new THREE.Color(0x4a3626), 0, 2, d / 2 + 0.05, 4, 4, 0.12);
        this.block(x, z, yaw, w + 0.3, d + 0.3, g - 2, g + h + 4.5);
    }

    // --- Karelia --------------------------------------------------------

    // Log house painted red ochre (or left grey) with white window frames.
    logHouse(x, z, yaw, o = {}) {
        const w = o.w ?? this.range(8, 11);
        const d = o.d ?? this.range(6, 8);
        const h = o.h ?? this.pick([3.2, 3.4, 5.4]);
        const { g, put } = this.frame(x, z, yaw, w, d);
        const paint = new THREE.Color(o.paint ?? this.pick([0x7c3a2c, 0x86422e, 0x6e5a46, 0x8a7a62, 0xb0a070]));
        // Stone footing, then logs in courses.
        put(this.walls, BOX, new THREE.Color(0x7a7670), 0, -0.6, 0, w + 0.3, 2.0, d + 0.3);
        put(this.walls, BOX, paint, 0, h / 2 + 0.2, 0, w, h, d);
        for (let y = 0.6; y < h; y += 0.32) {
            put(this.trim, BOX, paint.clone().multiplyScalar(0.82), 0, y, d / 2 + 0.03, w + 0.4, 0.06, 0.06);
            put(this.trim, BOX, paint.clone().multiplyScalar(0.82), 0, y, -d / 2 - 0.03, w + 0.4, 0.06, 0.06);
        }
        // Crossed log ends at the corners.
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            put(this.trim, BOX, paint.clone().multiplyScalar(0.7), sx * (w / 2 + 0.15), h / 2 + 0.2, sz * (d / 2 + 0.15), 0.32, h, 0.32);
        }
        const rows = h > 5 ? [1.7, 4.1] : [1.7];
        const white = new THREE.Color(0xeeeae0);
        this.windows(put, 0, w, d, rows, white, null, new THREE.Color(0x3a4a5a));
        this.windows(put, 1, w, d, rows, white);
        this.windows(put, 2, w, d, rows.slice(0, 1), white);
        this.windows(put, 3, w, d, rows.slice(0, 1), white);
        const rise = w * 0.32;
        this.roof(put, w, d, h + 0.2, rise, paint, new THREE.Color(o.roof ?? this.pick([0x3e4044, 0x4a3a32, 0x5a5e62])), 0.6);
        this.block(x, z, yaw, w + 0.4, d + 0.4, g - 2, g + h + rise + 0.4);
    }

    // Small wooden railway station with a platform along the track.
    station(x, z, yaw, length = 40) {
        const { g, put } = this.frame(x, z, yaw, 9, length);
        put(this.walls, BOX, new THREE.Color(0x9a948a), -6.2, 0.1, 0, 4, 2.2, length);
        this.colliders.push(makeBox(...this.frame(x, z, yaw, 1, 1).at(-6.2, 0), 4, length, yaw, g - 2, g + 1.2, true));
        this.logHouse(...this.frame(x, z, yaw, 1, 1).at(-12.5, 0), yaw, { w: 14, d: 7, h: 4, paint: 0xb09a6a, roof: 0x5a3a30 });
        put(this.trim, BOX, new THREE.Color(0x3a3a3a), -6.2, 3.2, length / 2 - 3, 0.12, 4.4, 0.12);
        put(this.trim, BOX, new THREE.Color(0xe8e4dc), -6.2, 5.2, length / 2 - 3, 0.08, 0.6, 2.2);
    }

    // --- Jungle ---------------------------------------------------------

    // A house on stilts with woven walls and a steep thatched roof.
    stiltHouse(x, z, yaw) {
        const w = this.range(6, 9);
        const d = this.range(5, 7);
        const { g, put } = this.frame(x, z, yaw, w, d);
        const post = new THREE.Color(0x4a3a2a);
        const lift = this.range(1.6, 2.2);
        for (const lx of [-w / 2 + 0.3, 0, w / 2 - 0.3]) for (const lz of [-d / 2 + 0.3, d / 2 - 0.3]) {
            put(this.trim, BOX, post, lx, lift / 2 - 0.5, lz, 0.25, lift + 1, 0.25);
        }
        const weave = new THREE.Color(this.pick([0xb39a6e, 0xa88e62, 0x9e8a68]));
        put(this.walls, BOX, new THREE.Color(0x6a543a), 0, lift + 0.1, 0, w + 1.4, 0.2, d + 1.4);
        put(this.walls, BOX, weave, 0, lift + 1.3, 0, w, 2.4, d);
        put(this.trim, BOX, DARK, 0, lift + 1.4, d / 2 + 0.02, 0.9, 1.8, 0.06);
        put(this.trim, BOX, DARK, w / 4, lift + 1.6, -d / 2 - 0.02, 0.8, 0.7, 0.06);
        this.roof(put, w, d, lift + 2.5, w * 0.55, weave, new THREE.Color(this.pick([0x7a6a48, 0x6e5e3e, 0x857250])), 1.0);
        // Ladder.
        put(this.trim, BOX, post, 0, lift / 2, d / 2 + 0.9, 0.7, lift, 0.12, 0, -0.4);
        this.block(x, z, yaw, w + 1.4, d + 1.4, g - 2, g + lift + 2.5 + w * 0.55);
    }

    // An old stone shrine overgrown by the forest: a stepped platform,
    // broken pillars and a small tower with a stepped top.
    shrine(x, z, yaw) {
        const { g, put, at } = this.frame(x, z, yaw, 22, 22);
        const stone = new THREE.Color(0x8a7c66);
        const moss = new THREE.Color(0x5a6440);
        const tiers = [[22, 1.4], [16, 1.3], [10, 1.2]];
        let y = 0;
        for (const [size, h] of tiers) {
            put(this.walls, BOX, stone.clone().lerp(moss, this.random() * 0.4), 0, y + h / 2 - (y === 0 ? 1 : 0), 0, size, h + (y === 0 ? 2 : 0), size);
            y += h;
        }
        // Steps up the front.
        for (let i = 0; i < 6; i++) put(this.walls, BOX, stone, 0, i * 0.6 + 0.3 - 0.6, 11 + 2.4 - i * 0.8, 4, 0.6 + 1, 1.0);
        // Tower in the middle.
        put(this.walls, BOX, stone.clone().multiplyScalar(0.95), 0, y + 3, 0, 5, 6, 5);
        put(this.trim, BOX, DARK, 0, y + 1.6, 2.52, 1.2, 2.4, 0.06);
        for (let i = 0; i < 4; i++) {
            const s = 4.4 - i * 0.9;
            put(this.walls, BOX, stone.clone().lerp(moss, 0.2 + i * 0.1), 0, y + 6.4 + i * 0.9, 0, s, 0.9, s);
        }
        // Broken pillars round the top tier.
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2;
            const ph = this.range(1, 3.5);
            put(this.walls, BOX, stone, Math.sin(a) * 6.6, y - 1.2 + ph / 2, Math.cos(a) * 6.6, 0.8, ph, 0.8);
        }
        this.colliders.push(makeBox(x, z, 22, 22, yaw, g - 2, g + 1.4, true));
        this.colliders.push(makeBox(x, z, 16, 16, yaw, g - 2, g + 2.7, true));
        this.colliders.push(makeBox(x, z, 10, 10, yaw, g - 2, g + 3.9, true));
        this.colliders.push(makeBox(x, z, 5, 5, yaw, g - 2, g + 13, true));
        this.kit.reserve(x, z, 16);
        return { g, at };
    }

    // --- Factory and industry -------------------------------------------

    // A long industrial hall in brick or concrete, with rows of tall
    // windows, roller doors and a sawtooth or pitched roof. If open is
    // set the hall is a ruin: no roof, wide gaps in the walls, so tanks
    // can drive in.
    hall(x, z, yaw, o = {}) {
        const w = o.w ?? 30;
        const d = o.d ?? 60;
        const h = o.h ?? 12;
        const { g, put, at } = this.frame(x, z, yaw, w, d);
        const brick = new THREE.Color(o.colour ?? this.pick([0x8a4e3c, 0x7e4636, 0x9a948a, 0x8c8478]));
        const trimC = brick.clone().multiplyScalar(0.75);
        const glass = new THREE.Color(0x34393c);
        if (o.open) {
            // Wall pieces with gaps; each piece is its own collider.
            const t = 0.8;
            const piece = (lx, lz, len, alongX) => {
                const ph = h * this.range(0.55, 1);
                put(this.walls, BOX, brick, lx, (ph - 2) / 2, lz, alongX ? len : t, ph + 2, alongX ? t : len);
                const [cx, cz] = at(lx, lz);
                this.colliders.push(makeBox(cx, cz, alongX ? len : t, alongX ? t : len, yaw, g - 2, g + ph, true));
                // Window gaps as dark slots in the higher pieces.
                if (ph > h * 0.7) put(this.trim, BOX, glass, lx, ph * 0.6, lz, alongX ? len * 0.6 : t + 0.1, ph * 0.3, alongX ? t + 0.1 : len * 0.6);
            };
            const run = (fixed, from, to, alongX, gaps) => {
                let s0 = from;
                for (const [ga, gb] of [...gaps, [to, to]]) {
                    if (ga - s0 > 1) {
                        const n = Math.max(1, Math.round((ga - s0) / 8));
                        const len = (ga - s0) / n;
                        for (let i = 0; i < n; i++) {
                            const c = s0 + len * (i + 0.5);
                            if (alongX) piece(c, fixed, len, true); else piece(fixed, c, len, false);
                        }
                    }
                    s0 = gb;
                }
            };
            run(d / 2, -w / 2, w / 2, true, o.gapsFront ?? [[-6, 6]]);
            run(-d / 2, -w / 2, w / 2, true, o.gapsBack ?? [[-6, 6]]);
            run(w / 2, -d / 2, d / 2, false, o.gapsRight ?? [[-d / 6 - 6, -d / 6 + 6]]);
            run(-w / 2, -d / 2, d / 2, false, o.gapsLeft ?? [[d / 6 - 6, d / 6 + 6]]);
            // Steel columns and fallen roof trusses.
            const steel = new THREE.Color(0x4a4440);
            for (let lz = -d / 2 + 6; lz < d / 2 - 3; lz += 12) {
                for (const lx of [-w / 2 + 2, w / 2 - 2]) {
                    put(this.trim, BOX, steel, lx, h / 2, lz, 0.4, h, 0.4);
                    const [cx, cz] = at(lx, lz);
                    this.colliders.push(makeBox(cx, cz, 0.5, 0.5, yaw, g - 1, g + h, true));
                }
                if (this.random() < 0.6) put(this.trim, BOX, steel, 0, h - 0.4, lz, w - 4, 0.4, 0.3);
                else put(this.trim, BOX, steel, this.range(-3, 3), 1.5, lz + this.range(-2, 2), w - 6, 0.4, 0.3, this.range(-0.3, 0.3), 0, this.range(-0.25, 0.25));
            }
            this.kit.reserve(x, z, Math.hypot(w, d) / 2);
            return { g, at };
        }
        put(this.walls, BOX, brick, 0, (h - 2) / 2, 0, w, h + 2, d);
        put(this.walls, BOX, trimC, 0, 0.5, 0, w + 0.2, 1.0, d + 0.2);
        // Tall window bays along the long sides.
        for (let lz = -d / 2 + 4; lz <= d / 2 - 4; lz += 6) {
            for (const side of [-1, 1]) {
                put(this.trim, BOX, glass, side * (w / 2 + 0.03), h * 0.55, lz, 0.1, h * 0.5, 3);
                put(this.trim, BOX, trimC, side * (w / 2 + 0.06), h * 0.55, lz, 0.1, h * 0.5 + 0.4, 0.25);
            }
        }
        // Roller door at each end.
        for (const side of [-1, 1]) put(this.trim, BOX, new THREE.Color(0x5e6466), 0, 3, side * (d / 2 + 0.04), 7, 6, 0.1);
        let top = h;
        if (o.sawtooth) {
            const teeth = Math.max(2, Math.round(d / 10));
            const tl = d / teeth;
            for (let i = 0; i < teeth; i++) {
                const lz = -d / 2 + tl * (i + 0.5);
                put(this.trim, BOX, new THREE.Color(0x5a5a58), 0, h + 1.5, lz - tl * 0.1, w, 0.2, tl * 1.05, 0, -0.5);
                put(this.trim, BOX, glass, 0, h + 1.5, lz + tl / 2 - 0.3, w, 3, 0.15);
            }
            top = h + 3;
        } else {
            this.roof(put, w, d, h, w * 0.18, brick, new THREE.Color(0x585c5e), 0.3);
            top = h + w * 0.18;
        }
        this.block(x, z, yaw, w + 0.3, d + 0.3, g - 2, g + top);
        return { g, at };
    }

    // Tall brick chimney.
    chimney(x, z, height = this.range(30, 45)) {
        const g = this.ground(x, z);
        const brick = new THREE.Color(0x8a4a38);
        this.walls.add(BOX, place(x, g + 2, z, 5, 4, 5), new THREE.Color(0x7a746c));
        this.walls.add(TAPER, place(x, g + 4 + height / 2, z, 1.9, height, 1.9), brick);
        for (const y of [0.3, 0.6, 0.95]) this.trim.add(CYL, place(x, g + 4 + height * y, z, 2.05 - y * 0.75, 0.5, 2.05 - y * 0.75), brick.clone().multiplyScalar(0.7));
        this.colliders.push(makeBox(x, z, 5, 5, 0, g - 2, g + 4, true));
        this.colliders.push(makeCircle(x, z, 1.9, g - 2, g + 4 + height, true));
        this.kit.reserve(x, z, 4);
    }

    // Shipping container (12 x 2.4 x 2.6 m), optionally stacked.
    container(x, z, yaw, levels = 1) {
        const colours = [0x8a3a2c, 0x2c4e6e, 0x3a6a4a, 0xa8862a, 0x6e6e6a, 0x9a5a2a, 0x2e5a5a];
        const g = this.kit.lowestGround(x, z, 1.3, 6.2, yaw);
        for (let i = 0; i < levels; i++) {
            const c = new THREE.Color(this.pick(colours)).multiplyScalar(this.range(0.85, 1.05));
            const twist = i > 0 ? this.range(-0.06, 0.06) : 0;
            this.trim.add(BOX, place(x, g + 1.3 + i * 2.6, z, 2.44, 2.59, 12.2, yaw + twist), c);
            // Corrugation.
            for (let k = -5.5; k <= 5.5; k += 0.9) {
                const lx = Math.sin(yaw) * k;
                const lz = Math.cos(yaw) * k;
                this.trim.add(BOX, place(x + lx, g + 1.3 + i * 2.6, z + lz, 2.5, 2.4, 0.1, yaw + twist), c.clone().multiplyScalar(0.85));
            }
        }
        this.colliders.push(makeBox(x, z, 2.5, 12.3, yaw, g - 1, g + levels * 2.6, true));
        this.kit.reserve(x, z, 6.5);
    }

    // Railway goods wagon on two bogies; tipped over if derailed.
    wagon(x, z, yaw, tipped = false) {
        const g = this.ground(x, z);
        const body = new THREE.Color(this.pick([0x6e3a2c, 0x5a4a3a, 0x4a5246]));
        const roll = tipped ? Math.PI / 2 * 0.92 : 0;
        const lift = tipped ? 1.4 : 2.6;
        this.trim.add(BOX, place(x, g + lift, z, 2.9, 2.8, 13, yaw, 0, roll), body);
        this.trim.add(BOX, place(x, g + lift + (tipped ? 0 : 1.5), z, tipped ? 2.9 : 3.0, 0.2, 13.2, yaw, 0, roll), body.clone().multiplyScalar(0.7));
        if (!tipped) {
            for (const k of [-4.5, 4.5]) {
                this.trim.add(BOX, place(x + Math.sin(yaw) * k, g + 0.7, z + Math.cos(yaw) * k, 2.2, 0.9, 2.6, yaw), DARK);
            }
        }
        this.colliders.push(makeBox(x, z, tipped ? 3.2 : 3, 13, yaw, g - 1, g + (tipped ? 3 : 4.1), true));
        this.kit.reserve(x, z, 7);
    }

    // Round storage tank or silo.
    tank(x, z, r = this.range(5, 9), h = this.range(8, 14)) {
        const g = this.ground(x, z);
        const c = new THREE.Color(this.pick([0x9a9690, 0x8a8680, 0xa8a49c]));
        this.walls.add(CYL, place(x, g + h / 2 - 0.5, z, r, h + 1, r), c);
        this.trim.add(new THREE.ConeGeometry(1, 1, 12), place(x, g + h + 0.6, z, r * 1.02, 1.4, r * 1.02), c.clone().multiplyScalar(0.85));
        for (let i = 1; i < 4; i++) this.trim.add(CYL, place(x, g + h * i / 4, z, r + 0.05, 0.15, r + 0.05), c.clone().multiplyScalar(0.7));
        this.colliders.push(makeCircle(x, z, r, g - 1, g + h + 1, true));
        this.kit.reserve(x, z, r + 1);
    }

    // Steel lattice headframe over a mine shaft, with its winding wheel.
    headframe(x, z, yaw) {
        const g = this.ground(x, z);
        const steel = new THREE.Color(0x5a3e30);
        const h = 26;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
            const px = x + lx * c + lz * s;
            const pz = z - lx * s + lz * c;
            this.trim.add(BOX, place(px - lx * 0.12 * c, g + h / 2, pz + lx * 0.12 * s, 0.5, h, 0.5, yaw, -lz * 0.012, lx * 0.012), steel);
            this.colliders.push(makeCircle(px, pz, 0.5, g - 1, g + h, true));
        }
        for (let y = 4; y < h; y += 4.5) {
            for (const side of [-1, 1]) {
                this.trim.add(BOX, place(x + side * 3 * s, g + y, z + side * 3 * c, 6, 0.25, 0.25, yaw), steel);
                this.trim.add(BOX, place(x + side * 3 * c, g + y, z - side * 3 * s, 0.25, 0.25, 6, yaw), steel);
                this.trim.add(BOX, place(x + side * 3 * s, g + y + 2.2, z + side * 3 * c, 6.6, 0.18, 0.18, yaw, 0, 0.6), steel);
            }
        }
        // Back leg strut.
        this.trim.add(BOX, place(x - 9 * s, g + h * 0.45, z - 9 * c, 0.5, h, 0.5, yaw, 0.38), steel);
        this.trim.add(CYL, place(x, g + h + 1.6, z, 2.4, 0.3, 2.4, yaw, 0, Math.PI / 2), steel.clone().multiplyScalar(0.8));
        this.walls.add(BOX, place(x, g + h + 0.2, z, 6.6, 0.5, 6.6, yaw), steel);
        this.kit.reserve(x, z, 6);
    }

    // A conveyor gallery on legs between two points.
    conveyor(ax, az, bx, bz, ha, hb) {
        const ga = this.ground(ax, az);
        const gb = this.ground(bx, bz);
        const ya = ga + ha;
        const yb = gb + hb;
        const len = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bx - ax, bz - az);
        const pitch = -Math.atan2(yb - ya, len);
        const steel = new THREE.Color(0x6a6460);
        this.trim.add(BOX, place((ax + bx) / 2, (ya + yb) / 2, (az + bz) / 2, 2.4, 2.2, Math.hypot(len, yb - ya), yaw, pitch), new THREE.Color(0x7c7468));
        const legs = Math.floor(len / 12);
        for (let i = 1; i <= legs; i++) {
            const t = i / (legs + 1);
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const gy = this.ground(x, z);
            const top = ya + (yb - ya) * t;
            this.trim.add(BOX, place(x, (gy + top) / 2, z, 0.4, top - gy, 0.4, yaw), steel);
            this.colliders.push(makeCircle(x, z, 0.45, gy - 1, top, true));
        }
    }

    // Wall from a to b, in pieces that follow the ground.
    wall(ax, az, bx, bz, height, colour, thickness = 0.5, gapChance = 0) {
        const length = Math.hypot(bx - ax, bz - az);
        const pieces = Math.max(1, Math.round(length / 4));
        const yaw = Math.atan2(bx - ax, bz - az);
        for (let i = 0; i < pieces; i++) {
            if (this.random() < gapChance) continue;
            const t = (i + 0.5) / pieces;
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const g = Math.min(this.ground(x - Math.sin(yaw) * length / pieces / 2, z - Math.cos(yaw) * length / pieces / 2),
                this.ground(x + Math.sin(yaw) * length / pieces / 2, z + Math.cos(yaw) * length / pieces / 2));
            const tone = colour.clone().multiplyScalar(this.range(0.9, 1.05));
            this.walls.add(BOX, place(x, g + (height - 1) / 2, z, thickness, height + 1, length / pieces + 0.05, yaw), tone);
            this.trim.add(BOX, place(x, g + height + 0.05, z, thickness + 0.1, 0.1, length / pieces + 0.1, yaw), tone.clone().multiplyScalar(0.85));
            this.colliders.push(makeBox(x, z, thickness, length / pieces, yaw, g - 1, g + height + 0.1, true));
        }
    }

    // A heap of broken concrete and brick.
    rubble(x, z, radius, colour = 0x8e8880) {
        for (let i = 0; i < 8; i++) {
            const a = this.random() * Math.PI * 2;
            const r = this.random() * radius;
            const px = x + Math.sin(a) * r;
            const pz = z + Math.cos(a) * r;
            const g = this.ground(px, pz);
            const s = this.range(0.8, 2.2) * (1 - r / radius * 0.5);
            this.walls.add(BOX, place(px, g + s * 0.25, pz, s * this.range(1, 2), s * 0.6, s, this.random() * 3, this.range(-0.4, 0.4), this.range(-0.4, 0.4)),
                new THREE.Color(colour).multiplyScalar(this.range(0.8, 1.05)));
        }
        const g = this.ground(x, z);
        this.colliders.push(makeCircle(x, z, radius * 0.7, g - 1, g + radius * 0.45, radius > 2.5));
    }

    // A broken concrete bridge: piers and a fallen deck.
    brokenBridge(ax, az, bx, bz, deckHeight) {
        const len = Math.hypot(bx - ax, bz - az);
        const yaw = Math.atan2(bx - ax, bz - az);
        const concrete = new THREE.Color(0x9a958c);
        const spans = 4;
        const top = Math.max(this.ground(ax, az), this.ground(bx, bz)) + deckHeight;
        for (let i = 0; i <= spans; i++) {
            const t = i / spans;
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const g = this.ground(x, z);
            if (top - g > 0.5) {
                this.walls.add(BOX, place(x, (g + top) / 2 - 1, z, 7.5, top - g + 2, 2.2, yaw), concrete);
                this.colliders.push(makeBox(x, z, 7.5, 2.2, yaw, g - 2, top, true));
            }
            if (i < spans && i !== 2) {
                const mx = ax + (bx - ax) * (t + 0.5 / spans);
                const mz = az + (bz - az) * (t + 0.5 / spans);
                this.walls.add(BOX, place(mx, top + 0.5, mz, 8, 1, len / spans + 0.5, yaw), concrete.clone().multiplyScalar(0.95));
            }
        }
        // The middle span has fallen into the river.
        const mx = ax + (bx - ax) * 0.625;
        const mz = az + (bz - az) * 0.625;
        const g = this.ground(mx, mz);
        this.walls.add(BOX, place(mx, g + 1.5, mz, 8, 1, len / spans, yaw, 0.35, 0.1), concrete.clone().multiplyScalar(0.85));
        this.colliders.push(makeBox(mx, mz, 8, len / spans * 0.9, yaw, g - 1, g + 3, true));
    }
}
