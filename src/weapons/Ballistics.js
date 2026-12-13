// Real-world ballistics for the T-54's 100 mm D-10T gun.
//
// Muzzle velocities and projectile masses are public figures for the
// real rounds (Wikipedia, "D-10 tank gun"). Drag coefficients are
// estimates for shells of that shape at around Mach 2.5, since no
// public drag tables are available for these rounds.

const AIR_DENSITY = 1.225; // kg/m³ at sea level
export const GRAVITY = 9.81;

export const SHELL_TYPES = [
    {
        id: "BR-412",
        label: "BR-412 APHE",
        description: "Armour-piercing, small explosive filler",
        mass: 15.6,        // kg
        velocity: 895,     // m/s
        caliber: 0.1,      // m
        dragCoefficient: 0.30,
        explosive: false,
        tracerColor: 0xffd28a,
        ammo: 16
    },
    {
        id: "OF-412",
        label: "OF-412 HE-FRAG",
        description: "High-explosive fragmentation",
        mass: 15.8,
        velocity: 900,
        caliber: 0.1,
        dragCoefficient: 0.34,
        explosive: true,
        tracerColor: 0xffb070,
        ammo: 18
    }
];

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
