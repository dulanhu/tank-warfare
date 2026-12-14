import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import {
    segmentVsPlanes,
    segmentThroughPlanes,
    segmentVsDome,
    segmentVsCylinder
} from "./Geometry.js";

// Ray tests against a vehicle's armour model. Every vehicle type has an
// armour description (see combat/T54Armor.js and combat/R3Armor.js):
//   parts     armour surfaces, tracks or wheels and the gun, each in one
//             of the model's frames ("hull", "turret", "gun", "barrel")
//   modules   crew and parts inside, as boxes
//   external  parts outside the armour (tracks, wheels, gun barrel)
//   blast     boxes and lines that an explosion outside can damage
// Plate thickness is in millimetres of rolled steel. Plates of other
// metals also carry their real thickness and material for the hit feed.

// A convex shape from a list of faces, each { n: [x, y, z] outward,
// p: [x, y, z] a point on it, name, mm }.
export function convexPart(name, frame, faces, extra = {}) {
    const planes = faces.map(f => {
        const n = new THREE.Vector3(...f.n).normalize();
        return { n, w: n.dot(new THREE.Vector3(...f.p)) };
    });
    return {
        type: "planes",
        name,
        frame,
        planes,
        faces: faces.map(f => ({ name: f.name, mm: f.mm, real: f.real, material: f.material })),
        kind: "armor",
        ...extra
    };
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();

function toLocal(frame, a, b) {
    _a.copy(a).applyMatrix4(frame.inverse);
    _b.copy(b).applyMatrix4(frame.inverse);
    _d.copy(_b).sub(_a);
    return { a: _a.clone(), d: _d.clone() };
}

// Every armour surface the segment a -> b enters, nearest first.
export function traceArmor(armor, frames, a, b) {
    const hits = [];

    for (const part of armor.parts) {
        const frame = frames[part.frame];
        if (!frame) continue;
        const { a: la, d: ld } = toLocal(frame, a, b);

        let hit = null;
        let plate;

        if (part.type === "planes") {
            hit = segmentVsPlanes(part.planes, la, ld);
            if (!hit) continue;
            plate = part.faces ? part.faces[hit.plane] : { name: part.name, mm: part.mm, real: part.real, material: part.material };
            if (plate.mm === 0) continue; // an inside face
        } else if (part.type === "dome") {
            hit = segmentVsDome(part.centre, part.radii, part.baseY, la, ld);
            if (!hit) continue;
            plate = part.thickness(hit.normal);
        } else {
            hit = segmentVsCylinder(part.axis, part.centre, part.half, part.r1, part.r2, la, ld);
            if (!hit) continue;
            plate = { name: part.name, mm: part.mm, real: part.real, material: part.material };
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
export function traceModules(armor, frames, a, b) {
    const hits = [];

    for (const module of armor.modules) {
        const { a: la, d: ld } = toLocal(frames[module.frame], a, b);
        const hit = segmentThroughPlanes(module.planes, la, ld);
        if (hit) hits.push({ t: hit.t, module });
    }

    hits.sort((p, q) => p.t - q.t);
    return hits;
}

// Centre of a module box in world space.
export function moduleCentre(module, frames) {
    return new THREE.Vector3(
        (module.min[0] + module.max[0]) / 2,
        (module.min[1] + module.max[1]) / 2,
        (module.min[2] + module.max[2]) / 2
    ).applyMatrix4(frames[module.frame].matrix);
}
