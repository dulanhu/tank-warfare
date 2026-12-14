import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// On-screen reports of hits: what your shell did to the enemy (with a
// top-down damage diagram), hits you take, and who knocked out whom.
// Layout and drawings are original to this game.

const OUTCOME_TEXT = {
    penetration: "PENETRATION",
    ricochet: "RICOCHET",
    "non-penetration": "NON-PENETRATION",
    hit: "HIT",
    protected: "SPAWN PROTECTED",
    destroyed: "TARGET DESTROYED"
};

const OUTCOME_CLASS = {
    penetration: "good",
    destroyed: "good",
    ricochet: "warn",
    "non-penetration": "bad",
    hit: "warn",
    protected: "warn"
};

const DEG = 180 / Math.PI;

function el(tag, className, parent, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
}

export class CombatFeed {
    constructor() {
        this.root = el("div", "combat-feed", document.body);

        this.card = el("div", "hit-card hidden", this.root);
        this.cardTitle = el("div", "hit-title", this.card);
        this.cardTarget = el("div", "hit-target", this.card);
        const body = el("div", "hit-body", this.card);
        this.diagram = el("canvas", "hit-diagram", body);
        this.diagram.width = 120;
        this.diagram.height = 170;
        this.cardDetails = el("div", "hit-details", body);
        this.cardTimer = 0;

        this.incoming = el("div", "incoming-feed", document.body);
        this.kills = el("div", "kill-feed", document.body);
        this.banner = el("div", "centre-banner hidden", document.body);
        this.popups = el("div", "capture-popups", document.body);
        this.bannerTimer = 0;
    }

    // A hit that the player's shell made.
    showHit(report, hitPointWorld) {
        const destroyed = report.destroyed;
        const outcome = destroyed ? "destroyed" : report.outcome;

        this.card.className = `hit-card ${OUTCOME_CLASS[outcome] || ""}`;
        this.cardTitle.textContent = OUTCOME_TEXT[outcome] || outcome.toUpperCase();
        this.cardTarget.textContent = `${report.target.name} · ${Math.round(report.distance)} m · ${report.shell.id}`;

        const lines = [];
        if (report.spaced.length) lines.push(`Through ${report.spaced.join(", ")}`);
        if (report.plate) {
            if (report.effective) {
                // Aluminium is shown as its real thickness and its steel equal.
                const plate = report.material === "aluminium"
                    ? `${Math.round(report.realThickness)} mm aluminium (${Math.round(report.thickness)} mm steel)`
                    : `${Math.round(report.thickness)} mm`;
                lines.push(`${report.plate}: ${plate} at ${Math.round(report.angle * DEG)}°`);
                const what = report.shell.kind === "bullet" ? "round" : "shell";
                lines.push(`= ${Math.round(report.effective)} mm effective, ${what} ${Math.round(report.penetration)} mm`);
            } else if (!report.spaced.length) {
                lines.push(`${report.plate}`);
            }
        }
        if (report.note) lines.push(report.note);
        if (report.breached) lines.push("The blast broke through the thin hull.");
        if (report.pressure >= 100) lines.push(report.pressure >= 5000 ? "Blast pressure inside: over 5,000 kPa" : `Blast pressure inside: ${report.pressure.toLocaleString("en-US")} kPa`);
        if (report.outcome === "ricochet") lines.push("The shell glanced off the sloped armour.");
        if (report.outcome === "non-penetration") lines.push("The armour stopped the shell.");
        if (report.outcome === "protected") lines.push("This vehicle is still in its start area and can't be hurt yet.");

        this.cardDetails.innerHTML = "";
        for (const line of lines) el("div", "hit-line", this.cardDetails, line);
        for (const event of report.events) {
            el("div", `hit-event ${event.state.replace(/\s/g, "-")}`, this.cardDetails,
                `${event.name} ${event.state}`);
        }
        if (destroyed) el("div", "hit-event destroyed", this.cardDetails, `Knocked out: ${report.target.destroyCause || "destroyed"}`);

        this.drawDiagram(report.target, hitPointWorld, report);
        this.cardTimer = 5;
    }

    drawDiagram(target, point, report) {
        const ctx = this.diagram.getContext("2d");
        const w = this.diagram.width;
        const h = this.diagram.height;
        ctx.clearRect(0, 0, w, h);

        // Top view, front of the tank at the top. Hull x is to the tank's
        // left, so draw it mirrored to put the tank's left on the left.
        const holo = target.type.hologram;
        const scale = holo.diagramScale;
        const cx = w / 2;
        const cy = h / 2 + 4;
        const toScreen = (x, z) => [cx - x * scale, cy - z * scale];

        ctx.save();
        ctx.lineWidth = 1;

        // Tracks and hull outline.
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        for (const run of holo.running) {
            const [x0, y0] = toScreen(run.x1, run.z1);
            const [x1, y1] = toScreen(run.x0, run.z0);
            const failed = target.modules[run.id].hp <= 0;
            ctx.fillStyle = failed ? "rgba(255,70,50,0.55)" : "rgba(255,255,255,0.08)";
            ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
            ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        }
        ctx.beginPath();
        holo.diagramOutline.forEach(([x, z], i) => {
            const [sx, sy] = toScreen(x, z);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fillStyle = "rgba(255,255,255,0.05)";
        ctx.fill();
        ctx.stroke();

        // Turret ring, turned to where the turret points.
        const turretCentre = toScreen(0, holo.turretZ);
        ctx.beginPath();
        ctx.ellipse(turretCentre[0], turretCentre[1], holo.ring.diagramRx * scale, holo.ring.diagramRz * scale, 0, 0, Math.PI * 2);
        ctx.stroke();
        const yaw = target.turretYaw;
        ctx.beginPath();
        ctx.moveTo(turretCentre[0], turretCentre[1]);
        const reach = Math.max(...holo.barrels.map(b => b.z1)) * 0.7;
        ctx.lineTo(turretCentre[0] - Math.sin(yaw) * reach * scale, turretCentre[1] - Math.cos(yaw) * reach * scale);
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.lineWidth = 1;

        // Modules and crew, coloured by condition.
        const frames = target.frames();
        for (const module of target.armor.modules) {
            const state = target.modules[module.id];
            const centre = new THREE.Vector3(
                (module.min[0] + module.max[0]) / 2,
                (module.min[1] + module.max[1]) / 2,
                (module.min[2] + module.max[2]) / 2
            ).applyMatrix4(frames[module.frame].matrix).applyMatrix4(frames.hull.inverse);
            const sizeX = (module.max[0] - module.min[0]) * scale;
            const sizeZ = (module.max[2] - module.min[2]) * scale;
            const [sx, sy] = toScreen(centre.x, centre.z);

            const hit = report.events.some(e => e.id === module.id);
            ctx.fillStyle = state.hp <= 0 ? "rgba(255,60,40,0.85)"
                : state.hp < 50 ? "rgba(255,170,40,0.8)"
                    : hit ? "rgba(255,220,90,0.7)" : "rgba(200,210,200,0.22)";

            if (module.crew) {
                ctx.beginPath();
                ctx.arc(sx, sy, 5, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.fillRect(sx - sizeX / 2, sy - sizeZ / 2, sizeX, sizeZ);
            }
        }

        // Where the shell struck.
        if (point) {
            const local = point.clone().applyMatrix4(frames.hull.inverse);
            const [sx, sy] = toScreen(local.x, local.z);
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(sx - 6, sy - 6); ctx.lineTo(sx + 6, sy + 6);
            ctx.moveTo(sx + 6, sy - 6); ctx.lineTo(sx - 6, sy + 6);
            ctx.stroke();
        }

        ctx.restore();
    }

    // A hit the player's own tank took.
    showIncoming(report, attackerName) {
        const item = el("div", `incoming ${OUTCOME_CLASS[report.outcome] === "good" ? "bad" : "warn"}`, this.incoming);
        const outcome = report.outcome === "protected" ? "hit you, but spawn protection stopped it"
            : report.outcome === "penetration" ? "penetrated your armour"
            : report.outcome === "ricochet" ? "ricocheted off you"
                : report.outcome === "non-penetration" ? "didn't get through" : "hit you";
        el("div", "incoming-title", item, `${attackerName} ${outcome}`);
        if (report.events.length) {
            el("div", "incoming-events", item, report.events.map(e => `${e.name} ${e.state}`).join(" · "));
        }
        setTimeout(() => item.remove(), 5000);
        while (this.incoming.children.length > 4) this.incoming.firstChild.remove();
    }

    kill(attacker, victim, cause, highlight) {
        const item = el("div", `kill${highlight ? " mine" : ""}`, this.kills);
        el("span", `team-${attacker ? attacker.team : 9}`, item, attacker ? attacker.name : "—");
        el("span", "kill-arrow", item, " ▸ ");
        el("span", `team-${victim.team}`, item, victim.name);
        if (cause) el("span", "kill-cause", item, ` (${cause})`);
        setTimeout(() => item.remove(), 8000);
        while (this.kills.children.length > 6) this.kills.firstChild.remove();
    }

    // Short notice about a capture point, e.g. "Allies are capturing A".
    showPopup(letter, text, className = "", seconds = 3.5) {
        const item = el("div", `capture-popup ${className}`, this.popups);
        el("span", "capture-popup-letter", item, letter);
        el("span", "capture-popup-text", item, text);
        setTimeout(() => item.remove(), seconds * 1000);
        while (this.popups.children.length > 2) this.popups.firstChild.remove();
    }

    showBanner(text, seconds = 3, className = "") {
        this.banner.textContent = text;
        this.banner.className = `centre-banner ${className}`;
        this.bannerTimer = seconds;
    }

    update(dt) {
        if (this.cardTimer > 0) {
            this.cardTimer -= dt;
            if (this.cardTimer <= 0) this.card.classList.add("hidden");
        }
        if (this.bannerTimer > 0) {
            this.bannerTimer -= dt;
            if (this.bannerTimer <= 0) this.banner.classList.add("hidden");
        }
    }

    dispose() {
        this.root.remove();
        this.incoming.remove();
        this.kills.remove();
        this.banner.remove();
        this.popups.remove();
    }
}
