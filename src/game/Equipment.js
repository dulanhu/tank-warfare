import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { traceArmor, traceModules } from "../combat/Armor.js";
import { SHELLS } from "../weapons/Ballistics.js";

// The machine gun (the T-54's 12.7 mm DShK on the loader's hatch ring,
// or the R3's .50 spotting rifle fixed to its right rifle), and the
// crew's field actions: the fire extinguisher, replacing crew at a
// capture point, and towing a teammate. Each vehicle's gun figures are
// in src/vehicles/types.js.

export const EXTINGUISH_TIME = 2.5;
export const EXTINGUISH_COOLDOWN = 30;
export const CREW_REFILL_TIME = 8;
export const CREW_REFILL_COOLDOWN = 60;
export const TOW_REACH = 15;
export const TOW_ROPE = 6;
export const TOW_SNAP = 22;

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class MachineGun {
    constructor(vehicle) {
        this.vehicle = vehicle;
        this.spec = vehicle.type.mg;
        this.yaw = 0;      // relative to the turret
        this.pitch = 0;
        this.belt = this.spec.belt;
        this.reserve = this.spec.reserve;
        this.reloading = 0;
        this.cooldown = 0;
        this.firing = false;  // trigger held (also sent over the network)
        this.shots = 0;
    }

    get rounds() {
        return this.belt;
    }

    get usable() {
        const v = this.vehicle;
        return v.alive && v.crewAlive(this.spec.crew);
    }

    update(dt) {
        const v = this.vehicle;
        const tank = v.tank;
        const MG = this.spec;
        if (!tank.mgRing) return;

        // Aim at the point under the crosshair (local tanks) or follow the
        // network state (remote tanks).
        const aim = v.controls.mgAimPoint;
        if (MG.fixed) {
            // Fixed to the main gun: it points wherever the gun points.
            this.yaw = 0;
            this.pitch = 0;
        } else if (!v.isRemote && aim && this.usable) {
            tank.mgRing.updateWorldMatrix(true, false);
            tank.mgRing.getWorldQuaternion(_q);
            const ringYawWorld = this.yaw; // ring rotation is our own yaw
            const origin = tank.mgRing.getWorldPosition(new THREE.Vector3());
            origin.y += 0.4;
            // Direction in turret space.
            tank.turret.getWorldQuaternion(_q);
            const local = _v.copy(aim).sub(origin).applyQuaternion(_q.invert());
            const wantYaw = Math.atan2(local.x, local.z);
            const wantPitch = THREE.MathUtils.clamp(Math.atan2(local.y, Math.hypot(local.x, local.z)), MG.minPitch, MG.maxPitch);
            const step = MG.traverse * dt;
            const dy = Math.atan2(Math.sin(wantYaw - ringYawWorld), Math.cos(wantYaw - ringYawWorld));
            this.yaw += THREE.MathUtils.clamp(dy, -step, step);
            this.pitch += THREE.MathUtils.clamp(wantPitch - this.pitch, -step, step);
        }
        tank.mgRing.rotation.y = this.yaw;
        tank.mg.rotation.x = -this.pitch;

        // Reloading a fresh box.
        if (this.reloading > 0) {
            this.reloading = Math.max(0, this.reloading - dt);
            if (this.reloading === 0) {
                const take = Math.min(MG.belt, this.reserve);
                this.belt = take;
                this.reserve -= take;
            }
        }

        if (!v.isRemote) this.firing = !!v.controls.mgFire && this.usable;
        this.cooldown -= dt;
        if (!this.firing || this.reloading > 0 || !v.alive) {
            this.cooldown = Math.max(this.cooldown, 0);
            return;
        }
        if (v.match.graceLeft > 0) return;
        while (this.cooldown <= 0) {
            if (this.belt <= 0) {
                if (this.reserve > 0 && !v.isRemote) this.reloading = MG.reload;
                break;
            }
            this.cooldown += MG.interval;
            if (!v.isRemote) {
                this.belt -= 1;
                if (this.belt === 0 && this.reserve > 0) this.reloading = MG.reload;
            }
            this.fireRound();
        }
    }

    fireRound() {
        const v = this.vehicle;
        const tank = v.tank;
        tank.mg.updateWorldMatrix(true, false);
        const start = new THREE.Vector3(0, 0, 1.0).applyMatrix4(tank.mg.matrixWorld);
        const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(tank.mg.getWorldQuaternion(_q));
        // A little dispersion, about 2 mrad.
        direction.x += (v.match.random() - 0.5) * 0.004;
        direction.y += (v.match.random() - 0.5) * 0.004;
        direction.z += (v.match.random() - 0.5) * 0.004;
        direction.normalize();
        this.shots++;
        // Every spotting round is a tracer; one in three from the DShK.
        v.match.spawnBullet(v, start, direction, this.spec.fixed || this.shots % 3 === 0);
        tank.mgFlash?.();
    }

    refill() {
        this.belt = this.spec.belt;
        this.reserve = this.spec.reserve;
        this.reloading = 0;
    }
}

// Tracers and impacts of machine-gun rounds. Each round is traced once
// when fired; a tracer flies to the impact point and the impact shows
// when it gets there. A 12.7 mm round can't get through a tank's armour,
// but it can get through the R3's thin aluminium and hurt the crew.
export class Bullets {
    constructor(match) {
        this.match = match;
        this.list = [];
        this.pool = [];
        this.geometry = new THREE.CylinderGeometry(0.025, 0.025, 1, 5).rotateX(Math.PI / 2).translate(0, 0, -0.5);
        this.material = new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, opacity: 0.95 });
    }

    spawn(owner, start, direction, tracer) {
        const match = this.match;
        const spec = owner.type.mg;
        const hit = match.castRay(start, direction, spec.range, owner);
        const distance = hit.hit ? hit.distance : spec.range;
        const end = start.clone().addScaledVector(direction, distance);
        let mesh = null;
        if (tracer) {
            mesh = this.pool.pop() || new THREE.Mesh(this.geometry, this.material);
            mesh.scale.set(1, 1, 9);
            mesh.position.copy(start);
            mesh.lookAt(end);
            mesh.visible = true;
            match.scene.add(mesh);
        }
        this.list.push({ start, direction, distance, end, travelled: 0, mesh, hit, owner, spec });
    }

    update(dt) {
        const effects = this.match.effects;
        for (let i = this.list.length - 1; i >= 0; i--) {
            const b = this.list[i];
            b.travelled += b.spec.speed * dt;
            if (b.mesh) b.mesh.position.copy(b.start).addScaledVector(b.direction, Math.min(b.travelled, b.distance));
            if (b.travelled < b.distance) continue;
            if (b.hit.hit) {
                if (b.hit.vehicle) {
                    effects.sparks(b.end, b.direction.clone().negate(), 3);
                    if (this.match.authoritative) this.strike(b);
                } else {
                    effects.sprite("smoke", b.end, { color: 0xcbb894, size: 0.35, endSize: 1.4, life: 0.6, opacity: 0.7 });
                }
            }
            this.release(b);
            this.list.splice(i, 1);
        }
    }

    // A round reaching a vehicle: through thin armour it hurts what is
    // behind the plate. Penetration falls off with range (estimate).
    strike(b) {
        const target = b.hit.vehicle;
        const owner = b.owner;
        if (!target.alive || target === owner) return;
        if (target.spawnProtected && target.team !== owner?.team) return;
        const frames = target.frames();
        const from = b.start.clone().addScaledVector(b.direction, Math.max(0, b.distance - 2));
        const to = b.start.clone().addScaledVector(b.direction, b.distance + 3);
        const hits = traceArmor(target.armor, frames, from, to);
        if (!hits.length) return;
        const first = hits[0];
        const plate = first.plate;
        const penetration = b.spec.penetration * Math.max(0.35, 1 - b.distance / 1500 * 0.65);
        const cos = Math.max(0.05, -b.direction.dot(first.normal));
        const effective = plate.mm / cos;
        const shell = SHELLS[b.spec.fixed ? "spotter" : "12.7mm"];
        const report = {
            target, shell, outcome: "non-penetration", plate: plate.name, thickness: plate.mm,
            realThickness: plate.real ?? plate.mm, material: plate.material || "steel",
            angle: Math.acos(Math.min(1, cos)), effective, penetration, distance: b.distance,
            events: [], spaced: [], pressure: 0
        };
        const kind = first.part.kind;
        if (kind === "track") {
            // Tyres and track links shrug off single rounds.
            target.damageModule(first.part.module, 4, report);
        } else if (kind === "barrel") {
            target.damageModule(first.part.module, 3, report);
        } else if (effective < penetration && Math.acos(Math.min(1, cos)) < 70 * Math.PI / 180) {
            report.outcome = "penetration";
            const point = from.clone().lerp(to, first.t);
            const inside = traceModules(target.armor, frames, point, point.clone().addScaledVector(b.direction, 1.6));
            if (inside.length) target.damageModule(inside[0].module.id, 34, report);
        }
        if (!report.events.length) return;
        target.afterHit(report, owner);
        this.match.emit("hit", report, b.end, owner, target);
    }

    release(b) {
        if (!b.mesh) return;
        b.mesh.visible = false;
        this.match.scene.remove(b.mesh);
        this.pool.push(b.mesh);
    }

    dispose() {
        for (const b of this.list) this.release(b);
        this.list = [];
    }
}

// Towing: one tank pulls another on a short cable from its rear to the
// other's front.
export class TowLink {
    constructor(match, tower, towed) {
        this.match = match;
        this.tower = tower;
        this.towed = towed;
        this.line = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]),
            new THREE.LineBasicMaterial({ color: 0x2a2622 })
        );
        this.line.frustumCulled = false;
        match.scene.add(this.line);
    }

    static hitch(vehicle, front) {
        const h = vehicle.hull;
        const reach = vehicle.type?.hitch ?? 3.05;
        const d = front ? reach : -reach;
        return new THREE.Vector3(h.position.x + Math.sin(h.rotation.y) * d, h.position.y + 0.7,
            h.position.z + Math.cos(h.rotation.y) * d);
    }

    get gap() {
        return TowLink.hitch(this.tower, false).distanceTo(TowLink.hitch(this.towed, true));
    }

    // Keep the towed tank within a rope's length of the tower.
    pull(dt) {
        const towed = this.towed;
        const tower = this.tower;
        const a = TowLink.hitch(tower, false);
        const b = TowLink.hitch(towed, true);
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const d = Math.hypot(dx, dz);
        const h = towed.hull;
        // Turn the towed tank's nose toward the tower.
        const want = Math.atan2(dx, dz);
        const diff = Math.atan2(Math.sin(want - h.rotation.y), Math.cos(want - h.rotation.y));
        if (d > TOW_ROPE * 0.6) h.rotation.y += THREE.MathUtils.clamp(diff, -1, 1) * Math.min(1, dt * 1.5);
        if (d > TOW_ROPE) {
            // A taut rope drags the tank along, but only as fast as a tank
            // can move; a sudden big gap is left for the rope to snap.
            const over = Math.min(d - TOW_ROPE, (Math.abs(tower.drive.speed) * 1.5 + 3) * dt);
            h.position.x += dx / d * over;
            h.position.z += dz / d * over;
            towed.drive.speed = Math.max(towed.drive.speed, tower.drive.speed * 0.9);
        } else {
            towed.drive.speed *= 1 - Math.min(1, dt * 2);
        }
    }

    update() {
        const a = TowLink.hitch(this.tower, false);
        const b = TowLink.hitch(this.towed, true);
        const mid = a.clone().lerp(b, 0.5);
        mid.y -= Math.max(0, TOW_ROPE - a.distanceTo(b)) * 0.25;
        const p = this.line.geometry.attributes.position;
        p.setXYZ(0, a.x, a.y, a.z);
        p.setXYZ(1, mid.x, mid.y, mid.z);
        p.setXYZ(2, b.x, b.y, b.z);
        p.needsUpdate = true;
    }

    dispose() {
        this.match.scene.remove(this.line);
        this.line.geometry.dispose();
    }
}
