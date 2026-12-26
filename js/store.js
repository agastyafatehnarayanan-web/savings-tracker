/* Where the figures are kept.
 *
 * On claude.ai the page has its own small database. Each person's figures sit in a part
 * of it that only they can read, and follow them from phone to computer. Anywhere else
 * (GitHub Pages, or the file opened from disk) they stay in this one browser.
 *
 * Store.open({ onData, onState }) picks the right one and resolves to
 *   { place, put(id, line), remove(id), saveSettings(settings) }, or null if neither works.
 * onData({ settings, lines }) runs on every change, made here or on another device.
 * onState(name) is one of: slow, ready, lost, unreachable, blocked. */
(function (root) {
  "use strict";

  const KEY = "watch-fund";

  /* ---------- this browser ---------- */

  function browserStore({ onData, onState }) {
    function read() {
      const text = localStorage.getItem(KEY);
      if (!text) return { settings: null, lines: {} };
      try {
        const kept = JSON.parse(text);
        return { settings: kept.settings || null, lines: kept.lines || {} };
      } catch {
        localStorage.setItem(KEY + "-unreadable", text); // set aside, so a later save cannot wipe it
        return { settings: null, lines: {} };
      }
    }
    // Reads again before every change, so two open tabs do not undo each other.
    async function change(edit) {
      const all = read();
      edit(all);
      localStorage.setItem(KEY, JSON.stringify(all));
      onData(all);
    }
    let first;
    try {
      first = read();
    } catch {
      onState("blocked");
      return null;
    }
    onData(first);
    addEventListener("storage", (e) => {
      if (e.key === KEY || e.key === null) onData(read());
    });
    onState("ready");
    return {
      place: "browser",
      put: (id, line) => change((all) => { all.lines[id] = line; }),
      remove: (id) => change((all) => { delete all.lines[id]; }),
      saveSettings: (settings) => change((all) => { all.settings = settings; }),
    };
  }

  /* ---------- claude.ai ---------- */

  async function accountStore({ onData, onState }) {
    const slow = setTimeout(() => onState("slow"), 10000);
    let db = null;
    let id = null;
    try {
      const [database, user] = await Promise.all([root.claude.use("db"), root.claude.use("user")]);
      db = database;
      id = user ? await user.id() : null;
    } catch { /* handled just below */ }
    if (!db || !id) {
      // Never fall back to this browser here: figures typed into it would go missing later.
      clearTimeout(slow);
      onState("unreachable");
      return null;
    }

    const settingsDoc = db.doc("data/users/" + id + "/settings");
    const lineDocs = db.collection("data/users/" + id + "/lists/lines");
    const got = {};
    const sure = {};

    function heard(part, value, isEmpty, fromCache) {
      // "Nothing here" from an old copy does not mean nothing is saved: wait for the real answer.
      if (fromCache && isEmpty && !(part in got)) return;
      got[part] = value;
      if (!fromCache) sure[part] = true;
      if (!("settings" in got && "lines" in got)) return;
      onData({ settings: got.settings, lines: got.lines });
      if (sure.settings && sure.lines) {
        clearTimeout(slow);
        onState("ready");
      }
    }
    function lost() {
      clearTimeout(slow);
      onState("lost");
    }
    settingsDoc.onSnapshot(
      (snap) => heard("settings", snap.exists ? snap.data() : null, !snap.exists, snap.metadata.fromCache), lost);
    lineDocs.onSnapshot(
      (snap) => heard("lines", Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])), snap.empty, snap.metadata.fromCache), lost);

    // One more try when the service is briefly busy.
    async function write(run) {
      try {
        await run();
      } catch (e) {
        if (!e || e.code !== "unavailable") throw e;
        await new Promise((done) => setTimeout(done, 400 + Math.random() * 600));
        await run();
      }
    }
    return {
      place: "account",
      put: (lineId, line) => write(() => lineDocs.doc(lineId).set(line)),
      remove: (lineId) => write(() => lineDocs.doc(lineId).delete()),
      saveSettings: (settings) => write(() => settingsDoc.set(settings)),
    };
  }

  root.Store = {
    open(handlers) {
      const onClaude = root.claude && typeof root.claude.use === "function";
      return Promise.resolve(onClaude ? accountStore(handlers) : browserStore(handlers));
    },
  };
})(self);
