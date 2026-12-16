// Engine, gearbox and ground model. The T-54's figures are below; other
// vehicles pass their own spec (see src/vehicles).
//
// Public figures for the real tank: combat weight about 36 t, V-54
// diesel of 520 hp (388 kW) at 2000 rpm, five forward gears and one
// reverse, top speed about 48 km/h on a road. The gear speeds, shift
// time and ground resistances below are this game's estimates for a
// crash gearbox of the period and the kinds of ground on the map.

const G = 9.81;

// Extra engine power on a climb, so tanks pull up hills instead of
// stalling. It only comes in going uphill and rises with the slope, so
// top speeds on the flat and downhill stay the same. This is a game
// choice, not a real figure: at full boost the engine gives this much
// more than its rated power.
const CLIMB_BOOST = 0.8;
const CLIMB_BOOST_FULL = Math.sin(15 * Math.PI / 180);

export function climbFactor(slope, boost = CLIMB_BOOST) {
    if (slope <= 0) return 1;
    return 1 + boost * Math.min(1, slope / CLIMB_BOOST_FULL);
}

export const T54_DRIVE = {
    mass: 36000,                 // kg
    power: 388000,               // W at full revs
    idleRpm: 800,
    maxRpm: 2000,
    efficiency: 0.62,            // engine to track, including track losses
    gearTopSpeeds: [7.5, 13.5, 21, 31, 48].map(k => k / 3.6), // m/s
    reverseTopSpeed: 6.5 / 3.6,
    shiftTime: 0.7,              // s without drive while changing gear
    brakeDeceleration: 4.5,      // m/s²
    frontalArea: 3.6,            // m²
    dragCoefficient: 1.0
};

// Rolling resistance and grip for each kind of ground.
export const GROUND = {
    road: { roll: 0.03, grip: 0.8, steer: 1.0, label: "road" },
    dirt: { roll: 0.055, grip: 0.7, steer: 0.95, label: "hard ground" },
    rock: { roll: 0.06, grip: 0.65, steer: 0.9, label: "rock" },
    sand: { roll: 0.1, grip: 0.55, steer: 0.8, label: "sand" },
    grass: { roll: 0.06, grip: 0.72, steer: 0.95, label: "grass" },
    mud: { roll: 0.13, grip: 0.5, steer: 0.78, label: "mud" },
    ash: { roll: 0.09, grip: 0.55, steer: 0.82, label: "ash" },
    snow: { roll: 0.08, grip: 0.5, steer: 0.85, label: "snow" },
    water: { roll: 0.18, grip: 0.5, steer: 0.72, label: "water" }
};

// Wheels roll more easily than tracks on hard ground but sink in soft
// ground. These factors scale the track figures above; they are this
// game's estimates for a light 4x4 on large tyres.
export const WHEELED_GROUND = {
    road: { roll: 0.5, grip: 1.0 },
    dirt: { roll: 0.75, grip: 0.95 },
    rock: { roll: 0.85, grip: 0.9 },
    grass: { roll: 0.95, grip: 0.9 },
    sand: { roll: 1.6, grip: 0.8 },
    mud: { roll: 1.7, grip: 0.7 },
    ash: { roll: 1.4, grip: 0.8 },
    snow: { roll: 1.3, grip: 0.75 },
    water: { roll: 1.0, grip: 1.0 }
};

// Share of full power at a given engine speed (a typical diesel curve),
// with the engine speed given as a share of the governed maximum.
function powerShare(rpm, maxRpm) {
    const x = rpm / maxRpm;
    if (x <= 0.4) return 0.42;
    if (x <= 0.7) return 0.42 + (x - 0.4) / 0.3 * 0.42;
    if (x <= 1) return 0.84 + (x - 0.7) / 0.3 * 0.16;
    return Math.max(0, 1 - (x - 1) / 0.075);
}

export class Driveline {
    constructor(spec = T54_DRIVE) {
        this.spec = spec;
        this.gear = 1;            // -1 reverse, 0 neutral, 1..5 forward
        this.rpm = spec.idleRpm;
        this.shiftTimer = 0;
        this.speed = 0;           // m/s along the hull, negative backwards
        this.powerFactor = 1;     // engine damage
        this.canDrive = true;     // tracks, gearbox, driver
    }

    gearTop(gear) {
        if (gear > this.spec.gearTopSpeeds.length) gear = this.spec.gearTopSpeeds.length;
        return gear < 0 ? this.spec.reverseTopSpeed : this.spec.gearTopSpeeds[gear - 1];
    }

    // throttle: -1..1, slope: sine of the climb angle (+ uphill),
    // steer: 0..1 amount of turning, ground: an entry of GROUND.
    update(dt, throttle, slope, steer, ground) {
        const s = this.spec;
        if (s.wheeled) {
            const f = WHEELED_GROUND[ground.label === "hard ground" ? "dirt" : ground.label] || WHEELED_GROUND.dirt;
            ground = { ...ground, roll: ground.roll * f.roll, grip: ground.grip * f.grip };
        }
        const mass = s.mass;
        const normal = mass * G * Math.sqrt(Math.max(0, 1 - slope * slope));

        // Choosing direction: reverse only from (almost) a standstill.
        if (throttle < 0 && this.gear > 0 && this.speed < 0.4) this.selectGear(-1);
        if (throttle > 0 && this.gear < 0 && this.speed > -0.4) this.selectGear(1);

        let driveForce = 0;
        let brakeForce = 0;
        // Drive pushes the way the gear points.
        const direction = this.gear < 0 ? -1 : 1;
        this.slope = slope * direction;
        const moving = Math.sign(this.speed);
        const wants = Math.sign(throttle);

        if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);

        const top = this.gearTop(Math.abs(this.gear) ? this.gear : 1);
        const speed = Math.abs(this.speed);

        // Engine speed follows the track speed; below about a fifth of
        // the gear's range the clutch slips and holds the revs up.
        const linked = s.idleRpm + (s.maxRpm - s.idleRpm) * speed / top;
        const clutchRpm = s.maxRpm * 0.575;
        const targetRpm = wants !== 0 ? Math.max(linked, clutchRpm) : Math.max(linked, s.idleRpm);
        this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 6);

        if (wants !== 0 && moving !== 0 && wants !== moving && speed > 0.3) {
            // Pressing the other way brakes.
            brakeForce = mass * s.brakeDeceleration;
        } else if (wants !== 0 && this.canDrive && this.shiftTimer === 0 && this.gear !== 0) {
            const power = s.power * this.powerFactor * climbFactor(slope * direction, s.climbBoost) * powerShare(this.rpm, s.maxRpm) * Math.abs(throttle) * s.efficiency;
            driveForce = power / Math.max(speed, 0.9);

            // Can't go faster than the gear allows at full revs.
            if (speed > top * 1.02) driveForce = 0;

            // Steering against the ground takes extra force.
            driveForce = Math.min(driveForce, normal * ground.grip);
        }

        // Resistances.
        const rolling = normal * (ground.roll + steer * (s.steerDrag ?? 0.06) / ground.steer);
        const grade = mass * G * slope;
        const air = 0.5 * 1.2 * s.dragCoefficient * s.frontalArea * speed * speed;

        // Engine braking with the throttle off.
        const engineBrake = wants === 0 ? mass * 0.8 : 0;

        const force = wants === direction ? driveForce * direction : 0;

        // Resistances oppose motion; the slope always pulls downhill.
        const opposing = rolling + air + engineBrake + brakeForce;
        const net = force - grade;

        let acceleration;
        if (this.speed !== 0) {
            acceleration = (net - Math.sign(this.speed) * opposing) / mass;
        } else if (Math.abs(net) > rolling) {
            acceleration = (net - Math.sign(net) * rolling) / mass;
        } else {
            acceleration = 0;
        }

        const before = this.speed;
        this.speed += acceleration * dt;

        // While the gear changes on a climb the driver holds the tank on
        // the brakes, so it doesn't roll back down between gears.
        if (this.shiftTimer > 0 && wants === direction && this.gear !== 0 && Math.sign(this.speed) !== direction) {
            this.speed = 0;
        }

        // Friction alone stops the tank; it never pushes it backwards.
        if (before !== 0 && Math.sign(this.speed) !== Math.sign(before) && Math.abs(net) <= rolling) {
            this.speed = 0;
        }
        if (Math.abs(this.speed) < 0.02 && wants === 0 && Math.abs(grade) <= rolling) this.speed = 0;

        this.resistance = grade + rolling + air;
        this.autoShift(wants);
        return this.speed;
    }

    selectGear(gear) {
        if (gear === this.gear) return;
        this.gear = gear;
        this.shiftTimer = this.spec.shiftTime;
    }

    autoShift(wants) {
        if (this.gear <= 0 || this.shiftTimer > 0) return;
        const speed = Math.abs(this.speed);
        const top = this.gearTop(this.gear);
        const ratio = speed / top;

        this.sinceShift = (this.sinceShift || 0) + 1 / 60;

        if (wants > 0 && ratio > 0.96 && this.gear < this.spec.gearTopSpeeds.length && this.canPull(this.gear + 1, speed)) {
            this.selectGear(this.gear + 1);
            this.sinceShift = 0;
        } else if (wants > 0 && this.gear > 1 && (this.slope || 0) > 0.05 && this.lugging(speed)) {
            // Slowing on a climb: drop straight to the gear that can
            // still pull, rather than one gear at a time.
            let gear = this.gear - 1;
            while (gear > 1 && speed / this.gearTop(gear) < 0.55) gear--;
            this.selectGear(gear);
            this.sinceShift = 0;
        } else if (this.gear > 1 && (ratio < 0.27 || (ratio < 0.42 && this.sinceShift > 2))) {
            this.selectGear(this.gear - 1);
            this.sinceShift = 0;
        } else if (wants === 0 && speed < 0.5 && this.gear !== 1) {
            this.gear = 1;
        }
    }

    // Whether the engine is losing the fight in this gear: less pull than
    // the hill and ground take, at low revs.
    lugging(speed) {
        const s = this.spec;
        const top = this.gearTop(this.gear);
        if (speed / top > 0.7) return false;
        const force = this.pullAt(this.gear, speed);
        return force < (this.resistance || 0) * 1.05;
    }

    pullAt(gear, speed) {
        const s = this.spec;
        const rpm = s.idleRpm + (s.maxRpm - s.idleRpm) * speed / this.gearTop(gear);
        return s.power * this.powerFactor * climbFactor(this.slope || 0, s.climbBoost) * powerShare(rpm, s.maxRpm) * s.efficiency / Math.max(speed, 0.9);
    }

    // Whether a higher gear would still have enough pull at this speed,
    // so the driver doesn't change up on a steep climb and stall.
    canPull(gear, speed) {
        const s = this.spec;
        // Speed lost while the clutch is out during the change.
        speed -= (this.resistance || 0) / s.mass * s.shiftTime;
        if (speed / this.gearTop(gear) < 0.31) return false;
        return this.pullAt(gear, speed) > (this.resistance || 0) * 1.25;
    }

    get gearLabel() {
        if (this.gear < 0) return "R";
        if (this.gear === 0) return "N";
        return String(this.gear);
    }
}
