import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { traceArmor, traceModules, moduleCentre } from "./Armor.js";

// What happens when a shell meets a vehicle: ricochet, failure to
// penetrate, or penetration and damage inside. This is the game's own
// simplified model, built on public ballistics:
//
//  - APHE (armour-piercing, high-explosive filler). Penetration falls
//    with impact speed as v^1.43, the exponent of the classic de Marre
//    formula. Sloped armour counts as thickness / cos(angle) after a few
//    degrees of "normalisation". Plates thin next to the calibre
//    ("overmatch") lose most of the benefit of sloping. The small filler
//    needs a solid plate to set the fuse off, then bursts a moment later.
//  - HE (high explosive). Breaks thin plates by blast. How thick a plate
//    a charge can break is this game's estimate, scaled by the cube root
//    of the charge so that the OF-412 (about 1.5 kg of TNT) breaks 32 mm.
//  - HEAT (shaped charge). The jet's penetration does not depend on the
//    shell's speed. Tracks and wheels in front of the hull set the charge
//    off early, and the jet loses power over the gap behind them.
//  - HESH (squash head). The filler flattens on the plate and knocks a
//    scab off the inside face. Slope hardly matters, tracks and wheels in
//    front defeat it, and it only works up to about 1.2 calibres of plate
//    (an estimate in line with published rules of thumb).
//
// Overpressure: the blast of a charge is worked out from its TNT mass
// with Hopkinson-Cranz scaling (Z = R / W^(1/3)) and the Mills (1987)
// curve for peak overpressure, P = 1772/Z³ − 114/Z² + 108/Z kPa. Inside
// a closed hull the reflections raise the peak; the factor used here is
// an estimate. Crew take harm from about 100 kPa, and about 600 kPa is
// taken as lethal, in line with published blast injury criteria.

const DEG = Math.PI / 180;

// Combat figures for each shell, on top of the flight figures in
// weapons/Ballistics.js.
export const SHELL_COMBAT = {
    "BR-412": {
        kind: "aphe",
        penetrationAt: 200,      // mm at the reference speed (estimate)
        referenceSpeed: 895,     // m/s
        normalisation: 2 * DEG,
        ricochetStart: 62 * DEG, // ricochets become possible
        ricochetFull: 72 * DEG,  // always ricochets
        fuseSensitivity: 15,     // mm of steel needed to set off the fuse
        fuseDelay: 1.1           // metres travelled after penetrating
    },
    "OF-412": { kind: "he" },
    "3BK5": {
        kind: "heat",
        penetration: 380,        // mm (estimate)
        ricochetStart: 76 * DEG, // the nose fuse may miss at a graze
        ricochetFull: 84 * DEG
    },
    "M344A1": {
        kind: "heat",
        penetration: 400,        // "over 400 mm" (Wikipedia, M40)
        ricochetStart: 76 * DEG,
        ricochetFull: 84 * DEG
    },
    "M346A1": {
        kind: "hesh",
        penetration: 127,        // about 1.2 calibres (estimate)
        failAngle: 72 * DEG      // too steep for the filler to spread
    }
};

// Reflections inside a closed hull raise the peak pressure (estimate).
const CONFINEMENT = 2.5;

// Peak incident overpressure in kPa, R metres from W kg of TNT.
export function overpressure(tnt, distance) {
    if (tnt <= 0) return 0;
    const z = Math.max(0.5, distance / Math.cbrt(tnt)); // the formula fails inside the fireball
    return Math.max(0, 1772 / (z * z * z) - 114 / (z * z) + 108 / z);
}

// Thickest steel plate a charge breaks by blast alone, in mm.
export function blastPenetration(tnt) {
    return 32 * Math.cbrt(Math.max(tnt, 0) / 1.46);
}

// Reach of a blast against tracks, wheels and the gun outside.
export function blastRadius(tnt) {
    return 2.1 * Math.cbrt(Math.max(tnt, 0.01));
}

function combat(shell) {
    return SHELL_COMBAT[shell.id] || { kind: shell.kind || "he" };
}

export function penetrationOf(shell, speed) {
    const data = combat(shell);
    if (data.kind === "aphe") return data.penetrationAt * Math.pow(Math.max(speed, 1) / data.referenceSpeed, 1.43);
    if (data.kind === "heat" || data.kind === "hesh") return data.penetration;
    return blastPenetration(shell.tnt);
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
    const armor = target.armor;

    for (let i = 0; i < count; i++) {
        const direction = makeDirection();
        const end = origin.clone().addScaledVector(direction, length);
        const hits = traceModules(armor, frames, origin, end);

        let energy = 1;
        for (let k = 0; k < Math.min(hits.length, maxHits); k++) {
            const falloff = 1 - hits[k].t * 0.5;
            target.damageModule(hits[k].module.id, damage * energy * falloff, report);
            energy *= 0.55;
        }
    }
}

// Harm from a blast's pressure wave on every crew member and part.
// confinement > 1 inside a closed hull.
export function pressureWave(target, point, tnt, confinement, report) {
    const frames = target.frames();
    let peak = 0;
    for (const module of target.armor.modules) {
        const distance = moduleCentre(module, frames).distanceTo(point);
        const pressure = overpressure(tnt, distance) * confinement;
        if (module.crew) {
            peak = Math.max(peak, pressure);
            const harm = 100 * THREE.MathUtils.clamp((pressure - 100) / 500, 0, 1.3);
            if (harm > 1) target.damageModule(module.id, harm, report);
        } else if (!module.ammo) {
            // Pressure alone rarely sets off cased rounds, so the ammunition
            // is left to fragments and fire.
            const harm = 100 * THREE.MathUtils.clamp((pressure - 500) / 2500, 0, 1);
            if (harm > 1) target.damageModule(module.id, harm, report);
        }
    }
    if (report) report.pressure = Math.max(report.pressure || 0, Math.round(peak));
    return peak;
}

// A charge going off inside the hull: fragments plus the pressure wave.
function internalBlast(target, point, tnt, report, random, fragmentCount = 40, fragmentDamage = 60) {
    const reach = 1.2 + Math.cbrt(tnt);
    fragments(target, point, fragmentCount, () => randomDirection(random), reach, fragmentDamage, report, 3);
    pressureWave(target, point, tnt, CONFINEMENT, report);
    if (tnt >= 0.5) {
        for (const module of target.armor.modules) {
            if (module.ammo && target.modules[module.id].hp <= 0) target.ammoHit(report, 0.9, random);
        }
    }
}

// An explosion outside the armour damages tracks, wheels and the gun
// nearby. Against thin-skinned vehicles a close blast can break the
// plate and send its pressure wave inside.
export function externalBlast(target, point, tnt, report, scale = 1) {
    const frames = target.frames();
    const armor = target.armor;
    const radius = blastRadius(tnt) * scale;
    const blast = armor.blast || { boxes: [], lines: [] };

    for (const box of blast.boxes) {
        const local = point.clone().applyMatrix4(frames[box.frame].inverse);
        const dx = Math.max(0, box.min[0] - local.x, local.x - box.max[0]);
        const dy = Math.max(0, box.min[1] - local.y, local.y - box.max[1]);
        const dz = Math.max(0, box.min[2] - local.z, local.z - box.max[2]);
        const distance = Math.hypot(dx, dy, dz);
        if (distance < radius) target.damageModule(box.id, box.damage * (1 - distance / radius), report);
    }

    for (const line of blast.lines) {
        const local = point.clone().applyMatrix4(frames[line.frame].inverse);
        const along = THREE.MathUtils.clamp(local.z, line.z0, line.z1);
        const distance = Math.hypot(local.x - line.x, local.y - line.y, local.z - along);
        if (distance < radius * 0.8) target.damageModule(line.id, line.damage * (1 - distance / (radius * 0.8)), report);
    }

    // Thin skin: does the blast break through where it is closest?
    if (armor.skin && tnt > 0.2) {
        const local = point.clone().applyMatrix4(frames.hull.inverse);
        const box = armor.skinBox;
        const dx = Math.max(0, box.min[0] - local.x, local.x - box.max[0]);
        const dy = Math.max(0, box.min[1] - local.y, local.y - box.max[1]);
        const dz = Math.max(0, box.min[2] - local.z, local.z - box.max[2]);
        const distance = Math.hypot(dx, dy, dz);
        const breaks = blastPenetration(tnt) * (1 - distance / Math.max(0.3, Math.cbrt(tnt) * 1.1));
        if (breaks > armor.skin) {
            if (report) report.breached = true;
            pressureWave(target, point, tnt, 1.5, report);
        }
    }
}

// Works out a shell's flight segment a -> b against one vehicle.
// Returns null if it misses, otherwise the result, already applied to
// the target. random is a function returning [0, 1).
export function resolveShellHit(target, shell, velocity, a, b, random = Math.random) {
    const frames = target.frames();
    const hits = traceArmor(target.armor, frames, a, b);
    if (!hits.length) return null;

    const data = combat(shell);
    const kind = data.kind;
    const speed = velocity.length();
    const direction = velocity.clone().normalize();
    const segment = b.clone().sub(a);
    const segmentLength = segment.length();
    const tnt = shell.tnt || 0;

    const report = {
        target,
        shell,
        outcome: "non-penetration",
        plate: null,
        thickness: 0,
        realThickness: 0,
        material: "steel",
        angle: 0,
        effective: 0,
        penetration: penetrationOf(shell, speed),
        distance: 0,
        events: [],
        spaced: [],
        pressure: 0
    };

    let penetration = report.penetration;
    // For a shaped charge set off early: where the jet started.
    let jetFrom = null;

    const setPlate = (plate, angle, effective) => {
        report.plate = plate.name;
        report.thickness = plate.mm;
        report.realThickness = plate.real ?? plate.mm;
        report.material = plate.material || "steel";
        report.angle = angle;
        report.effective = effective;
    };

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
            if (kind === "he" || kind === "hesh") {
                target.damageModule(hit.part.module, 120, report);
                externalBlast(target, point, tnt, report, 0.6);
                setPlate(hit.plate, angle, mm);
                report.outcome = "hit";
                result.explode = true;
                return result;
            }

            if (kind === "heat") {
                if (jetFrom === null) {
                    jetFrom = hit.t;
                    result.explode = true;
                    report.detonatedEarly = hit.plate.name;
                }
                target.damageModule(hit.part.module, 80 + random() * 40, report);
            } else {
                target.damageModule(hit.part.module, 70 + random() * 50, report);
            }

            const effective = mm / Math.max(0.2, cos);
            penetration -= effective;
            report.spaced.push(`${hit.plate.name} ${Math.round(effective)} mm`);

            if (penetration <= 0) {
                setPlate(hit.plate, angle, effective);
                report.outcome = "non-penetration";
                return result;
            }
            continue;
        }

        // ---- Gun barrel (and anything mounted outside like it).
        if (hit.part.kind === "barrel") {
            const exploding = kind !== "aphe";
            target.damageModule(hit.part.module, exploding ? 100 : 70 + random() * 40, report);
            if (exploding) externalBlast(target, point, tnt, report, 0.5);
            setPlate(hit.plate, angle, mm);
            report.outcome = "hit";
            result.explode = exploding;
            return result;
        }

        // ---- Main armour.
        report.penetration = penetration;

        if (kind === "he") {
            const effective = mm / Math.pow(Math.max(cos, 0.1), 0.5);
            setPlate(hit.plate, angle, effective);
            result.explode = true;

            if (penetration >= effective) {
                report.outcome = "penetration";
                internalBlast(target, point.clone().addScaledVector(direction, 0.4), tnt, report, random);
            } else {
                report.outcome = "non-penetration";
                externalBlast(target, point, tnt, report);
            }
            return result;
        }

        if (kind === "hesh") {
            result.explode = true;
            // A very thin plate is simply blown in, like high explosive.
            const blownIn = blastPenetration(tnt) >= mm / Math.pow(Math.max(cos, 0.1), 0.5);
            if (blownIn) {
                setPlate(hit.plate, angle, mm / Math.pow(Math.max(cos, 0.1), 0.5));
                report.outcome = "penetration";
                internalBlast(target, point.clone().addScaledVector(direction, 0.3), tnt, report, random);
                return result;
            }
            setPlate(hit.plate, angle, mm);
            if (angle > data.failAngle) {
                report.outcome = "non-penetration";
                report.note = "The charge hit at too steep an angle to spread on the plate.";
                externalBlast(target, point, tnt, report);
                return result;
            }
            if (penetration < mm) {
                report.outcome = "non-penetration";
                externalBlast(target, point, tnt, report);
                return result;
            }
            // The scab flies off the inside face, straight into the hull.
            report.outcome = "penetration";
            const residual = 1 - mm / penetration;
            const inward = hit.normal.clone().negate();
            const inside = point.clone().addScaledVector(inward, 0.06);
            fragments(target, inside, 10 + Math.round(residual * 16),
                () => randomInCone(inward, 38 * DEG, random), 2.4, 48, report);
            externalBlast(target, point, tnt, report, 0.7);
            return result;
        }

        if (kind === "heat") {
            result.explode = true;
            // Gap between where the charge went off and this plate.
            if (jetFrom !== null) {
                const gap = (hit.t - jetFrom) * segmentLength;
                penetration *= Math.max(0.2, 1 - 0.45 * gap);
                report.penetration = penetration;
            } else if (angle > data.ricochetStart) {
                const chance = THREE.MathUtils.smoothstep(angle, data.ricochetStart, data.ricochetFull);
                if (random() < chance) {
                    setPlate(hit.plate, angle, mm / Math.max(cos, 0.05));
                    report.outcome = "ricochet";
                    result.explode = false;
                    const reflected = direction.clone()
                        .addScaledVector(hit.normal, -2 * direction.dot(hit.normal))
                        .normalize();
                    result.ricochetVelocity = reflected.multiplyScalar(speed * 0.5);
                    return result;
                }
            }

            const effective = mm / Math.max(cos, 0.05);
            setPlate(hit.plate, angle, effective);
            if (penetration < effective) {
                report.outcome = "non-penetration";
                externalBlast(target, point, tnt, report, 0.6);
                return result;
            }

            report.outcome = "penetration";
            const residual = penetration - effective;
            const inside = point.clone().addScaledVector(direction, 0.05);
            // The jet: a narrow line that wrecks what it passes through.
            const jetLength = Math.min(3.5, 0.6 + residual / 100);
            const jetEnd = inside.clone().addScaledVector(direction, jetLength);
            let energy = 1;
            for (const moduleHit of traceModules(target.armor, frames, inside, jetEnd).slice(0, 4)) {
                target.damageModule(moduleHit.module.id, 110 * energy, report);
                energy *= 0.8;
            }
            // Spall and a little pressure from the jet entering.
            fragments(target, inside, 5 + Math.round(Math.min(residual, 300) / 30),
                () => randomInCone(direction, 14 * DEG, random), 1.8, 32, report);
            pressureWave(target, inside, tnt * 0.08, CONFINEMENT, report);
            return result;
        }

        // ---- Armour-piercing.
        const calibreMm = (shell.caliber || 0.1) * 1000;
        const overmatch = calibreMm / Math.max(mm, 1);
        let effectiveAngle = Math.max(0, angle - data.normalisation);
        if (overmatch >= 3) effectiveAngle = 0;
        else if (overmatch >= 1.6) effectiveAngle *= (3 - overmatch) / 1.4;

        const effective = mm / Math.max(Math.cos(effectiveAngle), 0.05);
        setPlate(hit.plate, angle, effective);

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
        for (const moduleHit of traceModules(target.armor, frames, inside, coreEnd).slice(0, 3)) {
            target.damageModule(moduleHit.module.id, 120, report);
        }

        // Spall from the back of the plate.
        fragments(target, inside, 6 + Math.round(residual * 12),
            () => randomInCone(direction, (16 + residual * 14) * DEG, random),
            2.2 + residual * 1.5, 36, report);

        // The filler goes off a moment later, if the plate was solid
        // enough to start the fuse. Otherwise the shell passes through.
        if (tnt > 0 && effective >= data.fuseSensitivity) {
            const burst = inside.clone().addScaledVector(direction, data.fuseDelay);
            report.fused = true;
            if (!target.armor.isInside || target.armor.isInside(frames, burst)) {
                internalBlast(target, burst, tnt, report, random, 26, 50);
            } else {
                // Went right through before the fuse fired.
                report.note = "The shell went through and burst outside.";
                externalBlast(target, burst, tnt, report);
            }
        } else if (tnt > 0) {
            report.note = "The plate was too thin to set off the fuse, so the filler didn't go off.";
        }

        return result;
    }

    // Only tracks or wheels were in the way and the shell got through.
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
            explode: jetFrom !== null,
            passThrough: jetFrom === null
        };
    }

    return null;
}
