import { createTransport } from "./Transport.js";
import { randomMap, getMap } from "../maps/maps.js";
import { randomWeather } from "../world/weather.js";
import { VEHICLE_TYPES, botVehicle } from "../vehicles/types.js";

const cleanVehicle = id => (VEHICLE_TYPES[id] ? id : "t54");
const cleanBotVehicles = id => (id === "mixed" || VEHICLE_TYPES[id] ? id : "mixed");

// A lobby: one player hosts, friends join with a short code, everyone picks
// a team, and the host adds bots and starts the battle. The host's computer
// runs the battle's rules; everyone else sends their own tank's movement
// and shots and shows what the host reports.

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const ID_PREFIX = "tankwarfare-v1-";
const MAX_PLAYERS = 16;
const MAX_PER_TEAM = 16;

const BOT_NAMES = [
    "Falcon", "Viper", "Badger", "Cobra", "Jackal", "Hawk", "Lynx", "Wolf",
    "Raven", "Mamba", "Orca", "Kestrel", "Fox", "Bison", "Puma", "Heron",
    "Gecko", "Ibex", "Oryx", "Saker", "Caracal", "Mongoose", "Scorpion", "Vulture"
];

function makeCode() {
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return code;
}

function cleanName(name) {
    return String(name || "Player").replace(/[^\w .'-]/g, "").trim().slice(0, 16) || "Player";
}

export class Lobby {
    constructor(transport) {
        this.transport = transport;
        this.isHost = false;
        this.code = "";
        this.selfId = "";
        this.players = [];
        this.bots = [0, 0];
        this.difficulty = "normal";
        this.botVehicles = "mixed";
        this.inBattle = false;
        this.connections = new Map();   // host: player id -> connection
        this.hostConnection = null;     // client: connection to the host
        this.battle = null;             // NetBattle while a battle runs here
        this.closed = false;

        this.onChange = null;           // lobby list changed
        this.onStart = null;            // (roster, difficulty, map id, weather id)
        this.onClosed = null;           // (reason)
    }

    static async create(name) {
        const lobby = new Lobby(createTransport());
        lobby.isHost = true;
        // Try a few codes in case one is already taken.
        for (let attempt = 0; ; attempt++) {
            const code = makeCode();
            try {
                await lobby.transport.open(ID_PREFIX + code);
                lobby.code = code;
                break;
            } catch (error) {
                if (error.type !== "unavailable-id" || attempt >= 4) throw friendly(error);
            }
        }
        lobby.selfId = lobby.transport.id;
        lobby.players = [{ id: lobby.selfId, name: cleanName(name), team: 0, vehicle: "t54", host: true }];
        lobby.transport.onConnection = connection => lobby.accept(connection);
        return lobby;
    }

    static async join(code, name) {
        const lobby = new Lobby(createTransport());
        lobby.code = code.toUpperCase();
        try {
            await lobby.transport.open();
            lobby.selfId = lobby.transport.id;
            const connection = await lobby.transport.connect(ID_PREFIX + lobby.code, { name: cleanName(name) });
            lobby.hostConnection = connection;
            connection.onData = message => lobby.fromHost(message);
            connection.onClose = () => lobby.close("The host closed the lobby or lost connection.");
            await lobby.waitForWelcome();
        } catch (error) {
            lobby.transport.destroy();
            throw friendly(error);
        }
        return lobby;
    }

    waitForWelcome() {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("The lobby didn't answer.")), 8000);
            this.welcomed = message => {
                clearTimeout(timer);
                if (message.error) reject(new Error(message.error));
                else resolve();
            };
        });
    }

    view() {
        return {
            code: this.code,
            isHost: this.isHost,
            selfId: this.selfId,
            players: this.players,
            bots: this.bots,
            difficulty: this.difficulty,
            botVehicles: this.botVehicles,
            inBattle: this.inBattle,
            status: this.inBattle
                ? "A battle is in progress. The next one can start when it ends."
                : `${this.players.length} player${this.players.length === 1 ? "" : "s"} in the lobby.`
        };
    }

    get self() {
        return this.players.find(p => p.id === this.selfId);
    }

    // ------------------------------------------------------------------
    // Host side

    accept(connection) {
        if (this.players.length >= MAX_PLAYERS) {
            connection.send({ t: "welcome", error: "That lobby is full." });
            setTimeout(() => connection.close(), 500);
            return;
        }
        const counts = [0, 1].map(team => this.players.filter(p => p.team === team).length);
        const player = {
            id: connection.id,
            name: cleanName(connection.metadata.name),
            team: counts[1] < counts[0] ? 1 : 0,
            vehicle: "t54",
            host: false
        };
        this.players.push(player);
        this.connections.set(connection.id, connection);
        connection.onData = message => this.fromClient(player, message);
        connection.onClose = () => this.dropPlayer(player.id);
        connection.send({ t: "welcome" });
        this.share();
    }

    dropPlayer(id) {
        this.connections.delete(id);
        this.players = this.players.filter(p => p.id !== id);
        this.battle?.playerLeft(id);
        this.share();
    }

    fromClient(player, message) {
        if (!message || typeof message !== "object") return;
        if (message.t === "team") {
            if (this.inBattle) return;
            const team = message.team === 1 ? 1 : 0;
            if (this.players.filter(p => p.team === team).length + this.bots[team] < MAX_PER_TEAM) player.team = team;
            this.share();
        } else if (message.t === "vehicle") {
            if (this.inBattle) return;
            player.vehicle = cleanVehicle(message.vehicle);
            this.share();
        } else {
            this.battle?.fromClient(player.id, message);
        }
    }

    // Sends the lobby list to everyone.
    share() {
        if (!this.isHost) return;
        const state = { players: this.players, bots: this.bots, difficulty: this.difficulty, botVehicles: this.botVehicles, inBattle: this.inBattle };
        this.broadcast({ t: "lobby", state });
        this.onChange?.();
    }

    broadcast(message, exceptId = null) {
        for (const [id, connection] of this.connections) {
            if (id !== exceptId) connection.send(message);
        }
    }

    sendTo(id, message) {
        this.connections.get(id)?.send(message);
    }

    setTeam(team) {
        if (this.isHost) {
            this.fromClient(this.self, { t: "team", team });
        } else {
            this.hostConnection?.send({ t: "team", team });
        }
    }

    // Which vehicle this player drives in the next battle.
    setVehicle(vehicle) {
        if (this.isHost) {
            if (this.self) this.fromClient(this.self, { t: "vehicle", vehicle });
        } else {
            this.hostConnection?.send({ t: "vehicle", vehicle });
        }
    }

    setBots(blue, red, difficulty, botVehicles) {
        if (!this.isHost) return;
        for (const team of [0, 1]) {
            const humans = this.players.filter(p => p.team === team).length;
            const wanted = team === 0 ? blue : red;
            this.bots[team] = Math.max(0, Math.min(MAX_PER_TEAM - humans, wanted | 0));
        }
        if (["easy", "normal", "hard"].includes(difficulty)) this.difficulty = difficulty;
        if (botVehicles) this.botVehicles = cleanBotVehicles(botVehicles);
        this.share();
    }

    // Host: everyone's tanks, in the order all computers place them.
    start() {
        if (!this.isHost || this.inBattle) return;
        const roster = [];
        let nameIndex = Math.floor(Math.random() * BOT_NAMES.length);
        for (const team of [0, 1]) {
            for (const p of this.players.filter(p => p.team === team)) {
                roster.push({ id: p.id, name: p.name, team, human: true, vehicle: cleanVehicle(p.vehicle) });
            }
            for (let i = 0; i < this.bots[team]; i++) {
                roster.push({ id: `bot-${team}-${i}`, name: BOT_NAMES[nameIndex++ % BOT_NAMES.length], team, human: false,
                    vehicle: botVehicle(this.botVehicles) });
            }
        }
        if (!roster.some(e => e.team === 0) || !roster.some(e => e.team === 1)) {
            return "Each team needs at least one tank. Move a player or add bots.";
        }
        this.inBattle = true;
        // Each battle's map and weather are picked at random by the host.
        const map = randomMap();
        const weather = randomWeather(map);
        this.broadcast({ t: "start", roster, difficulty: this.difficulty, map: map.id, weather });
        this.share();
        this.onStart?.(roster, this.difficulty, map.id, weather);
        return null;
    }

    // Host: the battle on this computer has finished.
    battleOver() {
        if (!this.isHost) return;
        this.inBattle = false;
        this.share();
    }

    // ------------------------------------------------------------------
    // Client side

    fromHost(message) {
        if (!message || typeof message !== "object") return;
        switch (message.t) {
            case "welcome":
                this.welcomed?.(message);
                break;
            case "lobby": {
                const s = message.state;
                this.players = s.players;
                this.bots = s.bots;
                this.difficulty = s.difficulty;
                this.botVehicles = s.botVehicles || "mixed";
                this.inBattle = s.inBattle;
                this.onChange?.();
                break;
            }
            case "start":
                this.inBattle = true;
                this.onStart?.(message.roster, message.difficulty,
                    getMap(message.map).id, typeof message.weather === "string" ? message.weather : null);
                break;
            default:
                this.battle?.fromHost(message);
        }
    }

    send(message) {
        this.hostConnection?.send(message);
    }

    // ------------------------------------------------------------------

    close(reason = "") {
        if (this.closed) return;
        this.closed = true;
        this.battle?.lostHost?.();
        try {
            for (const connection of this.connections.values()) connection.close();
            this.hostConnection?.close();
        } finally {
            setTimeout(() => this.transport.destroy(), 300);
        }
        if (reason) this.onClosed?.(reason);
    }

    leave() {
        this.close("");
    }
}

function friendly(error) {
    if (!error) return new Error("Something went wrong with the connection.");
    switch (error.type) {
        case "not-found":
        case "timeout":
        case "library":
            return error;
        case "browser-incompatible":
            return new Error("This browser can't do multiplayer. Try Chrome, Edge or Firefox.");
        case "network":
        case "server-error":
        case "socket-error":
        case "socket-closed":
            return new Error("Couldn't reach the matchmaking server. Press Check my connection to see whether this network blocks it.");
        default:
            return new Error(error.message || "Something went wrong with the connection.");
    }
}
