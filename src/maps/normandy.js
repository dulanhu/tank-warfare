import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { buildMapWorld, squareArea } from "./common.js";
import { SegmentIndex, curve } from "../world/MapTerrain.js";
import { makeRandom, smoothstep } from "../world/noise.js";

// Normandy: hedgerow country. Small fields boxed in by earth banks with
// thick hedges and oaks on top, sunken lanes, a stone village with its
// church at the crossroads, an orchard farm and a mill on the stream.
// An original layout built from the look of the real bocage, not a copy
// of any game's map.

const SIZE = 1200;
const PLAY_AREA = squareArea(SIZE);

// A is on the left of the minimap (+x is west when facing north).
const OBJECTIVES = [
    { id: "A", name: "Mill", x: 318, z: 62, r: 24, clear: 10 },
    { id: "B", name: "Village", x: 4, z: 14, r: 25, clear: 12 },
    { id: "C", name: "Orchard Farm", x: -330, z: -40, r: 24, clear: 10 }
];

const SPAWNS = [
    { team: 0, x: 0, z: -540, yaw: 0 },
    { team: 1, x: 0, z: 540, yaw: Math.PI }
];

const STREAM = curve([[300, -760], [345, -320], [312, -80], [345, 62], [300, 300], [342, 760]], 6);
const POND = { x: 378, z: 118, rx: 30, rz: 18, depth: 2.4, angle: 0.4 };

const ROADS = [
    // Old main road north to south through the village.
    { points: [[-40, -760], [-30, -400], [-12, -150], [0, 14], [18, 150], [30, 400], [52, 760]], width: 7, style: { colour: 0x6c6862, edge: 0x7c745e, wear: 0x5c5a54, seed: 3 } },
    // East-west road, fording the stream by the mill.
    { points: [[-760, 50], [-420, -6], [-330, -40], [-160, 4], [0, 14], [180, 38], [330, 66], [500, 88], [760, 56]], width: 6, style: { colour: 0x726c62, edge: 0x7e765e, wear: 0x605c54, seed: 5 } }
];
const LANE_STYLE = { colour: 0x6e5e48, edge: 0x5e6a3a, wear: 0x5a4c3a, seed: 9 };
// Sunken lanes between high banks.
const LANES = [
    { points: [[0, 14], [-60, 180], [-200, 262], [-330, 300], [-520, 330]], width: 4.5, raise: -1.7, style: LANE_STYLE },
    { points: [[0, 14], [110, -150], [250, -300], [300, -460], [280, -700]], width: 4.5, raise: -1.7, style: LANE_STYLE },
    { points: [[-330, -40], [-350, -240], [-290, -520], [-260, -760]], width: 4, raise: -1.2, style: LANE_STYLE },
    { points: [[318, 62], [250, 220], [180, 420], [120, 760]], width: 4, raise: -1.2, style: LANE_STYLE }
];

// The hedgerow field pattern, fixed so every player gets the same map.
const fields = makeFields();

const BERMS = [
    // Tall banks screening the start areas.
    { ax: -90, az: -472, bx: 0, bz: -480, h: 4.4, w: 10 },
    { ax: 0, az: -480, bx: 90, bz: -470, h: 4.4, w: 10 },
    { ax: -90, az: 470, bx: 0, bz: 480, h: 4.4, w: 10 },
    { ax: 0, az: 480, bx: 90, bz: 472, h: 4.4, w: 10 },
    ...fields.banks
];

export const NORMANDY_LAYOUT = {
    PLAY_AREA, OBJECTIVES, SPAWNS, BERMS,
    focus: { x: 0, z: 14, radius: 220 }
};

export const NORMANDY = {
    id: "normandy",
    name: "Normandy",
    size: "1.2 × 1.2 km",
    description: "Hedgerow fields on earth banks, sunken lanes, a stone village with a church, an orchard farm and a mill.",
    layout: NORMANDY_LAYOUT,
    weathers: ["overcast", "clear", "rain", "dawn", "haze", "dusk"],
    tint: { air: 0xa8b2a6, ground: 0x5a6e40 },
    mapLimit: 1100,
    build: world => buildMapWorld(world, NORMANDY_DEF),
    crushables: (cr, world) => normandyCrushables(cr, world)
};

// --- Fields --------------------------------------------------------------

// A jittered lattice of field corners; hedgerows run along most lattice
// edges, broken where roads, lanes, the stream and villages are.
function makeFields() {
    const random = makeRandom(1944);
    const step = 115;
    const n = Math.ceil(1500 / step);
    const origin = -n * step / 2;
    const corners = [];
    for (let i = 0; i <= n; i++) {
        corners.push([]);
        for (let j = 0; j <= n; j++) {
            corners[i].push([origin + i * step + (random() - 0.5) * 50, origin + j * step + (random() - 0.5) * 50]);
        }
    }
    const roads = new SegmentIndex(64, 20);
    for (const r of [...ROADS, ...LANES]) roads.addLine(curve(r.points, 6));
    const stream = new SegmentIndex(64, 30);
    stream.addLine(STREAM);
    const keepOut = [
        ...OBJECTIVES.map(o => ({ x: o.x, z: o.z, r: o.id === "B" ? 105 : 55 })),
        ...SPAWNS.map(s => ({ x: s.x, z: s.z, r: 95 })),
        { x: POND.x, z: POND.z, r: 45 }
    ];
    const banks = [];
    const hedges = [];
    const edge = (a, b) => {
        if (random() < 0.18) return;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const pieces = Math.round(len / 10);
        for (let k = 0; k < pieces; k++) {
            const t0 = k / pieces;
            const t1 = (k + 1) / pieces;
            const ax = a[0] + (b[0] - a[0]) * t0, az = a[1] + (b[1] - a[1]) * t0;
            const bx = a[0] + (b[0] - a[0]) * t1, bz = a[1] + (b[1] - a[1]) * t1;
            const mx = (ax + bx) / 2, mz = (az + bz) / 2;
            if (Math.max(Math.abs(mx), Math.abs(mz)) > 660) continue;
            if (roads.distance(mx, mz) < 10 || stream.distance(mx, mz) < 16) continue;
            if (keepOut.some(o => Math.hypot(mx - o.x, mz - o.z) < o.r)) continue;
            // Field gates.
            if (random() < 0.07) continue;
            const bank = { ax, az, bx, bz, h: 1.2 + random() * 0.5, w: 3.4 };
            banks.push(bank);
            hedges.push(bank);
        }
    };
    for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++) {
            if (i < n) edge(corners[i][j], corners[i + 1][j]);
            if (j < n) edge(corners[i][j], corners[i][j + 1]);
        }
    }
    // Which field a point is in, for its crop colour: the lattice cell
    // whose (jittered) corners surround it.
    const side = (a, b, x, z) => (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
    const fieldOf = (x, z) => {
        let i = Math.floor((x - origin) / step);
        let j = Math.floor((z - origin) / step);
        for (let tries = 0; tries < 4; tries++) {
            if (i < 0 || j < 0 || i >= n || j >= n) break;
            const p00 = corners[i][j], p10 = corners[i + 1][j], p01 = corners[i][j + 1], p11 = corners[i + 1][j + 1];
            if (side(p00, p01, x, z) > 0) { i--; continue; }
            if (side(p10, p11, x, z) < 0) { i++; continue; }
            if (side(p00, p10, x, z) < 0) { j--; continue; }
            if (side(p01, p11, x, z) > 0) { j++; continue; }
            break;
        }
        return ((i * 73856093) ^ (j * 19349663)) >>> 0;
    };
    const hedgeIndex = new SegmentIndex(48, 6);
    for (const h of hedges) hedgeIndex.addLine([[h.ax, h.az], [h.bx, h.bz]], h);
    return { banks, hedges, fieldOf, hedgeIndex, stream };
}

// --- World ---------------------------------------------------------------

const NORMANDY_DEF = {
    terrain: {
        extent: 3000,
        cell: 8,
        seed: 1944,
        waterLevel: 0,
        shape(x, z, noise) {
            // A shallow valley along the stream; rolling ground elsewhere.
            const d = fields.stream.distance(x, z);
            const valley = smoothstep(10, 220, Math.min(d, 220));
            const roll = (noise.fbm(x / 320, z / 320, 4) + 1) * 0.5;
            const far = smoothstep(700, 1300, Math.max(Math.abs(x), Math.abs(z)));
            const h = 2.0 + valley * (5 + 12 * roll) + far * 25 * (noise.fbm(x / 500, z / 500, 3) + 1);
            return { height: h, soft: 0, rock: 0 };
        },
        roads: [...ROADS, ...LANES],
        rivers: [{ points: STREAM, width: 9, bank: 9, depth: 1.15 }],
        lakes: [POND],
        levels: [
            { x: 0, z: 14, r: 120, blend: 60 },
            { x: -330, z: -40, r: 50, blend: 40 },
            { x: 300, z: 62, r: 35, blend: 30 }
        ],
        colour(x, z, info, c, noise) {
            const crops = [0x5f7a3a, 0x58743a, 0x6a8240, 0x8e8a4e, 0x6e5c44, 0x50703a];
            const field = fields.fieldOf(x, z);
            c.set(crops[field % crops.length]);
            c.offsetHSL(0, 0, 0.04 * noise.value(x / 9, z / 9));
            // Furrows in ploughed fields.
            if (field % crops.length === 4) c.multiplyScalar(0.93 + 0.07 * Math.sin((x * 0.7 + z * 0.7) * 1.4));
            // Darker grass and nettles along the hedge banks.
            const hedge = fields.hedgeIndex.distance(x, z);
            if (hedge < 5) c.lerp(new THREE.Color(0x3e5228), (1 - hedge / 5) * 0.7);
            if (info.settled > 0.5) c.lerp(new THREE.Color(0x6a6a4e), (info.settled - 0.5) * 0.6);
            if (info.wet > 0.05) c.lerp(new THREE.Color(0x4e5034), Math.min(1, info.wet * 1.2));
            if (info.depth > 0) c.lerp(new THREE.Color(0x4a4636), Math.min(1, info.depth));
        },
        ground(x, z, masks, terrain) {
            if (terrain.roadDistance(x, z) < 1) return "road";
            if (masks.wadi > 0.3) return "mud";
            return "grass";
        },
        waterColour: [64, 84, 78],
        grainSeed: 44
    },
    water: { colour: 0x4e5e52, deep: 0x2c3a34, opacity: 0.88 },
    horizon: [
        { radius: 2600, base: 10, height: 45, tone: 0x58704a, haze: 0.45, jag: 0 },
        { radius: 3600, base: 30, height: 90, tone: 0x6a7a62, haze: 0.62, jag: 0.05 }
    ],
    build(world, t) {
        const s = t.build;
        const v = t.veg;

        // B: the village. The church faces the crossroads.
        s.church(-34, 58, 0.15);
        t.kit.reserve(-34, 58, 24);
        const ruined = () => t.random() < 0.28;
        const cottage = (x, z, yaw) => {
            if (!t.spot(x, z, 7, { road: 2, point: 1.05 })) return;
            if (Math.hypot(x - 4, z - 14) > 150) return;
            s.cottage(x, z, yaw, { ruined: ruined() });
            t.kit.reserve(x, z, 7.5);
        };
        t.street([[-30, -150], [-12, -60], [0, 14], [12, 100], [22, 170]], 15, 12, cottage, 0.85);
        t.street([[-160, 4], [-60, 8], [0, 14], [90, 26], [170, 38]], 15, 12, cottage, 0.85);
        // Garden walls behind the houses.
        const stone = new THREE.Color(0xb5a68a);
        for (const [ax, az, bx, bz] of [[-70, -40, -30, -48], [40, -30, 80, -20], [-80, 60, -70, 110], [60, 70, 90, 100], [-110, -20, -110, 30], [110, -10, 120, 60]]) {
            s.wall(ax, az, bx, bz, 1.3, stone, 0.6, 0.15);
        }
        // Village trees.
        t.around(4, 14, 140, 22, (x, z) => {
            if (t.spot(x, z, 3, { road: 4, point: 1.1 })) v.broadleaf(x, z, { height: t.range(9, 14), leaves: 0x4a6a30 });
        });

        // C: the orchard farm, a courtyard farm with walls round the yard.
        const farm = OBJECTIVES[2];
        s.cottage(farm.x - 30, farm.z + 22, 0.2, { w: 13, d: 7.5, h: 6.2 });
        s.stoneBarn(farm.x + 28, farm.z + 30, Math.PI + 0.2);
        s.stoneBarn(farm.x - 36, farm.z - 26, Math.PI / 2 + 0.2);
        s.wall(farm.x - 46, farm.z + 40, farm.x + 10, farm.z + 50, 2.2, stone, 0.6, 0.05);
        s.wall(farm.x + 44, farm.z - 10, farm.x + 44, farm.z + 18, 2.2, stone, 0.6, 0.1);
        for (const [x, z] of [[-30, 22], [28, 30], [-36, -26]]) t.kit.reserve(farm.x + x, farm.z + z, 11);
        // Apple orchards to the south and west of the yard, in rows.
        for (const [ox, oz, w, d] of [[-50, -150, 110, 80], [-170, -40, 70, 130], [40, -120, 70, 60]]) {
            for (let dz = 0; dz < d; dz += 9) {
                for (let dx = 0; dx < w; dx += 9) {
                    const x = farm.x + ox + dx + (t.random() - 0.5) * 2;
                    const z = farm.z + oz + dz + (t.random() - 0.5) * 2;
                    if (t.random() < 0.12 || !t.spot(x, z, 2, { road: 4, point: 0.9 })) continue;
                    v.appleTree(x, z);
                }
            }
        }

        // A: the mill and its cottages by the stream.
        const mill = OBJECTIVES[0];
        s.cottage(mill.x + 6, mill.z + 26, Math.PI / 2 + 0.3, { w: 14, d: 9, h: 6.2, roof: 0x7a4636 });
        millWheel(world, t, mill.x + 15, mill.z + 26, 0.3);
        s.cottage(mill.x - 30, mill.z + 4, 0.4, {});
        s.cottage(mill.x - 26, mill.z - 30, 0.3, { ruined: true });
        s.stoneBarn(mill.x - 50, mill.z + 40, 0.3);
        for (const [x, z] of [[6, 26], [-30, 4], [-26, -30], [-50, 40]]) t.kit.reserve(mill.x + x, mill.z + z, 10);
        // Willows along the stream.
        for (let i = 0; i < STREAM.length; i += 3) {
            const [x, z] = STREAM[i];
            for (const side of [-1, 1]) {
                if (t.random() < 0.45) continue;
                const px = x + side * t.range(10, 18);
                const pz = z + t.range(-4, 4);
                if (t.spot(px, pz, 2, { road: 5, point: 0.9 })) v.broadleaf(px, pz, { height: t.range(8, 12), leaves: 0x6a8048, flat: 0.6, bole: 0.3 });
            }
        }

        // Hamlets.
        for (const [hx, hz] of [[-210, 300], [250, -300], [-420, 260], [430, -120]]) {
            for (let i = 0; i < 4; i++) {
                const x = hx + t.range(-35, 35);
                const z = hz + t.range(-35, 35);
                if (!t.spot(x, z, 8, { road: 3 })) continue;
                if (i === 0) s.stoneBarn(x, z, t.range(0, 3)); else s.cottage(x, z, t.roadYaw(x, z) + Math.PI / 2, { ruined: ruined() });
                t.kit.reserve(x, z, 9);
            }
        }

        // Oaks along the hedgerows.
        for (const h of fields.hedges) {
            if (t.random() > 0.3) continue;
            const k = t.random();
            const x = h.ax + (h.bx - h.ax) * k;
            const z = h.az + (h.bz - h.az) * k;
            if (!t.spot(x, z, 2, { road: 5, spawn: 70 })) continue;
            v.broadleaf(x, z, { height: t.range(10, 17), leaves: t.pick([0x46642c, 0x4e6c32, 0x3f5c2a]) });
        }

        // Woods.
        for (const [cx, cz, r] of [[260, 400, 120], [-300, -400, 120], [-520, 120, 90], [520, -380, 110]]) {
            t.scatter({ minX: cx - r, maxX: cx + r, minZ: cz - r, maxZ: cz + r }, 13, (x, z) => 0.75 * (1 - smoothstep(r * 0.6, r, Math.hypot(x - cx, z - cz))), (x, z) => {
                if (!t.spot(x, z, 2, { road: 5, spawn: 70 })) return;
                if (t.random() < 0.25) v.birch(x, z); else v.broadleaf(x, z, { height: t.range(12, 19), leaves: t.pick([0x40602a, 0x4a682e, 0x3a5628]) });
            });
        }
        // Distant trees beyond the battle area, to close the view.
        t.scatter({ minX: -1300, maxX: 1300, minZ: -1300, maxZ: 1300 }, 42, (x, z) => {
            const r = Math.max(Math.abs(x), Math.abs(z));
            return r < 640 ? 0 : 0.35;
        }, (x, z) => {
            if (world.waterDepthAt(x, z) > 0) return;
            v.broadleaf(x, z, { height: t.range(12, 18), leaves: 0x48642e, collider: false, clumps: 3, spread: 6 });
        });
    },
    finish(world, t) {
        t.scatter(PLAY_AREA, 10, () => 0.3, (x, z) => {
            if (t.terrain.roadDistance(x, z) < 2 || world.waterDepthAt(x, z) > 0) return;
            t.veg.greenTuft(x, z, t.random() < 0.5 ? 0x6a8a3e : 0x7a9446);
        });
    }
};

// An undershot water wheel against the mill wall.
function millWheel(world, t, x, z, yaw) {
    const g = t.terrain.getHeightAt(x, z);
    const wood = new THREE.Color(0x4a3a2a);
    const wheel = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);
    world.batches.trunks.add(wheel, placeTilted(x, g + 2.4, z, 3.2, 1.2, yaw), wood);
    for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        world.batches.trunks.add(new THREE.BoxGeometry(1, 1, 1), placeSpoke(x, g + 2.4, z, yaw, a), wood);
    }
}

function placeTilted(x, y, z, r, w, yaw) {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, Math.PI / 2, "YXZ")), new THREE.Vector3(r, w, r));
}

function placeSpoke(x, y, z, yaw, a) {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(a, yaw + Math.PI / 2, 0, "YXZ")), new THREE.Vector3(0.12, 6.2, 0.25));
}

function normandyCrushables(cr, world) {
    const random = cr.random;
    // Hedges on the banks, with saplings growing out of them.
    for (const h of fields.hedges) {
        cr.hedgeLine(h.ax, h.az, h.bx, h.bz, 0.06);
        if (random() < 0.25) {
            const k = random();
            cr.plant("sapling", h.ax + (h.bx - h.ax) * k, h.az + (h.bz - h.az) * k);
        }
    }
    // Hedges along the sunken lanes.
    for (const lane of LANES) {
        const pts = curve(lane.points, 6);
        for (let i = 1; i < pts.length; i++) {
            const [ax, az] = pts[i - 1];
            const [bx, bz] = pts[i];
            const len = Math.hypot(bx - ax, bz - az) || 1;
            const ox = (bz - az) / len * (lane.width / 2 + 4.5);
            const oz = -(bx - ax) / len * (lane.width / 2 + 4.5);
            for (const side of [-1, 1]) {
                if (random() < 0.15) continue;
                cr.hedgeLine(ax + ox * side, az + oz * side, bx + ox * side, bz + oz * side, 0.1);
            }
        }
    }
    // Farm fences, crates and the odd bush.
    const farm = OBJECTIVES[2];
    cr.pen(farm.x + 60, farm.z - 50, 16, 2);
    cr.fence(farm.x + 10, farm.z - 60, farm.x + 60, farm.z - 20, 0.08);
    cr.pile(farm.x, farm.z, 8, 20);
    cr.pile(4, 14, 10, 30);
    cr.pile(OBJECTIVES[0].x, OBJECTIVES[0].z, 6, 18);
    for (let i = 0; i < 260; i++) {
        const x = (random() - 0.5) * SIZE;
        const z = (random() - 0.5) * SIZE;
        cr.plant(random() < 0.6 ? "bush" : "shrub", x, z);
    }
}
