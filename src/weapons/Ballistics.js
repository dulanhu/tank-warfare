// Real-world ballistics for the guns in the game.
//
// T-54, 100 mm D-10T: muzzle velocities and projectile masses of the
// BR-412 and OF-412 are public figures for the real rounds (Wikipedia,
// "D-10 tank gun"). The 3BK5 HEAT-FS round is only named in public
// sources, so its mass and speed here are estimates.
//
// R3 T106 FA, two 106 mm M40 recoilless rifles: M344A1 HEAT is 7.96 kg
// at 503 m/s (Wikipedia, "M40 recoilless rifle"). The M346A1 HEP-T has
// the same mass; its speed is an estimate (taken as the same 503 m/s).
//
// Drag coefficients are estimates for shells of each shape, since no
// public drag tables are available for these rounds.
//
// kind: "aphe" armour-piercing with an explosive filler, "he" high
// explosive, "heat" shaped charge, "hesh" high-explosive plastic (squash
// head). tnt is the filler's TNT-equivalent mass in kg; it drives the
// blast and overpressure model in combat/Damage.js.

const AIR_DENSITY = 1.225; // kg/m³ at sea level
export const GRAVITY = 9.81;

export const SHELLS = {
    "BR-412": {
        id: "BR-412",
        kind: "aphe",
        label: "BR-412 APHE",
        description: "Armour-piercing, small explosive filler",
        mass: 15.6,        // kg
        velocity: 895,     // m/s
        caliber: 0.1,      // m
        dragCoefficient: 0.30,
        explosive: false,
        tnt: 0.065,        // estimate
        tracerColor: 0xffd28a
    },
    "OF-412": {
        id: "OF-412",
        kind: "he",
        label: "OF-412 HE-FRAG",
        description: "High-explosive fragmentation",
        mass: 15.8,
        velocity: 900,
        caliber: 0.1,
        dragCoefficient: 0.34,
        explosive: true,
        tnt: 1.46,         // estimate
        tracerColor: 0xffb070
    },
    "3BK5": {
        id: "3BK5",
        kind: "heat",
        label: "3BK5 HEAT-FS",
        description: "Shaped charge, fin-stabilised (figures estimated)",
        mass: 12.2,        // estimate
        velocity: 900,     // estimate
        caliber: 0.1,
        dragCoefficient: 0.33,
        explosive: true,
        tnt: 1.0,          // estimate
        tracerColor: 0xffc890
    },
    "M344A1": {
        id: "M344A1",
        kind: "heat",
        label: "M344A1 HEAT",
        description: "Shaped charge, over 400 mm of steel",
        mass: 7.96,
        velocity: 503,
        caliber: 0.105,
        dragCoefficient: 0.38,
        explosive: true,
        tnt: 1.27 * 1.33,  // 1.27 kg of Composition B
        tracerColor: 0xffd8a0
    },
    "M346A1": {
        id: "M346A1",
        kind: "hesh",
        label: "M346A1 HEP-T",
        description: "High-explosive plastic, flattens on the armour",
        mass: 7.96,
        velocity: 503,     // estimate
        caliber: 0.105,
        dragCoefficient: 0.36,
        explosive: true,
        tnt: 3.5 * 1.1,    // 3.5 kg of Composition A3
        tracerColor: 0xffb878
    },
    // Machine-gun rounds, named in hit reports.
    "12.7mm": {
        id: "12.7mm", kind: "bullet", label: "12.7 mm B-32", mass: 0.048, velocity: 850,
        caliber: 0.0127, dragCoefficient: 0.3, explosive: false, tnt: 0, tracerColor: 0xffd58a
    },
    "spotter": {
        id: "spotter", kind: "bullet", label: ".50 spotter-tracer", mass: 0.054, velocity: 530,
        caliber: 0.0127, dragCoefficient: 0.3, explosive: false, tnt: 0, tracerColor: 0xffd58a
    }
};

export const ALL_SHELLS = Object.values(SHELLS);

export function shellById(id) {
    return SHELLS[id] || ALL_SHELLS[0];
}

// The T-54's load (kept for older code that only knows the T-54).
export const SHELL_TYPES = [SHELLS["BR-412"], SHELLS["OF-412"], SHELLS["3BK5"]];

// Roughly 7 to 8 rounds a minute with a trained loader.
export const RELOAD_TIME = 7.8;

// Deceleration per (m/s)² of speed.
export function dragFactor(shell) {
    const area = Math.PI * (shell.caliber / 2) ** 2;
    return 0.5 * AIR_DENSITY * shell.dragCoefficient * area / shell.mass;
}

// Moves a shell forward by dt seconds. position and velocity are
// THREE.Vector3 objects and are changed in place.
export function stepShell(position, velocity, k, dt) {
    const steps = 4;
    const h = dt / steps;

    for (let i = 0; i < steps; i++) {
        const speed = velocity.length();
        const drag = k * speed;

        velocity.x -= velocity.x * drag * h;
        velocity.y -= (velocity.y * drag + GRAVITY) * h;
        velocity.z -= velocity.z * drag * h;

        position.x += velocity.x * h;
        position.y += velocity.y * h;
        position.z += velocity.z * h;
    }
}

const dropTables = new Map();

// For a gun fired level, the angle below the line of fire at which the
// shell crosses each range. Used to draw range marks on the sight.
function buildDropTable(shell) {
    const k = dragFactor(shell);
    const table = [];

    let x = 0;
    let y = 0;
    let vx = shell.velocity;
    let vy = 0;
    let t = 0;

    const dt = 0.001;
    let nextRange = 0;

    while (x < 4000 && t < 10) {
        const speed = Math.hypot(vx, vy);
        vx -= vx * k * speed * dt;
        vy -= (vy * k * speed + GRAVITY) * dt;
        x += vx * dt;
        y += vy * dt;
        t += dt;

        if (x >= nextRange) {
            table.push({
                range: nextRange,
                angle: nextRange > 0 ? Math.atan2(-y, x) : 0,
                time: t,
                speed: Math.hypot(vx, vy)
            });
            nextRange += 50;
        }
    }

    return table;
}

export function ballisticsAt(shell, range) {
    if (!dropTables.has(shell.id)) {
        dropTables.set(shell.id, buildDropTable(shell));
    }

    const table = dropTables.get(shell.id);
    const index = Math.min(
        table.length - 2,
        Math.max(0, Math.floor(range / 50))
    );

    const a = table[index];
    const b = table[index + 1];
    const f = Math.min(1, Math.max(0, (range - a.range) / 50));

    return {
        angle: a.angle + (b.angle - a.angle) * f,
        time: a.time + (b.time - a.time) * f,
        speed: a.speed + (b.speed - a.speed) * f
    };
}
