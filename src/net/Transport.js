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
            const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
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
                "Couldn't connect to the lobby. One of you may be on a network that blocks direct connections.")), CONNECT_TIMEOUT);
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
