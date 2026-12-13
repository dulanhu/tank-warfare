import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import { SHELL_TYPES } from "../weapons/Ballistics.js";

// Keeps one battle in step between the host and the other players.
//
// Host: runs the shells, armour, damage, bots and capture points, and sends
//   everyone a snapshot about 15 times a second plus every shot, hit and
//   kill as it happens.
// Others: drive their own tank and send where it is about 20 times a
//   second, send their shots, and show what the host reports.

const HOST_RATE = 1 / 15;
const CLIENT_RATE = 1 / 20;

const shellById = id => SHELL_TYPES.find(s => s.id === id) || SHELL_TYPES[0];
const vec = a => new THREE.Vector3(a[0], a[1], a[2]);
const arr = v => [round(v.x), round(v.y), round(v.z)];
const round = x => Math.round(x * 1000) / 1000;

export class NetBattle {
    constructor(lobby) {
        this.lobby = lobby;
        this.isHost = lobby.isHost;
        this.session = null;
        this.timer = 0;
        this.applying = false;
        lobby.battle = this;
    }

    vehicle(id) {
        return this.session?.match.vehicles.find(v => v.id === id) || null;
    }

    // Called by the Session once its tanks exist.
    attach(session) {
        this.session = session;
        const match = session.match;

        match.on("fired", (owner, shell, start, direction) => {
            if (this.applying) return;
            const message = { t: "shot", o: owner.id, s: shell.id, p: arr(start), d: arr(direction) };
            if (this.isHost) this.lobby.broadcast(message, owner.kind === "remote" ? owner.id : null);
            else if (owner === session.player) this.lobby.send({ t: "fire", s: shell.id, p: message.p, d: message.d });
        });

        if (!this.isHost) {
            // Field actions are the host's call: ask for them.
            match.on("actionRequest", (vehicle, name, target) => {
                if (vehicle === session.player) this.lobby.send({ t: "act", a: name, v: target ? target.id : null });
            });
            return;
        }

        // Towing and field actions, so everyone sees the cable and pop-ups.
        const ids = (...vs) => vs.map(v => v ? v.id : null);
        match.on("towRequest", (a, b) => this.lobby.broadcast({ t: "tow", k: "request", v: ids(a, b) }));
        match.on("towDeclined", (a, b) => this.lobby.broadcast({ t: "tow", k: "declined", v: ids(a, b) }));
        match.on("towStart", (a, b) => this.lobby.broadcast({ t: "tow", k: "start", v: ids(a, b) }));
        match.on("towEnd", (a, b, reason) => this.lobby.broadcast({ t: "tow", k: "end", v: ids(a, b), r: reason }));
        for (const n of ["action", "actionDone", "actionCancelled"]) {
            match.on(n, (vehicle, name) => this.lobby.broadcast({ t: "act", n, v: vehicle.id, a: name }));
        }

        match.on("hit", (report, point, attacker, target) => {
            const r = { ...report, target: target.id, shell: report.shell.id };
            this.lobby.broadcast({ t: "hit", r: JSON.parse(JSON.stringify(r)), a: attacker ? attacker.id : null, v: target.id, p: arr(point), dmg: target.netDamage() });
        });
        match.on("destroyed", (vehicle, attacker, cause) => {
            this.lobby.broadcast({ t: "dead", v: vehicle.id, a: attacker ? attacker.id : null, c: cause });
        });
        match.on("pointCaptured", (point, team) => this.lobby.broadcast({ t: "ev", n: "pointCaptured", id: point.id, team }));
        match.on("pointNeutral", (point, team) => this.lobby.broadcast({ t: "ev", n: "pointNeutral", id: point.id, team }));
        match.on("pointCapturing", (point, team) => this.lobby.broadcast({ t: "ev", n: "pointCapturing", id: point.id, team }));
        match.on("matchOver", (winner, reason) => this.lobby.broadcast({ t: "ev", n: "matchOver", winner, reason }));
    }

    beforeUpdate() { }

    afterUpdate(session, dt) {
        this.timer += dt;
        if (this.isHost) {
            if (this.timer < HOST_RATE) return;
            this.timer = 0;
            const vehicles = {};
            const damage = {};
            for (const v of session.match.vehicles) {
                vehicles[v.id] = v.netState();
                damage[v.id] = v.netDamage();
            }
            const o = session.objectives;
            this.lobby.broadcast({
                t: "snap",
                v: vehicles,
                dmg: damage,
                o: {
                    score: o.score.map(x => Math.round(x * 10) / 10),
                    points: o.points.map(p => [p.owner, round(p.progress), p.counts[0], p.counts[1]])
                }
            });
        } else {
            if (this.timer < CLIENT_RATE || !session.player.alive) return;
            this.timer = 0;
            this.lobby.send({ t: "state", s: session.player.netState() });
        }
    }

    // ------------------------------------------------------------------
    // Host receives

    fromClient(id, message) {
        const vehicle = this.vehicle(id);
        if (!vehicle || !vehicle.alive) return;
        if (message.t === "state" && Array.isArray(message.s) && message.s.length >= 9 && message.s.length <= 16 && message.s.every(Number.isFinite)) {
            vehicle.setNetState(message.s);
        } else if (message.t === "fire" && Array.isArray(message.p) && Array.isArray(message.d)) {
            const start = vec(message.p);
            const direction = vec(message.d);
            if (!start.toArray().every(Number.isFinite) || !direction.toArray().every(Number.isFinite)) return;
            // The shot has to come from near that player's tank.
            if (start.distanceTo(vehicle.position) > 15) return;
            // Nobody may fire during the opening grace period.
            if (this.session.match.graceLeft > 1) return;
            vehicle.spawnProtected = false;
            direction.normalize();
            vehicle.justFired = 3;
            vehicle.tank.fireEffect();
            this.session.match.spawnShell(vehicle, shellById(message.s), start, direction);
        } else if (message.t === "act" && ["ext", "crew", "tow", "towAccept", "towEnd"].includes(message.a)) {
            const target = typeof message.v === "string" ? this.vehicle(message.v) : null;
            vehicle.applyAction(message.a, target);
        }
    }

    playerLeft(id) {
        const vehicle = this.vehicle(id);
        if (vehicle && vehicle.alive) vehicle.destroy(null, "left the battle");
    }

    // ------------------------------------------------------------------
    // Others receive

    fromHost(message) {
        const session = this.session;
        if (!session || session.ended) return;
        const match = session.match;

        switch (message.t) {
            case "snap": {
                for (const [id, state] of Object.entries(message.v)) {
                    const v = this.vehicle(id);
                    if (v && v !== session.player) v.setNetState(state);
                }
                for (const [id, damage] of Object.entries(message.dmg)) {
                    this.vehicle(id)?.setNetDamage(damage);
                }
                const o = session.objectives;
                o.score = message.o.score;
                message.o.points.forEach((p, i) => {
                    const point = o.points[i];
                    if (!point) return;
                    [point.owner, point.progress] = p;
                    point.counts = [p[2], p[3]];
                    point.contested = p[2] > 0 && p[3] > 0;
                });
                break;
            }
            case "shot": {
                const owner = this.vehicle(message.o);
                if (!owner || owner === session.player) return;
                this.applying = true;
                owner.tank.fireEffect();
                match.spawnShell(owner, shellById(message.s), vec(message.p), vec(message.d).normalize());
                this.applying = false;
                break;
            }
            case "hit": {
                const target = this.vehicle(message.v);
                if (!target) return;
                const attacker = message.a ? this.vehicle(message.a) : null;
                if (message.dmg) target.setNetDamage(message.dmg);
                const report = { ...message.r, target, shell: shellById(message.r.shell) };
                const point = vec(message.p);
                match.showRemoteHit(report, target, point);
                match.emit("hit", report, point, attacker, target);
                break;
            }
            case "dead": {
                const vehicle = this.vehicle(message.v);
                if (!vehicle || !vehicle.alive) return;
                vehicle.destroy(message.a ? this.vehicle(message.a) : null, message.c);
                break;
            }
            case "tow": {
                if (!Array.isArray(message.v)) return;
                const [a, b] = message.v.map(id => this.vehicle(id));
                if (!a || !b) return;
                if (message.k === "start") match.linkTow(a, b);
                else if (message.k === "end") match.unlinkTow(a, message.r);
                else if (message.k === "request") match.emit("towRequest", a, b);
                else if (message.k === "declined") match.emit("towDeclined", a, b);
                break;
            }
            case "act": {
                const vehicle = this.vehicle(message.v);
                if (vehicle && ["action", "actionDone", "actionCancelled"].includes(message.n)) {
                    match.emit(message.n, vehicle, message.a);
                }
                break;
            }
            case "ev": {
                if (message.n === "matchOver") {
                    const o = session.objectives;
                    o.over = true;
                    o.winner = message.winner;
                    o.overReason = message.reason;
                    match.emit("matchOver", message.winner, message.reason);
                } else {
                    const point = session.objectives.points.find(p => p.id === message.id);
                    if (point) match.emit(message.n, point, message.team);
                }
                break;
            }
        }
    }

    lostHost() {
        const session = this.session;
        if (session && !session.ended && !this.isHost) {
            session.end({ outcome: "disconnected", reason: "The host left, so the battle ended." });
        }
    }

    detach() {
        if (this.lobby.battle === this) this.lobby.battle = null;
        this.session = null;
    }
}
