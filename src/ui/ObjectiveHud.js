import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { START_SCORE } from "../game/Objectives.js";

// Score bar with the three points at the top of the screen, a line that
// says what is happening at the point you are on, and floating letters
// that show where each point is.

function el(tag, className, parent, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    parent.appendChild(e);
    return e;
}

const RELATION_CSS = { ally: "ally", enemy: "enemy", neutral: "neutral" };

export class ObjectiveHud {
    constructor(objectives, camera) {
        this.objectives = objectives;
        this.camera = camera;

        this.root = el("div", "objective-bar", document.body);
        const ally = el("div", "score ally", this.root);
        this.allyNumber = el("span", "score-number", ally, String(START_SCORE));
        this.allyFill = el("div", "score-fill", el("div", "score-track", ally));

        this.badges = {};
        const middle = el("div", "point-badges", this.root);
        for (const point of objectives.points) {
            this.badges[point.id] = el("div", "point-badge neutral", middle, point.id);
        }

        const enemy = el("div", "score enemy", this.root);
        this.enemyFill = el("div", "score-fill", el("div", "score-track", enemy));
        this.enemyNumber = el("span", "score-number", enemy, String(START_SCORE));

        // No scores to show when the points don't count (tutorial).
        if (!objectives.scoring) {
            ally.style.visibility = "hidden";
            enemy.style.visibility = "hidden";
        }

        this.status = el("div", "capture-status hidden", document.body);

        this.markers = {};
        for (const point of objectives.points) {
            const m = el("div", "point-marker neutral", document.body);
            el("div", "marker-letter", m, point.id);
            m.distance = el("div", "marker-distance", m, "");
            this.markers[point.id] = m;
        }
        this.tmp = new THREE.Vector3();
    }

    update(player) {
        const o = this.objectives;
        const allyTeam = o.playerTeam;
        const allyScore = o.score[allyTeam];
        const enemyScore = o.score[1 - allyTeam];
        this.allyNumber.textContent = String(Math.ceil(allyScore));
        this.enemyNumber.textContent = String(Math.ceil(enemyScore));
        this.allyFill.style.width = `${(allyScore / START_SCORE) * 100}%`;
        this.enemyFill.style.width = `${(enemyScore / START_SCORE) * 100}%`;

        for (const point of o.points) {
            const relation = o.relation(point.owner);
            const badge = this.badges[point.id];
            const progressTeam = point.progress > 0 ? 0 : 1;
            const towards = o.relation(progressTeam) === "ally" ? "var(--ally)" : "var(--enemy)";
            const share = Math.round(Math.abs(point.progress) * 100);
            badge.className = `point-badge ${RELATION_CSS[relation]}${point.contested ? " contested" : ""}`;
            badge.style.setProperty("--ring", point.owner < 0 && share > 0
                ? `conic-gradient(${towards} ${share}%, rgba(255,255,255,0.15) 0)`
                : "none");

            const marker = this.markers[point.id];
            marker.className = `point-marker ${RELATION_CSS[relation]}`;
            const ground = o.match.heightAt(point.x, point.z);
            this.tmp.set(point.x, ground + 12, point.z);
            const distance = player ? player.position.distanceTo(this.tmp) : 0;
            this.tmp.project(this.camera);
            const visible = this.tmp.z < 1 && Math.abs(this.tmp.x) < 1.05 && Math.abs(this.tmp.y) < 1.05 && distance > point.r;
            marker.style.display = visible ? "" : "none";
            if (visible) {
                marker.style.left = `${(this.tmp.x * 0.5 + 0.5) * window.innerWidth}px`;
                marker.style.top = `${(-this.tmp.y * 0.5 + 0.5) * window.innerHeight}px`;
                marker.distance.textContent = `${Math.round(distance)} m`;
            }
        }

        // What is happening at the point you are on.
        const point = player && player.alive ? o.pointAt(player.position) : null;
        if (!point || o.over) {
            this.status.classList.add("hidden");
            return;
        }
        this.status.classList.remove("hidden");
        const mine = player.team;
        const ownProgress = mine === 0 ? point.progress : -point.progress;
        if (point.contested) {
            this.status.textContent = `Point ${point.id} contested: destroy the enemy on the point`;
        } else if (point.owner === mine) {
            this.status.textContent = `Point ${point.id} is held by your team`;
        } else if (point.owner >= 0) {
            this.status.textContent = `Taking point ${point.id} from the enemy ${Math.round((1 - Math.abs(point.progress)) * 100)}%`;
        } else {
            this.status.textContent = `Capturing point ${point.id}  ${Math.max(0, Math.round(ownProgress * 100))}%`;
        }
    }

    setVisible(visible) {
        const display = visible ? "" : "none";
        this.root.style.display = display;
        this.status.style.display = display;
        for (const m of Object.values(this.markers)) m.style.visibility = visible ? "" : "hidden";
    }

    dispose() {
        this.root.remove();
        this.status.remove();
        for (const m of Object.values(this.markers)) m.remove();
    }
}
