import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { buildMapWorld, squareArea } from "./common.js";
import { place } from "../world/GeometryBatch.js";
import { makeBox } from "../systems/Collision.js";
import { smoothstep } from "../world/noise.js";

// Jungle: a small, close map. A muddy river winds across the middle and
// can only be crossed at three gravel fords. A village of houses on
// stilts sits at the middle ford, a rubber plantation lies in neat rows to
// the north-west and an old stone temple is lost in the forest to the
// south-east. Rice paddies with low dikes open up the ground near each
// spawn. An original layout built from the look of real Southeast Asian
// river country, not a copy of any game's map.

const SIZE = 800;
const PLAY_AREA = squareArea(SIZE);

// A is on the left of the minimap (+x is west when facing north).
const OBJECTIVES = [
    { id: "A", name: "Rubber Estate", x: 255, z: 70, r: 25, clear: 10 },
    { id: "B", name: "Ford Village", x: 0, z: 0, r: 24, clear: 8 },
    { id: "C", name: "Temple Ruins", x: -262, z: -48, r: 26, clear: 6 }
];

const SPAWNS = [
    { team: 0, x: 15, z: -355, yaw: 0 },
    { team: 1, x: 5, z: 355, yaw: Math.PI }
];

const RIVER = [[-600, 110], [-420, 95], [-300, 70], [-170, 30], [-70, 5], [0, 0], [80, -10], [180, -40], [300, -95], [450, -110], [600, -160]];
const FORDS = [
    { x: 0, z: 0, r: 42, depth: 0.85 },
    { x: -380, z: 88, r: 28, depth: 1.0 },
    { x: 330, z: -98, r: 28, depth: 1.0 }
];

// Rice paddies: flat fields split by low earth dikes.
const PADDIES = [
    { minX: 90, maxX: 250, minZ: -300, maxZ: -170 },
    { minX: -250, maxX: -90, minZ: 170, maxZ: 300 }
];
const inPaddy = (x, z, pad = 0) => PADDIES.some(p => x > p.minX - pad && x < p.maxX + pad && z > p.minZ - pad && z < p.maxZ + pad);

function paddyDikes() {
    const dikes = [];
    for (const p of PADDIES) {
        for (let x = p.minX; x <= p.maxX + 1; x += 32) dikes.push({ ax: x, az: p.minZ, bx: x + 4, bz: p.maxZ, h: 0.8, w: 2.6 });
        for (let z = p.minZ; z <= p.maxZ + 1; z += 26) dikes.push({ ax: p.minX, az: z, bx: p.maxX, bz: z + 3, h: 0.8, w: 2.6 });
    }
    return dikes;
}

const BERMS = [
    // Earth banks in front of each spawn.
    // Each bank has a gap where the track runs through.
    { ax: -85, az: -290, bx: -5, bz: -298, h: 4.2, w: 9 },
    { ax: 42, az: -298, bx: 115, bz: -290, h: 4.2, w: 9 },
    { ax: -95, az: 290, bx: -16, bz: 298, h: 4.2, w: 9 },
    { ax: 32, az: 298, bx: 105, bz: 290, h: 4.2, w: 9 },
    // Old firing pits by the fords.
    { ax: 40, az: -60, bx: 70, bz: -70, h: 1.6 },
    { ax: -40, az: 60, bx: -70, bz: 70, h: 1.6 },
    { ax: 300, az: -40, bx: 330, bz: -30, h: 1.5 },
    { ax: -350, az: 30, bx: -380, bz: 20, h: 1.5 },
    ...paddyDikes()
];

export const JUNGLE_LAYOUT = {
    PLAY_AREA, OBJECTIVES, SPAWNS, BERMS,
    focus: { x: 0, z: 0, radius: 200 }
};

const LATERITE = { colour: 0x9a6446, edge: 0x7a5a3c, wear: 0x86563c, seed: 23 };
const ROADS = [
    { points: [[10, -600], [20, -330], [-10, -160], [0, -50], [0, 0], [8, 60], [-14, 180], [10, 330], [0, 600]], width: 6 },
    { points: [[0, -50], [-90, -66], [-180, -44], [-262, -48], [-380, -90], [-600, -60]], width: 5 },
    { points: [[8, 60], [100, 74], [190, 58], [255, 70], [360, 96], [600, 74]], width: 5 },
    { points: [[20, -330], [180, -260], [310, -170], [330, -98], [300, 0], [255, 70]], width: 4.5 },
    { points: [[10, 330], [-150, 260], [-330, 170], [-380, 88], [-330, 0], [-262, -48]], width: 4.5 }
].map(r => ({ ...r, style: LATERITE }));

export const JUNGLE = {
    id: "jungle",
    name: "Jungle",
    size: "800 × 800 m",
    description: "Thick rain forest on a muddy river with three fords, a stilt village, a rubber estate and an old stone temple.",
    layout: JUNGLE_LAYOUT,
    weathers: ["rain", "overcast", "haze", "dawn", "clear", "dusk"],
    tint: { air: 0x9fb39a, ground: 0x4a5a34 },
    mapLimit: 700,
    build: world => buildMapWorld(world, JUNGLE_DEF),
    crushables: (cr, world) => jungleCrushables(cr, world)
};

// The plantation: rows of rubber trees round A, north of the river.
const ESTATE = { minX: 165, maxX: 365, minZ: 0, maxZ: 170 };
const inEstate = (x, z) => x > ESTATE.minX && x < ESTATE.maxX && z > ESTATE.minZ && z < ESTATE.maxZ;

const JUNGLE_DEF = {
    terrain: {
        extent: 2400,
        cell: 8,
        seed: 1968,
        waterLevel: 0,
        shape(x, z, noise) {
            // A wide river valley with steep forested hills behind it.
            const roll = (noise.fbm(x / 260, z / 260, 4) + 1) * 0.5;
            const bumps = noise.fbm(x / 60, z / 60, 2) * 1.2;
            const fromRiver = Math.abs(z - riverZ(x));
            const valley = smoothstep(20, 260, fromRiver);
            const far = smoothstep(450, 1000, Math.max(Math.abs(x), Math.abs(z)));
            const h = 1.8 + valley * (4 + 12 * roll) + bumps + far * 70 * (noise.fbm(x / 380, z / 380, 3) + 0.9);
            return { height: h, soft: 0.2, rock: 0 };
        },
        roads: ROADS,
        rivers: [{ points: RIVER, width: 24, bank: 10, depth: 2.3, fords: FORDS }],
        levels: [
            { x: 0, z: 0, r: 70, blend: 40 },
            { x: -262, z: -48, r: 45, blend: 30 },
            { x: 255, z: 70, r: 40, blend: 30 },
            ...PADDIES.map(p => ({ x: (p.minX + p.maxX) / 2, z: (p.minZ + p.maxZ) / 2, r: 85, blend: 40 }))
        ],
        colour(x, z, info, c, noise) {
            const floor = new THREE.Color(0x3e5228);
            const litter = new THREE.Color(0x56502e);
            const n = noise.fbm(x / 40, z / 40, 3);
            c.copy(floor).lerp(litter, Math.max(0, Math.min(1, 0.45 + n)));
            if (inPaddy(x, z)) {
                // Young rice standing in water: bright green with sky glints.
                c.set(0x7a9e42).lerp(new THREE.Color(0x7c9088), Math.max(0, noise.value(x / 7, z / 7)) * 0.6);
            }
            if (inEstate(x, z)) c.lerp(new THREE.Color(0x5a6a34), 0.5);
            // Trampled red earth round the settlements.
            if (info.settled > 0.3) c.lerp(new THREE.Color(0x7e5e40), Math.min(1, (info.settled - 0.3) * 0.8));
            // Wet mud on the banks.
            if (info.wet > 0.05) c.lerp(new THREE.Color(0x5e4c34), Math.min(1, info.wet * 1.3));
            if (info.depth > 0) c.lerp(new THREE.Color(0x4e3e2a), Math.min(1, info.depth));
        },
        ground(x, z, masks, terrain) {
            if (terrain.roadDistance(x, z) < 1) return "road";
            if (masks.wadi > 0.25 || inPaddy(x, z)) return "mud";
            return "grass";
        },
        waterColour: [96, 82, 58],
        grainSeed: 68
    },
    water: { colour: 0x6a5a40, deep: 0x3a3022, opacity: 0.93 },
    horizon: [
        { radius: 2200, base: 30, height: 110, tone: 0x2e4a2a, haze: 0.45, jag: 0.08 },
        { radius: 3400, base: 60, height: 200, tone: 0x4a5e4a, haze: 0.66, jag: 0.12 }
    ],
    build(world, t) {
        const s = t.build;
        const v = t.veg;

        // B: the ford village. Houses on stilts along the track on both
        // banks, boats pulled up on the mud and a plank jetty.
        const house = (x, z, yaw) => {
            if (!t.spot(x, z, 5, { road: 2, point: 1.0 }) || world.waterDepthAt(x, z) > -0.4) return;
            if (Math.hypot(x, z) > 130) return;
            s.stiltHouse(x, z, yaw);
            t.kit.reserve(x, z, 6);
        };
        t.street([[-10, -160], [0, -50], [0, 0], [8, 60], [-14, 180]], 14, 11, house, 0.85);
        t.street([[-90, -66], [0, -50]], 14, 10, house, 0.7);
        t.street([[8, 60], [100, 74]], 14, 10, house, 0.7);
        // Houses along both banks, facing the water.
        for (let i = 0; i < 14; i++) {
            const x = -120 + i * 18 + t.range(-4, 4);
            for (const side of [-1, 1]) {
                const z = riverZ(x) + side * t.range(30, 38);
                house(x, z, side > 0 ? Math.PI : 0);
            }
        }
        for (const [x, z, yaw] of [[-40, 22, 1.4], [44, -22, 1.8], [-60, -26, 1.2], [70, 6, 1.7]]) boat(world, t, x, z, yaw);
        jetty(world, t, -30, 32, 0.1);
        jetty(world, t, 40, -30, Math.PI + 0.1);
        t.around(0, 0, 140, 40, (x, z) => {
            if (t.spot(x, z, 2, { road: 3, point: 0.9 }) && world.waterDepthAt(x, z) < -0.4) v.palm(x, z);
        });

        // A: the rubber estate. The planter's house and a long drying
        // shed, then rows of trees in every direction.
        const estate = OBJECTIVES[0];
        s.cottage(estate.x + 30, estate.z + 36, 0.15, { w: 12, d: 9, h: 3.4, stone: 0xd8cfb4, roof: 0x8a4a34 });
        t.kit.reserve(estate.x + 30, estate.z + 36, 9);
        s.hall(estate.x - 34, estate.z - 30, 0.15, { w: 9, d: 26, h: 5, colour: 0x8a7a5e, open: true });
        t.kit.reserve(estate.x - 34, estate.z - 30, 15);
        s.tank(estate.x + 40, estate.z - 26, 2.6, 5);
        for (let z = ESTATE.minZ; z < ESTATE.maxZ; z += 7.5) {
            for (let x = ESTATE.minX; x < ESTATE.maxX; x += 6.5) {
                const px = x + t.range(-0.6, 0.6);
                const pz = z + t.range(-0.6, 0.6);
                if (Math.hypot(px - estate.x, pz - estate.z) < 34 || t.random() < 0.08) continue;
                if (t.spot(px, pz, 1.2, { road: 3, point: 1.0 })) v.rubberTree(px, pz);
            }
        }

        // C: the temple. A stepped shrine with a broken courtyard wall,
        // fallen blocks and small side towers, half swallowed by trees.
        const temple = OBJECTIVES[2];
        s.shrine(temple.x - 22, temple.z + 20, 0.3);
        const stone = new THREE.Color(0x8a7c66);
        const yard = [[-56, -8], [-6, 52], [44, 12], [-6, -48]];
        for (let i = 0; i < 4; i++) {
            const [ax, az] = yard[i];
            const [bx, bz] = yard[(i + 1) % 4];
            s.wall(temple.x + ax, temple.z + az, temple.x + bx, temple.z + bz, 2.4, stone, 1.2, 0.35);
        }
        for (const [x, z] of [[30, 30], [-40, -30], [28, -30]]) sideTower(world, t, temple.x + x, temple.z + z);
        for (let i = 0; i < 10; i++) {
            const a = t.random() * Math.PI * 2;
            const r = t.range(14, 60);
            const x = temple.x + Math.sin(a) * r;
            const z = temple.z + Math.cos(a) * r;
            if (t.spot(x, z, 3, { road: 2, point: 0.5, free: false })) s.rubble(x, z, t.range(2, 3.6), 0x857864);
        }
        t.around(temple.x, temple.z, 75, 30, (x, z) => {
            if (t.spot(x, z, 2, { road: 3, point: 0.95 })) v.jungleTree(x, z, t.range(20, 30));
        });

        // Huts and a field shelter by each paddy.
        for (const p of PADDIES) {
            const cx = p.minX - 14;
            const cz = (p.minZ + p.maxZ) / 2;
            if (t.spot(cx, cz, 5, { road: 2 })) s.stiltHouse(cx, cz, Math.PI / 2);
            if (t.spot(p.maxX + 14, cz + 20, 5, { road: 2 })) s.stiltHouse(p.maxX + 14, cz + 20, -Math.PI / 2);
        }

        // The forest: tall trees everywhere that is not cleared, with
        // palms along the river.
        const forest = (x, z) => {
            if (inPaddy(x, z, 6) || inEstate(x, z)) return 0;
            const clear = t.terrain.getMasks(x, z).settled;
            const open = smoothstep(0, 0.6, t.noise.fbm(x / 120, z / 120, 3));
            return (0.9 - open * 0.5) * (1 - clear);
        };
        t.scatter(PLAY_AREA, 14, forest, (x, z) => {
            if (world.waterDepthAt(x, z) > -0.5 || !t.spot(x, z, 2, { road: 4, spawn: 50, point: 1.1 })) return;
            if (Math.abs(z - riverZ(x)) < 45 && t.random() < 0.5) v.palm(x, z);
            else v.jungleTree(x, z);
        });
        // Forest beyond the battle area: no colliders.
        t.scatter({ minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200 }, 34, (x, z) => {
            return Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2 + 15 ? 0 : 0.8;
        }, (x, z) => {
            if (world.waterDepthAt(x, z) > -0.3) return;
            v.farCanopy(x, z);
        });
    },
    finish(world, t) {
        t.scatter(PLAY_AREA, 9, () => 0.45, (x, z) => {
            if (t.terrain.roadDistance(x, z) < 2 || world.waterDepthAt(x, z) > -0.3 || inPaddy(x, z)) return;
            if (t.random() < 0.7) t.veg.fern(x, z, t.pick([0x3e6a2c, 0x4c7a34, 0x567a30])); else t.veg.greenTuft(x, z, 0x5e8436);
        });
    }
};

// The z of the river's centre line at a given x.
function riverZ(x) {
    for (let i = 1; i < RIVER.length; i++) {
        const [ax, az] = RIVER[i - 1];
        const [bx, bz] = RIVER[i];
        if (x <= bx) return az + (bz - az) * Math.max(0, Math.min(1, (x - ax) / (bx - ax)));
    }
    return RIVER[RIVER.length - 1][1];
}

// A wooden river boat pulled up on the bank.
function boat(world, t, x, z, yaw) {
    const g = Math.max(world.getHeightAt(x, z), 0) + 0.1;
    const wood = new THREE.Color(t.pick([0x6a4e34, 0x5e442e, 0x7a5a3a]));
    const box = new THREE.BoxGeometry(1, 1, 1);
    const put = (lx, y, lz, sx, sy, sz, pitch = 0) => {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        world.batches.trim.add(box, place(x + lx * c + lz * s, g + y, z - lx * s + lz * c, sx, sy, sz, yaw, pitch), wood);
    };
    put(0, 0.3, 0, 1.6, 0.5, 7);
    put(0, 0.6, 3.6, 0.9, 0.4, 1.4, -0.4);
    put(0, 0.6, -3.6, 0.9, 0.4, 1.4, 0.4);
    put(0, 1.1, -0.5, 1.5, 0.1, 2.6);
    world.colliders.push(makeBox(x, z, 1.6, 8, yaw, g - 1, g + 1.2, false));
}

// A plank jetty on posts running out into the river.
function jetty(world, t, x, z, yaw) {
    const wood = new THREE.Color(0x6e5a40);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const top = Math.max(world.getHeightAt(x, z), 0) + 0.9;
    for (let i = 0; i < 5; i++) {
        const lz = -i * 3;
        const px = x + lz * s;
        const pz = z + lz * c;
        const g = world.getHeightAt(px, pz);
        for (const lx of [-1, 1]) {
            world.batches.trim.add(box, place(px + lx * c, (g + top) / 2, pz - lx * s, 0.2, top - g + 0.4, 0.2, yaw), wood);
        }
        world.batches.trim.add(box, place(px, top, pz, 2.4, 0.12, 3, yaw), wood.clone().multiplyScalar(t.range(0.9, 1.1)));
    }
}

// A small stone tower of the temple, leaning and cracked.
function sideTower(world, t, x, z) {
    const g = world.getHeightAt(x, z);
    const stone = new THREE.Color(0x857864);
    const moss = new THREE.Color(0x5a6440);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const yaw = t.range(0, 1);
    const lean = t.range(-0.05, 0.05);
    const h = t.range(5, 8);
    world.batches.walls.add(box, place(x, g + h / 2 - 0.5, z, 4, h + 1, 4, yaw, lean), stone.clone().lerp(moss, t.range(0.1, 0.4)));
    for (let i = 0; i < 3; i++) {
        const sz = 3.4 - i * 0.9;
        world.batches.walls.add(box, place(x, g + h + 0.4 + i * 0.8, z, sz, 0.8, sz, yaw, lean), stone.clone().lerp(moss, 0.3));
    }
    world.colliders.push(makeBox(x, z, 4, 4, yaw, g - 1, g + h + 2, true));
    t.kit.reserve(x, z, 3);
}

function jungleCrushables(cr, world) {
    const random = cr.random;
    // Undergrowth: bamboo near the water, banana plants round the
    // houses, young palms and bushes everywhere else.
    for (let i = 0; i < 2200; i++) {
        const x = (random() - 0.5) * SIZE;
        const z = (random() - 0.5) * SIZE;
        if (inPaddy(x, z, 3) || world.waterDepthAt(x, z) > -0.3) continue;
        const settled = cr.terrain.getMasks(x, z).settled;
        const nearRiver = Math.abs(z - riverZ(x)) < 60;
        const r = random();
        let kind;
        if (nearRiver && r < 0.35) kind = "bamboo";
        else if (settled > 0.3) kind = r < 0.6 ? "banana" : "bush";
        else if (inEstate(x, z)) kind = r < 0.5 ? "shrub" : "bush";
        else kind = r < 0.25 ? "palmling" : r < 0.5 ? "banana" : r < 0.8 ? "bush" : "shrub";
        cr.plant(kind, x, z);
    }
    // Garden fences and crates in the village, a woodpile at the estate.
    cr.fence(-60, -110, -30, -100, 0.15);
    cr.fence(30, 110, 60, 120, 0.15);
    cr.pen(-50, 130, 9, 1);
    cr.pile(0, 0, 10, 60);
    cr.pile(OBJECTIVES[0].x, OBJECTIVES[0].z, 6, 22);
    cr.pile(OBJECTIVES[2].x, OBJECTIVES[2].z, 4, 20);
}
