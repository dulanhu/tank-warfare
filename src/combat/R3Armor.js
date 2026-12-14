import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { boxPlanes } from "./Geometry.js";
import { convexPart } from "./Armor.js";

// Armour and internal layout of the OTO Melara R3 Capraia T106 FA,
// matching the shapes of the model in entities/R3Model.js.
//
// Public figures: an all-welded aluminium hull "up to 32 mm" thick, made
// of flat angled plates; 4.86 m long, 1.78 m wide, 1.55 m to the hull top,
// 0.35 m ground clearance; driver at the front, commander behind him and
// to the right, engine at the rear; a small turret at the rear carrying
// two 106 mm recoilless rifles outside.
// Only the 32 mm maximum is published. The other plate thicknesses and
// where each part sits inside are this game's estimates.
//
// Aluminium armour stops far less than the same thickness of steel. Here
// it counts as 0.35 of its thickness in rolled steel (an estimate close to
// the ratio of their densities, as armour of equal weight protects about
// equally well). The hit feed shows both figures.

const ALUMINIUM = 0.35;

function al(name, real) {
    return { name, real, mm: Math.round(real * ALUMINIUM * 10) / 10, material: "aluminium" };
}

// Hull space: +Z forward, +Y up, +X to the vehicle's left. Origin on the
// ground under the middle of the hull.
export const R3_HULL = convexPart("Hull", "hull", [
    { n: [0, -1, 0], p: [0, 0.35, 0], ...al("Belly", 8) },
    { n: [0, -0.48, 0.45], p: [0, 0.35, 1.95], ...al("Lower front plate", 25) },
    { n: [0, 1.08, 0.72], p: [0, 0.8, 2.43], ...al("Upper front plate", 32) },
    { n: [0, 1, 0], p: [0, 1.52, 0], ...al("Hull roof", 12) },
    { n: [0, 0.38, -0.22], p: [0, 1.52, -2.05], ...al("Engine deck", 10) },
    { n: [0, 0, -1], p: [0, 1, -2.43], ...al("Rear plate", 15) },
    { n: [0, -0.28, -0.2], p: [0, 0.55, -2.43], ...al("Lower rear plate", 10) },
    { n: [1, 0, 0], p: [0.74, 0, 0], ...al("Lower hull side", 20) },
    { n: [-1, 0, 0], p: [-0.74, 0, 0], ...al("Lower hull side", 20) },
    { n: [0.57, 0.08, 0], p: [0.74, 0.95, 0], ...al("Upper hull side", 18) },
    { n: [-0.57, 0.08, 0], p: [-0.74, 0.95, 0], ...al("Upper hull side", 18) }
]);

// The small turret: a ring mount with a thin cover.
export const R3_TURRET = convexPart("Turret", "turret", [
    { n: [0, -1, 0], p: [0, 0, 0], name: "inside", mm: 0 },
    { n: [0, 1, 0], p: [0, 0.42, 0], ...al("Turret roof", 10) },
    { n: [0, 0.25, 0.42], p: [0, 0, 0.5], ...al("Turret front", 10) },
    { n: [0, 0, -1], p: [0, 0, -0.55], ...al("Turret rear", 10) },
    { n: [1, 0.15, 0], p: [0.45, 0, 0], ...al("Turret side", 10) },
    { n: [-1, 0.15, 0], p: [-0.45, 0, 0], ...al("Turret side", 10) }
]);

// Wheels: like tracks on a tank, they stand in front of the hull side.
export const R3_WHEELS = [
    { side: 1, z: 1.25 }, { side: 1, z: -1.25 },
    { side: -1, z: 1.25 }, { side: -1, z: -1.25 }
];
export const R3_WHEEL_RADIUS = 0.42;
export const R3_WHEEL_X = 0.74;

function wheelPart(side, z) {
    const x0 = side * (R3_WHEEL_X - 0.15);
    const x1 = side * (R3_WHEEL_X + 0.15);
    return {
        type: "planes",
        name: `${side > 0 ? "Left" : "Right"} ${z > 0 ? "front" : "rear"} wheel`,
        frame: "hull",
        planes: boxPlanes([Math.min(x0, x1), 0, z - R3_WHEEL_RADIUS], [Math.max(x0, x1), R3_WHEEL_RADIUS * 2, z + R3_WHEEL_RADIUS]),
        faces: null,
        mm: 6,
        kind: "track",
        module: side > 0 ? "trackL" : "trackR"
    };
}

// The two M40 rifles sit outside the turret, one on each side.
export const R3_RIFLE_X = 0.62;
export const R3_RIFLE = { z0: -0.9, z1: 2.5, muzzle: 2.5, radius: 0.075 };

function rifleParts(side) {
    return [
        {
            type: "cylinder", axis: "z", name: "Recoilless rifle", frame: "barrel",
            centre: new THREE.Vector3(side * R3_RIFLE_X, 0, (0.2 + R3_RIFLE.z1) / 2),
            half: (R3_RIFLE.z1 - 0.2) / 2, r1: R3_RIFLE.radius, r2: R3_RIFLE.radius,
            mm: 6, kind: "barrel", module: "barrel"
        },
        {
            type: "cylinder", axis: "z", name: "Rifle chamber", frame: "barrel",
            centre: new THREE.Vector3(side * R3_RIFLE_X, 0, -0.35),
            half: 0.55, r1: 0.11, r2: 0.11,
            mm: 8, kind: "barrel", module: "breech"
        }
    ];
}

export const R3_ARMOR_PARTS = [
    R3_HULL,
    R3_TURRET,
    ...R3_WHEELS.map(w => wheelPart(w.side, w.z)),
    ...rifleParts(1),
    ...rifleParts(-1)
];

// Crew and parts inside. Every box is an estimate.
export const R3_MODULES = [
    { id: "driver", name: "Driver", crew: true, frame: "hull", min: [-0.3, 0.42, 1.05], max: [0.3, 1.4, 1.85] },
    { id: "commander", name: "Commander", crew: true, frame: "hull", min: [-0.68, 0.42, 0.15], max: [-0.12, 1.42, 0.95] },
    // The gunner's head and shoulders are up in the small turret.
    { id: "gunner", name: "Gunner", crew: true, frame: "hull", min: [-0.3, 0.7, -1.3], max: [0.3, 1.85, -0.5] },
    { id: "loader", name: "Loader", crew: true, frame: "hull", min: [0.12, 0.42, -0.45], max: [0.68, 1.35, 0.3] },
    { id: "ammoFront", name: "Ammo rack", ammo: true, frame: "hull", min: [0.25, 0.42, 0.4], max: [0.68, 0.95, 1.1] },
    { id: "ammoHull", name: "Ammo rack", ammo: true, frame: "hull", min: [-0.68, 0.42, -1.05], max: [-0.35, 1.0, -0.1] },
    { id: "fuel", name: "Fuel tank", fuel: true, frame: "hull", min: [0.25, 0.42, -1.55], max: [0.68, 0.9, -1.05] },
    { id: "engine", name: "Engine", frame: "hull", min: [-0.6, 0.45, -2.35], max: [0.6, 1.25, -1.6] },
    { id: "transmission", name: "Gearbox", frame: "hull", min: [-0.25, 0.37, -1.6], max: [0.25, 0.68, -0.55] },
    { id: "turretDrive", name: "Turret drive", frame: "turret", min: [-0.3, -0.22, -0.25], max: [0.3, 0.02, 0.25] }
].map(m => ({ ...m, planes: boxPlanes(m.min, m.max) }));

export const R3_EXTERNAL = [
    { id: "trackL", name: "Left wheels" },
    { id: "trackR", name: "Right wheels" },
    { id: "barrel", name: "Recoilless rifles" },
    { id: "breech", name: "Rifle chambers" }
];

export const R3_ARMOR = {
    parts: R3_ARMOR_PARTS,
    modules: R3_MODULES,
    external: R3_EXTERNAL,
    blast: {
        boxes: [
            { id: "trackL", frame: "hull", min: [0.59, 0, -1.67], max: [0.89, 0.84, 1.67], damage: 110 },
            { id: "trackR", frame: "hull", min: [-0.89, 0, -1.67], max: [-0.59, 0.84, 1.67], damage: 110 }
        ],
        lines: [
            { id: "barrel", frame: "barrel", x: R3_RIFLE_X, y: 0, z0: 0.2, z1: R3_RIFLE.z1, damage: 90 },
            { id: "barrel", frame: "barrel", x: -R3_RIFLE_X, y: 0, z0: 0.2, z1: R3_RIFLE.z1, damage: 90 },
            { id: "breech", frame: "barrel", x: R3_RIFLE_X, y: 0, z0: -0.9, z1: 0.2, damage: 80 },
            { id: "breech", frame: "barrel", x: -R3_RIFLE_X, y: 0, z0: -0.9, z1: 0.2, damage: 80 }
        ]
    },
    // Thin skin: a close high-explosive burst can break it (mm of steel).
    skin: 6,
    skinBox: { min: [-0.74, 0.35, -2.43], max: [0.74, 1.52, 2.43] },
    isInside(frames, point) {
        const p = point.clone().applyMatrix4(frames.hull.inverse);
        return Math.abs(p.x) < 0.72 && p.y > 0.35 && p.y < 1.52 && Math.abs(p.z) < 2.4;
    }
};
