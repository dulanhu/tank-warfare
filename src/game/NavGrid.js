// Route finding for the computer tanks. The battle area is cut into
// 5 m squares; a square is closed if a building, wall, rock or tree
// trunk is in it (with room for the hull), if the ground is too steep,
// or if the water is too deep to ford. Bots ask for a route with A* and
// follow the corners of it.

const CELL = 5;
const PAD = 2.4;
const MAX_STEP = 2.6;        // height change between squares a tank can climb
const MAX_WATER = 1.25;
const DIAGONAL = Math.SQRT2;

export class NavGrid {
    constructor(world) {
        const area = world.playArea;
        this.minX = area.minX;
        this.minZ = area.minZ;
        this.nx = Math.ceil((area.maxX - area.minX) / CELL);
        this.nz = Math.ceil((area.maxZ - area.minZ) / CELL);
        const n = this.nx * this.nz;
        this.blocked = new Uint8Array(n);
        this.cost = new Float32Array(n);
        this.heights = new Float32Array(n);
        this.build(world);
        // Scratch for A*.
        this.g = new Float32Array(n);
        this.from = new Int32Array(n);
        this.seen = new Uint32Array(n);
        this.closed = new Uint32Array(n);
        this.search = 0;
    }

    index(ix, iz) {
        return iz * this.nx + ix;
    }

    cellOf(x, z) {
        const ix = Math.floor((x - this.minX) / CELL);
        const iz = Math.floor((z - this.minZ) / CELL);
        return [Math.max(0, Math.min(this.nx - 1, ix)), Math.max(0, Math.min(this.nz - 1, iz))];
    }

    centre(i) {
        return [this.minX + (i % this.nx + 0.5) * CELL, this.minZ + (Math.floor(i / this.nx) + 0.5) * CELL];
    }

    build(world) {
        const { nx, nz } = this;
        for (let iz = 0; iz < nz; iz++) {
            for (let ix = 0; ix < nx; ix++) {
                const x = this.minX + (ix + 0.5) * CELL;
                const z = this.minZ + (iz + 0.5) * CELL;
                const i = this.index(ix, iz);
                this.heights[i] = world.getHeightAt(x, z);
                if ((world.waterDepthAt?.(x, z) ?? 0) > MAX_WATER) this.blocked[i] = 1;
            }
        }
        // Steep ground.
        for (let iz = 0; iz < nz; iz++) {
            for (let ix = 0; ix < nx; ix++) {
                const i = this.index(ix, iz);
                const h = this.heights[i];
                let steep = 0;
                if (ix > 0) steep = Math.max(steep, Math.abs(h - this.heights[i - 1]));
                if (ix < nx - 1) steep = Math.max(steep, Math.abs(h - this.heights[i + 1]));
                if (iz > 0) steep = Math.max(steep, Math.abs(h - this.heights[i - nx]));
                if (iz < nz - 1) steep = Math.max(steep, Math.abs(h - this.heights[i + nx]));
                if (steep > MAX_STEP) this.blocked[i] = 1;
                else if (steep > MAX_STEP * 0.6) this.cost[i] += 1.5;
            }
        }
        // Solid things.
        for (const c of world.colliders) {
            if (!c.blocksTank) continue;
            const reach = (c.type === "circle" ? c.r : Math.hypot(c.hw, c.hl)) + PAD;
            const [x0, z0] = this.cellOf(c.x - reach, c.z - reach);
            const [x1, z1] = this.cellOf(c.x + reach, c.z + reach);
            for (let iz = z0; iz <= z1; iz++) {
                for (let ix = x0; ix <= x1; ix++) {
                    const x = this.minX + (ix + 0.5) * CELL;
                    const z = this.minZ + (iz + 0.5) * CELL;
                    if (overlaps(c, x, z, PAD + CELL * 0.35)) this.blocked[this.index(ix, iz)] = 1;
                }
            }
        }
        // Keep routes a little away from walls and trees.
        for (let iz = 0; iz < nz; iz++) {
            for (let ix = 0; ix < nx; ix++) {
                const i = this.index(ix, iz);
                if (this.blocked[i]) continue;
                let near = 0;
                for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
                    const jx = ix + dx;
                    const jz = iz + dz;
                    if (jx < 0 || jz < 0 || jx >= nx || jz >= nz || this.blocked[this.index(jx, jz)]) near++;
                }
                this.cost[i] += near * 0.35;
            }
        }
    }

    // Nearest open square to a point (searching outwards).
    openNear(x, z) {
        const [cx, cz] = this.cellOf(x, z);
        for (let r = 0; r < 12; r++) {
            let best = -1;
            let bestD = Infinity;
            for (let iz = cz - r; iz <= cz + r; iz++) {
                for (let ix = cx - r; ix <= cx + r; ix++) {
                    if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) !== r) continue;
                    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) continue;
                    const i = this.index(ix, iz);
                    if (this.blocked[i]) continue;
                    const d = (ix - cx) ** 2 + (iz - cz) ** 2;
                    if (d < bestD) { bestD = d; best = i; }
                }
            }
            if (best >= 0) return best;
        }
        return -1;
    }

    // A route from one point to another, as a list of {x, z} corners
    // (not including the start). Null if there is no way through.
    findPath(ax, az, bx, bz, limit = 60000) {
        const start = this.openNear(ax, az);
        const goal = this.openNear(bx, bz);
        if (start < 0 || goal < 0) return null;
        if (start === goal) return [{ x: bx, z: bz }];

        const { nx, nz, g, from, seen, closed, blocked, cost } = this;
        const mark = ++this.search;
        const [gx, gz] = [goal % nx, Math.floor(goal / nx)];
        const h = i => {
            const dx = Math.abs(i % nx - gx);
            const dz = Math.abs(Math.floor(i / nx) - gz);
            return (dx + dz) + (DIAGONAL - 2) * Math.min(dx, dz);
        };
        const heap = new Heap();
        g[start] = 0;
        from[start] = -1;
        seen[start] = mark;
        heap.push(start, h(start));
        let expanded = 0;
        let found = false;
        while (heap.size) {
            const i = heap.pop();
            if (closed[i] === mark) continue;
            closed[i] = mark;
            if (i === goal) { found = true; break; }
            if (++expanded > limit) break;
            const ix = i % nx;
            const iz = Math.floor(i / nx);
            for (let dz = -1; dz <= 1; dz++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (!dx && !dz) continue;
                    const jx = ix + dx;
                    const jz = iz + dz;
                    if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
                    const j = jz * nx + jx;
                    if (blocked[j] || closed[j] === mark) continue;
                    // No cutting corners past a closed square.
                    if (dx && dz && (blocked[iz * nx + jx] || blocked[jz * nx + ix])) continue;
                    const step = (dx && dz ? DIAGONAL : 1) * (1 + cost[j]);
                    const ng = g[i] + step;
                    if (seen[j] !== mark || ng < g[j]) {
                        seen[j] = mark;
                        g[j] = ng;
                        from[j] = i;
                        heap.push(j, ng + h(j));
                    }
                }
            }
        }
        if (!found) return null;

        const cells = [];
        for (let i = goal; i !== -1; i = from[i]) cells.push(i);
        cells.reverse();
        // Pull the string: keep only corners that are needed.
        const corners = [];
        let anchor = 0;
        while (anchor < cells.length - 1) {
            let next = anchor + 1;
            for (let k = cells.length - 1; k > anchor + 1; k--) {
                if (this.clear(cells[anchor], cells[k])) { next = k; break; }
            }
            corners.push(cells[next]);
            anchor = next;
        }
        const points = corners.map(i => {
            const [x, z] = this.centre(i);
            return { x, z };
        });
        points[points.length - 1] = { x: bx, z: bz };
        return points;
    }

    // True if the straight line between two squares crosses no closed or
    // costly square.
    clear(a, b) {
        const nx = this.nx;
        let x0 = a % nx, z0 = Math.floor(a / nx);
        const x1 = b % nx, z1 = Math.floor(b / nx);
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)) * 2;
        for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            const x = Math.round(x0 + (x1 - x0) * t);
            const z = Math.round(z0 + (z1 - z0) * t);
            const i = z * nx + x;
            if (this.blocked[i] || this.cost[i] > 2) return false;
        }
        return true;
    }
}

function overlaps(c, x, z, pad) {
    if (c.type === "circle") return Math.hypot(x - c.x, z - c.z) < c.r + pad;
    const dx = x - c.x;
    const dz = z - c.z;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    return Math.abs(lx) < c.hw + pad && Math.abs(lz) < c.hl + pad;
}

class Heap {
    constructor() {
        this.items = [];
        this.keys = [];
    }

    get size() {
        return this.items.length;
    }

    push(item, key) {
        const { items, keys } = this;
        let i = items.length;
        items.push(item);
        keys.push(key);
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (keys[p] <= key) break;
            items[i] = items[p];
            keys[i] = keys[p];
            i = p;
        }
        items[i] = item;
        keys[i] = key;
    }

    pop() {
        const { items, keys } = this;
        const top = items[0];
        const lastItem = items.pop();
        const lastKey = keys.pop();
        if (items.length) {
            let i = 0;
            const n = items.length;
            while (true) {
                let c = 2 * i + 1;
                if (c >= n) break;
                if (c + 1 < n && keys[c + 1] < keys[c]) c++;
                if (keys[c] >= lastKey) break;
                items[i] = items[c];
                keys[i] = keys[c];
                i = c;
            }
            items[i] = lastItem;
            keys[i] = lastKey;
        }
        return top;
    }
}
