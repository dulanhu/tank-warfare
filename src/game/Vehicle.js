import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { resolveCircle } from "../systems/Collision.js";
import { getVehicleType, shellsOf } from "../vehicles/types.js";
import { Driveline, GROUND } from "./Driveline.js";
import { SPAWN_PROTECT_RADIUS, SPAWN_PROTECT_SECONDS } from "./rules.js";
import { MachineGun, EXTINGUISH_TIME, EXTINGUISH_COOLDOWN, CREW_REFILL_TIME, CREW_REFILL_COOLDOWN } from "./Equipment.js";

// One vehicle in the match (a T-54, an R3 T106 FA...): its model,
// engine, turret, gun, ammunition and the condition of every part and
// crew member. The player, bots and other players' vehicles all use this
// class; only who sets `controls` differs. The figures for each kind of
// vehicle are in src/vehicles/types.js.

const TILT_SMOOTHING = 8;
const WALL_STOP_THRESHOLD = 0.7;

// Parts the crew can patch up in the field, and how long it takes.
const REPAIRABLE = ["engine", "transmission", "trackL", "trackR", "barrel", "breech", "turretDrive"];
const REPAIR_TIME = 14;
// Rearming: sit still in a capture point your team holds and one round
// (or one machine-gun belt) comes aboard every few seconds (estimate).
const REARM_TIME = 4;
const REARM_STILL_SPEED = 0.3;
// Depth at which a floating hull lifts off the bottom, and how deep the
// hull then sits (estimates for the R3).
const FLOAT_DEPTH = 1.1;
const FLOAT_DRAFT = 1.1;
// Lateral grip a wheeled vehicle can use for turning (about 0.55 g).
const WHEEL_TURN_GRIP = 0.55 * 9.81;

let nextId = 1;

export class Vehicle {
    constructor(match, options) {
        this.match = match;
        this.world = match.world;
        this.id = options.id || `v${nextId++}`;
        this.type = getVehicleType(options.vehicle);
        this.armor = this.type.armor;
        this.name = options.name || this.type.name;
        this.team = options.team || 0;
        this.isPlayer = !!options.isPlayer;
        this.isRemote = !!options.isRemote;

        this.tank = new this.type.Model(match.world.scene, {
            paint: options.paint || (this.team === 0 ? "green" : "sand"),
            light: this.isPlayer
        });

        this.hull = this.tank.hull;
        this.hull.position.set(options.x || 0, 0, options.z || 0);
        this.hull.rotation.y = options.yaw || 0;
        this.hull.position.y = this.world.getHeightAt(this.hull.position.x, this.hull.position.z);

        this.drive = new Driveline(this.type.drive);
        this.turretYaw = 0;
        this.gunElevation = 0;

        this.controls = {
            throttle: 0,
            steer: 0,
            fire: false,
            aimPoint: null,
            superElevation: 0, // extra gun lift for the range set in the sight
            mgAimPoint: null,
            mgFire: false
        };
        this.mg = new MachineGun(this);
        // Field actions: timers run while in progress, then a cooldown.
        this.actions = { extTimer: 0, extCd: 0, crewTimer: 0, crewCd: 0 };
        this.rearm = { timer: 0, active: false };
        this.fireTime = 0;

        // Weapons. `loaded` holds the rounds ready to fire: one in the
        // T-54's gun, up to two in the R3's rifles.
        this.shells = shellsOf(this.type);
        this.selectedShell = this.shells[0];
        this.ammo = Object.fromEntries(this.type.shells.map(s => [s.shell.id, s.ammo]));
        this.loaded = [];
        this.loadingShell = this.shells[0];
        this.ammo[this.loadingShell.id] -= 1;
        this.reloadTimer = 3;
        this.reloadTime = this.type.reloadTime;
        this.fillAll = true;    // the first load at spawn fills every barrel
        this.sinceShot = 99;

        // Parts and crew, hp out of 100.
        this.allModules = [...this.armor.modules, ...this.armor.external];
        this.moduleOrder = this.allModules.map(m => m.id);
        this.modules = {};
        for (const m of this.allModules) {
            this.modules[m.id] = {
                id: m.id,
                name: m.name,
                crew: !!m.crew,
                ammo: !!m.ammo,
                fuel: !!m.fuel,
                hp: 100,
                repair: 0
            };
        }

        this.alive = true;
        this.fire = 0;          // seconds left burning
        this.destroyedBy = null;
        this.lastHitBy = null;
        this.frameCache = { stamp: -1 };
        // Safe from enemy fire until it leaves its start area or fires.
        this.spawnProtected = true;
        this.spawnPoint = { x: options.x || 0, z: options.z || 0 };
        this.kills = 0;
    }

    // ------------------------------------------------------------------
    // Frames for the armour model, refreshed at most once per update.

    frames() {
        const stamp = this.match.frameStamp;
        if (this.frameCache.stamp === stamp) return this.frameCache.frames;

        this.hull.updateMatrixWorld(true);
        const make = object => {
            const matrix = object.matrixWorld.clone();
            return {
                matrix,
                inverse: matrix.clone().invert(),
                normalMatrix: new THREE.Matrix3().getNormalMatrix(matrix)
            };
        };

        const frames = {
            hull: make(this.tank.hull),
            turret: make(this.tank.turret),
            gun: make(this.tank.gun),
            barrel: make(this.tank.barrel)
        };

        this.frameCache = { stamp, frames };
        return frames;
    }

    get position() {
        return this.hull.position;
    }

    get speed() {
        return this.drive.speed;
    }

    // Centre of the tank for distance checks.
    get centre() {
        return this.hull.position.clone().add(new THREE.Vector3(0, this.type.centreHeight, 0));
    }

    // ------------------------------------------------------------------
    // Crew and parts

    crewAlive(id) {
        return this.modules[id].hp > 0;
    }

    get loadedShell() {
        return this.loaded[0] || null;
    }

    get crewCount() {
        return ["driver", "gunner", "commander", "loader"].filter(id => this.crewAlive(id)).length;
    }

    working(id) {
        return this.modules[id].hp > 0;
    }

    // Applies damage and notes what changed in the hit report.
    damageModule(id, amount, report) {
        const module = this.modules[id];
        if (!module || module.hp <= 0 || !this.alive) return;

        const before = module.hp;
        module.hp = Math.max(0, module.hp - amount);
        module.repair = 0;

        let state = null;
        if (module.hp <= 0) state = module.crew ? "knocked out" : "destroyed";
        else if (before >= 50 && module.hp < 50 && !module.crew) state = "damaged";
        else if (module.crew && before - module.hp >= 20) state = "wounded";

        if (state && report) {
            const existing = report.events.find(e => e.id === id);
            if (existing) existing.state = state;
            else report.events.push({ id, name: module.name, state, crew: module.crew });
        }

        // One roll per shell for the ammunition and the fuel.
        if (module.ammo && amount >= 25 && !(report && report.ammoRolled)) {
            if (report) report.ammoRolled = true;
            this.ammoHit(report, module.hp <= 0 ? 0.6 : 0.25);
        }

        if (module.fuel && amount >= 20 && !this.fire && !(report && report.fuelRolled)) {
            if (report) report.fuelRolled = true;
            if (Math.random() >= 0.3) return;
            this.fire = 12;
            if (report) report.events.push({ id: "fire", name: "Fire", state: "started" });
        }
    }

    ammoHit(report, chance, random = Math.random) {
        if (!this.alive || this.detonated) return;
        if (random() < chance) {
            this.detonated = true;
            if (report) {
                report.events.push({ id: "ammoDetonation", name: "Ammunition", state: "detonated" });
                report.destroyed = true;
            }
        }
    }

    // Called after a hit has been worked out. Returns true if this hit
    // knocked the tank out.
    afterHit(report, attacker) {
        if (!this.alive) return false;
        this.lastHitBy = attacker || this.lastHitBy;

        if (this.detonated || this.crewCount < 2) {
            this.destroy(attacker, this.detonated ? "ammunition detonation" : "crew knocked out");
            report.destroyed = true;
            return true;
        }
        return false;
    }

    destroy(attacker, cause) {
        if (!this.alive) return;
        this.alive = false;
        this.destroyedBy = attacker || this.lastHitBy;
        this.destroyCause = cause;
        this.drive.speed = 0;
        this.tank.setDestroyed();
        this.match.onVehicleDestroyed(this, this.destroyedBy, cause);
    }

    // ------------------------------------------------------------------
    // Update

    updateProtection() {
        if (!this.spawnProtected) return;
        const p = this.hull.position;
        if (this.match.time > SPAWN_PROTECT_SECONDS ||
            Math.hypot(p.x - this.spawnPoint.x, p.z - this.spawnPoint.z) > SPAWN_PROTECT_RADIUS) {
            this.spawnProtected = false;
        }
    }

    update(dt) {
        this.updateProtection();
        if (!this.alive) {
            this.tank.speed = 0;
            this.tank.update(dt);
            return;
        }
        if (this.match.authoritative) this.updateWater(dt);
        if (!this.alive) return;

        // Tanks driven by another computer: follow the latest network state.
        if (this.isRemote) {
            if (this.match.authoritative) {
                this.updateRepairs(dt);
                this.updateActions(dt);
            }
            this.updateFire(dt);
            this.followNetState(dt);
            this.mg.update(dt);
            this.tank.update(dt);
            return;
        }

        this.updateRepairs(dt);
        this.updateRearm(dt);
        if (this.match.authoritative) this.updateActions(dt);
        this.updateFire(dt);
        if (!this.alive) return;

        this.updateMovement(dt);
        this.updateTurret(dt);
        this.mg.update(dt);
        this.updateReload(dt);

        if (this.controls.fire) {
            this.controls.fire = false;
            this.tryFire();
        }

        this.tank.update(dt);
    }

    // A T-54 can ford about 1.4 m of water. Deeper than that the engine
    // floods and the crew have to bail out. The R3 swims instead.
    updateWater(dt) {
        const p = this.hull.position;
        const depth = this.world.waterDepthAt?.(p.x, p.z) ?? 0;
        this.waterDepth = depth;
        if (this.type.amphibious) {
            this.drownTimer = 0;
            return;
        }
        if (depth > this.type.fordDepth) {
            this.drownTimer = (this.drownTimer || 0) + dt;
            if (this.drownTimer > 3) this.destroy(null, "drowned");
        } else {
            this.drownTimer = Math.max(0, (this.drownTimer || 0) - dt * 2);
        }
    }

    // ------------------------------------------------------------------
    // Field actions: fire extinguisher, crew replacement, towing.

    // Ask for an action. The host decides; others send the request.
    requestAction(name, target = null) {
        if (this.match.authoritative) return this.applyAction(name, target);
        this.match.emit("actionRequest", this, name, target);
        return true;
    }

    applyAction(name, target = null) {
        const a = this.actions;
        if (!this.alive) return false;
        switch (name) {
            case "ext":
                if (this.fire <= 0 || a.extCd > 0 || a.extTimer > 0 || this.crewCount === 0) return false;
                a.extTimer = EXTINGUISH_TIME;
                a.extCd = EXTINGUISH_COOLDOWN;
                this.match.emit("action", this, "ext");
                return true;
            case "crew":
                if (!this.canRefillCrew) return false;
                a.crewTimer = CREW_REFILL_TIME;
                this.match.emit("action", this, "crew");
                return true;
            case "tow":
                return this.match.requestTow(this, target);
            case "towAccept":
                return this.match.acceptTow(this);
            case "towEnd":
                this.match.unlinkTow(this, "released");
                return true;
        }
        return false;
    }

    // Inside a capture point that your team holds, with no enemy in it.
    get inFriendlyPoint() {
        const point = this.match.objectives?.pointAt(this.hull.position);
        return !!point && point.owner === this.team && Math.abs(point.progress) >= 1 && !point.contested;
    }

    get crewHurt() {
        return ["driver", "gunner", "commander", "loader"].some(id => this.modules[id].hp < 100);
    }

    get canRefillCrew() {
        const a = this.actions;
        return this.alive && a.crewCd <= 0 && a.crewTimer <= 0 && this.inFriendlyPoint && this.crewHurt;
    }

    // Rounds of each kind short of a full load, counting what is in the
    // gun or being loaded.
    ammoShort(shell) {
        const start = this.type.shells.find(s => s.shell === shell)?.ammo ?? 0;
        const aboard = this.ammo[shell.id] + this.loaded.filter(s => s === shell).length +
            (this.loadingShell === shell ? 1 : 0);
        return start - aboard;
    }

    get needsAmmo() {
        return this.shells.some(s => this.ammoShort(s) > 0) || this.mg.reserve < this.mg.spec.reserve;
    }

    // Sitting still in a point your team holds brings ammunition aboard:
    // a shell every REARM_TIME seconds, the kind you are shortest of
    // first, and a machine-gun belt alongside. The driver of a vehicle
    // keeps its ammunition count, so this runs on that computer.
    updateRearm(dt) {
        const r = this.rearm;
        const still = Math.abs(this.drive.speed) < REARM_STILL_SPEED;
        const can = still && this.crewCount > 0 && this.inFriendlyPoint && this.needsAmmo;
        if (!can) {
            r.timer = 0;
            r.active = false;
            return;
        }
        if (!r.active) {
            r.active = true;
            this.match.emit("rearmStart", this);
        }
        r.timer += dt;
        if (r.timer < REARM_TIME) return;
        r.timer -= REARM_TIME;

        let best = null;
        for (const shell of this.shells) {
            const short = this.ammoShort(shell);
            if (short > 0 && (!best || short > best.short)) best = { shell, short };
        }
        if (best) this.ammo[best.shell.id] += 1;
        const mg = this.mg;
        if (mg.reserve < mg.spec.reserve) mg.reserve = Math.min(mg.spec.reserve, mg.reserve + mg.spec.belt);
        if (best && !this.loadingShell) this.startReload();

        if (!this.needsAmmo) {
            r.active = false;
            r.timer = 0;
            this.match.emit("rearmDone", this);
        }
    }

    updateActions(dt) {
        const a = this.actions;
        a.extCd = Math.max(0, a.extCd - dt);
        a.crewCd = Math.max(0, a.crewCd - dt);

        if (a.extTimer > 0) {
            a.extTimer = Math.max(0, a.extTimer - dt);
            if (a.extTimer === 0) {
                this.fire = 0;
                this.match.emit("actionDone", this, "ext");
            }
        }

        if (a.crewTimer > 0) {
            if (!this.inFriendlyPoint) {
                a.crewTimer = 0;
                this.match.emit("actionCancelled", this, "crew");
            } else {
                a.crewTimer = Math.max(0, a.crewTimer - dt);
                if (a.crewTimer === 0) {
                    for (const id of ["driver", "gunner", "commander", "loader"]) this.modules[id].hp = 100;
                    a.crewCd = CREW_REFILL_COOLDOWN;
                    this.match.emit("actionDone", this, "crew");
                }
            }
        }

        // Bots put out fires themselves after a moment.
        this.fireTime = this.fire > 0 ? this.fireTime + dt : 0;
        if (this.kind === "bot" && this.fireTime > 1.5 + (this.id.length % 3) * 0.4) this.applyAction("ext");
    }

    updateRepairs(dt) {
        for (const id of REPAIRABLE) {
            const module = this.modules[id];
            if (module.hp > 0) continue;
            module.repair += dt;
            if (module.repair >= REPAIR_TIME) {
                module.hp = 35;
                module.repair = 0;
                this.match.onRepaired?.(this, module);
            }
        }
    }

    updateFire(dt) {
        if (this.fire <= 0) return;
        this.fire = Math.max(0, this.fire - dt);
        for (const id of ["driver", "gunner", "commander", "loader"]) {
            if (this.modules[id].hp > 0) this.modules[id].hp = Math.max(0, this.modules[id].hp - dt * 4);
        }
        this.modules.engine.hp = Math.max(0, this.modules.engine.hp - dt * 6);
        if (this.crewCount < 2 && this.match.authoritative) this.destroy(this.lastHitBy, "fire");
    }

    groundAt(x, z) {
        const terrain = this.world.terrain;
        if (!terrain) return GROUND.dirt;
        if ((this.world.waterDepthAt?.(x, z) ?? 0) > 0.35) return GROUND.water;
        if (terrain.roadDistance(x, z) < 4.2) return GROUND.road;
        if (terrain.groundAt) return GROUND[terrain.groundAt(x, z)] || GROUND.dirt;
        const masks = terrain.getMasks(x, z);
        if (masks.dune > 0.45) return GROUND.sand;
        if (masks.rock > 0.5) return GROUND.rock;
        return GROUND.dirt;
    }

    updateMovement(dt) {
        const hull = this.hull;
        const drive = this.drive;

        // Engine damage cuts power; a broken gearbox or a missing driver
        // stops the tank driving.
        const engine = this.modules.engine.hp;
        drive.powerFactor = engine <= 0 ? 0 : engine < 50 ? 0.55 : 1;
        const left = this.working("trackL");
        const right = this.working("trackR");
        drive.canDrive = (left || right) && this.working("transmission") && this.crewAlive("driver") && engine > 0;
        // With one track broken only the other one pulls: the tank can't
        // go straight and swings round the broken side.
        const oneTrack = left !== right;
        if (oneTrack) drive.powerFactor *= 0.45;

        // On a tow cable the tank is pulled, not driven; the tower is slowed.
        const towLink = this.match.towOf(this);
        const beingTowed = towLink?.towed === this;
        if (towLink && !beingTowed) drive.powerFactor *= 0.6;

        const throttle = drive.canDrive && !beingTowed ? this.controls.throttle : 0;
        const steer = this.crewAlive("driver") && engine > 0 && left && right && !beingTowed ? this.controls.steer : 0;

        const type = this.type;
        const wheeled = !!type.drive.wheeled;
        const swimming = type.amphibious && (this.waterDepth ?? 0) > FLOAT_DEPTH;
        this.swimming = swimming;
        const ground = this.groundAt(hull.position.x, hull.position.z);
        const slope = swimming ? 0 : Math.sin(-hull.rotation.x);
        drive.update(dt, throttle, slope, wheeled ? 0 : oneTrack ? 1 : Math.abs(steer), ground);

        // Afloat, the wheels only paddle: about 6 km/h at most.
        if (swimming && Math.abs(drive.speed) > type.swimSpeed) {
            const over = Math.abs(drive.speed) - type.swimSpeed;
            drive.speed -= Math.sign(drive.speed) * over * Math.min(1, dt * 8);
        }

        let turnRate = 0;
        if (wheeled) {
            // Front-wheel steering: the hull turns about a point beside
            // the rear axle, so it can't turn on the spot, and the tyres'
            // grip limits how hard it can turn at speed.
            const wheelSteer = this.crewAlive("driver") && !beingTowed ? this.controls.steer : 0;
            const angle = wheelSteer * type.maxSteer;
            const v = drive.speed;
            if (angle !== 0 && this.working("transmission")) {
                turnRate = Math.abs(v) / type.wheelbase * Math.tan(Math.abs(angle));
                turnRate = Math.min(turnRate, WHEEL_TURN_GRIP * ground.grip / Math.max(Math.abs(v), 0.1));
                if (swimming) turnRate = Math.min(turnRate, 0.25);
            }
            hull.rotation.y -= Math.sign(wheelSteer) * turnRate * Math.sign(v) * dt;
            this.tank.steerAngle = -angle;
        } else {
            if (steer !== 0) {
                const moving = Math.min(1, Math.abs(drive.speed) / 4);
                turnRate = THREE.MathUtils.lerp(type.pivot, type.turnRate, moving) * ground.steer;
                if (!this.working("transmission")) turnRate = 0;
            }
            const reverseSteer = drive.speed < -0.3 ? -1 : 1;
            hull.rotation.y -= steer * turnRate * reverseSteer * dt;
        }

        // One working track: it turns the hull about the stopped track.
        // A broken right track swings the tank to the right going forward.
        // Broken wheels on one side drag the R3 the same way, less hard.
        let travel = drive.speed;
        if (oneTrack) {
            const side = right ? 1 : -1; // +1: right track works, turns left
            const pull = wheeled ? 0.25 : 0.5;
            hull.rotation.y += side * drive.speed * pull / type.trackSpacing * dt;
            travel = drive.speed * (wheeled ? 0.75 : 0.5);
        }

        const forward = new THREE.Vector3(Math.sin(hull.rotation.y), 0, Math.cos(hull.rotation.y));
        const before = hull.position.clone();
        const intended = Math.abs(travel) * dt;

        hull.position.addScaledVector(forward, travel * dt);

        if (this.resolveCollisions(forward) && intended > 1e-5) {
            const moved = hull.position.clone().sub(before);
            moved.y = 0;
            const blocked = THREE.MathUtils.clamp(1 - moved.length() / intended, 0, 1);
            if (blocked > WALL_STOP_THRESHOLD) drive.speed = 0;
            else drive.speed *= 1 - Math.min(1, blocked * 3 * dt);
        }

        if (beingTowed) towLink.pull(dt);

        // The edge of the battle area stops the tank like a wall.
        const area = this.world.playArea;
        const edge = 4;
        const cx = THREE.MathUtils.clamp(hull.position.x, area.minX + edge, area.maxX - edge);
        const cz = THREE.MathUtils.clamp(hull.position.z, area.minZ + edge, area.maxZ - edge);
        if (cx !== hull.position.x || cz !== hull.position.z) {
            hull.position.x = cx;
            hull.position.z = cz;
            drive.speed *= 1 - Math.min(1, 4 * dt);
        }

        this.tank.speed = Math.abs(drive.speed) > 0.1 || wheeled ? drive.speed : steer * turnRate * 2;
        this.updateTilt(forward, dt);
    }

    resolveCollisions(forward) {
        const hull = this.hull;
        let collided = false;

        for (let pass = 0; pass < 3; pass++) {
            let pushed = false;

            const shape = this.type.collision;
            for (const offset of shape.offsets) {
                const cx = hull.position.x + forward.x * offset;
                const cz = hull.position.z + forward.z * offset;
                const push = resolveCircle(this.world.colliders, cx, cz, shape.radius);

                if (push.hit) {
                    hull.position.x += push.x;
                    hull.position.z += push.z;
                    pushed = collided = true;
                }
            }

            // Other tanks.
            for (const other of this.match.vehicles) {
                if (other === this) continue;
                const dx = hull.position.x - other.hull.position.x;
                const dz = hull.position.z - other.hull.position.z;
                const distance = Math.hypot(dx, dz);
                const min = shape.body + other.type.collision.body;
                if (distance < min && distance > 1e-4) {
                    const push = (min - distance) * (other.alive ? 0.5 : 1);
                    hull.position.x += dx / distance * push;
                    hull.position.z += dz / distance * push;
                    pushed = collided = true;
                }
            }

            if (!pushed) break;
        }

        return collided;
    }

    updateTilt(forward, dt) {
        const hull = this.hull;
        const p = hull.position;
        const height = (x, z) => this.world.getHeightAt(x, z);
        const side = new THREE.Vector3(forward.z, 0, -forward.x);

        const { halfLength, halfWidth } = this.type.collision;
        const front = height(p.x + forward.x * halfLength, p.z + forward.z * halfLength);
        const back = height(p.x - forward.x * halfLength, p.z - forward.z * halfLength);
        const sideA = height(p.x + side.x * halfWidth, p.z + side.z * halfWidth);
        const sideB = height(p.x - side.x * halfWidth, p.z - side.z * halfWidth);
        const centre = height(p.x, p.z);

        let targetPitch = -Math.atan2(front - back, halfLength * 2);
        let targetRoll = Math.atan2(sideA - sideB, halfWidth * 2);
        let y = Math.max(centre, (front + back + sideA + sideB) / 4);
        // A floating hull sits level in the water, with a slight bob.
        const waterLevel = this.world.terrain?.waterLevel;
        if (this.type.amphibious && waterLevel != null && y < waterLevel - FLOAT_DRAFT) {
            y = waterLevel - FLOAT_DRAFT + Math.sin(this.match.time * 1.7 + p.x) * 0.03;
            targetPitch = -Math.min(0.06, Math.abs(this.drive.speed) * 0.02);
            targetRoll = 0;
        }
        const smoothing = 1 - Math.exp(-TILT_SMOOTHING * dt);

        hull.rotation.x += (targetPitch - hull.rotation.x) * smoothing;
        hull.rotation.z += (targetRoll - hull.rotation.z) * smoothing;
        p.y = y;
    }

    updateTurret(dt) {
        const aim = this.controls.aimPoint;
        if (!aim || !this.crewAlive("gunner")) return;

        const pivot = new THREE.Vector3();
        this.tank.gun.getWorldPosition(pivot);
        const hullQuaternion = new THREE.Quaternion();
        this.hull.getWorldQuaternion(hullQuaternion);
        const local = aim.clone().sub(pivot).applyQuaternion(hullQuaternion.invert());

        const desiredYaw = Math.atan2(local.x, local.z);
        const desiredElevation = Math.atan2(local.y, Math.hypot(local.x, local.z)) + (this.controls.superElevation || 0);

        const traverse = this.working("turretDrive") && this.modules.engine.hp > 0
            ? this.type.turretSpeed : this.type.manualTurretSpeed;

        this.turretYaw = angleTowards(this.turretYaw, desiredYaw, traverse * dt);
        const clamped = THREE.MathUtils.clamp(desiredElevation, this.tank.minGunElevation, this.tank.maxGunElevation);
        this.gunElevation = angleTowards(this.gunElevation, clamped, this.type.gunSpeed * dt);

        this.tank.turret.rotation.y = this.turretYaw;
        this.tank.setGunElevation(this.gunElevation);
    }

    // ------------------------------------------------------------------
    // Weapons

    get canFire() {
        return this.alive && this.loaded.length > 0 && this.sinceShot >= this.type.clipInterval &&
            this.working("barrel") && this.working("breech") && this.crewAlive("gunner") &&
            this.match.graceLeft <= 0;
    }

    selectShell(index) {
        const shell = this.shells[index];
        if (!shell || shell === this.selectedShell) return;
        this.selectedShell = shell;

        // A single gun is unloaded and reloaded with the new round. Twin
        // rifles keep what is in them; the next reload uses the new round.
        if (this.type.clip === 1 && this.loaded[0] && this.loaded[0] !== shell && this.ammo[shell.id] > 0) {
            this.ammo[this.loaded[0].id] += 1;
            this.loaded = [];
            if (this.loadingShell) this.ammo[this.loadingShell.id] += 1;
            this.loadingShell = null;
            this.startReload();
        }
    }

    startReload() {
        if (this.loadingShell || this.loaded.length >= this.type.clip) return;
        const shell = this.ammo[this.selectedShell.id] > 0
            ? this.selectedShell
            : this.shells.find(s => this.ammo[s.id] > 0);

        if (!shell) {
            this.loadingShell = null;
            return;
        }

        this.ammo[shell.id] -= 1;
        this.loadingShell = shell;
        // Without the loader, the commander loads, more slowly.
        const time = this.type.reloadTime;
        this.reloadTime = this.crewAlive("loader") ? time : time * 1.6;
        this.reloadTimer = this.reloadTime;
    }

    updateReload(dt) {
        this.sinceShot += dt;
        if (!this.loadingShell) return;
        if (!this.crewAlive("loader") && !this.crewAlive("commander")) return;

        this.reloadTimer = Math.max(0, this.reloadTimer - dt);
        if (this.reloadTimer === 0) {
            this.loaded.push(this.loadingShell);
            this.loadingShell = null;
            if (this.fillAll) {
                // At spawn every barrel starts loaded.
                while (this.loaded.length < this.type.clip) {
                    const shell = this.ammo[this.selectedShell.id] > 0 ? this.selectedShell
                        : this.shells.find(s => this.ammo[s.id] > 0);
                    if (!shell) break;
                    this.ammo[shell.id] -= 1;
                    this.loaded.push(shell);
                }
                this.fillAll = false;
            }
            this.startReload();
        }
    }

    tryFire() {
        if (!this.canFire) return false;
        const shell = this.loaded.shift();
        this.spawnProtected = false;
        this.sinceShot = 0;

        const start = this.tank.getMuzzlePosition();
        const direction = this.tank.getShotDirection();
        this.match.spawnShell(this, shell, start, direction);

        this.tank.fireEffect();
        // A recoilless rifle hardly moves the hull; the T-54 rocks back.
        this.hull.rotation.x -= this.type.clip > 1 ? 0.004 : 0.03;
        this.startReload();
        return true;
    }

    // ------------------------------------------------------------------
    // Network

    // A compact copy of where the tank is and where its gun points.
    netState() {
        const h = this.hull;
        return [
            round(h.position.x, 100), round(h.position.y, 100), round(h.position.z, 100),
            round(h.rotation.x, 1000), round(h.rotation.y, 1000), round(h.rotation.z, 1000),
            round(this.turretYaw, 1000), round(this.gunElevation, 1000), round(this.drive.speed, 100),
            round(this.mg.yaw, 1000), round(this.mg.pitch, 1000), this.mg.firing ? 1 : 0
        ];
    }

    setNetState(state, snap = false) {
        this.netTarget = state;
        if (snap || !this.hadNetState) {
            this.hadNetState = true;
            this.followNetState(1, true);
        }
    }

    followNetState(dt, snap = false) {
        const s = this.netTarget;
        if (!s) return;
        const k = snap ? 1 : 1 - Math.exp(-dt * 14);
        const h = this.hull;
        // Carry on a little with the last known speed between updates.
        const lead = snap ? 0 : s[8] * dt;
        h.position.x += (s[0] + Math.sin(s[4]) * lead - h.position.x) * k;
        h.position.y += (s[1] - h.position.y) * k;
        h.position.z += (s[2] + Math.cos(s[4]) * lead - h.position.z) * k;
        h.rotation.x += angleDiff(s[3], h.rotation.x) * k;
        h.rotation.y += angleDiff(s[4], h.rotation.y) * k;
        h.rotation.z += angleDiff(s[5], h.rotation.z) * k;
        this.turretYaw += angleDiff(s[6], this.turretYaw) * k;
        this.gunElevation += (s[7] - this.gunElevation) * k;
        this.drive.speed = s[8];
        this.tank.speed = s[8];
        this.tank.turret.rotation.y = this.turretYaw;
        this.tank.setGunElevation(this.gunElevation);
        if (s.length >= 12) {
            this.mg.yaw += angleDiff(s[9], this.mg.yaw) * k;
            this.mg.pitch += (s[10] - this.mg.pitch) * k;
            this.mg.firing = s[11] > 0;
        }
    }

    // Damage state, so every computer shows the same broken parts.
    netDamage() {
        const a = this.actions;
        return [this.moduleOrder.map(id => Math.round(this.modules[id].hp)), Math.ceil(this.fire),
            [a.extTimer, a.extCd, a.crewTimer, a.crewCd].map(x => round(x, 10))];
    }

    setNetDamage(data) {
        const [hp, fire, actions] = data;
        if (Array.isArray(actions) && actions.length === 4) {
            [this.actions.extTimer, this.actions.extCd, this.actions.crewTimer, this.actions.crewCd] = actions;
        }
        this.moduleOrder.forEach((id, i) => {
            const m = this.modules[id];
            if (m.hp > 0 && hp[i] <= 0) m.repair = 0;
            m.hp = hp[i];
        });
        this.fire = fire;
    }

    // ------------------------------------------------------------------

    dispose() {
        this.world.scene.remove(this.hull);
    }
}

function round(value, scale) {
    return Math.round(value * scale) / scale;
}

function angleDiff(target, current) {
    return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

function angleTowards(current, target, maxStep) {
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + THREE.MathUtils.clamp(difference, -maxStep, maxStep);
}
