import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { Tank3D } from "../entities/Tank3D.js";
import { resolveCircle } from "../systems/Collision.js";
import { SHELL_TYPES, RELOAD_TIME } from "../weapons/Ballistics.js";
import { MODULES, EXTERNAL_MODULES } from "../combat/T54Armor.js";
import { Driveline, GROUND } from "./Driveline.js";

const FORD_DEPTH = 1.4;
import { SPAWN_PROTECT_RADIUS, SPAWN_PROTECT_SECONDS } from "./rules.js";
import { MachineGun, EXTINGUISH_TIME, EXTINGUISH_COOLDOWN, CREW_REFILL_TIME, CREW_REFILL_COOLDOWN } from "./Equipment.js";

// One T-54 in the match: its model, engine, turret, gun, ammunition and
// the condition of every part and crew member. The player, bots and
// other players' tanks all use this class; only who sets `controls`
// differs.

const TURRET_SPEED = THREE.MathUtils.degToRad(16);  // electric drive
const MANUAL_TURRET_SPEED = THREE.MathUtils.degToRad(4);
const GUN_SPEED = THREE.MathUtils.degToRad(4.5);

const PIVOT_TURN_RATE = 0.36;   // rad/s turning on the spot
const DRIVING_TURN_RATE = 0.55; // rad/s at speed

const TANK_COLLISION_RADIUS = 1.9;
const TANK_COLLISION_OFFSETS = [-1.6, 0, 1.6];
const TANK_HALF_LENGTH = 2.6;
const TANK_HALF_WIDTH = 1.7;
const TILT_SMOOTHING = 8;
const WALL_STOP_THRESHOLD = 0.7;

// Parts the crew can patch up in the field, and how long it takes.
// Distance between the centres of the two tracks (T-54: 2.64 m).
const TRACK_SPACING = 2.64;
const REPAIRABLE = ["engine", "transmission", "trackL", "trackR", "barrel", "breech", "turretDrive"];
const REPAIR_TIME = 14;

const ALL_MODULES = [...MODULES, ...EXTERNAL_MODULES];
const MODULE_ORDER = ALL_MODULES.map(m => m.id);

let nextId = 1;

export class Vehicle {
    constructor(match, options) {
        this.match = match;
        this.world = match.world;
        this.id = options.id || `v${nextId++}`;
        this.name = options.name || "T-54";
        this.team = options.team || 0;
        this.isPlayer = !!options.isPlayer;
        this.isRemote = !!options.isRemote;

        this.tank = new Tank3D(match.world.scene, {
            paint: options.paint || (this.team === 0 ? "green" : "sand"),
            light: this.isPlayer
        });

        this.hull = this.tank.hull;
        this.hull.position.set(options.x || 0, 0, options.z || 0);
        this.hull.rotation.y = options.yaw || 0;
        this.hull.position.y = this.world.getHeightAt(this.hull.position.x, this.hull.position.z);

        this.drive = new Driveline();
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
        this.fireTime = 0;

        // Weapons.
        this.selectedShell = SHELL_TYPES[0];
        this.ammo = Object.fromEntries(SHELL_TYPES.map(s => [s.id, s.ammo]));
        this.loadedShell = null;
        this.loadingShell = SHELL_TYPES[0];
        this.ammo[this.loadingShell.id] -= 1;
        this.reloadTimer = 3;
        this.reloadTime = RELOAD_TIME;

        // Parts and crew, hp out of 100.
        this.modules = {};
        for (const m of ALL_MODULES) {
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
        return this.hull.position.clone().add(new THREE.Vector3(0, 1.3, 0));
    }

    // ------------------------------------------------------------------
    // Crew and parts

    crewAlive(id) {
        return this.modules[id].hp > 0;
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
    // floods and the crew have to bail out.
    updateWater(dt) {
        const p = this.hull.position;
        const depth = this.world.waterDepthAt?.(p.x, p.z) ?? 0;
        this.waterDepth = depth;
        if (depth > FORD_DEPTH) {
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

        const ground = this.groundAt(hull.position.x, hull.position.z);
        const slope = Math.sin(-hull.rotation.x);
        drive.update(dt, throttle, slope, oneTrack ? 1 : Math.abs(steer), ground);

        let turnRate = 0;
        if (steer !== 0) {
            const moving = Math.min(1, Math.abs(drive.speed) / 4);
            turnRate = THREE.MathUtils.lerp(PIVOT_TURN_RATE, DRIVING_TURN_RATE, moving) * ground.steer;
            if (!this.working("transmission")) turnRate = 0;
        }
        const reverseSteer = drive.speed < -0.3 ? -1 : 1;
        hull.rotation.y -= steer * turnRate * reverseSteer * dt;

        // One working track: it turns the hull about the stopped track.
        // A broken right track swings the tank to the right going forward.
        let travel = drive.speed;
        if (oneTrack) {
            const side = right ? 1 : -1; // +1: right track works, turns left
            hull.rotation.y += side * drive.speed * 0.5 / TRACK_SPACING * dt;
            travel = drive.speed * 0.5;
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

        this.tank.speed = Math.abs(drive.speed) > 0.1 ? drive.speed : steer * turnRate * 2;
        this.updateTilt(forward, dt);
    }

    resolveCollisions(forward) {
        const hull = this.hull;
        let collided = false;

        for (let pass = 0; pass < 3; pass++) {
            let pushed = false;

            for (const offset of TANK_COLLISION_OFFSETS) {
                const cx = hull.position.x + forward.x * offset;
                const cz = hull.position.z + forward.z * offset;
                const push = resolveCircle(this.world.colliders, cx, cz, TANK_COLLISION_RADIUS);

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
                const min = 3.6;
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

        const front = height(p.x + forward.x * TANK_HALF_LENGTH, p.z + forward.z * TANK_HALF_LENGTH);
        const back = height(p.x - forward.x * TANK_HALF_LENGTH, p.z - forward.z * TANK_HALF_LENGTH);
        const sideA = height(p.x + side.x * TANK_HALF_WIDTH, p.z + side.z * TANK_HALF_WIDTH);
        const sideB = height(p.x - side.x * TANK_HALF_WIDTH, p.z - side.z * TANK_HALF_WIDTH);
        const centre = height(p.x, p.z);

        const targetPitch = -Math.atan2(front - back, TANK_HALF_LENGTH * 2);
        const targetRoll = Math.atan2(sideA - sideB, TANK_HALF_WIDTH * 2);
        const smoothing = 1 - Math.exp(-TILT_SMOOTHING * dt);

        hull.rotation.x += (targetPitch - hull.rotation.x) * smoothing;
        hull.rotation.z += (targetRoll - hull.rotation.z) * smoothing;
        p.y = Math.max(centre, (front + back + sideA + sideB) / 4);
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
            ? TURRET_SPEED : MANUAL_TURRET_SPEED;

        this.turretYaw = angleTowards(this.turretYaw, desiredYaw, traverse * dt);
        const clamped = THREE.MathUtils.clamp(desiredElevation, this.tank.minGunElevation, this.tank.maxGunElevation);
        this.gunElevation = angleTowards(this.gunElevation, clamped, GUN_SPEED * dt);

        this.tank.turret.rotation.y = this.turretYaw;
        this.tank.setGunElevation(this.gunElevation);
    }

    // ------------------------------------------------------------------
    // Weapons

    get canFire() {
        return this.alive && !!this.loadedShell && this.working("barrel") &&
            this.working("breech") && this.crewAlive("gunner") && this.match.graceLeft <= 0;
    }

    selectShell(index) {
        const shell = SHELL_TYPES[index];
        if (!shell || shell === this.selectedShell) return;
        this.selectedShell = shell;

        if (this.loadedShell && this.loadedShell !== shell && this.ammo[shell.id] > 0) {
            this.ammo[this.loadedShell.id] += 1;
            this.loadedShell = null;
            this.startReload();
        }
    }

    startReload() {
        const shell = this.ammo[this.selectedShell.id] > 0
            ? this.selectedShell
            : SHELL_TYPES.find(s => this.ammo[s.id] > 0);

        if (!shell) {
            this.loadingShell = null;
            return;
        }

        this.ammo[shell.id] -= 1;
        this.loadingShell = shell;
        // Without the loader, the commander loads, more slowly.
        this.reloadTime = this.crewAlive("loader") ? RELOAD_TIME : RELOAD_TIME * 1.6;
        this.reloadTimer = this.reloadTime;
    }

    updateReload(dt) {
        if (!this.loadingShell) return;
        if (!this.crewAlive("loader") && !this.crewAlive("commander")) return;

        this.reloadTimer = Math.max(0, this.reloadTimer - dt);
        if (this.reloadTimer === 0) {
            this.loadedShell = this.loadingShell;
            this.loadingShell = null;
        }
    }

    tryFire() {
        if (!this.canFire) return false;
        const shell = this.loadedShell;
        this.loadedShell = null;
        this.spawnProtected = false;

        const start = this.tank.getMuzzlePosition();
        const direction = this.tank.getShotDirection();
        this.match.spawnShell(this, shell, start, direction);

        this.tank.fireEffect();
        this.hull.rotation.x -= 0.03;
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
        return [MODULE_ORDER.map(id => Math.round(this.modules[id].hp)), Math.ceil(this.fire),
            [a.extTimer, a.extCd, a.crewTimer, a.crewCd].map(x => round(x, 10))];
    }

    setNetDamage(data) {
        const [hp, fire, actions] = data;
        if (Array.isArray(actions) && actions.length === 4) {
            [this.actions.extTimer, this.actions.extCd, this.actions.crewTimer, this.actions.crewCd] = actions;
        }
        MODULE_ORDER.forEach((id, i) => {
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
