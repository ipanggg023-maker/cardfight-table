// Online play survives drops: two copies of js/net.js (host and guest) over a fake network that can go silent,
// the way a locked phone does (the connection still looks open, nothing arrives).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), vm = require("vm"), path = require("path");
const SRC = fs.readFileSync(path.join(__dirname, "..", "..", "js", "net.js"), "utf8");
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (fn, ms = 2000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(10)) if (fn()) return true; return false; };

function network() {
  const rooms = new Map(), links = [];
  const later = (f) => setTimeout(f, 1);
  const emitter = (o) => {
    const h = {};
    o.on = (e, f) => { (h[e] = h[e] || []).push(f); };
    o.once = (e, f) => { const g = (x) => { o.off(e, g); f(x); }; g.f = f; o.on(e, g); };
    o.off = (e, f) => { h[e] = (h[e] || []).filter((x) => x !== f && x.f !== f); };
    o.emit = (e, x) => (h[e] || []).slice().forEach((f) => f(x));
    return o;
  };
  function end(link) {
    const c = emitter({ open: false, link });
    c.send = (m) => { if (!c.open) return; const copy = JSON.parse(JSON.stringify(m)); later(() => { if (!link.dead && c.other.open) c.other.emit("data", copy); }); };
    c.close = () => { if (!c.open) return; c.open = false; later(() => { c.emit("close"); if (!link.dead && c.other.open) { c.other.open = false; c.other.emit("close"); } }); };
    return c;
  }
  class Peer {
    constructor(id) {
      emitter(this);
      Object.assign(this, { id, open: false, destroyed: false, disconnected: false });
      if (id) rooms.set(id, this);
      later(() => { this.open = true; this.emit("open"); });
    }
    connect(id) {
      const link = { dead: false }, a = end(link), b = end(link);
      a.other = b; b.other = a; links.push(link);
      const host = rooms.get(id);
      later(() => {
        if (!host || host.destroyed) return this.emit("error", { type: "peer-unavailable" });
        host.emit("connection", b);
        b.open = a.open = true; b.emit("open"); a.emit("open");
      });
      return a;
    }
    reconnect() {}
    destroy() { this.destroyed = true; if (rooms.get(this.id) === this) rooms.delete(this.id); }
  }
  return { Peer, cutAll: () => links.forEach((l) => (l.dead = true)) };
}

function side(net) {
  const state = { phase: "main", winner: null };
  const calls = [];
  const Game = { state: () => state, snapshot: () => ({ ...state }), load: (s) => calls.push(["load", s]), newGame: () => {}, endTurn: async () => ({ ok: true }), concede: () => ({ ok: true }) };
  const ctx = { console, setTimeout, clearTimeout, setInterval, clearInterval, Peer: net.Peer, Game, crypto: globalThis.crypto, Uint8Array };
  vm.createContext(ctx);
  vm.runInContext(SRC + "\n;this.Net = Net;", ctx);
  Object.assign(ctx.Net.timing, { ping: 25, dead: 120, retry: 25, answer: 300 });
  const events = [];
  return { Net: ctx.Net, Game, calls, events, cb: (e) => events.push(e), count: (t) => events.filter((e) => e.type === t).length };
}
const deck = { ride: [], main: [] };

async function match() {
  const net = network(), host = side(net), guest = side(net);
  const code = await host.Net.host(host.cb);
  const token = await guest.Net.join(code, { name: "G", deck }, guest.cb);
  assert.ok(await until(() => host.count("joined") === 1), "the host sees the guest");
  host.Net.startHosted(["H", "G"], [deck, deck]);
  assert.ok(await until(() => guest.count("start") === 1));
  return { net, host, guest, code, token };
}
const stop = (...s) => s.forEach((x) => x.Net.leave());

test("a silent drop is noticed by both sides and the guest comes back by itself", async () => {
  const { net, host, guest } = await match();
  net.cutAll();
  assert.ok(await until(() => host.count("left") === 1 && guest.count("left") === 1), "both noticed");
  assert.ok(await until(() => host.count("back") === 1 && guest.count("start") === 2), "the game was sent again");
  assert.ok(guest.calls.length >= 2, "with the state");
  assert.equal(guest.Net.connected, true);
  stop(host, guest);
});

test("a move sent into a dead line does not wait forever", async () => {
  const { net, host, guest } = await match();
  net.cutAll();
  const r = await Promise.race([guest.Game.endTurn(), wait(1500).then(() => "hung")]);
  assert.notEqual(r, "hung");
  assert.equal(r.ok, false);
  stop(host, guest);
});

test("the same player on a reloaded page replaces their old connection; a stranger is turned away", async () => {
  const { net, host, guest, code, token } = await match();
  const stranger = side(net);
  await stranger.Net.join(code, { name: "X", deck }, stranger.cb);
  assert.ok(await until(() => stranger.count("error") === 1), "room full");
  const reloaded = side(net);
  await reloaded.Net.join(code, { name: "G", deck, token }, reloaded.cb);
  assert.ok(await until(() => reloaded.count("start") === 1), "back in the same game");
  assert.equal(host.count("joined"), 1, "not treated as a new player");
  stop(host, guest, stranger, reloaded);
});
