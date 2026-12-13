// Simple collision helpers for the 3D world.
//
// Colliders are plain objects stored in world.colliders:
//   { type: "circle", x, z, r, bottom, top, blocksTank }
//   { type: "box", x, z, hw, hl, angle, cos, sin, bottom, top, blocksTank }
//
// A "box" is rotated around the Y axis by `angle`, the same way
// Three.js applies object.rotation.y. hw / hl are half sizes on the
// box's local X and Z axes.

export function makeCircle(x, z, r, bottom, top, blocksTank = true) {
    return { type: "circle", x, z, r, bottom, top, blocksTank };
}

export function makeBox(x, z, width, length, angle, bottom, top, blocksTank = true) {
    return {
        type: "box",
        x,
        z,
        hw: width / 2,
        hl: length / 2,
        angle,
        cos: Math.cos(angle),
        sin: Math.sin(angle),
        bottom,
        top,
        blocksTank
    };
}

// World -> box local (XZ only).
function toLocal(box, x, z) {
    const dx = x - box.x;
    const dz = z - box.z;

    return {
        x: dx * box.cos - dz * box.sin,
        z: dx * box.sin + dz * box.cos
    };
}

// Box local -> world direction (XZ only).
function toWorldDir(box, x, z) {
    return {
        x: x * box.cos + z * box.sin,
        z: -x * box.sin + z * box.cos
    };
}

// Returns how far (and which way) a circle at (x, z) with radius r must be
// pushed to stop overlapping the collider, or null if it doesn't overlap.
function circlePenetration(collider, x, z, r) {
    if (collider.type === "circle") {
        const dx = x - collider.x;
        const dz = z - collider.z;
        const minDistance = r + collider.r;
        const distanceSq = dx * dx + dz * dz;

        if (distanceSq >= minDistance * minDistance) return null;

        const distance = Math.sqrt(distanceSq);

        if (distance < 1e-6) {
            return { x: minDistance, z: 0 };
        }

        const overlap = minDistance - distance;

        return {
            x: (dx / distance) * overlap,
            z: (dz / distance) * overlap
        };
    }

    // Oriented box.
    const local = toLocal(collider, x, z);

    // Quick reject.
    if (
        Math.abs(local.x) > collider.hw + r ||
        Math.abs(local.z) > collider.hl + r
    ) {
        return null;
    }

    const closestX = Math.max(-collider.hw, Math.min(local.x, collider.hw));
    const closestZ = Math.max(-collider.hl, Math.min(local.z, collider.hl));

    const inside = closestX === local.x && closestZ === local.z;

    let pushX;
    let pushZ;

    if (inside) {
        // Centre is inside the box: push out through the nearest face.
        const toRight = collider.hw - local.x;
        const toLeft = collider.hw + local.x;
        const toFront = collider.hl - local.z;
        const toBack = collider.hl + local.z;

        const smallest = Math.min(toRight, toLeft, toFront, toBack);

        if (smallest === toRight) {
            pushX = toRight + r; pushZ = 0;
        } else if (smallest === toLeft) {
            pushX = -(toLeft + r); pushZ = 0;
        } else if (smallest === toFront) {
            pushX = 0; pushZ = toFront + r;
        } else {
            pushX = 0; pushZ = -(toBack + r);
        }
    } else {
        const dx = local.x - closestX;
        const dz = local.z - closestZ;
        const distanceSq = dx * dx + dz * dz;

        if (distanceSq >= r * r) return null;

        const distance = Math.sqrt(distanceSq);
        const overlap = r - distance;

        pushX = (dx / distance) * overlap;
        pushZ = (dz / distance) * overlap;
    }

    return toWorldDir(collider, pushX, pushZ);
}

// Pushes a circle out of every tank-blocking collider it overlaps.
// Returns the total push applied and whether anything was hit.
export function resolveCircle(colliders, x, z, r) {
    let totalX = 0;
    let totalZ = 0;
    let hit = false;

    const list = colliders.grid ? nearby(colliders.grid, x - r - 4, z - r - 4, x + r + 4, z + r + 4) : colliders;
    for (const collider of list) {
        if (!collider.blocksTank) continue;

        const push = circlePenetration(
            collider,
            x + totalX,
            z + totalZ,
            r
        );

        if (push) {
            totalX += push.x;
            totalZ += push.z;
            hit = true;
        }
    }

    return { x: totalX, z: totalZ, hit };
}

// Earliest t in [0, 1] where segment a -> b enters a vertical cylinder.
function segmentVsCircle(collider, a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const fx = a.x - collider.x;
    const fz = a.z - collider.z;

    const qa = dx * dx + dz * dz;
    const qb = 2 * (fx * dx + fz * dz);
    const qc = fx * fx + fz * fz - collider.r * collider.r;

    const heightAt = t => a.y + (b.y - a.y) * t;
    const inHeight = y => y >= collider.bottom && y <= collider.top;

    // Started inside the column (for example falling onto a rock).
    if (qc <= 0) {
        if (inHeight(a.y)) return 0;

        // Crossing the top cap on the way down.
        if (a.y > collider.top && b.y <= collider.top && b.y !== a.y) {
            const t = (collider.top - a.y) / (b.y - a.y);
            const x = a.x + dx * t - collider.x;
            const z = a.z + dz * t - collider.z;

            if (x * x + z * z <= collider.r * collider.r) return t;
        }

        return null;
    }

    if (qa < 1e-9) return null;

    const discriminant = qb * qb - 4 * qa * qc;
    if (discriminant < 0) return null;

    const t = (-qb - Math.sqrt(discriminant)) / (2 * qa);

    if (t >= 0 && t <= 1 && inHeight(heightAt(t))) return t;

    // Missed the side; maybe it drops in through the top.
    if (a.y > collider.top && b.y <= collider.top && b.y !== a.y) {
        const tc = (collider.top - a.y) / (b.y - a.y);
        const x = a.x + dx * tc - collider.x;
        const z = a.z + dz * tc - collider.z;

        if (x * x + z * z <= collider.r * collider.r) return tc;
    }

    return null;
}

// Earliest t in [0, 1] where segment a -> b enters an oriented box.
function segmentVsBox(collider, a, b) {
    const la = toLocal(collider, a.x, a.z);
    const lb = toLocal(collider, b.x, b.z);

    const start = [la.x, a.y, la.z];
    const delta = [lb.x - la.x, b.y - a.y, lb.z - la.z];
    const min = [-collider.hw, collider.bottom, -collider.hl];
    const max = [collider.hw, collider.top, collider.hl];

    let tMin = 0;
    let tMax = 1;

    for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(delta[axis]) < 1e-9) {
            if (start[axis] < min[axis] || start[axis] > max[axis]) {
                return null;
            }
            continue;
        }

        let t1 = (min[axis] - start[axis]) / delta[axis];
        let t2 = (max[axis] - start[axis]) / delta[axis];

        if (t1 > t2) [t1, t2] = [t2, t1];

        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);

        if (tMin > tMax) return null;
    }

    return tMin;
}

// Finds the first collider a moving point (a shell) hits between a and b.
// a and b are {x, y, z}. Returns { t, collider } or null.
// mode: "shell" (default) skips colliders that only block the view, like
// thick hedges; "sight" counts them too; "drive" only counts what stops a
// tank.
export function raycastSegment(colliders, a, b, mode = "shell") {
    let best = null;

    const list = colliders.grid ? alongSegment(colliders.grid, a, b) : colliders;
    for (const collider of list) {
        if (collider.sightOnly && mode === "shell") continue;
        if (mode === "drive" && !collider.blocksTank) continue;
        const t = collider.type === "circle"
            ? segmentVsCircle(collider, a, b)
            : segmentVsBox(collider, a, b);

        if (t !== null && (!best || t < best.t)) {
            best = { t, collider };
        }
    }

    return best;
}

// --- Spatial index ----------------------------------------------------
// A map can have thousands of colliders (every tree trunk and wall), so
// once a world is built its list gets a grid: each query then only looks
// at the cells it passes through. Colliders added later are kept in a
// small list that is always checked.

const GRID_CELL = 32;
let stamp = 0;

function extent(c) {
    return c.type === "circle" ? c.r : Math.hypot(c.hw, c.hl);
}

export function indexColliders(colliders) {
    const cells = new Map();
    for (const c of colliders) {
        const e = extent(c);
        const x0 = Math.floor((c.x - e) / GRID_CELL);
        const x1 = Math.floor((c.x + e) / GRID_CELL);
        const z0 = Math.floor((c.z - e) / GRID_CELL);
        const z1 = Math.floor((c.z + e) / GRID_CELL);
        for (let ix = x0; ix <= x1; ix++) {
            for (let iz = z0; iz <= z1; iz++) {
                const key = ix * 65536 + iz;
                let cell = cells.get(key);
                if (!cell) cells.set(key, cell = []);
                cell.push(c);
            }
        }
    }
    const grid = { cells, count: colliders.length, extra: [] };
    // Hidden so it doesn't show up when the list is copied or walked.
    Object.defineProperty(colliders, "grid", { value: grid, configurable: true, writable: true });
    const push = colliders.push;
    Object.defineProperty(colliders, "push", {
        configurable: true,
        writable: true,
        value(...items) {
            grid.extra.push(...items);
            return push.apply(this, items);
        }
    });
    return grid;
}

function collect(grid, ix, iz, out, mark) {
    const cell = grid.cells.get(ix * 65536 + iz);
    if (!cell) return;
    for (const c of cell) {
        if (c._stamp === mark) continue;
        c._stamp = mark;
        out.push(c);
    }
}

function nearby(grid, minX, minZ, maxX, maxZ) {
    const mark = ++stamp;
    const out = [];
    const x0 = Math.floor(minX / GRID_CELL);
    const x1 = Math.floor(maxX / GRID_CELL);
    const z0 = Math.floor(minZ / GRID_CELL);
    const z1 = Math.floor(maxZ / GRID_CELL);
    for (let ix = x0; ix <= x1; ix++) {
        for (let iz = z0; iz <= z1; iz++) collect(grid, ix, iz, out, mark);
    }
    for (const c of grid.extra) out.push(c);
    return out;
}

// Cells along a segment, plus their neighbours (walked in half-cell steps).
function alongSegment(grid, a, b) {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < GRID_CELL) {
        return nearby(grid, Math.min(a.x, b.x) - 4, Math.min(a.z, b.z) - 4, Math.max(a.x, b.x) + 4, Math.max(a.z, b.z) + 4);
    }
    const mark = ++stamp;
    const out = [];
    const steps = Math.ceil(length / (GRID_CELL * 0.5));
    let lastKey = null;
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const cx = Math.floor((a.x + (b.x - a.x) * t) / GRID_CELL);
        const cz = Math.floor((a.z + (b.z - a.z) * t) / GRID_CELL);
        const key = cx * 65536 + cz;
        if (key === lastKey) continue;
        lastKey = key;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) collect(grid, cx + dx, cz + dz, out, mark);
        }
    }
    for (const c of grid.extra) out.push(c);
    return out;
}
