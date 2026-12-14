// Bottom-right panel: a glowing top-down outline of your own vehicle
// with every internal part in its real place, coloured by state, plus
// crew, gear, engine speed and road speed. Our own design. The outline
// of each vehicle is in src/vehicles/types.js (hologram).

const WIDTH = 150;
const HEIGHT = 196;
const CX = WIDTH / 2;
const CY = 98;
const REPAIR_TIME = 14;

const LINE = "rgba(140, 230, 215, 0.9)";
const FAINT = "rgba(140, 230, 215, 0.28)";
const COLOURS = {
    ok: "rgba(140, 230, 215, 0.22)",
    damaged: "rgba(245, 180, 60, 0.75)",
    broken: "rgba(235, 75, 60, 0.85)",
    dead: "rgba(90, 90, 90, 0.85)"
};
const CREW = [
    ["driver", "D"], ["gunner", "G"], ["commander", "C"], ["loader", "L"]
];
const REPAIRABLE = ["engine", "transmission", "trackL", "trackR", "barrel", "breech", "turretDrive"];

export class StatusPanel {
    constructor(element) {
        this.element = element;
        if (!element) return;
        element.innerHTML = "";
        element.classList.add("status-panel");
        this.canvas = document.createElement("canvas");
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        this.ratio = ratio;
        this.canvas.width = WIDTH * ratio;
        this.canvas.height = HEIGHT * ratio;
        this.canvas.style.width = `${WIDTH}px`;
        this.canvas.style.height = `${HEIGHT}px`;
        this.ctx = this.canvas.getContext("2d");
        this.info = document.createElement("div");
        this.info.className = "status-info";
        this.notes = document.createElement("div");
        this.notes.className = "status-notes";
        const row = document.createElement("div");
        row.className = "status-row";
        row.append(this.canvas, this.info);
        element.append(row, this.notes);
        this.timer = 0;
        this.lastInfo = "";
        this.lastNotes = "";
    }

    update(dt, vehicle) {
        if (!this.ctx) return;
        this.timer -= dt;
        if (this.timer > 0) return;
        this.timer = 0.1;
        this.draw(vehicle);
        this.text(vehicle);
    }

    state(vehicle, id) {
        const m = vehicle.modules[id];
        if (!m) return "ok";
        const crew = m.crew;
        if (m.hp <= 0) return crew ? "dead" : "broken";
        return m.hp < (crew ? 60 : 50) ? "damaged" : "ok";
    }

    // Hull-frame (x, z) to panel pixels: forward is up, the tank's left
    // (+x) is on the left of the panel.
    px(x, z) {
        const scale = this.h.scale;
        return [CX - x * scale, CY - z * scale];
    }

    // A point in the turret (or gun) frame to the hull frame.
    fromTurret(x, z, yaw, gun = false) {
        const tz = z + (gun ? this.h.gunZ : 0);
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        return [x * c + tz * s, -x * s + tz * c + this.h.turretZ];
    }

    shape(points, fill, stroke) {
        const ctx = this.ctx;
        ctx.beginPath();
        points.forEach(([x, z], i) => {
            const [sx, sy] = this.px(x, z);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
    }

    box(module, yaw) {
        const [x0, , z0] = module.min;
        const [x1, , z1] = module.max;
        const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
        if (module.frame === "hull") return corners;
        return corners.map(([x, z]) => this.fromTurret(x, z, yaw, module.frame === "gun"));
    }

    draw(vehicle) {
        const ctx = this.ctx;
        const h = this.h = vehicle.type.hologram;
        const MODULES = vehicle.armor.modules;
        const r = this.ratio;
        ctx.setTransform(r, 0, 0, r, 0, 0);
        ctx.clearRect(0, 0, WIDTH, HEIGHT);
        ctx.lineWidth = 1;
        ctx.shadowColor = "rgba(120, 230, 210, 0.6)";
        ctx.shadowBlur = 4;

        // Faint scan lines behind the outline.
        ctx.strokeStyle = "rgba(140, 230, 215, 0.06)";
        for (let y = 2; y < HEIGHT; y += 4) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(WIDTH, y);
            ctx.stroke();
        }

        const yaw = vehicle.turretYaw;
        const fire = vehicle.fire > 0;

        // Tracks with tread lines, or wheels.
        for (const run of h.running) {
            const { x0, x1, z0, z1 } = run;
            const st = this.state(vehicle, run.id);
            this.shape([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], st === "ok" ? "rgba(140,230,215,0.08)" : COLOURS[st], LINE);
            if (!run.treads) continue;
            ctx.strokeStyle = FAINT;
            for (let z = z0 + 0.2; z < z1; z += 0.35) {
                const [a, ay] = this.px(x0, z);
                const [b] = this.px(x1, z);
                ctx.beginPath();
                ctx.moveTo(a, ay);
                ctx.lineTo(b, ay);
                ctx.stroke();
            }
        }

        // Hull: sharp upper glacis at the front.
        this.shape(h.outline,
            fire ? "rgba(235, 90, 40, 0.18)" : "rgba(140, 230, 215, 0.05)", LINE);

        // Hull parts.
        for (const m of MODULES) {
            if (m.frame !== "hull" || m.crew) continue;
            const st = m.ammo || m.fuel ? (vehicle.modules[m.id]?.hp <= 0 ? "broken" : "ok") : this.state(vehicle, m.id);
            const fill = m.ammo ? (st === "ok" ? "rgba(240, 210, 120, 0.35)" : COLOURS.broken)
                : m.fuel ? (st === "ok" ? "rgba(120, 170, 240, 0.3)" : COLOURS.broken) : COLOURS[st];
            this.shape(this.box(m, yaw), fill, FAINT);
        }

        // Turret ring and turret.
        const ring = [];
        for (let i = 0; i < 24; i++) {
            const a = i / 24 * Math.PI * 2;
            ring.push(this.fromTurret(Math.sin(a) * h.ring.rx, Math.cos(a) * h.ring.rz + h.ring.dz, yaw));
        }
        this.shape(ring, "rgba(140, 230, 215, 0.06)", LINE);

        // Barrel (or barrels).
        const barrelState = this.state(vehicle, "barrel");
        for (const b of h.barrels) {
            const b0 = this.fromTurret(b.x + b.w, b.z0, yaw, true);
            const b1 = this.fromTurret(b.x - b.w, b.z0, yaw, true);
            const b2 = this.fromTurret(b.x - b.w * 0.9, b.z1, yaw, true);
            const b3 = this.fromTurret(b.x + b.w * 0.9, b.z1, yaw, true);
            this.shape([b0, b1, b2, b3], barrelState === "ok" ? "rgba(140,230,215,0.15)" : COLOURS[barrelState], LINE);
        }

        for (const m of MODULES) {
            if (m.frame === "hull" || m.crew) continue;
            const st = m.ammo ? (vehicle.modules[m.id]?.hp <= 0 ? "broken" : "ok") : this.state(vehicle, m.id);
            const fill = m.ammo ? (st === "ok" ? "rgba(240, 210, 120, 0.35)" : COLOURS.broken) : COLOURS[st];
            this.shape(this.box(m, yaw), fill, FAINT);
        }

        // Crew as round markers with a letter.
        ctx.shadowBlur = 0;
        ctx.font = "bold 9px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const [id, letter] of CREW) {
            const m = MODULES.find(x => x.id === id);
            const cx = (m.min[0] + m.max[0]) / 2;
            const cz = (m.min[2] + m.max[2]) / 2;
            const [hx, hz] = m.frame === "hull" ? [cx, cz] : this.fromTurret(cx, cz, yaw, m.frame === "gun");
            const [sx, sy] = this.px(hx, hz);
            const st = this.state(vehicle, id);
            ctx.beginPath();
            ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
            ctx.fillStyle = st === "ok" ? "rgba(20, 40, 38, 0.95)" : COLOURS[st];
            ctx.fill();
            ctx.strokeStyle = st === "ok" ? LINE : "rgba(255,255,255,0.7)";
            ctx.stroke();
            ctx.fillStyle = st === "dead" ? "#bbb" : "#e8fff9";
            ctx.fillText(letter, sx, sy + 0.5);
            if (st === "dead") {
                ctx.strokeStyle = "rgba(255,255,255,0.8)";
                ctx.beginPath();
                ctx.moveTo(sx - 4, sy - 4);
                ctx.lineTo(sx + 4, sy + 4);
                ctx.stroke();
            }
        }

        if (fire) {
            const flicker = 0.6 + 0.4 * Math.sin(performance.now() / 70);
            ctx.fillStyle = `rgba(255, 120, 40, ${flicker})`;
            ctx.font = "bold 11px system-ui, sans-serif";
            ctx.fillText(`FIRE ${Math.ceil(vehicle.fire)} s`, CX, HEIGHT - 8);
        }
    }

    text(vehicle) {
        const crewAlive = CREW.filter(([id]) => vehicle.modules[id].hp > 0).length;
        const crewTotal = CREW.length;
        const speed = Math.round(Math.abs(vehicle.speed) * 3.6);
        const rpm = Math.round((vehicle.drive.rpm || 0) / 10) * 10;
        const crewClass = crewAlive === crewTotal ? "" : crewAlive >= 2 ? "warn" : "bad";
        const info = `
            <div class="si-label">Speed</div><div class="si-big">${speed}<small> km/h</small></div>
            <div class="si-label">Gear</div><div class="si-val">${vehicle.drive.gearLabel}</div>
            <div class="si-label">RPM</div><div class="si-val">${rpm}</div>
            <div class="si-label">Crew</div><div class="si-val ${crewClass}">${crewAlive} / ${crewTotal}</div>`;
        if (info !== this.lastInfo) {
            this.info.innerHTML = info;
            this.lastInfo = info;
        }

        const notes = [];
        for (const id of REPAIRABLE) {
            const m = vehicle.modules[id];
            if (!m) continue;
            const name = m.name;
            if (m.hp <= 0) notes.push(`<div class="bad">${name}: repairing ${Math.max(0, Math.ceil(REPAIR_TIME - m.repair))} s</div>`);
            else if (m.hp < 50) notes.push(`<div class="warn">${name}: damaged</div>`);
        }
        if (vehicle.spawnProtected) notes.push(`<div class="good">Spawn protection</div>`);
        const html = notes.join("");
        if (html !== this.lastNotes) {
            this.notes.innerHTML = html;
            this.lastNotes = html;
        }
    }
}
