import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { buildMapWorld } from "./common.js";
import { place } from "../world/GeometryBatch.js";
import { makeBox } from "../systems/Collision.js";
import { smoothstep } from "../world/noise.js";

// Ash River: a wide, shallow river running north to south through a
// valley buried in grey volcanic ash, with a volcano on the
// skyline. The teams start on opposite sides of the valley and meet at the
// river. A mining works sits on one bank to the north, a small town
// with a broken bridge holds the middle ford and a field of black basalt
// boulders lies on the other bank to the south. An original layout built
// from the look of real volcanic river valleys, not a copy of any game's map.

// 1.4 km across the valley, 1.0 km along it.
const PLAY_AREA = { minX: -700, maxX: 700, minZ: -500, maxZ: 500 };

const OBJECTIVES = [
    { id: "A", name: "Mine Works", x: 78, z: 310, r: 26, clear: 14 },
    { id: "B", name: "Town Ford", x: 0, z: 0, r: 25, clear: 9 },
    { id: "C", name: "Basalt Field", x: -78, z: -310, r: 26, clear: 8 }
];

const SPAWNS = [
    { team: 0, x: -640, z: 20, yaw: Math.PI / 2 },
    { team: 1, x: 640, z: -20, yaw: -Math.PI / 2 }
];

const RIVER = [[10, -900], [40, -560], [42, -320], [-8, -140], [0, 0], [8, 150], [-42, 320], [-40, 560], [-10, 900]];

const BERMS = [
    // Ash banks thrown up in front of each spawn, with a gap for the road.
    { ax: -575, az: -90, bx: -582, bz: -8, h: 4.4, w: 10 },
    { ax: -582, az: 40, bx: -575, bz: 120, h: 4.4, w: 10 },
    { ax: 575, az: 90, bx: 582, bz: 8, h: 4.4, w: 10 },
    { ax: 582, az: -40, bx: 575, bz: -120, h: 4.4, w: 10 },
    // Old diggings and spoil heaps by the river.
    { ax: 90, az: 240, bx: 130, bz: 250, h: 2.2, w: 6 },
    { ax: -90, az: -240, bx: -130, bz: -250, h: 2.2, w: 6 },
    { ax: 60, az: -40, bx: 70, bz: -80, h: 1.6 },
    { ax: -60, az: 40, bx: -70, bz: 80, h: 1.6 }
];

export const ASHRIVER_LAYOUT = {
    PLAY_AREA, OBJECTIVES, SPAWNS, BERMS,
    focus: { x: 0, z: 0, radius: 260 }
};

const ASH_ROAD = { colour: 0x5e5a56, edge: 0x6e6a64, wear: 0x4e4a46, seed: 31 };
const ROADS = [
    // The main road from west to east through the town ford.
    { points: [[-1000, 40], [-640, 20], [-420, 50], [-200, 10], [-60, 0], [0, 0], [60, 0], [200, -10], [420, -50], [640, -20], [1000, -40]], width: 7 },
    // The mine road up one bank, and its twin down the other.
    { points: [[60, 0], [130, 90], [150, 200], [78, 310], [60, 480], [80, 800]], width: 5.5 },
    { points: [[-60, 0], [-130, -90], [-150, -200], [-78, -310], [-60, -480], [-80, -800]], width: 5.5 },
    // Back tracks from each spawn to the far points.
    { points: [[-420, 50], [-330, 220], [-160, 330], [-42, 320], [78, 310]], width: 4.5 },
    { points: [[420, -50], [330, -220], [160, -330], [42, -320], [-78, -310]], width: 4.5 }
].map(r => ({ ...r, style: ASH_ROAD }));
const MINE_RAIL = [[30, 260], [78, 300], [140, 360], [200, 500], [260, 800]];

export const ASHRIVER = {
    id: "ashriver",
    name: "Ash River",
    size: "1.4 × 1.0 km",
    description: "A shallow river through a valley of grey volcanic ash, with a mining works, a town at a broken bridge and a field of black basalt.",
    layout: ASHRIVER_LAYOUT,
    weathers: ["ashfall", "haze", "overcast", "dusk", "rain", "clear"],
    tint: { air: 0xa8a49e, ground: 0x6a6662 },
    mapLimit: 1000,
    build: world => buildMapWorld(world, ASHRIVER_DEF),
    crushables: (cr, world) => ashCrushables(cr, world)
};

// Long basalt ridges on each side of the valley, running north to south,
// with gaps for the roads. They are the main cover in the open.
function basalt(x, z, noise) {
    const lumps = noise.ridged(x / 70, z / 140, 3);
    const lines = smoothstep(0.55, 0.8, lumps);
    // Stronger towards the basalt field at C and its twin on the east bank.
    const field = Math.max(
        1 - smoothstep(40, 160, Math.hypot(x + 90, z + 330)),
        0.7 * (1 - smoothstep(40, 150, Math.hypot(x - 220, z + 120))),
        0.7 * (1 - smoothstep(40, 150, Math.hypot(x + 220, z - 120)))
    );
    return Math.min(1, lines * 0.8 + field * smoothstep(0.35, 0.6, lumps));
}

const ASHRIVER_DEF = {
    terrain: {
        extent: 3200,
        cell: 8,
        seed: 1783,
        waterLevel: 0,
        shape(x, z, noise) {
            // The valley floor slopes up away from the river to the west
            // and east; the ash smooths out the small bumps.
            const fromRiver = Math.abs(x - riverX(z));
            const valley = smoothstep(30, 650, fromRiver);
            const roll = (noise.fbm(x / 340, z / 340, 4) + 1) * 0.5;
            const rock = basalt(x, z, noise);
            const far = smoothstep(650, 1300, Math.max(Math.abs(x) * 0.9, Math.abs(z) * 1.3));
            const h = 1.6 + valley * (10 + 14 * roll) + rock * 4.5 + far * 60 * (noise.fbm(x / 420, z / 420, 3) + 0.9);
            return { height: h, soft: 0.1, rock };
        },
        roads: [...ROADS, { points: MINE_RAIL, width: 4, rail: true }],
        rivers: [{ points: RIVER, width: 32, bank: 14, depth: 1.15, fords: [{ x: 0, z: 0, r: 40, depth: 0.7 }] }],
        levels: [
            { x: 0, z: 0, r: 90, blend: 50 },
            { x: 78, z: 310, r: 60, blend: 40 },
            { x: -78, z: -310, r: 36, blend: 30 }
        ],
        colour(x, z, info, c, noise) {
            const ash = new THREE.Color(0x8a8680);
            const dark = new THREE.Color(0x6e6a66);
            const pale = new THREE.Color(0xa4a098);
            const n = noise.fbm(x / 50, z / 50, 3);
            c.copy(ash).lerp(n > 0 ? pale : dark, Math.min(1, Math.abs(n) * 1.4));
            // Wind ripples in the ash.
            c.multiplyScalar(0.96 + 0.05 * Math.sin(x * 0.35 + z * 0.12 + noise.value(x / 20, z / 20) * 3));
            // Black basalt, with ash caught in its cracks.
            if (info.rock > 0.05) c.lerp(new THREE.Color(0x3a3634), Math.min(1, info.rock * 1.3) * (0.8 + 0.2 * noise.value(x / 4, z / 4)));
            if (info.settled > 0.4) c.lerp(new THREE.Color(0x7a746c), (info.settled - 0.4) * 0.6);
            // Wet, dark ash mud by the water.
            if (info.wet > 0.05) c.lerp(new THREE.Color(0x4e4a46), Math.min(1, info.wet * 1.2));
            if (info.depth > 0) c.lerp(new THREE.Color(0x46423e), Math.min(1, info.depth));
        },
        ground(x, z, masks, terrain) {
            if (terrain.roadDistance(x, z) < 1) return "road";
            if (masks.rock > 0.4) return "rock";
            if (masks.wadi > 0.3) return "mud";
            return "ash";
        },
        waterColour: [92, 96, 94],
        grainSeed: 83
    },
    water: { colour: 0x5e6662, deep: 0x323a38, opacity: 0.9 },
    horizon: [
        { radius: 2700, base: 25, height: 80, tone: 0x4e4a48, haze: 0.5, jag: 0.15 },
        { radius: 3800, base: 40, height: 140, tone: 0x5a5654, haze: 0.62, jag: 0.1,
            peak: { bearing: 0.5, width: 0.42, height: 620 } }
    ],
    build(world, t) {
        const s = t.build;
        const v = t.veg;

        // B: the town. Houses along the main road on both banks, the
        // fallen bridge just north of the ford, and a church.
        const town = (x, z, yaw) => {
            if (!t.spot(x, z, 6, { road: 2, point: 1.0 }) || world.waterDepthAt(x, z) > -0.4) return;
            if (Math.hypot(x, z) > 190) return;
            s.cottage(x, z, yaw, { ruined: t.random() < 0.35, stone: t.pick([0xa8a49c, 0x9c968e, 0xb0a898]), roof: t.pick([0x4a4644, 0x5a4a42]) });
            t.kit.reserve(x, z, 7.5);
        };
        t.street([[-200, 10], [-60, 0], [0, 0], [60, 0], [200, -10]], 15, 12, town, 0.85);
        t.street([[60, 0], [130, 90]], 15, 11, town, 0.7);
        t.street([[-60, 0], [-130, -90]], 15, 11, town, 0.7);
        s.brokenBridge(-46, 52, 50, 46, 5);
        s.church(-110, 52, Math.PI / 2 + 0.1);
        t.kit.reserve(-110, 52, 22);
        const grey = new THREE.Color(0x8e8880);
        for (const [ax, az, bx, bz] of [[-70, -40, -30, -46], [40, 40, 90, 34], [-160, -30, -120, -34], [120, 30, 170, 24]]) {
            s.wall(ax, az, bx, bz, 1.4, grey, 0.6, 0.25);
        }

        // A: the mine works. Headframe over the shaft, a crusher hall,
        // a conveyor to the ore bins, spoil heaps and a short railway.
        const mine = OBJECTIVES[0];
        s.headframe(mine.x + 30, mine.z + 22, 0.6);
        s.hall(mine.x - 28, mine.z + 44, 0.6, { w: 16, d: 34, h: 10, colour: 0x7a6e62, open: true });
        t.kit.reserve(mine.x - 28, mine.z + 44, 20);
        s.hall(mine.x + 44, mine.z - 34, 0.6, { w: 12, d: 22, h: 7, colour: 0x6e5e50 });
        t.kit.reserve(mine.x + 44, mine.z - 34, 13);
        s.conveyor(mine.x + 30, mine.z + 22, mine.x - 20, mine.z - 22, 14, 8);
        s.tank(mine.x - 22, mine.z - 28, 4, 8);
        s.tank(mine.x - 32, mine.z - 18, 3.4, 7);
        for (const [x, z, tipped] of [[60, 290, false], [92, 322, true], [118, 344, false]]) s.wagon(x, z, t.roadYaw(x, z), tipped);
        for (let i = 0; i < 6; i++) {
            const a = t.random() * Math.PI * 2;
            const r = t.range(40, 75);
            const x = mine.x + Math.sin(a) * r;
            const z = mine.z + Math.cos(a) * r;
            if (t.spot(x, z, 4, { road: 2, point: 1.0, free: false })) s.rubble(x, z, t.range(3, 5), 0x5a5450);
        }
        lorry(world, t, mine.x - 6, mine.z - 40, 1.2);

        // C: the basalt field. Big black boulders and lava ridges to hide
        // behind, a burnt farm and dead trees.
        const field = OBJECTIVES[2];
        for (let i = 0; i < 70; i++) {
            const a = t.random() * Math.PI * 2;
            const r = 14 + Math.sqrt(t.random()) * 140;
            const x = field.x + Math.sin(a) * r;
            const z = field.z + Math.cos(a) * r;
            if (t.spot(x, z, 3, { road: 3, point: 0.6, free: false })) v.boulder(x, z, t.range(1.6, 4.2), new THREE.Color(t.pick([0x3a3634, 0x2e2c2a, 0x46403c])));
        }
        s.cottage(field.x + 46, field.z + 30, 0.4, { ruined: true, stone: 0x5a5450, roof: 0x3a3634 });
        s.stoneBarn(field.x - 40, field.z + 44, 1.8);
        t.kit.reserve(field.x + 46, field.z + 30, 8);
        t.kit.reserve(field.x - 40, field.z + 44, 12);

        // Basalt boulders all over, more of them where the rock comes up.
        t.scatter(PLAY_AREA, 26, (x, z) => 0.08 + 0.7 * t.terrain.getMasks(x, z).rock, (x, z) => {
            if (t.spot(x, z, 3, { road: 4, point: 0.8 })) v.boulder(x, z, t.range(1, 3.4), new THREE.Color(t.pick([0x3a3634, 0x2e2c2a, 0x46403c])));
        });

        // Dead trees killed by the ash, in groves along the river and
        // scattered across the valley.
        const grove = (x, z) => {
            const nearRiver = 1 - smoothstep(30, 160, Math.abs(x - riverX(z)));
            const n = t.noise.fbm(x / 140, z / 140, 3);
            return (0.1 + 0.45 * nearRiver) * smoothstep(-0.2, 0.4, n);
        };
        t.scatter(PLAY_AREA, 12, grove, (x, z) => {
            if (world.waterDepthAt(x, z) > -0.4 || !t.spot(x, z, 1.5, { road: 3, spawn: 60, point: 1.05 })) return;
            v.deadTree(x, z, t.range(6, 13));
        });
        // A few living birches that came through, near the town.
        t.around(0, 0, 220, 26, (x, z) => {
            if (t.spot(x, z, 2, { road: 3, point: 1.05 }) && world.waterDepthAt(x, z) < -0.4) v.birch(x, z, t.range(8, 12));
        });
        // Telegraph poles along the main road.
        t.street([[-640, 20], [-420, 50], [-200, 10]], 40, 9, (x, z) => pole(world, x, z), 1);
        t.street([[200, -10], [420, -50], [640, -20]], 40, 9, (x, z) => pole(world, x, z), 1);
    },
    finish(world, t) {
        t.scatter(PLAY_AREA, 20, () => 0.25, (x, z) => {
            if (t.terrain.roadDistance(x, z) < 2 || world.waterDepthAt(x, z) > -0.3) return;
            if (t.terrain.getMasks(x, z).rock > 0.4) return;
            t.veg.greenTuft(x, z, t.pick([0x7a7860, 0x6e6c58, 0x8a8870]));
        });
    }
};

// The x of the river's centre line at a given z.
function riverX(z) {
    for (let i = 1; i < RIVER.length; i++) {
        const [ax, az] = RIVER[i - 1];
        const [bx, bz] = RIVER[i];
        if (z <= bz) return ax + (bx - ax) * Math.max(0, Math.min(1, (z - az) / (bz - az)));
    }
    return RIVER[RIVER.length - 1][0];
}

const BOX = new THREE.BoxGeometry(1, 1, 1);

// A wooden telegraph pole with a cross arm. No collider: a tank snaps it.
function pole(world, x, z) {
    const g = world.getHeightAt(x, z);
    const wood = new THREE.Color(0x4e4236);
    world.batches.trim.add(BOX, place(x, g + 4, z, 0.25, 8, 0.25), wood);
    world.batches.trim.add(BOX, place(x, g + 7.4, z, 1.8, 0.14, 0.14), wood);
}

// An abandoned ore lorry, half buried in ash.
function lorry(world, t, x, z, yaw) {
    const g = world.getHeightAt(x, z) - 0.3;
    const paint = new THREE.Color(0x6a5a3a);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const put = (lx, y, lz, sx, sy, sz, colour) => world.batches.trim.add(BOX,
        place(x + lx * c + lz * s, g + y, z - lx * s + lz * c, sx, sy, sz, yaw), colour);
    put(0, 1.4, 2.4, 2.4, 1.8, 2, paint);
    put(0, 1.5, -1.2, 2.5, 1.4, 4.6, paint.clone().multiplyScalar(0.8));
    put(0, 0.6, 0, 2.2, 0.5, 7.4, new THREE.Color(0x2e2a28));
    for (const lz of [-2.4, 2.4]) for (const lx of [-1.2, 1.2]) put(lx, 0.6, lz, 0.4, 1.1, 1.1, new THREE.Color(0x222020));
    world.colliders.push(makeBox(x, z, 2.6, 7.6, yaw, g - 1, g + 2.5, true));
    t.kit.reserve(x, z, 4);
}

function ashCrushables(cr, world) {
    const random = cr.random;
    // Dead saplings and grey scrub poking out of the ash.
    for (let i = 0; i < 1400; i++) {
        const x = PLAY_AREA.minX + random() * (PLAY_AREA.maxX - PLAY_AREA.minX);
        const z = PLAY_AREA.minZ + random() * (PLAY_AREA.maxZ - PLAY_AREA.minZ);
        if (world.waterDepthAt(x, z) > -0.3) continue;
        const r = random();
        cr.plant(r < 0.45 ? "deadsapling" : r < 0.75 ? "shrub" : "bush", x, z);
    }
    // Fences in the town and at the farm, crates and drums at the mine.
    cr.fence(-90, -60, -40, -70, 0.2);
    cr.fence(40, 60, 100, 50, 0.2);
    cr.pen(OBJECTIVES[2].x + 70, OBJECTIVES[2].z + 50, 12, 1);
    cr.pile(0, 0, 10, 60);
    cr.pile(OBJECTIVES[0].x, OBJECTIVES[0].z, 10, 40);
    cr.pile(OBJECTIVES[2].x, OBJECTIVES[2].z, 5, 30);
}
