import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { raycastSegment } from "../systems/Collision.js";
import { ballisticsAt } from "../weapons/Ballistics.js";

// A computer-driven vehicle (any type). It heads for a capture point, steers around
// buildings and rocks, stops to fight when it sees an enemy, aims for
// the weak spots its skill allows and fires when the gun is on target.

// Banks too tall to drive over. Joined banks form one chain, and a bot
// whose way is blocked by one drives round the nearer end of its chain.
const chainCache = new WeakMap();
function tallChains(layout) {
    if (chainCache.has(layout)) return chainCache.get(layout);
    const tall = (layout.BERMS || []).filter(b => b.h >= 3).map(b => [{ x: b.ax, z: b.az }, { x: b.bx, z: b.bz }]);
    const same = (p, q) => Math.hypot(p.x - q.x, p.z - q.z) < 0.5;
    const chains = [];
    for (const seg of tall) {
        const chain = chains.find(c => c.segments.some(s => s.some(p => seg.some(q => same(p, q)))));
        if (chain) chain.segments.push(seg); else chains.push({ segments: [seg] });
    }
    for (const c of chains) {
        const points = c.segments.flat();
        c.ends = points.filter(p => points.filter(q => same(p, q)).length === 1);
        c.centre = {
            x: points.reduce((t, p) => t + p.x, 0) / points.length,
            z: points.reduce((t, p) => t + p.z, 0) / points.length
        };
    }
    chainCache.set(layout, chains);
    return chains;
}

function segmentsCross(p, q, a, b) {
    const cross = (o, u, w) => (u.x - o.x) * (w.z - o.z) - (u.z - o.z) * (w.x - o.x);
    const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b);
    return d1 * d2 < 0 && d3 * d4 < 0;
}

// Where to drive first so the way to the goal goes round a tall bank.
function detourAround(layout, from, to) {
    for (const chain of tallChains(layout)) {
        if (!chain.segments.some(([a, b]) => segmentsCross(from, to, a, b))) continue;
        let best = null;
        let bestCost = Infinity;
        for (const end of chain.ends) {
            const cost = Math.hypot(end.x - from.x, end.z - from.z) + Math.hypot(to.x - end.x, to.z - end.z);
            if (cost < bestCost) { bestCost = cost; best = end; }
        }
        if (!best) continue;
        const ox = best.x - chain.centre.x;
        const oz = best.z - chain.centre.z;
        const len = Math.hypot(ox, oz) || 1;
        return new THREE.Vector3(best.x + ox / len * 18, 0, best.z + oz / len * 18);
    }
    return null;
}

export const BOT_SKILL = {
    easy: { spot: 450, aimError: 2.2, reaction: 2.2, weakSpots: 0.1, settle: 1.6 },
    normal: { spot: 700, aimError: 1.1, reaction: 1.3, weakSpots: 0.45, settle: 0.9 },
    hard: { spot: 950, aimError: 0.5, reaction: 0.7, weakSpots: 0.8, settle: 0.5 }
};

// Points to aim at on an enemy, in its hull frame, come from its type:
// the middle of the vehicle, and spots that tend to penetrate.
const AIM_CENTRE = new THREE.Vector3(0, 1.2, 0);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

export class Bot {
    constructor(match, vehicle, objectives, skill = "normal", random = Math.random, lane = 0) {
        this.match = match;
        this.vehicle = vehicle;
        this.objectives = objectives;
        this.skill = BOT_SKILL[skill] || BOT_SKILL.normal;
        this.random = random;

        this.goal = null;
        this.goalPoint = null;
        this.thinkTimer = random() * 0.5;
        this.target = null;
        this.targetSeenFor = 0;
        this.aimLocal = AIM_CENTRE.clone();
        this.aimJitter = new THREE.Vector3();
        this.stuckTimer = 0;
        this.reverseTimer = 0;
        this.reverseSteer = 1;
        this.wanderOffset = new THREE.Vector2((random() - 0.5) * 14, (random() - 0.5) * 14);
        this.avoidSide = random() < 0.5 ? -1 : 1;
        this.lastSeen = new THREE.Vector3();
        // Each bot leans towards one capture point so a team spreads out.
        this.lane = lane;
        this.holdTimer = 0;
        this.pushTimer = 0;
        // Route to the goal: corners to drive through.
        this.path = null;
        this.pathIndex = 0;
        this.pathGoal = null;
        this.replanTimer = random() * 2;
    }

    update(dt) {
        const v = this.vehicle;
        if (!v.alive) return;

        this.thinkTimer -= dt;
        if (this.thinkTimer <= 0) {
            this.thinkTimer = 0.4 + this.random() * 0.2;
            this.think();
        }

        this.updateAim(dt);
        this.updateDriving(dt);
    }

    // --- Decisions ------------------------------------------------------

    think() {
        const v = this.vehicle;

        // Choose a capture point: the nearest one our team does not hold,
        // or the nearest of ours that is being taken.
        const points = this.objectives.points;
        let best = null;
        let bestScore = Infinity;
        for (const p of points) {
            const d = Math.hypot(p.x - v.position.x, p.z - v.position.z);
            let score = d;
            if (p.owner === v.team && !p.contested && p.counts[1 - v.team] === 0) score += 900;
            if (p.contested) score -= 120;
            if (points.indexOf(p) !== this.lane % points.length) score += 260;
            score += this.random() * 60;
            if (score < bestScore) {
                bestScore = score;
                best = p;
            }
        }
        if (best !== this.goal) {
            this.goal = best;
            this.wanderOffset.set((this.random() - 0.5) * best.r, (this.random() - 0.5) * best.r);
        }
        this.goalPoint = new THREE.Vector3(best.x + this.wanderOffset.x, 0, best.z + this.wanderOffset.y);

        // Look for the closest enemy we can see.
        let seen = null;
        let seenDistance = this.skill.spot;
        const eye = v.centre.add(_a.set(0, 1.0, 0));
        for (const other of this.match.vehicles) {
            if (other.team === v.team || !other.alive) continue;
            const d = other.position.distanceTo(v.position);
            if (d > seenDistance) continue;
            if (!this.canSee(eye, other)) continue;
            seen = other;
            seenDistance = d;
        }

        if (seen !== this.target) {
            this.target = seen;
            this.targetSeenFor = 0;
            this.pickAimSpot();
        }
        if (seen) this.lastSeen.copy(seen.position);
    }

    canSee(eye, other) {
        const to = other.centre;
        if (raycastSegment(this.match.world.colliders, eye, to, "sight")) return false;
        if (this.match.world.crushables?.blocksSight(eye, to)) return false;
        // Check the ground in between.
        const steps = Math.ceil(eye.distanceTo(to) / 12);
        for (let i = 1; i < steps; i++) {
            _b.lerpVectors(eye, to, i / steps);
            if (_b.y < this.match.heightAt(_b.x, _b.z) + 0.3) return false;
        }
        return true;
    }

    pickAimSpot() {
        const aim = this.target?.type?.aim;
        if (aim && this.random() < this.skill.weakSpots) {
            this.aimLocal.fromArray(aim.weak[Math.floor(this.random() * aim.weak.length)]);
        } else if (aim) {
            this.aimLocal.fromArray(aim.centre);
        } else {
            this.aimLocal.copy(AIM_CENTRE);
        }
        const e = this.skill.aimError;
        this.aimJitter.set((this.random() - 0.5) * e, (this.random() - 0.5) * e * 0.7, (this.random() - 0.5) * e);
    }

    // --- Gun ----------------------------------------------------------------

    updateAim(dt) {
        const v = this.vehicle;
        const target = this.target;

        if (!target || !target.alive) {
            // Point the gun where we are heading.
            const ahead = _a.set(Math.sin(v.hull.rotation.y), 0, Math.cos(v.hull.rotation.y));
            v.controls.aimPoint = v.position.clone().addScaledVector(ahead, 60).setY(v.position.y + 2);
            return;
        }

        this.targetSeenFor += dt;
        target.hull.updateMatrixWorld(true);
        const aim = this.aimLocal.clone().add(this.aimJitter).applyMatrix4(target.hull.matrixWorld);

        // Lead a moving target and lift the gun for the drop.
        const range = v.position.distanceTo(aim);
        const shell = v.loadedShell || v.loadingShell || v.selectedShell;
        const ballistics = ballisticsAt(shell, range);
        const heading = _b.set(Math.sin(target.hull.rotation.y), 0, Math.cos(target.hull.rotation.y));
        aim.addScaledVector(heading, target.speed * ballistics.time);
        aim.y += Math.tan(ballistics.angle) * range;
        v.controls.aimPoint = aim;

        // Fire once the gun has settled on the target.
        if (this.targetSeenFor < this.skill.reaction || !v.canFire) return;
        const muzzle = v.tank.getMuzzlePosition();
        const direction = v.tank.getShotDirection();
        const wanted = aim.clone().sub(muzzle).normalize();
        const error = direction.angleTo(wanted);
        const tolerance = Math.max(0.0015, 1.4 / Math.max(range, 1) * 0.5);
        if (error < tolerance && Math.abs(v.speed) < 3) {
            // Don't shoot through our own team.
            if (this.friendlyInWay(muzzle, aim)) return;
            v.controls.fire = true;
            this.targetSeenFor = this.skill.reaction - this.skill.settle;
            this.pickAimSpot();
        }
    }

    friendlyInWay(from, to) {
        const dir = to.clone().sub(from);
        const length = dir.length();
        dir.normalize();
        for (const other of this.match.vehicles) {
            if (other === this.vehicle || other.team !== this.vehicle.team || !other.alive) continue;
            const rel = other.centre.sub(from);
            const along = rel.dot(dir);
            if (along < 0 || along > length) continue;
            if (rel.lengthSq() - along * along < 9) return true;
        }
        return false;
    }

    // --- Driving -------------------------------------------------------------

    updateDriving(dt) {
        const v = this.vehicle;
        const controls = v.controls;

        if (this.reverseTimer > 0) {
            this.reverseTimer -= dt;
            controls.throttle = -1;
            controls.steer = this.reverseSteer;
            return;
        }

        // Fighting: hold still while the target is in view and we are
        // not far from the point we want.
        let goal = this.goalPoint;
        if (!goal) {
            controls.throttle = 0;
            controls.steer = 0;
            return;
        }
        const distance = Math.hypot(goal.x - v.position.x, goal.z - v.position.z);
        const steerPoint = this.nextWaypoint(goal, dt);
        const toGoal = _a.set(steerPoint.x - v.position.x, 0, steerPoint.z - v.position.z);
        const fighting = this.target && this.target.alive;
        const onPoint = this.goal && Math.hypot(v.position.x - this.goal.x, v.position.z - this.goal.z) < this.goal.r * 0.8;

        // Stop to shoot when the gun is (nearly) loaded; drive on while
        // reloading. If a gunfight drags on with nobody winning, push on
        // towards the point for a while.
        if (this.pushTimer > 0) this.pushTimer -= dt;
        const ready = !!v.loadedShell || v.reloadTimer < 1.5;
        const holdHere = onPoint || distance < 30;
        const stopToFight = fighting && this.pushTimer <= 0 && (ready || holdHere);
        if (stopToFight && !onPoint) {
            this.holdTimer += dt;
            if (this.holdTimer > 22) {
                this.holdTimer = 0;
                this.pushTimer = 7 + this.random() * 4;
            }
        } else if (!fighting) {
            this.holdTimer = Math.max(0, this.holdTimer - dt);
        }

        if (stopToFight || (onPoint && distance < 6)) {
            controls.throttle = 0;
            controls.steer = 0;
            // Turn the hull a little towards the threat so the front armour
            // faces it. Wheeled vehicles can't turn on the spot.
            if (fighting && !v.type.drive.wheeled) {
                const toEnemy = Math.atan2(this.target.position.x - v.position.x, this.target.position.z - v.position.z);
                const diff = wrap(toEnemy - v.hull.rotation.y);
                const angled = wrap(diff - Math.sign(diff || 1) * 0.5);
                if (Math.abs(angled) > 0.25 && Math.abs(diff) > 0.6) controls.steer = -Math.sign(angled);
            }
            this.stuckTimer = 0;
            return;
        }

        // Steer to the goal, around obstacles.
        let desired = Math.atan2(toGoal.x, toGoal.z);
        const blocked = this.blockedAhead(desired, 14);
        if (blocked) {
            let found = false;
            for (const step of [0.5, 1.0, 1.5, 2.1]) {
                for (const side of [this.avoidSide, -this.avoidSide]) {
                    const candidate = desired + step * side;
                    if (!this.blockedAhead(candidate, 14)) {
                        desired = candidate;
                        found = true;
                        break;
                    }
                }
                if (found) break;
            }
        }

        const diff = wrap(desired - v.hull.rotation.y);
        controls.steer = THREE.MathUtils.clamp(-diff * 2, -1, 1);
        controls.throttle = Math.abs(diff) > 1.2 ? 0.25 : distance < 25 ? 0.5 : 1;
        // A fast wheeled vehicle slows down for bends it can't take at speed.
        if (v.type.drive.wheeled) {
            const limit = Math.abs(diff) > 0.6 ? 7 : Math.abs(diff) > 0.25 ? 12 : 20;
            if (v.speed > limit) controls.throttle = 0;
        }

        // Unstick.
        if (Math.abs(v.speed) < 0.6 && controls.throttle > 0) {
            this.stuckTimer += dt;
            if (this.stuckTimer > 2.5) {
                this.stuckTimer = 0;
                this.reverseTimer = 2 + this.random() * 1.5;
                this.reverseSteer = this.random() < 0.5 ? -1 : 1;
                this.avoidSide = -this.avoidSide;
                this.replanTimer = 0;
            }
        } else {
            this.stuckTimer = Math.max(0, this.stuckTimer - dt);
        }
    }

    // The point to steer for: the next corner of the route to the goal.
    // The route is found again every few seconds, when the goal moves or
    // after getting stuck.
    nextWaypoint(goal, dt) {
        const v = this.vehicle;
        const world = this.match.world;
        this.replanTimer -= dt;
        const moved = !this.pathGoal || Math.hypot(goal.x - this.pathGoal.x, goal.z - this.pathGoal.z) > 12;
        if (world.getNav && (moved || this.replanTimer <= 0)) {
            this.replanTimer = 3 + this.random() * 1.5;
            this.pathGoal = { x: goal.x, z: goal.z };
            this.path = world.getNav().findPath(v.position.x, v.position.z, goal.x, goal.z);
            this.pathIndex = 0;
        }
        if (this.path) {
            while (this.pathIndex < this.path.length - 1) {
                const p = this.path[this.pathIndex];
                if (Math.hypot(p.x - v.position.x, p.z - v.position.z) > 9) break;
                this.pathIndex++;
            }
            return this.path[this.pathIndex];
        }
        return detourAround(world.layout, v.position, goal) || goal;
    }

    blockedAhead(heading, distance) {
        const v = this.vehicle;
        const start = _a.set(v.position.x, v.position.y + 1.0, v.position.z);
        const dir = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
        const side = new THREE.Vector3(dir.z, 0, -dir.x);
        for (const offset of [-1.5, 0, 1.5]) {
            const a = start.clone().addScaledVector(side, offset).addScaledVector(dir, 3);
            const b = a.clone().addScaledVector(dir, distance);
            const hit = raycastSegment(this.match.world.colliders, a, b, "drive");
            if (hit) return true;
            // Steep ground.
            const gy = this.match.heightAt(b.x, b.z);
            if (gy - v.position.y > distance * 0.45) return true;
        }
        for (const other of this.match.vehicles) {
            if (other === v) continue;
            const rel = _b.set(other.position.x - v.position.x, 0, other.position.z - v.position.z);
            const along = rel.dot(dir);
            if (along > 0 && along < distance + 3 && rel.lengthSq() - along * along < 12) return true;
        }
        return false;
    }
}

function wrap(angle) {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}
