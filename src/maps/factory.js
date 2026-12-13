import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { buildMapWorld, squareArea } from "./common.js";
import { smoothstep } from "../world/noise.js";
import { place } from "../world/GeometryBatch.js";

const BOX = new THREE.BoxGeometry(1, 1, 1);

// Abandoned Factory: a small, close-range map. An original layout of a
// derelict works: brick halls, a roofless main hall you can drive
// through, chimneys, storage tanks, container stacks and rail sidings,
// overgrown with weeds and birch saplings.

const PLAY_AREA = squareArea(600);

const OBJECTIVES = [
    { id: "A", name: "Rail Yard", x: 175, z: -20, r: 22, clear: 10 },
    { id: "B", name: "Main Hall", x: 0, z: 0, r: 20, clear: 4 },
    { id: "C", name: "Loading Yard", x: -175, z: 25, r: 22, clear: 10 }
];

const SPAWNS = [
    { team: 0, x: -20, z: -258, yaw: 0 },
    { team: 1, x: 20, z: 258, yaw: Math.PI }
];

const BERMS = [
    // Spoil heaps screening the start areas.
    { ax: -80, az: -205, bx: -10, bz: -214, h: 4.6, w: 11 },
    { ax: -10, az: -214, bx: 55, bz: -204, h: 4.6, w: 11 },
    { ax: -55, az: 204, bx: 10, bz: 214, h: 4.6, w: 11 },
    { ax: 10, az: 214, bx: 80, bz: 205, h: 4.6, w: 11 },
    // Low rubble banks.
    { ax: -100, az: -95, bx: -70, bz: -105, h: 1.7 },
    { ax: 85, az: 95, bx: 115, bz: 90, h: 1.7 },
    { ax: -240, az: -40, bx: -215, bz: -70, h: 1.6 },
    { ax: 230, az: 60, bx: 250, bz: 30, h: 1.6 }
];

export const FACTORY_LAYOUT = {
    PLAY_AREA, OBJECTIVES, SPAWNS, BERMS,
    focus: { x: 0, z: 0, radius: 170 }
};

// Main roads through the works and the service road around it.
const ROADS = [
    { points: [[-20, -300], [-20, -160], [-10, -60], [-60, -40], [-150, 0], [-175, 25], [-200, 90], [-180, 220], [-120, 300]], width: 9 },
    { points: [[20, 300], [20, 170], [30, 60], [70, 30], [150, -10], [175, -20], [210, -110], [180, -230], [120, -300]], width: 9 },
    { points: [[-300, -150], [-160, -150], [-60, -125], [60, -125], [160, -150], [300, -150]], width: 7 },
    { points: [[-300, 150], [-160, 150], [-60, 125], [60, 125], [160, 150], [300, 150]], width: 7 }
];
// Rail sidings running north to south through the rail yard.
const RAILS = [
    [[150, -400], [150, 400]],
    [[160, -400], [160, -120], [168, -60], [172, 40], [165, 160], [160, 400]],
    [[140, -260], [138, -120], [132, -60], [125, 60], [140, 200]],
    [[185, -230], [188, -60], [190, 60], [182, 180]]
];

const ROAD_STYLE = { colour: 0x6a6862, edge: 0x7e7a70, wear: 0x5a5852, roughness: 0.95, seed: 13 };

export const FACTORY = {
    id: "factory",
    name: "Abandoned Factory",
    size: "0.6 × 0.6 km",
    description: "A derelict works: brick halls, a roofless main hall, chimneys, containers and rail sidings.",
    layout: FACTORY_LAYOUT,
    weathers: ["overcast", "rain", "dusk", "haze", "snow", "clear"],
    tint: { air: 0x9c9a94, ground: 0x6e6a62 },
    mapLimit: 600,
    build: world => buildMapWorld(world, FACTORY_DEF),
    crushables: (cr, world) => factoryCrushables(cr, world)
};

const FACTORY_DEF = {
    terrain: {
        extent: 2400,
        cell: 8,
        seed: 606,
        shape(x, z, noise) {
            const r = Math.hypot(x, z);
            // Flat works floor; rolling ground and slag heaps outside it.
            const outside = smoothstep(330, 520, r);
            let h = 1.2 * noise.fbm(x / 90, z / 90, 3);
            h += outside * (14 * noise.fbm(x / 260, z / 260, 4) + 8);
            const heaps = Math.max(0, noise.fbm(x / 120 + 9, z / 120, 3) - 0.25) * 40 * outside;
            return { height: h + heaps, soft: Math.max(0, noise.fbm(x / 50, z / 50, 2)), rock: 0 };
        },
        roads: [
            ...ROADS.map(r => ({ ...r, style: ROAD_STYLE })),
            ...RAILS.map(points => ({ points, width: 4, rail: true, smooth: false }))
        ],
        levels: [
            { x: 0, z: 0, r: 260, blend: 80, height: 0 }
        ],
        colour(x, z, info, c, noise) {
            const weeds = new THREE.Color(0x6a6e48);
            const dirt = new THREE.Color(0x77705f);
            const concrete = new THREE.Color(0x8c8a84);
            const slag = new THREE.Color(0x4e4a46);
            const n = noise.fbm(x / 40, z / 40, 3);
            c.copy(dirt).lerp(weeds, Math.max(0, Math.min(1, 0.5 + n)));
            // Cracked concrete hardstanding around the buildings.
            const pad = Math.max(0, 1 - smoothstep(200, 260, Math.max(Math.abs(x), Math.abs(z))));
            const cracks = noise.value(x / 6, z / 6) > 0.55 ? 0.4 : 0;
            c.lerp(concrete, pad * (0.75 - cracks) * (0.6 + 0.4 * noise.value(x / 25, z / 25)));
            if (info.height > 10) c.lerp(slag, Math.min(1, (info.height - 10) / 12));
            if (info.ny < 0.85) c.lerp(slag, 0.4);
        },
        ground(x, z, masks, terrain) {
            if (terrain.roadDistance(x, z) < 1) return "road";
            if (Math.max(Math.abs(x), Math.abs(z)) < 230) return "dirt";
            return masks.dune > 0.4 ? "mud" : "grass";
        },
        grainSeed: 21
    },
    horizon: [
        { radius: 2800, base: 20, height: 90, tone: 0x6e6c66, haze: 0.5, jag: 0.1 },
        { radius: 3800, base: 60, height: 220, tone: 0x77766f, haze: 0.66, jag: 0.25 }
    ],
    build(world, t) {
        const s = t.build;
        const brick = 0x8a4e3c;
        const concrete = 0x9a948a;

        // B: the roofless main hall, open on every side.
        s.hall(0, 0, 0.06, {
            w: 46, d: 84, h: 13, open: true, colour: brick,
            gapsFront: [[-7, 7]], gapsBack: [[-8, 8]],
            gapsLeft: [[-32, -20], [8, 22]], gapsRight: [[-18, -4], [20, 32]]
        });
        // Rubble and fallen machinery inside.
        s.rubble(-12, 18, 4);
        s.rubble(10, -24, 3.5);
        s.rubble(14, 30, 3);
        s.container(-14, -12, 0.3);

        // Intact halls round the edge: hard cover and sight-line blockers.
        s.hall(-120, -60, 1.62, { w: 28, d: 64, h: 11, sawtooth: true, colour: brick });
        s.hall(110, 70, 1.5, { w: 26, d: 58, h: 11, sawtooth: true, colour: concrete });
        s.hall(-95, 85, 0.1, { w: 22, d: 40, h: 9, colour: 0x7e4636 });
        s.hall(70, -80, 0.05, { w: 20, d: 36, h: 8, colour: concrete });
        s.hall(-235, 120, 0, { w: 24, d: 50, h: 10, colour: brick });
        s.hall(240, -200, 0.2, { w: 26, d: 44, h: 10, colour: brick });
        // A half-ruined hall by the loading yard: walls only.
        s.hall(-220, -95, 0.15, { w: 26, d: 44, h: 9, open: true, colour: 0x8c8478, gapsFront: [[-6, 6]], gapsBack: [[-6, 6]] });
        // Office block (a tall brick building).
        s.hall(55, 175, 1.57, { w: 14, d: 34, h: 15, colour: 0x7e4636 });

        // Chimneys behind the main hall.
        s.chimney(-38, 62, 46);
        s.chimney(42, -58, 38);
        s.chimney(-60, -8, 32);

        // Storage tanks in the north-west.
        s.tank(-210, 210, 9, 13);
        s.tank(-185, 235, 7, 11);
        s.tank(-240, 180, 6, 10);
        s.tank(250, 220, 8, 12);
        s.conveyor(-60, 40, -170, 200, 12, 10);

        // C: stacks of containers in the loading yard, with lanes between.
        const yard = OBJECTIVES[2];
        const stacks = [[-30, 18, 2], [-30, -18, 1], [28, 22, 1], [30, -10, 3], [-6, 42, 2], [8, -42, 2], [-46, 0, 1], [48, 30, 1]];
        for (const [dx, dz, levels] of stacks) s.container(yard.x + dx, yard.z + dz, 0.15 + (t.random() - 0.5) * 0.2, levels);
        for (let i = 0; i < 6; i++) s.container(yard.x - 80 + t.random() * 20, yard.z - 70 + i * 26, 1.6 + (t.random() - 0.5) * 0.3, 1 + Math.floor(t.random() * 2));

        // A: goods wagons on the sidings; some knocked over.
        const wagons = [[150, -60], [150, -40], [150, 60], [168, -80], [172, 20], [125, 80], [188, -10], [188, 40], [186, 120], [138, -160], [150, 170], [160, -200]];
        for (const [x, z] of wagons) {
            const yaw = t.roadYaw(x, z);
            const tipped = t.random() < 0.25;
            s.wagon(x + (tipped ? 3 : 0), z, yaw, tipped);
        }
        // A signal box.
        t.kit.house(205, 60, Math.PI / 2, { w: 6, d: 5 });

        // Perimeter wall with gaps blown in it.
        const wallColour = new THREE.Color(0x9a948a);
        s.wall(-280, -280, -280, 280, 3, wallColour, 0.5, 0.18);
        s.wall(280, -280, 280, 280, 3, wallColour, 0.5, 0.18);
        s.wall(-280, -280, -60, -280, 3, wallColour, 0.5, 0.2);
        s.wall(60, -280, 280, -280, 3, wallColour, 0.5, 0.2);
        s.wall(-280, 280, -60, 280, 3, wallColour, 0.5, 0.2);
        s.wall(60, 280, 280, 280, 3, wallColour, 0.5, 0.2);

        // Low brick walls and rubble between the buildings.
        const low = new THREE.Color(0x8a5a46);
        s.wall(-70, -30, -40, -40, 1.6, low, 0.5, 0.15);
        s.wall(40, 40, 75, 45, 1.6, low, 0.5, 0.15);
        s.wall(-140, 40, -120, 60, 1.6, low, 0.5, 0.2);
        s.wall(120, -40, 140, -60, 1.6, low, 0.5, 0.2);
        t.scatter(PLAY_AREA, 40, (x, z) => 0.35, (x, z) => {
            if (t.spot(x, z, 4)) s.rubble(x, z, t.range(1.5, 3));
        });

        // Wrecked vehicles.
        for (const [x, z, yaw] of [[-40, -100, 0.4], [90, 10, 2.2], [-150, 120, 1.0], [200, 110, 3.0]]) {
            t.kit.reserve(x, z, 5);
            wreck(world, t, x, z, yaw);
        }

        // Trees round the edge of the works and a few self-seeded inside.
        t.scatter({ minX: -1100, maxX: 1100, minZ: -1100, maxZ: 1100 }, 22, (x, z) => {
            const r = Math.max(Math.abs(x), Math.abs(z));
            if (r < 285) return 0;
            return 0.15 + 0.45 * smoothstep(300, 420, r) * (0.5 + 0.5 * t.noise.fbm(x / 150, z / 150, 2));
        }, (x, z) => {
            if (!t.spot(x, z, 1.5, { road: 4 })) return;
            const far = Math.max(Math.abs(x), Math.abs(z)) > 330;
            if (t.random() < 0.55) t.veg.birch(x, z); else t.veg.broadleaf(x, z, { height: t.range(8, 13), leaves: 0x55693a, clumps: far ? 3 : 6, collider: !far });
        });
    },
    finish(world, t) {
        // Weeds.
        t.scatter(PLAY_AREA, 9, () => 0.5, (x, z) => {
            if (t.terrain.roadDistance(x, z) < 2) return;
            t.veg.greenTuft(x, z, t.random() < 0.5 ? 0x6e7444 : 0x7a7a4c);
        });
    }
};

function wreck(world, t, x, z, yaw) {
    // A burnt-out lorry: cab and flatbed.
    const g = t.terrain.getHeightAt(x, z);
    const rust = new THREE.Color(0x5a3a2a);
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const at = lz => [x + lz * sn, z + lz * c];
    const [cx, cz] = at(3.2);
    world.batches.trim.add(BOX, place(cx, g + 1.4, cz, 2.4, 2.2, 2.2, yaw), rust);
    const [bx, bz] = at(-1.2);
    world.batches.trim.add(BOX, place(bx, g + 1.0, bz, 2.4, 0.4, 6.2, yaw, 0.04), rust.clone().multiplyScalar(0.8));
    for (const lz of [2.6, -2.8]) for (const side of [-1, 1]) {
        const [wx, wz] = at(lz);
        world.batches.trim.add(BOX, place(wx + side * 1.1 * c, g + 0.45, wz - side * 1.1 * sn, 0.4, 0.9, 0.9, yaw), new THREE.Color(0x1e1c1a));
    }
    world.colliders.push({ type: "box", x, z, hw: 1.3, hl: 4.4, angle: yaw, cos: c, sin: sn, bottom: g - 1, top: g + 2.6, blocksTank: true });
}

function factoryCrushables(cr, world) {
    const random = cr.random;
    // Chain-link fences round compounds.
    const fences = [
        [[-210, -10], [-140, -10]], [[-140, -10], [-140, 60]], [[-210, 60], [-140, 60]],
        [[110, -100], [110, 60]], [[110, 60], [210, 60]],
        [[-40, 140], [40, 140]], [[-40, -140], [40, -140]],
        [[-260, -240], [-160, -240]], [[160, 240], [260, 240]]
    ];
    for (const [[ax, az], [bx, bz]] of fences) {
        const n = Math.round(Math.hypot(bx - ax, bz - az) / 3);
        const yaw = Math.atan2(bx - ax, bz - az);
        for (let i = 0; i < n; i++) {
            if (random() < 0.12) continue;
            const t = (i + 0.5) / n;
            cr.add("meshfence", ax + (bx - ax) * t, az + (bz - az) * t, yaw);
        }
    }
    // Crates and drums round the yards and the hall.
    for (const [x, z, n] of [[-175, 25, 10], [175, -20, 8], [0, 0, 8], [-120, 100, 6], [90, -60, 6], [-60, -170, 5], [60, 190, 5]]) {
        cr.pile(x, z, n, 26);
    }
    // Self-seeded birch saplings and scrub in the weedy patches.
    for (let i = 0; i < 700; i++) {
        const x = (random() - 0.5) * 580;
        const z = (random() - 0.5) * 580;
        const kind = random() < 0.35 ? "birchling" : random() < 0.5 ? "deadsapling" : "shrub";
        if (cr.terrain.roadDistance(x, z) < 6) continue;
        if (kind === "shrub") cr.plant(kind, x, z); else cr.add(kind, x, z, random() * 6.28);
    }
    for (let i = 0; i < 120; i++) {
        const x = (random() - 0.5) * 580;
        const z = (random() - 0.5) * 580;
        cr.plant("bush", x, z);
    }
}
