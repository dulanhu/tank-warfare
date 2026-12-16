// How computers find and talk to each other.
//
// PeerTransport uses PeerJS: a free public server (run by the PeerJS
// project, no account needed) only introduces the players; after that the
// game data goes straight between the players' browsers over WebRTC.
//
// LocalTransport links tabs of the same browser, for testing on one
// computer. Open the game with ?net=local to use it.

const PEERJS_URL = "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js";
const CONNECT_TIMEOUT = 15000;

// Ways for two browsers to reach each other. Google's STUN server finds
// a direct route; PeerJS's free relay (the same project's servers the
// game already uses) carries the game when no direct route exists. The
// relay is tried over UDP and, for networks that block UDP, over TCP.
const RELAY_URLS = [
    "turn:eu-0.turn.peerjs.com:3478",
    "turn:us-0.turn.peerjs.com:3478",
    "turn:eu-0.turn.peerjs.com:3478?transport=tcp",
    "turn:us-0.turn.peerjs.com:3478?transport=tcp"
];
const STUN = { urls: "stun:stun.l.google.com:19302" };
const RELAY = { urls: RELAY_URLS, username: "peerjs", credential: "peerjsp" };
const ICE_SERVERS = [STUN, RELAY];
const PEER_OPTIONS = { debug: 0, config: { iceServers: ICE_SERVERS } };

let peerLoader = null;

function loadPeerJs() {
    if (window.Peer) return Promise.resolve(window.Peer);
    peerLoader ||= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = PEERJS_URL;
        script.onload = () => window.Peer ? resolve(window.Peer) : reject(netError("library", "Couldn't load the multiplayer code."));
        script.onerror = () => {
            peerLoader = null;
            script.remove();
            reject(netError("library", "Couldn't load the multiplayer code. Check your internet connection."));
        };
        document.head.appendChild(script);
    });
    return peerLoader;
}

function netError(type, message) {
    const error = new Error(message);
    error.type = type;
    return error;
}

// A connection to one other player, the same shape for both transports.
class Connection {
    constructor(id, metadata, sendRaw, closeRaw) {
        this.id = id;
        this.metadata = metadata || {};
        this.sendRaw = sendRaw;
        this.closeRaw = closeRaw;
        this.onData = null;
        this.onClose = null;
        this.closed = false;
    }

    send(message) {
        if (!this.closed) this.sendRaw(message);
    }

    receive(message) {
        if (!this.closed) this.onData?.(message);
    }

    closedByOther() {
        if (this.closed) return;
        this.closed = true;
        this.onClose?.();
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        this.closeRaw();
    }
}

export class PeerTransport {
    constructor() {
        this.peer = null;
        this.id = null;
        this.onConnection = null;
        this.onLost = null;
    }

    async open(id = null) {
        const Peer = await loadPeerJs();
        return new Promise((resolve, reject) => {
            const peer = id ? new Peer(id, PEER_OPTIONS) : new Peer(PEER_OPTIONS);
            this.peer = peer;
            const timer = setTimeout(() => {
                peer.destroy();
                reject(netError("timeout", "Couldn't reach the matchmaking server."));
            }, CONNECT_TIMEOUT);

            peer.on("open", myId => {
                clearTimeout(timer);
                this.id = myId;
                resolve(myId);
            });
            peer.on("error", error => {
                if (!this.id) {
                    clearTimeout(timer);
                    peer.destroy();
                    reject(error);
                }
            });
            peer.on("connection", raw => {
                raw.on("open", () => this.onConnection?.(this.wrap(raw)));
            });
            // Losing the matchmaking server doesn't drop existing games,
            // but new players can't join until it reconnects.
            peer.on("disconnected", () => {
                if (!peer.destroyed) setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 1000);
            });
        });
    }

    wrap(raw) {
        const connection = new Connection(raw.peer, raw.metadata, data => {
            if (raw.open) raw.send(data);
        }, () => raw.close());
        raw.on("data", data => connection.receive(data));
        raw.on("close", () => connection.closedByOther());
        raw.on("error", () => connection.closedByOther());
        raw.on("iceStateChanged", state => {
            if (state === "failed" || state === "closed") connection.closedByOther();
        });
        return connection;
    }

    connect(remoteId, metadata) {
        return new Promise((resolve, reject) => {
            const raw = this.peer.connect(remoteId, { metadata, reliable: true, serialization: "json" });
            let done = false;
            const finish = (error, value) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                this.peer.off("error", onPeerError);
                if (error) {
                    raw.close();
                    reject(error);
                } else resolve(value);
            };
            const onPeerError = error => {
                if (error.type === "peer-unavailable") finish(netError("not-found", "No lobby has that code."));
            };
            const timer = setTimeout(() => finish(netError("timeout",
                "Couldn't connect to the lobby. One of you may be on a network that blocks it. Press Check my connection to see what's blocked.")), CONNECT_TIMEOUT);
            this.peer.on("error", onPeerError);
            raw.on("open", () => finish(null, this.wrap(raw)));
            raw.on("error", error => finish(error));
        });
    }

    destroy() {
        this.peer?.destroy();
        this.peer = null;
    }
}

// ------------------------------------------------------------------
// Connection check: tries each piece multiplayer needs on this network
// and says which one fails, so players can tell a problem in the game
// from a network (for example a school's) that blocks it.

// Gathers this browser's network routes for a short while and reports
// which kinds turned up: "srflx" is a direct route out to the internet,
// "relay" a route through the relay server.
async function gatherRoutes(iceServers, relayOnly, wait = 6000) {
    const found = new Set();
    const pc = new RTCPeerConnection({ iceServers, iceTransportPolicy: relayOnly ? "relay" : "all" });
    try {
        pc.createDataChannel("check");
        await new Promise(resolve => {
            const timer = setTimeout(resolve, wait);
            pc.onicecandidate = event => {
                if (!event.candidate) {
                    clearTimeout(timer);
                    resolve();
                    return;
                }
                const type = / typ (\w+)/.exec(event.candidate.candidate)?.[1];
                if (type) found.add(type);
            };
            pc.createOffer().then(offer => pc.setLocalDescription(offer)).catch(() => {
                clearTimeout(timer);
                resolve();
            });
        });
    } finally {
        pc.close();
    }
    return found;
}

// onStep(id, state, text) is called as each check starts and ends;
// state is "checking", "ok" or "fail". Resolves with a plain verdict.
export async function checkConnection(onStep) {
    const result = {};

    onStep("browser", "checking", "Browser support");
    result.browser = typeof RTCPeerConnection === "function";
    onStep("browser", result.browser ? "ok" : "fail",
        result.browser ? "This browser can do multiplayer." : "This browser can't do multiplayer (WebRTC is missing or turned off).");
    if (!result.browser) return verdict(result);

    onStep("code", "checking", "Multiplayer code");
    try {
        await loadPeerJs();
        result.code = true;
    } catch {
        result.code = false;
    }
    onStep("code", result.code ? "ok" : "fail",
        result.code ? "The multiplayer code loaded." : "The multiplayer code couldn't load from cdn.jsdelivr.net.");

    if (result.code) {
        onStep("server", "checking", "Matchmaking server");
        result.server = await new Promise(resolve => {
            let peer;
            const done = ok => {
                clearTimeout(timer);
                peer?.destroy();
                resolve(ok);
            };
            const timer = setTimeout(() => done(false), 10000);
            try {
                peer = new window.Peer(PEER_OPTIONS);
                peer.on("open", () => done(true));
                peer.on("error", () => done(false));
            } catch {
                done(false);
            }
        });
        onStep("server", result.server ? "ok" : "fail",
            result.server ? "Reached the matchmaking server (0.peerjs.com)." : "Couldn't reach the matchmaking server (0.peerjs.com).");
    }

    onStep("direct", "checking", "Direct connection");
    result.direct = (await gatherRoutes([STUN], false)).has("srflx");
    onStep("direct", result.direct ? "ok" : "fail",
        result.direct ? "Direct connections to other players can get out." : "Direct connections to other players are blocked.");

    onStep("relay", "checking", "Relay server");
    result.relay = (await gatherRoutes([RELAY], true)).has("relay");
    onStep("relay", result.relay ? "ok" : "fail",
        result.relay ? "The relay server answered, so games can go through it." : "The relay server (turn.peerjs.com) is blocked too.");

    return verdict(result);
}

function verdict(r) {
    if (!r.browser) return { ok: false, text: "This browser has multiplayer turned off. On a school or work device that's set by whoever manages it." };
    if (!r.code || !r.server) {
        return { ok: false, text: "This network blocks the servers that multiplayer needs. On a school network that's the school's filter, and only the school can change it." };
    }
    if (!r.direct && !r.relay) {
        return { ok: false, text: "This network lets you find lobbies but blocks the connection to other players. On a school network that's the school's firewall, and only the school can change it." };
    }
    return { ok: true, text: r.direct ? "Everything multiplayer needs works on this network." : "Multiplayer should work here through the relay server, with a little more delay." };
}

// ------------------------------------------------------------------

export class LocalTransport {
    constructor() {
        this.channel = new BroadcastChannel("tank-warfare-local-net");
        this.channel.onmessage = event => this.handle(event.data);
        this.connections = new Map();
        this.pending = new Map();
        this.onConnection = null;
        this.id = null;
    }

    post(message) {
        this.channel.postMessage({ from: this.id, ...message });
    }

    open(id = null) {
        this.id = id || `p${Math.random().toString(36).slice(2, 10)}`;
        return Promise.resolve(this.id);
    }

    makeConnection(id, metadata) {
        const connection = new Connection(id, metadata,
            data => this.post({ to: id, kind: "data", data }),
            () => {
                this.post({ to: id, kind: "close" });
                this.connections.delete(id);
            });
        this.connections.set(id, connection);
        return connection;
    }

    handle(message) {
        if (message.to !== this.id) return;
        const from = message.from;
        if (message.kind === "connect") {
            const connection = this.makeConnection(from, message.metadata);
            this.post({ to: from, kind: "accept" });
            this.onConnection?.(connection);
        } else if (message.kind === "accept") {
            this.pending.get(from)?.(this.makeConnection(from, {}));
            this.pending.delete(from);
        } else if (message.kind === "data") {
            this.connections.get(from)?.receive(message.data);
        } else if (message.kind === "close") {
            this.connections.get(from)?.closedByOther();
            this.connections.delete(from);
        }
    }

    connect(remoteId, metadata) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(remoteId);
                reject(netError("not-found", "No lobby has that code."));
            }, 2500);
            this.pending.set(remoteId, connection => {
                clearTimeout(timer);
                resolve(connection);
            });
            this.post({ to: remoteId, kind: "connect", metadata });
        });
    }

    destroy() {
        for (const connection of this.connections.values()) connection.close();
        this.connections.clear();
        this.channel.close();
    }
}

export function createTransport() {
    const params = new URLSearchParams(location.search);
    return params.get("net") === "local" ? new LocalTransport() : new PeerTransport();
}
