import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { buildMapWorld, squareArea } from "./common.js";
import { smoothstep } from "../world/noise.js";

// Karelia: the biggest map. Northern forest of pine, spruce and birch on
// glacier-scraped granite, cut by cold lakes that are too deep to ford.
// A railway runs through the middle with a small station; a granite
// ridge looks over everything from the west and a village of log houses
// sits on a lake shore to the east. An original layout built from the
// look of the real landscape, not a copy of any game's map.

const SIZE = 1600;
const PLAY_AREA = squareArea(SIZE);

// A is on the left of the minimap (+x is west when facing north).
const OBJECTIVES = [
    { id: "A", name: "Granite Ridge", x: 415, z: 105, r: 26, clear: 14 },
    { id: "B", name: "Station", x: 8, z: 0, r: 26, clear: 12 },
    { id: "C", name: "Lake Village", x: -385, z: -55, r: 25, clear: 12 }
];

const SPAWNS = [
    { team: 0, x: 20, z: -720, yaw: 0 },
    { team: 1, x: 10, z: 720, yaw: Math.PI }
];

const BERMS = [
    { ax: -80, az: -650, bx: 20, bz: -660, h: 4.4, w: 10 },
    { ax: 20, az: -660, bx: 120, bz: -648, h: 4.4, w: 10 },
    { ax: -90, az: 650, bx: 10, bz: 660, h: 4.4, w: 10 },
    { ax: 10, az: 660, bx: 110, bz: 648, h: 4.4, w: 10 },
    // Old trench lines and log banks on the ridge and round the station.
    { ax: 370, az: 60, bx: 400, bz: 52, h: 1.6, w: 4 },
    { ax: 440, az: 150, bx: 470, bz: 140, h: 1.6, w: 4 },
    { ax: 60, az: -60, bx: 90, bz: -40, h: 1.7 },
    { ax: -60, az: 70, bx: -90, bz: 50, h: 1.7 },
    { ax: -250, az: -180, bx: -220, bz: -200, h: 1.6 },
    { ax: 250, az: 260, bx: 280, bz: 240, h: 1.6 }
];

export const KARELIA_LAYOUT = {
    PLAY_AREA, OBJECTIVES, SPAWNS, BERMS,
    focus: { x: 0, z: 0, radius: 260 }
};

const LAKES = [
    { x: -620, z: -40, rx: 150, rz: 300, depth: 5, angle: 0.15 },
    { x: 235, z: 385, rx: 125, rz: 65, depth: 4, angle: -0.4 },
    { x: 470, z: -390, rx: 95, rz: 60, depth: 3.5, angle: 0.8 },
    { x: -250, z: 430, rx: 48, rz: 36, depth: 2.6, angle: 0 },
    { x: -285, z: -440, rx: 60, rz: 40, depth: 3, angle: 0.5 }
];

const GRAVEL = { colour: 0x8a806c, edge: 0x6e6a52, wear: 0x766c5a, seed: 17 };
const ROADS = [
    { points: [[30, -1000], [45, -650], [30, -260], [22, -40], [20, 0], [26, 150], [64, 280], [-10, 520], [10, 1000]], width: 6.5, style: GRAVEL },
    { points: [[-1000, -250], [-640, -480], [-430, -300], [-395, -60], [-380, 160], [-460, 420], [-560, 1000]], width: 5.5, style: GRAVEL },
    { points: [[-395, -60], [-220, -30], [20, 0], [210, 40], [340, 70], [415, 105], [600, 60], [1000, 120]], width: 5.5, style: GRAVEL },
    { points: [[30, -260], [260, -230], [380, -100], [415, 105]], width: 4.5, style: GRAVEL }
];
const RAIL = [[-300, -1000], [-140, -520], [-48, -160], [-30, 0], [-12, 220], [130, 560], [250, 1000]];
const SIDING = [[-46, -150], [-28, -40], [-20, 60], [-10, 160]];

export const KARELIA = {
    id: "karelia",
    name: "Karelia",
    size: "1.6 × 1.6 km",
    description: "Pine and spruce forest on granite, deep lakes, a railway station, a lookout ridge and a lakeside village.",
    layout: KARELIA_LAYOUT,
    weathers: ["clear", "overcast", "snow", "dusk", "dawn", "haze"],
    tint: { air: 0xa6b4b8, ground: 0x4e5a3a },
    mapLimit: 1300,
    build: world => buildMapWorld(world, KARELIA_DEF),
    crushables: (cr, world) => kareliaCrushables(cr, world)
};

// The granite ridge: a long hill with a flat top where A is.
function ridge(x, z) {
    const dx = x - 420;
    const dz = z - 110;
    // Long axis running north-east.
    const a = 0.7;
    const u = dx * Math.cos(a) - dz * Math.sin(a);
    const v = dx * Math.sin(a) + dz * Math.cos(a);
    const d = Math.hypot(u / 1.0, v / 2.4);
    return 24 * (1 - smoothstep(40, 140, d));
}

function lakeDistance(x, z) {
    let best = Infinity;
    for (const l of LAKES) {
        const c = Math.cos(l.angle), s = Math.sin(l.angle);
        const lx = ((x - l.x) * c - (z - l.z) * s) / l.rx;
        const lz = ((x - l.x) * s + (z - l.z) * c) / l.rz;
        best = Math.min(best, (Math.hypot(lx, lz) - 1) * Math.min(l.rx, l.rz));
    }
    return best;
}

const KARELIA_DEF = {
    terrain: {
        extent: 3600,
        cell: 10,
        seed: 1939,
        waterLevel: 0,
        shape(x, z, noise) {
            const roll = (noise.fbm(x / 420, z / 420, 4) + 1) * 0.5;
            const knolls = noise.ridged(x / 110, z / 110, 3);
            const granite = smoothstep(0.62, 0.82, knolls);
            let h = 4 + 16 * roll + granite * 5 + ridge(x, z);
            const far = smoothstep(900, 1500, Math.max(Math.abs(x), Math.abs(z)));
            h += far * 35 * roll;
            return { height: h, soft: 0, rock: Math.max(granite, smoothstep(14, 22, ridge(x, z)) * 0.7) };
        },
        roads: [
            ...ROADS,
            { points: RAIL, width: 4, rail: true, raise: 0.8 },
            { points: SIDING, width: 4, rail: true }
        ],
        lakes: LAKES,
        levels: [
            { x: 8, z: 0, r: 70, blend: 50 },
            { x: -385, z: -55, r: 60, blend: 40 },
            { x: 415, z: 105, r: 34, blend: 30 }
        ],
        colour(x, z, info, c, noise) {
            const moss = new THREE.Color(0x52623a);
            const heath = new THREE.Color(0x5e5a3c);
            const grass = new THREE.Color(0x6e7c46);
            const granite = new THREE.Color(0x8c827a);
            const sand = new THREE.Color(0x9a8e70);
            const n = noise.fbm(x / 60, z / 60, 3);
            c.copy(moss).lerp(heath, Math.max(0, Math.min(1, 0.5 + n)));
            // Open, grassy ground round the settlements.
            if (info.settled > 0.2) c.lerp(grass, Math.min(1, info.settled));
            c.lerp(granite, Math.min(1, info.rock * 1.1 + (info.ny < 0.82 ? 0.5 : 0)));
            // Lichen streaks on the granite.
            if (info.rock > 0.4) c.lerp(new THREE.Color(0xa4a090), Math.max(0, noise.value(x / 5, z / 5)) * 0.4);
            // Sandy shores and boggy edges.
            if (info.depth > -1.2) c.lerp(sand, Math.min(1, (info.depth + 1.2) / 1.2));
            if (info.wet > 0.05 && info.depth < -1.2) c.lerp(new THREE.Color(0x6a6a3a), info.wet * 0.6);
        },
        ground(x, z, masks, terrain) {
            if (terrain.roadDistance(x, z) < 1) return "road";
            if (masks.rock > 0.45) return "rock";
            if (masks.wadi > 0.3) return "mud";
            return "grass";
        },
        waterColour: [52, 70, 80],
        grainSeed: 39
    },
    water: { colour: 0x3c5260, deep: 0x1c2a34, opacity: 0.9 },
    horizon: [
        { radius: 2900, base: 15, height: 55, tone: 0x2e4030, haze: 0.42, jag: 0.05 },
        { radius: 3900, base: 40, height: 120, tone: 0x3e5044, haze: 0.62, jag: 0.1 }
    ],
    build(world, t) {
        const s = t.build;
        const v = t.veg;

        // B: the station, with a goods shed and wagons on the siding.
        s.station(-36, 10, 0.06, 46);
        s.hall(55, 40, 0.1, { w: 12, d: 26, h: 7, colour: 0x7a5a42 });
        s.tank(-60, -60, 3.2, 7);
        for (const [x, z, tipped] of [[-22, 90, false], [-18, 130, false], [-38, -100, true], [-28, -30, false]]) {
            s.wagon(x, z, t.roadYaw(x, z), tipped);
        }
        for (const [x, z, yaw] of [[60, -20, 0.2], [-70, 40, 1.4], [70, 90, 2.8]]) {
            if (t.spot(x, z, 6, { road: 3, point: 1.05 })) s.logHouse(x, z, yaw, {});
        }
        // Log stacks by the line.
        for (let i = 0; i < 6; i++) s.rubble(-64 + t.random() * 10, -20 + i * 14, 2.2, 0x6e5034);

        // C: the lake village: log houses along the shore road, saunas by
        // the water and a little wooden church.
        const village = OBJECTIVES[2];
        t.street([[-400, -250], [-395, -60], [-380, 160]], 18, 13, (x, z, yaw) => {
            if (!t.spot(x, z, 6, { road: 3, point: 1.1 }) || world.waterDepthAt(x, z) > -0.5) return;
            s.logHouse(x, z, yaw, {});
            t.kit.reserve(x, z, 7.5);
        }, 0.8);
        for (let i = 0; i < 6; i++) {
            const z = -240 + i * 70 + t.range(-10, 10);
            const x = shoreX(world, z) + 8;
            if (t.spot(x, z, 3, { road: 4, point: 1.05 })) {
                s.logHouse(x, z, -Math.PI / 2, { w: 4.5, d: 4, h: 2.6, paint: 0x5e5046 });
                t.kit.reserve(x, z, 4);
            }
        }
        s.logHouse(village.x + 40, village.z + 40, 0.1, { w: 8, d: 14, h: 6, paint: 0x8a7a62, roof: 0x3e4a3a });
        s.wall(village.x + 30, village.z - 40, village.x + 70, village.z - 30, 1.1, new THREE.Color(0x8a8278), 1.0, 0.2);

        // A: the ridge. Granite slabs, a fire lookout tower and old trenches.
        const top = OBJECTIVES[0];
        lookoutTower(world, t, top.x + 22, top.z + 18);
        for (let i = 0; i < 26; i++) {
            const a = t.random() * Math.PI * 2;
            const r = t.range(18, 90);
            const x = top.x + Math.sin(a) * r;
            const z = top.z + Math.cos(a) * r;
            if (t.spot(x, z, 3, { road: 3, point: 0.9 })) v.boulder(x, z, t.range(1.4, 3.4), new THREE.Color(0x8e8680));
        }

        // Granite boulders left by the ice, all over the forest.
        t.scatter(PLAY_AREA, 38, (x, z) => 0.18 + 0.5 * t.terrain.getMasks(x, z).rock, (x, z) => {
            if (t.spot(x, z, 3, { road: 4 })) v.boulder(x, z, t.range(0.8, 3), new THREE.Color(t.pick([0x8e8680, 0x7e766e, 0x948a80])));
        });

        // The forest: dense, with clearings round the open ground, the
        // roads and the shores.
        const forest = (x, z) => {
            const clear = t.terrain.getMasks(x, z).settled;
            const open = smoothstep(-0.2, 0.55, t.noise.fbm(x / 160, z / 160, 3));
            return (0.85 - open * 0.55) * (1 - clear);
        };
        t.scatter(PLAY_AREA, 15, forest, (x, z) => {
            if (lakeDistance(x, z) < 6 || !t.spot(x, z, 1.5, { road: 4, spawn: 60, point: 1.1 })) return;
            const rock = t.terrain.getMasks(x, z).rock;
            const r = t.random();
            if (rock > 0.4 || r < 0.4) v.pine(x, z);
            else if (r < 0.78) v.spruce(x, z);
            else v.birch(x, z);
        });
        // Forest beyond the battle area: no colliders, fewer of them.
        t.scatter({ minX: -1500, maxX: 1500, minZ: -1500, maxZ: 1500 }, 30, (x, z) => {
            return Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2 + 20 ? 0 : 0.7;
        }, (x, z) => {
            if (world.waterDepthAt(x, z) > 0) return;
            v.farConifer(x, z, t.range(14, 22), t.random() > 0.6);
        });
    },
    finish(world, t) {
        t.scatter(PLAY_AREA, 14, () => 0.3, (x, z) => {
            if (t.terrain.roadDistance(x, z) < 2 || world.waterDepthAt(x, z) > -0.3) return;
            if (t.terrain.getMasks(x, z).rock > 0.5) return;
            if (t.random() < 0.5) t.veg.fern(x, z, 0x4e6a34); else t.veg.greenTuft(x, z, 0x7a7a48);
        });
    }
};

// The x of the west lake's eastern shore at a given z.
function shoreX(world, z) {
    for (let x = -460; x > -800; x -= 4) if (world.waterDepthAt(x, z) > 0) return x;
    return -460;
}

// A wooden fire lookout tower on four legs.
function lookoutTower(world, t, x, z) {
    const g = t.terrain.getHeightAt(x, z);
    const wood = new THREE.Color(0x6a5440);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const put = (lx, y, lz, sx, sy, sz, pitch = 0, roll = 0) => world.batches.trim.add(box,
        new THREE.Matrix4().compose(new THREE.Vector3(x + lx, g + y, z + lz),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, roll, "YXZ")), new THREE.Vector3(sx, sy, sz)), wood);
    for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
        put(lx * 0.85, 7, lz * 0.85, 0.3, 14, 0.3, -lz * 0.012, lx * 0.012);
        world.colliders.push({ type: "circle", x: x + lx * 0.85, z: z + lz * 0.85, r: 0.4, bottom: g - 1, top: g + 14, blocksTank: true });
    }
    for (const y of [4, 8, 12]) {
        put(0, y, 1.8, 3.8, 0.2, 0.2);
        put(0, y, -1.8, 3.8, 0.2, 0.2);
        put(1.8, y, 0, 0.2, 0.2, 3.8);
        put(-1.8, y, 0, 0.2, 0.2, 3.8);
    }
    put(0, 14.2, 0, 4.4, 0.3, 4.4);
    put(0, 15.4, 2.1, 4.2, 2.2, 0.12);
    put(0, 15.4, -2.1, 4.2, 2.2, 0.12);
    put(2.1, 15.4, 0, 0.12, 2.2, 4.2);
    put(-2.1, 15.4, 0, 0.12, 2.2, 4.2);
    put(0, 17.2, 0, 5, 0.3, 5);
    t.kit.reserve(x, z, 4);
}

function kareliaCrushables(cr, world) {
    const random = cr.random;
    // Young trees and juniper scrub under the forest.
    for (let i = 0; i < 2600; i++) {
        const x = (random() - 0.5) * SIZE;
        const z = (random() - 0.5) * SIZE;
        const settled = cr.terrain.getMasks(x, z).settled;
        if (settled > 0.3 || lakeDistance(x, z) < 4) continue;
        const r = random();
        const kind = r < 0.4 ? "spruceling" : r < 0.65 ? "birchling" : r < 0.85 ? "bush" : "shrub";
        cr.plant(kind, x, z);
    }
    // Fences round the village gardens and a woodpile or two.
    const v = OBJECTIVES[2];
    cr.fence(v.x + 20, v.z - 90, v.x + 30, v.z - 20, 0.1);
    cr.fence(v.x + 25, v.z + 20, v.x + 30, v.z + 110, 0.1);
    cr.pen(v.x + 60, v.z + 90, 12, 1);
    cr.pile(v.x, v.z, 8, 30);
    cr.pile(8, 0, 12, 40);
    cr.pile(OBJECTIVES[0].x, OBJECTIVES[0].z, 6, 20);
}
