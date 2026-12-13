import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { traceArmor, traceModules, MODULES } from "./T54Armor.js";

// What happens when a shell meets a tank: ricochet, failure to
// penetrate, or penetration and damage inside.
//
// The physics here is this game's own simplified model:
//  - Armour-piercing penetration falls with impact speed as v^1.43, the
//    exponent of the classic de Marre formula. The reference value
//    (about 200 mm of steel at the muzzle for the BR-412) is an estimate
//    in line with published figures for the round.
//  - Sloped armour counts as thickness / cos(angle), after a few degrees
//    of "normalisation" as the nose bites into the plate.
//  - Thin plates relative to the shell's calibre ("overmatch") lose most
//    of the benefit of sloping and can't make it ricochet.
//  - High explosive relies on blast. With about 1.5 kg of TNT, the
//    OF-412 is assumed to break through about 32 mm of steel.

const DEG = Math.PI / 180;

export const SHELL_COMBAT = {
    "BR-412": {
        kind: "ap",
        penetrationAt: 200,      // mm at the reference speed
        referenceSpeed: 895,     // m/s
        normalisation: 2 * DEG,
        ricochetStart: 62 * DEG, // ricochets become possible
        ricochetFull: 72 * DEG,  // always ricochets
        fuseSensitivity: 15,     // mm of armour needed to set off the fuse
        fuseDelay: 1.1,          // metres travelled after penetrating
        filler: true
    },
    "OF-412": {
        kind: "he",
        penetration: 32,
        blastRadius: 2.4
    }
};

export function penetrationOf(shell, speed) {
    const data = SHELL_COMBAT[shell.id];
    if (data.kind === "he") return data.penetration;
    return data.penetrationAt * Math.pow(Math.max(speed, 1) / data.referenceSpeed, 1.43);
}

function randomInCone(direction, halfAngle, random) {
    const up = Math.abs(direction.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(direction, up).normalize();
    const v = new THREE.Vector3().crossVectors(direction, u);

    const cosMax = Math.cos(halfAngle);
    const cos = 1 - random() * (1 - cosMax);
    const sin = Math.sqrt(1 - cos * cos);
    const phi = random() * Math.PI * 2;

    return direction.clone().multiplyScalar(cos)
        .addScaledVector(u, sin * Math.cos(phi))
        .addScaledVector(v, sin * Math.sin(phi))
        .normalize();
}

function randomDirection(random) {
    const z = random() * 2 - 1;
    const r = Math.sqrt(1 - z * z);
    const phi = random() * Math.PI * 2;
    return new THREE.Vector3(r * Math.cos(phi), z, r * Math.sin(phi));
}

// Sends fragments out from a point and damages what they pass through.
function fragments(target, origin, count, makeDirection, length, damage, report, maxHits = 2) {
    const frames = target.frames();

    for (let i = 0; i < count; i++) {
        const direction = makeDirection();
        const end = origin.clone().addScaledVector(direction, length);
        const hits = traceModules(frames, origin, end);

        let energy = 1;
        for (let k = 0; k < Math.min(hits.length, maxHits); k++) {
            const falloff = 1 - hits[k].t * 0.5;
            target.damageModule(hits[k].module.id, damage * energy * falloff, report);
            energy *= 0.55;
        }
    }
}

// Blast inside the tank: fragments plus overpressure on nearby crew.
function internalBlast(target, point, radius, damage, report, random) {
    fragments(target, point, 40, () => randomDirection(random), radius, damage, report, 3);

    const frames = target.frames();
    for (const module of MODULES) {
        if (!module.crew) continue;
        const frame = frames[module.frame];
        const centre = new THREE.Vector3(
            (module.min[0] + module.max[0]) / 2,
            (module.min[1] + module.max[1]) / 2,
            (module.min[2] + module.max[2]) / 2
        ).applyMatrix4(frame.matrix);
        const distance = centre.distanceTo(point);
        if (distance < radius) {
            target.damageModule(module.id, 70 * (1 - distance / radius), report);
        }
    }
}

// An explosion outside the armour damages tracks and the barrel nearby.
export function externalBlast(target, point, radius, report) {
    const frames = target.frames();
    const hull = point.clone().applyMatrix4(frames.hull.inverse);

    for (const [id, x] of [["trackL", 1.345], ["trackR", -1.345]]) {
        const dx = Math.max(0, Math.abs(hull.x - x) - 0.29);
        const dy = Math.max(0, hull.y - 0.96, -hull.y);
        const dz = Math.max(0, Math.abs(hull.z) - 2.98);
        const distance = Math.hypot(dx, dy, dz);
        if (distance < radius) target.damageModule(id, 110 * (1 - distance / radius), report);
    }

    const barrel = point.clone().applyMatrix4(frames.barrel.inverse);
    const along = THREE.MathUtils.clamp(barrel.z, 0.75, 5.0);
    const barrelDistance = Math.hypot(barrel.x, barrel.y, barrel.z - along);
    if (barrelDistance < radius * 0.8) {
        target.damageModule("barrel", 90 * (1 - barrelDistance / (radius * 0.8)), report);
    }
}

// Works out a shell's flight segment a -> b against one tank.
// Returns null if it misses, otherwise the result, already applied to
// the target. random is a function returning [0, 1).
export function resolveShellHit(target, shell, velocity, a, b, random = Math.random) {
    const frames = target.frames();
    const hits = traceArmor(frames, a, b);
    if (!hits.length) return null;

    const data = SHELL_COMBAT[shell.id];
    const speed = velocity.length();
    const direction = velocity.clone().normalize();
    const segment = b.clone().sub(a);

    const report = {
        target,
        shell,
        outcome: "non-penetration",
        plate: null,
        thickness: 0,
        angle: 0,
        effective: 0,
        penetration: penetrationOf(shell, speed),
        distance: 0,
        events: [],
        spaced: []
    };

    let penetration = report.penetration;

    for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        const point = a.clone().addScaledVector(segment, hit.t);
        const cos = THREE.MathUtils.clamp(-direction.dot(hit.normal), 0, 1);
        const angle = Math.acos(cos);
        const mm = hit.plate.mm;

        const result = {
            t: hit.t,
            point,
            normal: hit.normal,
            frame: hit.frame,
            localPoint: hit.localPoint,
            localNormal: hit.localNormal,
            report
        };

        // ---- Tracks and wheels: spaced armour in front of the side.
        if (hit.part.kind === "track") {
            if (data.kind === "he") {
                target.damageModule(hit.part.module, 120, report);
                externalBlast(target, point, data.blastRadius * 0.6, report);
                Object.assign(report, { outcome: "hit", plate: hit.plate.name, thickness: mm, angle });
                result.explode = true;
                return result;
            }

            target.damageModule(hit.part.module, 70 + random() * 50, report);
            const effective = mm / Math.max(0.2, cos);
            penetration -= effective;
            report.spaced.push(`${hit.plate.name} ${Math.round(effective)} mm`);

            if (penetration <= 0) {
                Object.assign(report, { outcome: "non-penetration", plate: hit.plate.name, thickness: mm, angle, effective });
                return result;
            }
            continue;
        }

        // ---- Gun barrel.
        if (hit.part.kind === "barrel") {
            target.damageModule("barrel", data.kind === "he" ? 100 : 70 + random() * 40, report);
            Object.assign(report, { outcome: "hit", plate: "Gun barrel", thickness: mm, angle });
            result.explode = data.kind === "he";
            return result;
        }

        // ---- Main armour.
        report.plate = hit.plate.name;
        report.thickness = mm;
        report.angle = angle;

        report.penetration = penetration;

        if (data.kind === "he") {
            const effective = mm / Math.pow(Math.max(cos, 0.1), 0.5);
            report.effective = effective;
            result.explode = true;

            if (penetration >= effective) {
                report.outcome = "penetration";
                internalBlast(target, point.clone().addScaledVector(direction, 0.4), data.blastRadius, 60, report, random);
                for (const id of ["ammoFront", "ammoHull", "ammoTurret"]) {
                    if (target.modules[id].hp <= 0) target.ammoHit(report, 0.9, random);
                }
            } else {
                report.outcome = "non-penetration";
                externalBlast(target, point, data.blastRadius, report);
            }
            return result;
        }

        // Armour-piercing.
        const overmatch = 100 / Math.max(mm, 1);
        let effectiveAngle = Math.max(0, angle - data.normalisation);
        if (overmatch >= 3) effectiveAngle = 0;
        else if (overmatch >= 1.6) effectiveAngle *= (3 - overmatch) / 1.4;

        const effective = mm / Math.max(Math.cos(effectiveAngle), 0.05);
        report.effective = effective;

        if (overmatch < 1.6 && angle > data.ricochetStart) {
            const chance = THREE.MathUtils.smoothstep(angle, data.ricochetStart, data.ricochetFull);
            if (random() < chance) {
                report.outcome = "ricochet";
                const reflected = direction.clone()
                    .addScaledVector(hit.normal, -2 * direction.dot(hit.normal))
                    .normalize();
                result.ricochetVelocity = reflected.multiplyScalar(speed * (0.45 + random() * 0.2));
                return result;
            }
        }

        if (penetration < effective) {
            report.outcome = "non-penetration";
            return result;
        }

        report.outcome = "penetration";
        const residual = 1 - effective / penetration;

        // The shell's body carries on through whatever is behind the plate.
        const inside = point.clone().addScaledVector(direction, 0.05);
        const coreEnd = inside.clone().addScaledVector(direction, 2.5 + residual * 3);
        for (const moduleHit of traceModules(frames, inside, coreEnd).slice(0, 3)) {
            target.damageModule(moduleHit.module.id, 120, report);
        }

        // Spall from the back of the plate.
        fragments(target, inside, 6 + Math.round(residual * 12),
            () => randomInCone(direction, (16 + residual * 14) * DEG, random),
            2.2 + residual * 1.5, 36, report);

        // The small explosive filler goes off a moment later.
        if (data.filler && effective >= data.fuseSensitivity) {
            const burst = inside.clone().addScaledVector(direction, data.fuseDelay);
            fragments(target, burst, 26, () => randomDirection(random), 1.5, 50, report);
        }

        return result;
    }

    // Only tracks were in the way and the shell got through them all.
    if (report.spaced.length) {
        report.outcome = "hit";
        report.plate = report.spaced[0];
        const last = hits[hits.length - 1];
        return {
            t: last.t,
            point: a.clone().addScaledVector(segment, last.t),
            normal: last.normal,
            frame: last.frame,
            localPoint: last.localPoint,
            localNormal: last.localNormal,
            report,
            passThrough: true
        };
    }

    return null;
}
