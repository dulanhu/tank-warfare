import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { raycastSegment } from "../systems/Collision.js";
import { dragFactor, stepShell } from "../weapons/Ballistics.js";
import { resolveShellHit, externalBlast, blastRadius } from "../combat/Damage.js";
import { traceArmor } from "../combat/Armor.js";
import { Effects } from "../effects/Effects.js";
import { Vehicle } from "./Vehicle.js";
import { GRACE_SECONDS } from "./rules.js";
import { Bullets, TowLink, TOW_REACH, TOW_SNAP } from "./Equipment.js";

// Everything that happens in one battle: the tanks, the shells in the
// air, hits and their effects. Game rules (capture points, winning) sit
// on top of this in GameMode.

const SHELL_LIFETIME = 7;


export class Match {
    constructor(world, options = {}) {
        this.world = world;
        this.scene = world.scene;
        this.vehicles = [];
        this.shells = [];
        this.effects = new Effects(world.scene);
        this.frameStamp = 0;
        this.time = 0;
        this.listeners = {};
        // Recently finished shell flights, kept for the kill camera.
        this.recentShells = [];
        this.random = options.random || Math.random;
        // In a multiplayer game only the host decides what a shell does to
        // a tank. Everyone else flies shells for show and waits for the
        // host's word on hits.
        this.authoritative = options.authoritative ?? true;
        this.graceSeconds = options.grace ?? GRACE_SECONDS;
        world.crushables?.reset();
        this.bullets = new Bullets(this);
        this.tows = [];
        this.pendingTows = [];

        this.shellGeometry = new THREE.SphereGeometry(0.07, 8, 6);
        this.trailGeometry = new THREE.CylinderGeometry(0.035, 0.035, 1, 6);
    }

    on(event, handler) {
        (this.listeners[event] ||= []).push(handler);
    }

    emit(event, ...args) {
        for (const handler of this.listeners[event] || []) handler(...args);
    }

    addVehicle(options) {
        const vehicle = new Vehicle(this, options);
        this.vehicles.push(vehicle);
        return vehicle;
    }

    removeVehicle(vehicle) {
        vehicle.dispose();
        this.vehicles = this.vehicles.filter(v => v !== vehicle);
    }

    heightAt(x, z) {
        return this.world.getHeightAt(x, z);
    }

    // First thing a straight ray meets: ground, a building or a tank.
    castRay(origin, direction, maxDistance, ignore = null, includeVehicles = true) {
        const end = origin.clone().addScaledVector(direction, maxDistance);
        let best = maxDistance;
        let vehicle = null;

        const objectHit = raycastSegment(this.world.colliders, origin, end);
        if (objectHit) best = objectHit.t * maxDistance;

        for (const v of includeVehicles ? this.vehicles : []) {
            if (v === ignore) continue;
            const toCentre = v.centre.sub(origin);
            const along = toCentre.dot(direction);
            if (along < 0 || along > best + 5) continue;
            if (toCentre.lengthSq() - along * along > 30) continue;

            const hits = traceArmor(v.armor, v.frames(), origin, end);
            if (hits.length && hits[0].t * maxDistance < best) {
                best = hits[0].t * maxDistance;
                vehicle = v;
            }
        }

        // March along the ray to find the ground, then refine.
        const step = 2;
        let previous = 0;
        for (let t = step; t <= best; t += step) {
            const p = origin.clone().addScaledVector(direction, t);
            if (p.y <= this.heightAt(p.x, p.z)) {
                let low = previous;
                let high = t;
                for (let i = 0; i < 12; i++) {
                    const mid = (low + high) / 2;
                    const q = origin.clone().addScaledVector(direction, mid);
                    if (q.y > this.heightAt(q.x, q.z)) low = mid;
                    else high = mid;
                }
                best = (low + high) / 2;
                vehicle = null;
                break;
            }
            previous = t;
        }

        return {
            point: origin.clone().addScaledVector(direction, best),
            distance: best,
            hit: best < maxDistance,
            vehicle
        };
    }

    // ------------------------------------------------------------------
    // Shells

    spawnShell(owner, shell, start, direction) {
        const mesh = new THREE.Mesh(this.shellGeometry, new THREE.MeshBasicMaterial({ color: shell.tracerColor }));
        mesh.position.copy(start);
        this.scene.add(mesh);

        const trail = new THREE.Mesh(this.trailGeometry, new THREE.MeshBasicMaterial({
            color: shell.tracerColor, transparent: true, opacity: 0.55
        }));
        this.scene.add(trail);

        // Muzzle smoke.
        this.effects.sprite("smoke", start.clone().addScaledVector(direction, 1.5), {
            color: 0xb9ad98, size: 1.5, endSize: 6, life: 2.2, opacity: 0.6,
            velocity: direction.clone().multiplyScalar(4), drag: 1.5, gravity: -0.3
        });
        // A recoilless rifle blows a long cloud of gas and dust out of
        // the back, which gives away where it fired from.
        if (owner?.type?.clip > 1) {
            const back = start.clone().addScaledVector(direction, -4.6);
            for (let i = 0; i < 4; i++) {
                this.effects.sprite("smoke", back.clone().addScaledVector(direction, -i * 1.6), {
                    color: 0xc8b898, size: 2 + i * 0.6, endSize: 7 + i * 1.5, life: 2.6, opacity: 0.55,
                    velocity: direction.clone().multiplyScalar(-6 - i * 2), drag: 1.4, gravity: -0.2
                });
            }
        }

        const entry = {
            owner,
            shell,
            mesh,
            trail,
            velocity: direction.clone().multiplyScalar(shell.velocity),
            drag: dragFactor(shell),
            age: 0,
            travel: 0,
            ricochets: 0,
            ignore: owner,
            // Flight path for the kill camera: positions and their times.
            path: [start.clone()],
            times: [0],
            firedAt: this.time,
            endVehicle: null
        };
        this.shells.push(entry);
        this.emit("fired", owner, shell, start, direction);
        return entry;
    }

    removeShell(index) {
        const entry = this.shells[index];
        this.recentShells.push({
            owner: entry.owner, shell: entry.shell, path: entry.path, times: entry.times,
            firedAt: entry.firedAt, endedAt: this.time, endVehicle: entry.endVehicle
        });
        if (this.recentShells.length > 40) this.recentShells.shift();
        this.scene.remove(entry.mesh);
        this.scene.remove(entry.trail);
        entry.mesh.material.dispose();
        entry.trail.material.dispose();
        this.shells.splice(index, 1);
    }

    updateShells(dt) {
        for (let i = this.shells.length - 1; i >= 0; i--) {
            const entry = this.shells[i];
            const start = entry.mesh.position.clone();
            const velocityBefore = entry.velocity.clone();

            stepShell(entry.mesh.position, entry.velocity, entry.drag, dt);
            entry.age += dt;

            const end = entry.mesh.position.clone();
            const travel = end.clone().sub(start);
            const length = travel.length();

            const streak = Math.min(length, 30);
            entry.trail.position.copy(end).addScaledVector(travel, -streak / Math.max(length, 1e-6) / 2);
            entry.trail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), travel.clone().normalize());
            entry.trail.scale.set(1, Math.max(streak, 0.01), 1);

            const outcome = this.traceShell(entry, start, end, velocityBefore);
            entry.travel += length;
            if (entry.path.length < 600) {
                entry.path.push(entry.mesh.position.clone());
                entry.times.push(entry.age);
            }

            if (outcome === "gone" || entry.age >= SHELL_LIFETIME) this.removeShell(i);
        }
    }

    // Checks one step of flight. Returns "gone" if the shell stopped.
    traceShell(entry, start, end, velocity) {
        const segment = end.clone().sub(start);
        const length = segment.length();
        const direction = segment.clone().normalize();

        // Nearest tank along the path.
        let best = null;
        for (const vehicle of this.vehicles) {
            if (vehicle === entry.ignore && entry.age < 0.3) continue;
            const toCentre = vehicle.centre.sub(start);
            const along = THREE.MathUtils.clamp(toCentre.dot(direction), 0, length);
            const closest = start.clone().addScaledVector(direction, along);
            if (closest.distanceToSquared(vehicle.centre) > 49) continue;

            const hits = traceArmor(vehicle.armor, vehicle.frames(), start, end);
            if (hits.length && (!best || hits[0].t < best.t)) best = { vehicle, t: hits[0].t };
        }

        // World objects and the ground.
        const objectHit = raycastSegment(this.world.colliders, start, end);
        const ground = this.castRay(start, direction, length, null, false);
        const groundT = ground.hit && ground.distance < length - 1e-6 ? ground.distance / length : Infinity;
        const objectT = objectHit ? objectHit.t : Infinity;

        if (best && best.t <= objectT && best.t <= groundT) {
            entry.endVehicle = best.vehicle;
            if (best.vehicle.spawnProtected && best.vehicle.team !== entry.owner?.team) {
                const point = start.clone().lerp(end, best.t);
                entry.mesh.position.copy(point);
                this.effects.sparks(point, direction.clone().negate(), 10);
                if (this.authoritative) {
                    const report = this.newReport(entry, best.vehicle, point, "protected");
                    report.plate = "Spawn protection";
                    report.distance = entry.travel + start.distanceTo(point);
                    this.emit("hit", report, point, entry.owner, best.vehicle);
                }
                return "gone";
            }
            if (!this.authoritative) {
                entry.mesh.position.copy(start).lerp(end, best.t);
                return "gone";
            }
            const result = resolveShellHit(best.vehicle, entry.shell, velocity, start, end, this.random);
            if (result) return this.onTankHit(entry, best.vehicle, result, start, velocity);
        }

        if (objectT <= groundT && objectHit) {
            const point = start.clone().lerp(end, objectT);
            this.onWorldHit(entry, point, this.colliderNormal(objectHit.collider, point, direction), direction, "object");
            entry.mesh.position.copy(point);
            return "gone";
        }

        if (groundT < Infinity) {
            const point = ground.point;
            this.onWorldHit(entry, point, this.groundNormal(point.x, point.z), direction, "ground");
            entry.mesh.position.copy(point);
            return "gone";
        }

        return "flying";
    }

    get graceLeft() {
        return Math.max(0, this.graceSeconds - this.time);
    }

    groundNormal(x, z) {
        const e = 1;
        const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
        const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
        return new THREE.Vector3(-hx, 2 * e, -hz).normalize();
    }

    colliderNormal(collider, point, direction) {
        if (point.y >= collider.top - 0.05) return new THREE.Vector3(0, 1, 0);
        if (collider.type === "circle") {
            return new THREE.Vector3(point.x - collider.x, 0, point.z - collider.z).normalize();
        }
        // Oriented box: which face, in its local space.
        const dx = point.x - collider.x;
        const dz = point.z - collider.z;
        const lx = dx * collider.cos - dz * collider.sin;
        const lz = dx * collider.sin + dz * collider.cos;
        const fx = Math.abs(lx) / collider.hw;
        const fz = Math.abs(lz) / collider.hl;
        const local = fx > fz ? [Math.sign(lx), 0] : [0, Math.sign(lz)];
        const normal = new THREE.Vector3(
            local[0] * collider.cos + local[1] * collider.sin,
            0,
            -local[0] * collider.sin + local[1] * collider.cos
        );
        if (normal.dot(direction) > 0) normal.negate();
        return normal;
    }

    onWorldHit(entry, point, normal, direction, kind) {
        // Anything with a real filler bursts on the ground; armour-piercing
        // rounds just dig in.
        const explosive = entry.shell.kind !== "aphe" && (entry.shell.tnt || 0) > 0;
        const effects = this.effects;

        if (kind === "ground") {
            effects.addDecal("crater", this.scene, point, normal, explosive ? 3.2 : 1.4);
            effects.groundImpact(point, normal, explosive);
        } else {
            effects.addDecal(explosive ? "scorch" : "pock", this.scene, point, normal, explosive ? 2.2 : 0.8);
            if (explosive) effects.explosion(point.clone().addScaledVector(normal, 0.3), 1);
            effects.chunks(point.clone().addScaledVector(normal, 0.2), 6, 0xcbb894, 5);
            effects.sprite("smoke", point, { color: 0xd7c8a8, size: 1.2, endSize: 4, life: 2, opacity: 0.7, velocity: normal.clone().multiplyScalar(2), drag: 1.5 });
        }

        if (explosive && this.authoritative) this.blastNearby(entry, point);
        this.emit("impact", entry, point, kind);
    }

    // An explosion near a vehicle can still break tracks, wheels or the
    // gun, and a big one can burst a thin hull and kill the crew with the
    // pressure wave (see combat/Damage.js).
    blastNearby(entry, point) {
        const tnt = entry.shell.tnt || 0;
        const radius = blastRadius(tnt);
        for (const vehicle of this.vehicles) {
            if (!vehicle.alive) continue;
            if (vehicle.centre.distanceTo(point) > radius + 4) continue;
            if (vehicle.spawnProtected && vehicle.team !== entry.owner?.team) continue;
            const report = this.newReport(entry, vehicle, point, "hit");
            externalBlast(vehicle, point, tnt, report);
            if (report.events.length) {
                vehicle.afterHit(report, entry.owner);
                this.emit("hit", report, point, entry.owner, vehicle);
            }
        }
    }

    newReport(entry, target, point, outcome) {
        return {
            target, shell: entry.shell, outcome, plate: "Near miss", thickness: 0, angle: 0,
            effective: 0, penetration: 0, distance: entry.travel, events: [], spaced: []
        };
    }

    onTankHit(entry, vehicle, result, start, velocity) {
        const report = result.report;
        report.distance = entry.travel + start.distanceTo(result.point);
        const effects = this.effects;
        const direction = velocity.clone().normalize();

        // Mark on the armour, stuck to the part that was hit.
        const part = { hull: vehicle.tank.hull, turret: vehicle.tank.turret, gun: vehicle.tank.gun, barrel: vehicle.tank.barrel }[result.frame];
        if (part && result.localPoint) {
            const localDirection = direction.clone().transformDirection(part.matrixWorld.clone().invert());
            const type = report.outcome === "penetration" ? "hole"
                : report.outcome === "ricochet" ? "ricochet"
                    : result.explode ? "scorch" : "dent";
            const size = type === "scorch" ? 1.2 : type === "ricochet" ? 0.5 : type === "hole" ? 0.55 : 0.45;
            const along = type === "ricochet" ? localDirection : null;
            effects.addDecal(type, part, result.localPoint, result.localNormal, size, along);
            // Kept so other players' computers can draw the same mark.
            report.mark = {
                frame: result.frame, type, size,
                p: result.localPoint.toArray(), n: result.localNormal.toArray(),
                along: along ? along.toArray() : null
            };
        }
        report.explode = !!result.explode;
        report.normal = result.normal.toArray();

        if (result.explode) effects.explosion(result.point.clone().addScaledVector(result.normal, 0.3), 0.9);
        if (report.outcome === "ricochet" || report.outcome === "non-penetration") {
            effects.sparks(result.point, result.normal, report.outcome === "ricochet" ? 16 : 10);
        }
        if (report.outcome === "penetration" && !result.explode) {
            effects.sparks(result.point, direction.clone().negate(), 8);
            effects.sprite("smoke", result.point, { color: 0x4a4540, size: 0.8, endSize: 3, life: 1.6, opacity: 0.6, velocity: result.normal.clone().multiplyScalar(1.5) });
        }

        vehicle.afterHit(report, entry.owner);
        this.emit("hit", report, result.point, entry.owner, vehicle);

        // A ricochet flies on in its new direction.
        if (result.ricochetVelocity) {
            entry.mesh.position.copy(result.point).addScaledVector(result.normal, 0.05);
            entry.velocity.copy(result.ricochetVelocity);
            entry.ignore = vehicle;
            entry.age = 0;
            entry.ricochets += 1;
            return entry.ricochets > 2 ? "gone" : "flying";
        }

        if (result.passThrough) return "flying";
        entry.mesh.position.copy(result.point);
        return "gone";
    }

    // Draws a hit that another computer worked out (multiplayer).
    showRemoteHit(report, vehicle, point) {
        const effects = this.effects;
        const mark = report.mark;
        const part = mark && { hull: vehicle.tank.hull, turret: vehicle.tank.turret, gun: vehicle.tank.gun, barrel: vehicle.tank.barrel }[mark.frame];
        if (part) {
            effects.addDecal(mark.type, part, new THREE.Vector3().fromArray(mark.p), new THREE.Vector3().fromArray(mark.n),
                mark.size, mark.along ? new THREE.Vector3().fromArray(mark.along) : null);
        }
        const normal = report.normal ? new THREE.Vector3().fromArray(report.normal) : new THREE.Vector3(0, 1, 0);
        if (report.explode) effects.explosion(point.clone().addScaledVector(normal, 0.3), 0.9);
        if (report.outcome === "ricochet" || report.outcome === "non-penetration") {
            effects.sparks(point, normal, report.outcome === "ricochet" ? 16 : 10);
        } else if (report.outcome === "penetration") {
            effects.sparks(point, normal, 8);
        }
    }

    // ------------------------------------------------------------------

    onVehicleDestroyed(vehicle, attacker, cause) {
        const effects = this.effects;
        const tank = vehicle.tank;

        if (cause === "ammunition detonation") {
            const centre = vehicle.centre;
            effects.detonation(centre);
            // The turret is thrown off the hull.
            const turret = tank.turret;
            turret.updateWorldMatrix(true, false);
            const position = new THREE.Vector3();
            const quaternion = new THREE.Quaternion();
            const scale = new THREE.Vector3();
            turret.matrixWorld.decompose(position, quaternion, scale);
            tank.hull.remove(turret);
            this.scene.add(turret);
            turret.position.copy(position);
            turret.quaternion.copy(quaternion);
            effects.toss(turret,
                new THREE.Vector3((this.random() - 0.5) * 6, 9 + this.random() * 6, (this.random() - 0.5) * 6),
                new THREE.Vector3((this.random() - 0.5) * 3, (this.random() - 0.5) * 4, (this.random() - 0.5) * 3));
            vehicle.tossedTurret = turret;
            effects.addEmitter(tank.hull, new THREE.Vector3(0, 1.4, 0.3), "fire", 40);
        } else {
            effects.explosion(vehicle.centre, 0.8);
            effects.addEmitter(tank.hull, new THREE.Vector3(0, 1.6, -1.2), "fire", 25);
        }
        effects.addEmitter(tank.hull, new THREE.Vector3(0, 1.8, -0.5), "smoke");

        if (attacker && attacker !== vehicle) attacker.kills += 1;
        this.emit("destroyed", vehicle, attacker, cause);
    }

    update(dt) {
        this.time += dt;
        this.frameStamp += 1;

        for (const vehicle of this.vehicles) vehicle.update(dt);
        this.world.crushables?.update(dt, this.vehicles, this.effects);
        this.bullets.update(dt);
        this.updateTows(dt);
        this.frameStamp += 1;
        this.updateShells(dt);
        this.effects.update(dt, (x, z) => this.heightAt(x, z));
    }

    // ------------------------------------------------------------------
    // Machine guns and towing

    spawnBullet(owner, start, direction, tracer) {
        this.bullets.spawn(owner, start, direction, tracer);
    }

    towOf(vehicle) {
        return this.tows.find(t => t.tower === vehicle || t.towed === vehicle) || null;
    }

    // Host only: one tank asks a teammate for a tow. Bots say yes after
    // a moment; people get asked and must press 0 to agree.
    requestTow(from, to) {
        if (!this.authoritative || !from?.alive || !to?.alive || from === to) return false;
        if (from.team !== to.team || this.towOf(from) || this.towOf(to)) return false;
        if (from.position.distanceTo(to.position) > TOW_REACH) return false;
        this.pendingTows = this.pendingTows.filter(p => p.from !== from && p.to !== to);
        const pending = { from, to, expires: this.time + 10, autoAt: to.kind === "bot" ? this.time + 1 : Infinity };
        this.pendingTows.push(pending);
        this.emit("towRequest", from, to);
        return true;
    }

    acceptTow(vehicle) {
        if (!this.authoritative) return false;
        const pending = this.pendingTows.find(p => p.to === vehicle);
        if (!pending) return false;
        this.pendingTows = this.pendingTows.filter(p => p !== pending);
        if (!pending.from.alive || !vehicle.alive || this.towOf(pending.from) || this.towOf(vehicle)) return false;
        if (pending.from.position.distanceTo(vehicle.position) > TOW_REACH + 5) return false;
        this.linkTow(pending.from, vehicle);
        return true;
    }

    linkTow(tower, towed) {
        if (this.towOf(tower) || this.towOf(towed)) return;
        this.tows.push(new TowLink(this, tower, towed));
        this.emit("towStart", tower, towed);
    }

    unlinkTow(vehicle, reason = "released") {
        const link = this.towOf(vehicle);
        if (!link) return;
        link.dispose();
        this.tows = this.tows.filter(t => t !== link);
        this.emit("towEnd", link.tower, link.towed, reason);
    }

    updateTows() {
        for (const link of [...this.tows]) {
            link.update();
            if (!this.authoritative) continue;
            if (!link.tower.alive || !link.towed.alive) this.unlinkTow(link.tower, "destroyed");
            else if (link.gap > TOW_SNAP) this.unlinkTow(link.tower, "snapped");
        }
        if (!this.authoritative) return;
        for (const p of [...this.pendingTows]) {
            if (this.time >= p.autoAt) this.acceptTow(p.to);
            else if (this.time > p.expires) {
                this.pendingTows = this.pendingTows.filter(x => x !== p);
                this.emit("towDeclined", p.from, p.to);
            }
        }
    }

    dispose() {
        this.bullets.dispose();
        for (const link of this.tows) link.dispose();
        this.tows = [];
        for (let i = this.shells.length - 1; i >= 0; i--) this.removeShell(i);
        for (const vehicle of this.vehicles) {
            vehicle.dispose();
            if (vehicle.tossedTurret) this.scene.remove(vehicle.tossedTurret);
        }
        this.vehicles = [];
        for (const decal of this.effects.decals) decal.parent?.remove(decal);
        for (const p of this.effects.particles) this.scene.remove(p.sprite);
        for (const d of this.effects.debris) this.scene.remove(d.mesh);
        this.effects.decals = [];
        this.effects.particles = [];
        this.effects.debris = [];
        this.effects.emitters = [];
        this.listeners = {};
    }
}
