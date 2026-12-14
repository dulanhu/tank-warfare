import { ballisticsAt } from "../weapons/Ballistics.js";

// Draws the aiming reticles and the weapon readout on a canvas overlay.
// All reticle designs here are original to this game.

const AMBER = "#ffb34c";
const WHITE = "rgba(255,255,255,0.92)";
const SIGHT_INK = "rgba(20, 24, 18, 0.9)";

// Our own simple icons for the action bar.
const svg = body => `<svg class="slot-icon" viewBox="0 0 40 40">${body}</svg>`;
const ICONS = {
    ap: svg(`<path d="M8 23h20l6-3-6-3H8z" fill="#c9b68a"/><path d="M28 17l6 3-6 3z" fill="#3b3a36"/><rect x="12" y="17" width="2.5" height="6" fill="#b4693c"/><rect x="5" y="17.5" width="3" height="5" fill="#8a7a58"/>`),
    he: svg(`<path d="M8 23h18c4 0 8-1.5 8-3s-4-3-8-3H8z" fill="#7d8a66"/><rect x="20" y="17" width="2.5" height="6" fill="#e2c443"/><rect x="5" y="17.5" width="3" height="5" fill="#8a7a58"/>`),
    heat: svg(`<path d="M8 23h14l12-3-12-3H8z" fill="#9a8a5a"/><path d="M22 17l12 3-12 3z" fill="#6f6a5c"/><rect x="17" y="17" width="2.5" height="6" fill="#d8b24a"/><path d="M5 17l3 1v4l-3 1z" fill="#8a7a58"/>`),
    hesh: svg(`<path d="M8 23h17c5 0 9-1 9-3s-4-3-9-3H8z" fill="#8a8a6a"/><rect x="18" y="17" width="2.5" height="6" fill="#c8402f"/><rect x="5" y="17.5" width="3" height="5" fill="#8a7a58"/>`),
    ext: svg(`<rect x="14" y="12" width="11" height="22" rx="4" fill="#c8392f"/><rect x="16" y="8" width="7" height="5" fill="#555"/><path d="M23 9h7l2 4" stroke="#555" stroke-width="2" fill="none"/><rect x="14" y="18" width="11" height="3" fill="#f2e6c8"/>`),
    tow: svg(`<path d="M6 26h8M26 26h8" stroke="#c9c2ae" stroke-width="3"/><circle cx="17" cy="26" r="3.5" stroke="#c9c2ae" stroke-width="2.5" fill="none"/><circle cx="23" cy="26" r="3.5" stroke="#c9c2ae" stroke-width="2.5" fill="none"/><path d="M20 8v8a4 4 0 1 1-4 4" stroke="#c9c2ae" stroke-width="2.5" fill="none"/>`),
    crew: svg(`<circle cx="17" cy="13" r="5" fill="#c9c2ae"/><path d="M8 32c0-6 4-10 9-10s9 4 9 10z" fill="#c9c2ae"/><path d="M29 14v10M24 19h10" stroke="#8fe0a0" stroke-width="3"/>`)
};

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
            "CLICK TO PLAY · MOUSE AIM · LMB FIRE · SPACE MACHINE GUN · SHIFT SIGHT · RMB ZOOM · R RANGEFINDER · " +
            "WHEEL CAMERA / SIGHT RANGE · WASD DRIVE · 1 / 2 SHELL · 6 EXTINGUISHER · 0 TOW · = NEW CREW · C FREE LOOK · ESC MENU";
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
        this.drawRangefinder(ctx, cw, ch, state);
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

        // Range drum: the scale turns past a fixed index as you set the
        // range with the mouse wheel. The gun is raised to match, so the
        // aiming wedge is where the shell lands at that range.
        const shell = state.loadedShell || state.selectedShell;
        const range = state.range ?? 0;
        const drumX = cx - radius * 0.74;
        const drumH = Math.min(220, radius * 1.1);
        const pxPerMetre = 0.11;
        ctx.save();
        ctx.beginPath();
        ctx.rect(drumX - 22, cy - drumH / 2, 44, drumH);
        ctx.clip();
        ctx.fillStyle = "rgba(235, 228, 205, 0.55)";
        ctx.fillRect(drumX - 22, cy - drumH / 2, 44, drumH);
        ctx.strokeStyle = SIGHT_INK;
        ctx.fillStyle = SIGHT_INK;
        ctx.lineWidth = 1.2;
        ctx.font = "600 12px Arial";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let r = 0; r <= 3000; r += 100) {
            const y = cy + (r - range) * pxPerMetre * -1;
            if (y < cy - drumH / 2 - 10 || y > cy + drumH / 2 + 10) continue;
            const major = r % 500 === 0;
            ctx.beginPath();
            ctx.moveTo(drumX + 4, y);
            ctx.lineTo(drumX + (major ? 18 : 11), y);
            ctx.stroke();
            if (r % 200 === 0 || major) ctx.fillText(String(r / 100), drumX + 1, y);
        }
        ctx.restore();
        // Fixed index on the drum.
        ctx.strokeStyle = SIGHT_INK;
        ctx.fillStyle = SIGHT_INK;
        ctx.strokeRect(drumX - 22, cy - drumH / 2, 44, drumH);
        ctx.beginPath();
        ctx.moveTo(drumX + 22, cy);
        ctx.lineTo(drumX + 32, cy - 6);
        ctx.lineTo(drumX + 32, cy + 6);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(drumX - 22, cy);
        ctx.lineTo(drumX + 22, cy);
        ctx.stroke();
        ctx.font = "700 12px Arial";
        ctx.textAlign = "center";
        ctx.fillText(shell.id, drumX, cy - drumH / 2 - 12);

        // Stadia marks above the centre: a 2.3 m tall tank fills the gap
        // to the matching mark at 400, 800 and 1200 m.
        ctx.lineWidth = 1.2;
        ctx.textAlign = "left";
        ctx.font = "600 10px Arial";
        const stadiaX = cx + 46;
        ctx.beginPath();
        ctx.moveTo(stadiaX, cy);
        ctx.lineTo(stadiaX + 10, cy);
        ctx.stroke();
        for (const [metres, label] of [[400, "4"], [800, "8"], [1200, "12"]]) {
            const y = cy - (2.3 / metres) * pxPerRad;
            if (cy - y < 4) continue;
            ctx.beginPath();
            ctx.moveTo(stadiaX, y);
            ctx.lineTo(stadiaX + 10, y);
            ctx.stroke();
            ctx.fillText(label, stadiaX + 13, y);
        }

        ctx.restore();

        // Magnification readout above the eyepiece.
        ctx.save();
        ctx.fillStyle = "rgba(220, 210, 180, 0.85)";
        ctx.font = "600 13px Arial";
        ctx.textAlign = "center";
        ctx.fillText(`${state.zoom}x`, cx, Math.max(16, cy - radius - 10));
        // Range readouts sit to the right of the aiming mark, clear of
        // the ammo bar below the eyepiece.
        ctx.textAlign = "left";
        ctx.fillText(`RANGE SET ${Math.round(range)} m`, cx + radius * 0.42, cy + radius * 0.3);
        ctx.font = "500 11px Arial";
        ctx.fillText("wheel to change", cx + radius * 0.42, cy + radius * 0.3 + 15);
        ctx.restore();
    }

    // Laser-style rangefinder readout (R), in both views.
    drawRangefinder(ctx, w, h, state) {
        const rf = state.rangefinder;
        if (!rf) return;
        let text = null;
        if (rf.measuring > 0) text = "MEASURING…";
        else if (rf.shown > 0) text = rf.value >= 0 ? `DISTANCE ${rf.value} m` : "NO READING";
        const sight = state.mode === "sight";
        const radius = Math.min(w, h) * 0.46;
        const x = sight ? w / 2 + radius * 0.42 : w / 2;
        const y = sight ? h / 2 + radius * 0.3 + 38 : h / 2 + 48;
        ctx.save();
        ctx.textAlign = sight ? "left" : "center";
        ctx.textBaseline = "middle";
        if (text) {
            ctx.font = "700 15px Arial";
            ctx.fillStyle = sight ? "rgba(255, 90, 60, 0.95)" : "rgba(255, 220, 160, 0.95)";
            ctx.shadowColor = "rgba(0,0,0,0.9)";
            ctx.shadowBlur = 3;
            ctx.fillText(text, x, y);
        }
        if (rf.cooldown > 0 && rf.measuring <= 0) {
            ctx.font = "600 11px Arial";
            ctx.fillStyle = "rgba(220, 210, 180, 0.8)";
            ctx.fillText(`R ready in ${Math.ceil(rf.cooldown)} s`, x, y + 17);
        }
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
        const v = state.vehicle;
        const loaded = state.loadedShell;
        const clip = v ? v.type.clip : 1;
        const ready = v ? v.loaded.length : loaded ? 1 : 0;
        let status = state.reloadFraction > 0
            ? `Loading ${state.reloadSeconds.toFixed(1)} s`
            : loaded ? "Ready" : "Empty";
        // Twin rifles: how many of them are loaded.
        if (clip > 1) status = `${ready} / ${clip} ready` + (state.reloadFraction > 0 ? ` · loading ${state.reloadSeconds.toFixed(1)} s` : "");
        if (v?.rearm.active) status += " · rearming";

        const slot = (key, icon, count, classes, fill = 0, title = "") =>
            `<div class="slot ${classes}" title="${title}"><span class="slot-key">${key}</span>${icon}` +
            (count !== null ? `<span class="slot-count">${count}</span>` : "") +
            (fill > 0 ? `<span class="slot-fill" style="height:${Math.round(fill * 100)}%"></span>` : "") + `</div>`;

        const shellList = v ? v.shells : [];
        const shells = shellList.map((shell, i) => {
            const classes = [shell === state.selectedShell ? "selected" : "", shell === loaded ? "loaded" : ""].join(" ");
            const fill = shell === state.selectedShell ? state.reloadFraction : 0;
            const icon = ICONS[shell.kind] || (shell.kind === "aphe" ? ICONS.ap : ICONS.he);
            return slot(i + 1, icon, state.ammo[shell.id], classes, fill, shell.label);
        }).join("");

        let actions = "";
        if (v) {
            const a = v.actions;
            const burning = v.fire > 0;
            const extClasses = a.extTimer > 0 ? "active" : burning && a.extCd <= 0 ? "ready alert" : "off";
            actions += slot(6, ICONS.ext, a.extCd > 0 && a.extTimer <= 0 ? `${Math.ceil(a.extCd)}` : null, extClasses,
                a.extTimer > 0 ? a.extTimer / 2.5 : a.extCd > 0 ? a.extCd / 30 : 0, "Fire extinguisher");
            const towClasses = state.towing ? "active" : state.towOffer ? "ready alert" : state.nearTeammate ? "ready" : "off";
            actions += slot(0, ICONS.tow, null, towClasses, 0, "Tow a teammate");
            const crewClasses = a.crewTimer > 0 ? "active" : state.canRefillCrew && a.crewCd <= 0 ? "ready" : "off";
            actions += slot("=", ICONS.crew, a.crewCd > 0 && a.crewTimer <= 0 ? `${Math.ceil(a.crewCd)}` : null, crewClasses,
                a.crewTimer > 0 ? a.crewTimer / 8 : a.crewCd > 0 ? a.crewCd / 60 : 0, "Replace crew at a capture point");
        }

        const mg = state.mg;
        let mgLine = "";
        if (mg) {
            const spec = mg.spec;
            const mgState = mg.reloading > 0 ? `<span class="warn">${spec.fixed ? "new magazine" : "new box"} ${Math.ceil(mg.reloading)} s</span>`
                : !mg.usable ? `<span class="bad">no ${spec.crew}</span>` : mg.belt === 0 ? `<span class="bad">empty</span>` : "";
            mgLine = `<div class="mg-line"><span class="mg-name">${spec.name}</span> <b>${mg.belt}</b><span class="mg-res"> / ${mg.reserve}</span> ${mgState}<span class="mg-key">Space</span></div>`;
        }

        const html = `${mgLine}<div class="action-bar">${shells}<span class="slot-gap"></span>${actions}</div>
            <div class="shell-status">${(loaded || state.selectedShell)?.id || "—"} · ${status}</div>`;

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
