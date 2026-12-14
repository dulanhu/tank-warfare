import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { Tank3D } from "../entities/Tank3D.js";
import { R3Model } from "../entities/R3Model.js";
import { T54_ARMOR } from "../combat/T54Armor.js";
import { R3_ARMOR, R3_WHEELS, R3_RIFLE_X } from "../combat/R3Armor.js";
import { T54_DRIVE } from "../game/Driveline.js";
import { SHELLS } from "../weapons/Ballistics.js";

// Every vehicle you can drive, with the figures the game uses for it.
// No research tree: every vehicle is open from the start.
//
// R3 T106 FA sources: Wikipedia "OTO Melara R3 Capraia" and a Jane's
// style data listing (weight 3.2 t, 4.86 x 1.78 m, 95 hp FIAT diesel,
// 120 km/h on roads, 6 km/h swimming, aluminium armour up to 32 mm,
// turret traverse 30°/s, elevation -7° to +10° at 5°/s, two rifles
// ready to fire); Wikipedia "M40 recoilless rifle" (106 mm M40, M344A1
// HEAT, M8C .50 spotting rifle). The R3 carries HEAT only. Estimates
// are marked.

const deg = THREE.MathUtils.degToRad;

export const R3_DRIVE = {
    mass: 3200,
    power: 70800,                // 95 hp
    idleRpm: 900,
    maxRpm: 4200,
    efficiency: 0.88,            // estimate for a wheeled automatic
    // Automatic gearbox; the four ranges are estimates that reach the
    // published 120 km/h.
    gearTopSpeeds: [22, 45, 75, 120].map(k => k / 3.6),
    reverseTopSpeed: 15 / 3.6,   // estimate
    shiftTime: 0.3,
    brakeDeceleration: 6,
    frontalArea: 2.6,
    dragCoefficient: 0.8,        // estimate
    wheeled: true,
    steerDrag: 0.01
};

// The T-54's DShK, and the R3's spotting rifle that takes its place.
export const DSHK = {
    name: "12.7 mm DShK",
    short: "DShK",
    belt: 50,
    reserve: 250,
    interval: 0.1,
    reload: 8,
    speed: 850,
    range: 1500,
    penetration: 28,             // mm close in; B-32 armour-piercing
                                 // rounds are listed at about 20 mm at
                                 // 500 m, so it falls off with range
    traverse: deg(70),
    minPitch: deg(-5),
    maxPitch: deg(80),
    crew: "loader",
    fixed: false
};

export const M8C = {
    name: ".50 M8C spotting rifle",
    short: "Spotter",
    belt: 10,                    // magazine
    reserve: 40,                 // estimate
    interval: 0.9,               // aimed single shots
    reload: 5,                   // estimate
    speed: 530,                  // spotter-tracer, matched to the HEAT round
    range: 1500,
    penetration: 12,             // estimate
    traverse: 0,
    minPitch: 0,
    maxPitch: 0,
    crew: "gunner",
    fixed: true                  // fixed to the rifle, aims with it
};

export const VEHICLE_TYPES = {
    t54: {
        id: "t54",
        name: "T-54",
        fullName: "T-54 (1951)",
        kind: "Medium tank",
        summary: "36 t medium tank with a 100 mm gun and thick sloped armour. 48 km/h on roads.",
        Model: Tank3D,
        armor: T54_ARMOR,
        drive: T54_DRIVE,
        shells: [
            { shell: SHELLS["BR-412"], ammo: 14 },
            { shell: SHELLS["OF-412"], ammo: 14 },
            { shell: SHELLS["3BK5"], ammo: 6 }
        ],
        reloadTime: 7.8,
        clip: 1,
        clipInterval: 0,
        turretSpeed: deg(16),
        manualTurretSpeed: deg(4),
        gunSpeed: deg(4.5),
        pivot: 0.36,
        turnRate: 0.55,
        collision: { radius: 1.9, offsets: [-1.6, 0, 1.6], halfLength: 2.6, halfWidth: 1.7, body: 1.8 },
        centreHeight: 1.3,
        fordDepth: 1.4,
        amphibious: false,
        hitch: 3.05,
        trackSpacing: 2.64,
        mg: DSHK,
        // Where bots aim on this vehicle (hull frame): the middle, then
        // spots that tend to give way.
        aim: {
            centre: [0, 1.2, 0],
            weak: [[0, 0.75, 2.7], [1.2, 1.25, -0.6], [-1.2, 1.25, -0.6], [0.9, 1.9, 0.2], [-0.9, 1.9, 0.2], [0, 1.4, -2.9]]
        },
        crewNames: { driver: "Driver", gunner: "Gunner", commander: "Commander", loader: "Loader" },
        hologram: {
            scale: 24,
            diagramScale: 22,
            turretZ: 0.4,
            gunZ: 0.55,
            running: [
                { id: "trackL", x0: 1.06, x1: 1.63, z0: -3.0, z1: 3.0, treads: true },
                { id: "trackR", x0: -1.06, x1: -1.63, z0: -3.0, z1: 3.0, treads: true }
            ],
            outline: [[1.06, -2.95], [-1.06, -2.95], [-1.06, 2.25], [-0.75, 3.0], [0.75, 3.0], [1.06, 2.25]],
            diagramOutline: [[1.4, 2.64], [1.015, 3.02], [-1.015, 3.02], [-1.4, 2.64], [-1.4, -3.0], [1.4, -3.0]],
            ring: { rx: 1.1, rz: 1.15, dz: -0.1, diagramRx: 1.17, diagramRz: 1.23 },
            barrels: [{ x: 0, z0: 1.0, z1: 5.2, w: 0.09 }]
        }
    },

    r3: {
        id: "r3",
        name: "R3 T106 FA",
        fullName: "OTO Melara R3 T106 FA",
        kind: "Wheeled tank destroyer",
        summary: "3.2 t amphibious 4x4 with two 106 mm recoilless rifles. 120 km/h and it swims, but its aluminium armour only stops bullets and splinters.",
        Model: R3Model,
        armor: R3_ARMOR,
        drive: R3_DRIVE,
        // HEAT only. Stowage in the hull is an estimate (10 rounds); two
        // are in the rifles, ready to fire.
        shells: [
            { shell: SHELLS.M344A1, ammo: 12 }
        ],
        // The rifles are loaded from outside, so a full reload of both
        // takes a long time (estimate). The two loaded rounds can be fired
        // one after the other.
        reloadTime: 9,
        clip: 2,
        clipInterval: 1.0,
        turretSpeed: deg(30),
        manualTurretSpeed: deg(6),
        gunSpeed: deg(5),
        pivot: 0,
        turnRate: 0,
        wheelbase: 2.5,
        maxSteer: deg(32),
        collision: { radius: 1.0, offsets: [-1.4, 0, 1.4], halfLength: 2.2, halfWidth: 0.85, body: 1.35 },
        centreHeight: 0.95,
        fordDepth: 0.9,
        amphibious: true,
        swimSpeed: 6 / 3.6,
        hitch: 2.5,
        trackSpacing: 1.48,
        mg: M8C,
        aim: {
            centre: [0, 1.0, -0.2],
            weak: [[0, 1.25, 1.7], [0.74, 1.0, 0.5], [-0.74, 1.0, 0.5], [0, 1.75, -0.85], [0, 1.0, -2.3]]
        },
        crewNames: { driver: "Driver", gunner: "Gunner", commander: "Commander", loader: "Loader" },
        hologram: {
            scale: 30,
            diagramScale: 28,
            turretZ: -0.85,
            gunZ: 0.05,
            running: R3_WHEELS.map(w => ({
                id: w.side > 0 ? "trackL" : "trackR",
                x0: w.side * 0.59, x1: w.side * 0.89, z0: w.z - 0.42, z1: w.z + 0.42, treads: false
            })),
            outline: [[0.74, -2.43], [-0.74, -2.43], [-0.74, 1.9], [-0.55, 2.43], [0.55, 2.43], [0.74, 1.9]],
            diagramOutline: [[0.74, -2.43], [-0.74, -2.43], [-0.74, 1.9], [-0.55, 2.43], [0.55, 2.43], [0.74, 1.9]],
            ring: { rx: 0.5, rz: 0.55, dz: 0, diagramRx: 0.55, diagramRz: 0.55 },
            barrels: [
                { x: R3_RIFLE_X, z0: -0.9, z1: 2.5, w: 0.08 },
                { x: -R3_RIFLE_X, z0: -0.9, z1: 2.5, w: 0.08 }
            ]
        }
    }
};

export const VEHICLE_LIST = Object.values(VEHICLE_TYPES);

// Picks the vehicle for a bot from a "mixed", "t54" or "r3" setting.
export function botVehicle(setting, random = Math.random) {
    if (VEHICLE_TYPES[setting]) return setting;
    return random() < 0.35 ? "r3" : "t54";
}

export function getVehicleType(id) {
    return VEHICLE_TYPES[id] || VEHICLE_TYPES.t54;
}

// Shell list of a type, in key order (1, 2, 3...).
export function shellsOf(type) {
    return type.shells.map(s => s.shell);
}
