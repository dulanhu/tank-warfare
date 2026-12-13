import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import {
    boxPlanes,
    prismPlanes,
    segmentVsPlanes,
    segmentThroughPlanes,
    segmentVsDome,
    segmentVsCylinder
} from "./Geometry.js";

// Armour layout and internal parts of the T-54 (1951), matching the
// shapes of the 3D model in Tank3D.js.
//
// Plate thicknesses are public figures for the real tank (Wikipedia and
// published technical histories):
//   hull front 100 mm (upper glacis at 60° from vertical, lower at 55°),
//   hull sides 80 mm, rear 45 mm, roof 30 mm, belly 20 mm,
//   cast turret 200 mm at the front, thinning to about 150 mm on the
//   sides and 65 mm at the rear, 30 mm roof; mantlet about 200 mm.
// Where internal parts sit (driver front left, ammunition racks front
// right, engine across the hull behind the turret, gearbox at the rear)
// follows the real layout; the exact boxes are this game's own.
//
// Frames: "hull", "turret", "gun", "barrel" (the Tank3D groups).
// Hull space: +Z forward, +Y up, +X to the tank's left.

const LOWER_HULL = [
    [-2.82, 0.43], [2.70, 0.43], [3.02, 0.82], [1.88, 1.48],
    [-2.86, 1.46], [-3.02, 1.36], [-3.02, 0.60]
];
const LOWER_HULL_PLATES = [
    { name: "Belly", mm: 20 },
    { name: "Lower front plate", mm: 100 },
    { name: "Upper glacis", mm: 100 },
    { name: "Hull roof", mm: 30 },
    { name: "Upper rear plate", mm: 45 },
    { name: "Rear plate", mm: 45 },
    { name: "Lower rear plate", mm: 20 }
];

const SPONSON = [
    [-3.0, 1.05], [2.64, 1.05], [1.88, 1.48], [-2.86, 1.46], [-3.0, 1.36]
];
const SPONSON_PLATES = [
    { name: "Sponson floor", mm: 20 },
    { name: "Upper glacis", mm: 100 },
    { name: "Hull roof", mm: 30 },
    { name: "Upper rear plate", mm: 45 },
    { name: "Rear plate", mm: 45 }
];

function prismPart(name, frame, profile, x0, x1, plates, sideMm, insideX) {
    const planes = prismPlanes(profile, x0, x1);
    const faces = plates.map(p => ({ ...p }));
    // +X end, then -X end.
    const plusX = Math.max(x0, x1);
    const minusX = Math.min(x0, x1);
    faces.push(insideX === plusX ? { name: "inside", mm: 0 } : { name: sideMm.name, mm: sideMm.mm });
    faces.push(insideX === minusX ? { name: "inside", mm: 0 } : { name: sideMm.name, mm: sideMm.mm });

    return { type: "planes", name, frame, planes, faces, kind: "armor" };
}

function trackPart(side) {
    const x0 = side * 1.055;
    const x1 = side * 1.635;
    return {
        type: "planes",
        name: side > 0 ? "Left track" : "Right track",
        frame: "hull",
        planes: boxPlanes([Math.min(x0, x1), 0.0, -2.98], [Math.max(x0, x1), 0.96, 2.98]),
        faces: null,
        mm: 20,
        kind: "track",
        module: side > 0 ? "trackL" : "trackR"
    };
}

export const ARMOR_PARTS = [
    prismPart("Hull", "hull", LOWER_HULL, -1.015, 1.015, LOWER_HULL_PLATES,
        { name: "Lower hull side", mm: 80 }, null),
    prismPart("Left sponson", "hull", SPONSON, 1.015, 1.4, SPONSON_PLATES,
        { name: "Upper hull side", mm: 80 }, 1.015),
    prismPart("Right sponson", "hull", SPONSON, -1.4, -1.015, SPONSON_PLATES,
        { name: "Upper hull side", mm: 80 }, -1.015),
    trackPart(1),
    trackPart(-1),
    {
        type: "dome",
        name: "Turret",
        frame: "turret",
        centre: new THREE.Vector3(0, 0.04, -0.02),
        radii: new THREE.Vector3(1.17, 0.84, 1.23),
        baseY: 0,
        kind: "armor"
    },
    {
        type: "cylinder",
        axis: "x",
        name: "Gun mantlet",
        frame: "gun",
        centre: new THREE.Vector3(0, 0, 0.5),
        half: 0.31,
        r1: 0.31,
        r2: 0.27,
        mm: 200,
        kind: "armor"
    },
    {
        type: "cylinder",
        axis: "z",
        name: "Gun barrel",
        frame: "barrel",
        centre: new THREE.Vector3(0, 0, 2.9),
        half: 2.15,
        r1: 0.11,
        r2: 0.11,
        mm: 15,
        kind: "barrel",
        module: "barrel"
    }
];

// Turret thickness depends on which way the surface faces.
function turretThickness(normal) {
    const azimuth = Math.abs(Math.atan2(normal.x, normal.z)) * 180 / Math.PI;
    let side;
    if (azimuth <= 35) side = 200;
    else if (azimuth <= 100) side = 200 + (150 - 200) * (azimuth - 35) / 65;
    else if (azimuth <= 145) side = 150 + (65 - 150) * (azimuth - 100) / 45;
    else side = 65;

    const up = THREE.MathUtils.smoothstep(normal.y, 0.55, 0.92);
    const mm = side + (30 - side) * up;

    let name;
    if (up > 0.5) name = "Turret roof";
    else if (azimuth <= 40) name = "Turret front";
    else if (azimuth <= 130) name = "Turret side";
    else name = "Turret rear";

    return { mm, name };
}

// Internal modules and crew. hp is out of 100.
export const MODULES = [
    { id: "driver", name: "Driver", crew: true, frame: "hull", min: [0.3, 0.45, 1.25], max: [0.95, 1.35, 2.3] },
    { id: "gunner", name: "Gunner", crew: true, frame: "turret", min: [0.25, -0.75, 0.0], max: [0.75, 0.55, 0.75] },
    { id: "commander", name: "Commander", crew: true, frame: "turret", min: [0.2, -0.6, -0.75], max: [0.75, 0.8, 0.0] },
    { id: "loader", name: "Loader", crew: true, frame: "turret", min: [-0.8, -0.8, -0.6], max: [-0.2, 0.6, 0.4] },
    { id: "ammoFront", name: "Ammo rack", ammo: true, frame: "hull", min: [-0.98, 0.45, 1.2], max: [-0.2, 1.3, 2.5] },
    { id: "ammoHull", name: "Ammo rack", ammo: true, frame: "hull", min: [0.35, 0.45, -0.5], max: [0.95, 0.85, 0.9] },
    { id: "ammoTurret", name: "Ammo rack", ammo: true, frame: "turret", min: [-0.9, 0.08, -1.15], max: [0.4, 0.45, -0.8] },
    { id: "fuel", name: "Fuel tank", fuel: true, frame: "hull", min: [-0.98, 0.45, 0.55], max: [-0.35, 1.1, 1.15] },
    { id: "engine", name: "Engine", frame: "hull", min: [-0.85, 0.5, -1.85], max: [0.85, 1.35, -0.6] },
    { id: "transmission", name: "Transmission", frame: "hull", min: [-0.95, 0.45, -2.95], max: [0.95, 1.2, -1.95] },
    { id: "turretDrive", name: "Turret drive", frame: "turret", min: [0.6, -0.2, 0.2], max: [0.95, 0.15, 0.6] },
    { id: "breech", name: "Gun breech", frame: "gun", min: [-0.25, -0.22, -1.0], max: [0.25, 0.22, 0.25] }
].map(m => ({ ...m, planes: boxPlanes(m.min, m.max) }));

// Modules outside the hull that only take hits directly.
export const EXTERNAL_MODULES = [
    { id: "trackL", name: "Left track" },
    { id: "trackR", name: "Right track" },
    { id: "barrel", name: "Gun barrel" }
];

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();

// frames: { hull, turret, gun, barrel } each { matrix, inverse, normalMatrix }.
function toLocal(frame, a, b) {
    _a.copy(a).applyMatrix4(frame.inverse);
    _b.copy(b).applyMatrix4(frame.inverse);
    _d.copy(_b).sub(_a);
    return { a: _a.clone(), d: _d.clone() };
}

// Every armour surface the segment a -> b enters, nearest first.
export function traceArmor(frames, a, b) {
    const hits = [];

    for (const part of ARMOR_PARTS) {
        const frame = frames[part.frame];
        const { a: la, d: ld } = toLocal(frame, a, b);

        let hit = null;
        let plate;

        if (part.type === "planes") {
            hit = segmentVsPlanes(part.planes, la, ld);
            if (!hit) continue;
            plate = part.faces ? part.faces[hit.plane] : { name: part.name, mm: part.mm };
            if (plate.mm === 0) continue; // an inside face
        } else if (part.type === "dome") {
            hit = segmentVsDome(part.centre, part.radii, part.baseY, la, ld);
            if (!hit) continue;
            plate = turretThickness(hit.normal);
        } else {
            hit = segmentVsCylinder(part.axis, part.centre, part.half, part.r1, part.r2, la, ld);
            if (!hit) continue;
            plate = { name: part.name, mm: part.mm };
        }

        const normal = hit.normal.clone().applyMatrix3(frame.normalMatrix).normalize();
        const localPoint = la.clone().addScaledVector(ld, hit.t);

        hits.push({
            t: hit.t,
            part,
            plate,
            normal,
            frame: part.frame,
            localPoint,
            localNormal: hit.normal.clone()
        });
    }

    hits.sort((p, q) => p.t - q.t);
    return hits;
}

// Modules that a fragment travelling a -> b passes through, nearest first.
export function traceModules(frames, a, b) {
    const hits = [];

    for (const module of MODULES) {
        const { a: la, d: ld } = toLocal(frames[module.frame], a, b);
        const hit = segmentThroughPlanes(module.planes, la, ld);
        if (hit) hits.push({ t: hit.t, module });
    }

    hits.sort((p, q) => p.t - q.t);
    return hits;
}

// True if the point (world space) is inside the hull or turret.
export function isInside(frames, point) {
    const hull = point.clone().applyMatrix4(frames.hull.inverse);
    if (Math.abs(hull.x) < 1.0 && hull.y > 0.45 && hull.y < 1.46 && hull.z > -2.95 && hull.z < 2.6) return true;

    const turret = point.clone().applyMatrix4(frames.turret.inverse);
    const nx = turret.x / 1.15;
    const ny = (turret.y - 0.04) / 0.82;
    const nz = (turret.z + 0.02) / 1.2;
    return turret.y > 0 && nx * nx + ny * ny + nz * nz < 1;
}
