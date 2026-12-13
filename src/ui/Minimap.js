// Square map in the corner: the battle area with north up, the capture
// points, your team's tanks, and enemies your team has spotted.

const MARGIN = 25;
const SPOT_RANGE = 380;

export class Minimap {
    constructor(world, objectives) {
        this.world = world;
        this.objectives = objectives;
        const a = world.playArea;
        this.bounds = { minX: a.minX - MARGIN, maxX: a.maxX + MARGIN, minZ: a.minZ - MARGIN, maxZ: a.maxZ + MARGIN };
        this.canvas = document.getElementById("minimap");
        this.container = document.getElementById("minimap-container");
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext("2d");
        this.size = 220;
        this.canvas.width = this.size;
        this.canvas.height = this.size;
        this.background = this.drawBackground();
        this.timer = 0;
        this.spotted = new Map();
    }

    toMap(x, z) {
        const s = this.size;
        const w = this.bounds.maxX - this.bounds.minX;
        const h = this.bounds.maxZ - this.bounds.minZ;
        const scale = s / Math.max(w, h);
        // East on the right, north (+z) at the top. The world's +x points
        // west when looking north, so flip x.
        return [s / 2 - (x - (this.bounds.minX + w / 2)) * scale, s / 2 - (z - (this.bounds.minZ + h / 2)) * scale];
    }

    drawBackground() {
        const s = this.size;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = s;
        const ctx = canvas.getContext("2d");
        const terrain = this.world.terrain;
        const step = 4;
        for (let py = 0; py < s; py += step) {
            for (let px = 0; px < s; px += step) {
                const [x, z] = this.fromMap(px + step / 2, py + step / 2);
                let r, g, b;
                if (terrain.mapColour) {
                    // Newer maps draw their own colours (forest, fields,
                    // water, roads), shaded by slope.
                    [r, g, b] = terrain.mapColour(x, z);
                } else {
                    const h = terrain.getHeightAt(x, z);
                    const m = terrain.getMasks(x, z);
                    r = 196 - h * 1.2;
                    g = 172 - h * 1.3;
                    b = 132 - h * 1.2;
                    if (m.wadi > 0.4) { r -= 25; g -= 15; b -= 10; }
                    if (m.rock > 0.5) { r -= 30; g -= 30; b -= 25; }
                    if (terrain.roadDistance(x, z) < 5) { r = 110; g = 104; b = 96; }
                }
                const outside = x < this.world.playArea.minX || x > this.world.playArea.maxX || z < this.world.playArea.minZ || z > this.world.playArea.maxZ;
                if (outside) { r *= 0.55; g *= 0.5; b *= 0.5; }
                ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
                ctx.fillRect(px, py, step, step);
            }
        }
        // Buildings and walls as dark marks.
        ctx.fillStyle = "rgba(60,48,36,0.75)";
        for (const c of this.world.colliders) {
            if (!c.blocksTank || c.tree) continue;
            const [mx, my] = this.toMap(c.x, c.z);
            if (mx < 0 || my < 0 || mx > s || my > s) continue;
            ctx.fillRect(mx - 1, my - 1, 2, 2);
        }
        // Edge of the battle area.
        const [x0, y0] = this.toMap(this.world.playArea.maxX, this.world.playArea.maxZ);
        const [x1, y1] = this.toMap(this.world.playArea.minX, this.world.playArea.minZ);
        ctx.strokeStyle = "rgba(190,50,40,0.9)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        return canvas;
    }

    fromMap(px, py) {
        const s = this.size;
        const w = this.bounds.maxX - this.bounds.minX;
        const h = this.bounds.maxZ - this.bounds.minZ;
        const scale = s / Math.max(w, h);
        return [(s / 2 - px) / scale + this.bounds.minX + w / 2, (s / 2 - py) / scale + this.bounds.minZ + h / 2];
    }

    update(dt, player, vehicles) {
        if (!this.ctx) return;
        this.timer -= dt;
        if (this.timer > 0) return;
        this.timer = 0.1;

        const ctx = this.ctx;
        const s = this.size;
        ctx.drawImage(this.background, 0, 0);

        // Capture points.
        for (const p of this.objectives.points) {
            const [mx, my] = this.toMap(p.x, p.z);
            const relation = this.objectives.relation(p.owner);
            ctx.strokeStyle = relation === "ally" ? "#4c9bff" : relation === "enemy" ? "#ff5a4a" : "#f6f2e6";
            ctx.fillStyle = "rgba(0,0,0,0.35)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(mx, my, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#fff";
            ctx.font = "bold 11px Arial";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(p.id, mx, my + 0.5);
        }

        // Which enemies has our team spotted?
        const team = player.team;
        const allies = vehicles.filter(v => v.team === team && v.alive);
        for (const v of vehicles) {
            if (v.team === team) continue;
            const near = allies.some(a => a.position.distanceTo(v.position) < SPOT_RANGE);
            if (near || v.justFired > 0) this.spotted.set(v, 3);
            else if (this.spotted.has(v)) this.spotted.set(v, this.spotted.get(v) - 0.1);
        }

        for (const v of vehicles) {
            const enemy = v.team !== team;
            if (enemy && !(this.spotted.get(v) > 0)) continue;
            const [mx, my] = this.toMap(v.position.x, v.position.z);
            if (!v.alive) {
                ctx.strokeStyle = "rgba(30,30,30,0.8)";
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(mx - 3, my - 3); ctx.lineTo(mx + 3, my + 3);
                ctx.moveTo(mx + 3, my - 3); ctx.lineTo(mx - 3, my + 3);
                ctx.stroke();
                continue;
            }
            if (v === player) continue;
            ctx.fillStyle = enemy ? "#ff5a4a" : "#4c9bff";
            ctx.strokeStyle = "rgba(0,0,0,0.7)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }

        // You: an arrow showing which way the hull points.
        const [px, py] = this.toMap(player.position.x, player.position.z);
        const yaw = player.hull.rotation.y;
        // Heading on the map: world (sin, cos) -> map (-sin, -cos).
        const dx = -Math.sin(yaw);
        const dy = -Math.cos(yaw);
        ctx.fillStyle = "#ffe066";
        ctx.strokeStyle = "#000";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + dx * 8, py + dy * 8);
        ctx.lineTo(px - dx * 5 + dy * 5, py - dy * 5 - dx * 5);
        ctx.lineTo(px - dx * 2, py - dy * 2);
        ctx.lineTo(px - dx * 5 - dy * 5, py - dy * 5 + dx * 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = "rgba(0,0,0,0.6)";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, s - 2, s - 2);
    }
}
