import { ballisticsAt, SHELL_TYPES } from "../weapons/Ballistics.js";

// Draws the aiming reticles and the weapon readout on a canvas overlay.
// All reticle designs here are original to this game.

const AMBER = "#ffb34c";
const WHITE = "rgba(255,255,255,0.92)";
const SIGHT_INK = "rgba(20, 24, 18, 0.9)";

export class Hud {
    constructor() {
        this.canvas = document.createElement("canvas");
        this.canvas.id = "reticle-canvas";
        Object.assign(this.canvas.style, {
            position: "fixed",
            left: "0",
            top: "0",
            // Without an explicit size the canvas shows at its pixel size,
            // which on high-DPI screens is twice the window and pushes the
            // centre of the reticle off into the bottom-right corner.
            width: "100vw",
            height: "100vh",
            pointerEvents: "none",
            zIndex: "100"
        });
        document.body.appendChild(this.canvas);
        this.ctx = this.canvas.getContext("2d");

        this.panel = document.createElement("div");
        this.panel.id = "weapon-panel";
        document.body.appendChild(this.panel);

        this.help = document.createElement("div");
        this.help.id = "controls-help";
        this.help.innerHTML =
            "CLICK TO PLAY · MOUSE AIM · LMB FIRE · SHIFT SIGHT · RMB ZOOM · " +
            "WHEEL CAMERA DISTANCE · WASD DRIVE · 1 / 2 SHELL · C FREE LOOK · ESC MENU";
        document.body.appendChild(this.help);

        this.speedEl = document.getElementById("speed");
        this.ammoEl = document.getElementById("ammo");

        this.resize();
        window.addEventListener("resize", () => this.resize());
    }

    setVisible(visible) {
        this.canvas.style.display = visible ? "" : "none";
        this.panel.style.display = visible ? "" : "none";
        this.help.style.display = visible ? "" : "none";
    }

    dispose() {
        this.canvas.remove();
        this.panel.remove();
        this.help.remove();
    }

    resize() {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        this.ratio = ratio;
        this.canvas.width = Math.floor(window.innerWidth * ratio);
        this.canvas.height = Math.floor(window.innerHeight * ratio);
    }

    setLocked(locked) {
        this.help.classList.toggle("dim", locked);
    }

    // state: { mode, zoom, fov, gunScreen, gunAligned, aimDistance,
    //          reloadFraction, loadedShell, selectedShell, ammo, speedKmh }
    draw(state) {
        const ctx = this.ctx;
        const w = this.canvas.width;
        const h = this.canvas.height;
        const r = this.ratio;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.setTransform(r, 0, 0, r, 0, 0);

        const cw = w / r;
        const ch = h / r;

        if (state.mode === "sight") {
            this.drawSight(ctx, cw, ch, state);
        } else {
            this.drawThirdPerson(ctx, cw, ch, state);
        }

        this.drawGunMarker(ctx, cw, ch, state);
        this.updatePanel(state);
    }

    drawThirdPerson(ctx, w, h, state) {
        const cx = w / 2;
        const cy = h / 2;

        ctx.save();
        const ink = state.aimEnemy ? "rgba(255,90,70,0.95)" : WHITE;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;
        ctx.shadowColor = "rgba(0,0,0,0.8)";
        ctx.shadowBlur = 3;

        // Four short ticks around an open centre.
        const gap = 7;
        const len = 9;
        ctx.beginPath();
        ctx.moveTo(cx - gap - len, cy); ctx.lineTo(cx - gap, cy);
        ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + len, cy);
        ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + len);
        ctx.stroke();

        ctx.fillStyle = ink;
        ctx.fillRect(cx - 1, cy - 1, 2, 2);

        // Distance to where the crosshair points.
        if (state.aimDistance) {
            ctx.font = "600 11px Arial";
            ctx.textAlign = "left";
            ctx.fillText(`${Math.round(state.aimDistance)} m`, cx + 22, cy + 18);
        }

        ctx.restore();
    }

    drawSight(ctx, w, h, state) {
        const cx = w / 2;
        const cy = h / 2;
        const radius = Math.min(w, h) * 0.46;

        // Dark surround with a round eyepiece.
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.96)";
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.arc(cx, cy, radius, 0, Math.PI * 2, true);
        ctx.fill("evenodd");

        // Slight tint toward the edge of the glass.
        const glass = ctx.createRadialGradient(cx, cy, radius * 0.6, cx, cy, radius);
        glass.addColorStop(0, "rgba(0,0,0,0)");
        glass.addColorStop(1, "rgba(0,0,0,0.45)");
        ctx.fillStyle = glass;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.clip();

        // Pixels per radian at the screen centre.
        const pxPerRad = (h / 2) / Math.tan(state.fov / 2);

        ctx.strokeStyle = SIGHT_INK;
        ctx.fillStyle = SIGHT_INK;
        ctx.lineWidth = 1.4;

        // Horizontal bars leave the centre clear.
        const gap = 26;
        ctx.beginPath();
        ctx.moveTo(cx - radius, cy); ctx.lineTo(cx - gap, cy);
        ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + radius, cy);
        ctx.stroke();

        // Small mil ticks along the bars for judging lead (every 4 mrad).
        for (let i = 1; i < 30; i++) {
            const offset = i * 0.004 * pxPerRad;
            if (offset < gap) continue;
            if (offset > radius) break;
            const tall = i % 2 === 0 ? 7 : 4;
            for (const s of [-1, 1]) {
                ctx.beginPath();
                ctx.moveTo(cx + s * offset, cy);
                ctx.lineTo(cx + s * offset, cy - tall);
                ctx.stroke();
            }
        }

        // Aiming post: a narrow wedge pointing up at the centre.
        ctx.beginPath();
        ctx.moveTo(cx, cy + 1);
        ctx.lineTo(cx - 5, cy + 16);
        ctx.lineTo(cx + 5, cy + 16);
        ctx.closePath();
        ctx.fill();

        // Range scale for the loaded shell. Put the mark for the target's
        // range on the target; the shell drops onto it.
        const shell = state.loadedShell || state.selectedShell;
        const scaleX = cx - 60;

        ctx.beginPath();
        ctx.moveTo(scaleX, cy);
        ctx.lineTo(scaleX, cy + ballisticsAt(shell, 2000).angle * pxPerRad);
        ctx.stroke();

        ctx.font = "600 12px Arial";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";

        let lastLabelY = -Infinity;

        for (let range = 200; range <= 2000; range += 200) {
            const y = cy + ballisticsAt(shell, range).angle * pxPerRad;
            const major = range % 400 === 0;

            ctx.beginPath();
            ctx.moveTo(scaleX, y);
            ctx.lineTo(scaleX + (major ? 12 : 6), y);
            ctx.stroke();

            // At low zoom the marks crowd together; skip labels that would
            // overlap the one above.
            if (major && y - lastLabelY >= 13) {
                ctx.fillText(String(range / 100), scaleX - 5, y);
                lastLabelY = y;
            }
        }

        ctx.textAlign = "center";
        ctx.fillText(shell.id, scaleX, cy - 14);

        ctx.restore();

        // Magnification readout above the eyepiece.
        ctx.save();
        ctx.fillStyle = "rgba(220, 210, 180, 0.85)";
        ctx.font = "600 13px Arial";
        ctx.textAlign = "center";
        ctx.fillText(`${state.zoom}x`, cx, Math.max(16, cy - radius - 10));
        ctx.restore();
    }

    // Where the gun really points, which lags behind the crosshair while
    // the turret turns. A ring fills as the gun reloads.
    drawGunMarker(ctx, w, h, state) {
        if (!state.gunScreen) return;

        const { x, y } = state.gunScreen;
        const size = state.mode === "sight" ? 11 : 9;

        ctx.save();
        ctx.lineWidth = 2;
        ctx.shadowColor = "rgba(0,0,0,0.8)";
        ctx.shadowBlur = 3;

        ctx.strokeStyle = state.gunAligned ? "rgba(140, 230, 140, 0.95)" : AMBER;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.stroke();

        if (state.reloadFraction > 0) {
            ctx.strokeStyle = "rgba(255,255,255,0.85)";
            ctx.beginPath();
            ctx.arc(
                x, y, size + 5,
                -Math.PI / 2,
                -Math.PI / 2 + (1 - state.reloadFraction) * Math.PI * 2
            );
            ctx.stroke();
        }

        ctx.restore();
    }

    updatePanel(state) {
        const loaded = state.loadedShell;
        const status = state.reloadFraction > 0
            ? `LOADING ${state.reloadSeconds.toFixed(1)} s`
            : "READY";

        const rows = SHELL_TYPES.map((shell, i) => {
            const selected = shell === state.selectedShell;
            return `<div class="shell-row${selected ? " selected" : ""}">
                <span class="key">${i + 1}</span>
                <span class="name">${shell.label}</span>
                <span class="count">${state.ammo[shell.id]}</span>
            </div>`;
        }).join("");

        const html = `${rows}
            <div class="shell-status">${loaded ? loaded.id : "EMPTY"} · ${status}</div>`;

        if (html !== this.lastPanel) {
            this.panel.innerHTML = html;
            this.lastPanel = html;
        }

        if (this.speedEl) this.speedEl.textContent = Math.round(state.speedKmh);

        if (this.ammoEl) {
            const total = Object.values(state.ammo).reduce((a, b) => a + b, 0);
            this.ammoEl.textContent = total;
        }
    }
}
