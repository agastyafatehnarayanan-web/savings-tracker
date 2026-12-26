/* Where the figures are kept, and whose they are.
 *
 * People log in with their initials, and each of them has a room: the place their own
 * settings and lines are kept. Initials only say whose room to open. They are not a password.
 *
 * On claude.ai the page has its own small database. Everything sits in a part of it that
 * only the signed-in person can read, and follows them from phone to computer. Anywhere
 * else (GitHub Pages, the home screen, or the file opened from disk) it stays in this browser.
 *
 * Store.open({ onPeople, onData, onState }) picks the right one and resolves to
 *   { place, login(initials, today), logout(), rename(initials), forget(),
 *     put(id, line), remove(id), saveSettings(settings), replace({ settings, lines }) },
 * or null if neither works. There is no replace on claude.ai.
 *
 * onPeople(list, older) gives the initials saved here. older is true while there are figures
 *   from before there were logins: the first person to log in carries them on.
 * onData({ who, settings, lines }) runs on every change, made here or somewhere else.
 * onState(name) is one of: opening, slow, out, ready, lost, unreachable, blocked. */
(function (root) {
  "use strict";

  const KEY = "watch-fund";
  const isPerson = (p) => Boolean(p) && typeof p.initials === "string" && typeof p.room === "string";
  const names = (list) => list.map((p) => p.initials);

  // The figures from before there were logins are in the room with no name.
  function newPerson(list, initials, today, older) {
    if (older) return { initials, room: "" };
    let room = "-" + Array.from(initials, (c) => (/[A-Z0-9]/.test(c) ? c : "u" + c.codePointAt(0).toString(16))).join("");
    while (list.some((p) => p.room === room)) room += "-2";
    return { initials, room, since: today };
  }

  /* ---------- this browser ---------- */

  function browserStore({ onPeople, onData, onState }) {
    const PEOPLE = KEY + "-people";
    let who = null;

    function load(key) {
      const text = localStorage.getItem(key);
      if (!text) return {};
      try {
        return JSON.parse(text) || {};
      } catch {
        localStorage.setItem(key + "-unreadable", text); // set aside, so a later save cannot wipe it
        return {};
      }
    }
    const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
    function people() {
      const kept = load(PEOPLE);
      return { list: Array.isArray(kept.list) ? kept.list.filter(isPerson) : [], last: kept.last };
    }
    function figures() {
      const kept = load(KEY + who.room);
      return { who, settings: kept.settings || null, lines: kept.lines || {} };
    }
    const hasOlder = (list) => !list.length && localStorage.getItem(KEY) !== null;

    function enter(person, list) {
      who = person;
      onPeople(names(list), false);
      onData(figures());
      onState("ready");
    }
    function leave(list) {
      who = null;
      onPeople(names(list), hasOlder(list));
      onState("out");
    }
    // Reads again before every change, so two open tabs do not undo each other.
    async function change(edit) {
      const all = figures();
      edit(all);
      save(KEY + who.room, { settings: all.settings, lines: all.lines });
      onData(all);
    }

    let first;
    try {
      first = people();
    } catch {
      onState("blocked");
      return null;
    }
    const again = first.list.find((p) => p.room === first.last);
    if (again) enter(again, first.list);
    else leave(first.list);

    // Something was changed in another tab.
    addEventListener("storage", (e) => {
      if (e.key !== null && !e.key.startsWith(KEY)) return;
      const { list } = people();
      const still = who && list.find((p) => p.room === who.room);
      if (still) enter(still, list);
      else leave(list);
    });

    return {
      place: "browser",
      async login(initials, today) {
        const { list } = people();
        let person = list.find((p) => p.initials === initials);
        if (!person) {
          person = newPerson(list, initials, today, hasOlder(list));
          list.push(person);
        }
        save(PEOPLE, { list, last: person.room });
        enter(person, list);
      },
      async logout() {
        const { list } = people();
        save(PEOPLE, { list, last: null });
        leave(list);
      },
      async rename(initials) {
        const renamed = { ...who, initials };
        const list = people().list.map((p) => (p.room === who.room ? renamed : p));
        save(PEOPLE, { list, last: who.room });
        enter(renamed, list);
      },
      async forget() {
        const list = people().list.filter((p) => p.room !== who.room);
        localStorage.removeItem(KEY + who.room);
        save(PEOPLE, { list, last: null });
        leave(list);
      },
      put: (id, line) => change((all) => { all.lines[id] = line; }),
      remove: (id) => change((all) => { delete all.lines[id]; }),
      saveSettings: (settings) => change((all) => { all.settings = settings; }),
      replace: ({ settings, lines }) => change((all) => { Object.assign(all, { settings, lines }); }),
    };
  }

  /* ---------- claude.ai ---------- */

  async function accountStore({ onPeople, onData, onState }) {
    let timer = 0;
    let gone = false;
    const state = (name) => { if (!gone) onState(name); };
    function waiting() {
      clearTimeout(timer);
      timer = setTimeout(() => state("slow"), 10000);
    }
    function lost() {
      clearTimeout(timer);
      state("lost");
      gone = true;
    }

    waiting();
    let db = null;
    let id = null;
    try {
      const [database, user] = await Promise.all([root.claude.use("db"), root.claude.use("user")]);
      db = database;
      id = user ? await user.id() : null;
    } catch { /* handled just below */ }
    if (!db || !id) {
      // Never fall back to this browser here: figures typed into it would go missing later.
      clearTimeout(timer);
      state("unreachable");
      return null;
    }

    const mine = "data/users/" + id;
    const lastDoc = db.doc(mine + "/last");
    const peopleDocs = db.collection(mine + "/lists/people");
    const personDoc = (person) => peopleDocs.doc("p" + person.room);
    const settingsDoc = (person) => db.doc(mine + "/settings" + person.room);
    const lineDocs = (person) => db.collection(mine + "/lists/lines" + person.room);

    let list = null; // everyone saved here, once known
    let last; // the room of whoever was logged in last time, or null for nobody, once known
    let older = false;
    let who = null;
    let listed = false; // true once the list has whoever is logged in
    let got = {}; // the figures of whoever is logged in
    let stops = []; // each of these ends some listening

    // Listens to one document or list. "Nothing here" from an old copy does not mean that
    // nothing is saved, so that answer waits for the real one.
    function listen(ref, next) {
      let heard = false;
      return ref.onSnapshot((snap) => {
        const old = snap.metadata.fromCache;
        if (old && !heard && (snap.docs ? snap.empty : !snap.exists)) return;
        heard = true;
        next(snap, !old);
      }, lost);
    }

    // One more try when the service is briefly busy.
    async function trying(run) {
      try {
        return await run();
      } catch (e) {
        if (!e || e.code !== "unavailable") throw e;
        await new Promise((done) => setTimeout(done, 400 + Math.random() * 600));
        return run();
      }
    }

    async function hasOlder() {
      if (list.length) return false;
      const nobody = { room: "" };
      const [settings, lines] = await trying(() => Promise.all([settingsDoc(nobody).get(), lineDocs(nobody).limit(1).get()]));
      if (settings.exists || !lines.empty) return true;
      if (settings.metadata.fromCache || lines.metadata.fromCache) throw { code: "unavailable", message: "no real answer yet" };
      return false;
    }

    function enter(person) {
      for (const stop of stops) stop();
      who = person;
      listed = list.some((p) => p.room === person.room);
      got = {};
      const real = {};
      function heard(part, value, isReal) {
        if (!who || who.room !== person.room) return; // too late: someone else is logged in now
        got = { ...got, [part]: value };
        real[part] = real[part] || isReal;
        if (!("settings" in got && "lines" in got)) return;
        onData({ who, ...got });
        if (!(real.settings && real.lines)) return;
        clearTimeout(timer);
        state("ready");
      }
      state("opening");
      waiting();
      stops = [
        listen(settingsDoc(person), (snap, isReal) => heard("settings", snap.exists ? snap.data() : null, isReal)),
        listen(lineDocs(person), (snap, isReal) => heard("lines", Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])), isReal)),
      ];
    }
    function leave() {
      for (const stop of stops) stop();
      stops = [];
      who = null;
      older = false;
      clearTimeout(timer);
      onPeople(names(list), older);
      state("out");
      // Only the greeting depends on this one, so there it does not matter if it fails.
      hasOlder().then((yes) => {
        if (!yes || who) return;
        older = true;
        onPeople(names(list), older);
      }, () => {});
    }

    let begun = false;
    function begin() {
      if (begun || list === null || last === undefined) return;
      begun = true;
      const again = list.find((p) => p.room === last);
      if (again) enter(again);
      else leave();
    }
    // Both of these wait for the real answer, because an old copy could open the wrong person.
    listen(peopleDocs, (snap, isReal) => {
      if (!isReal) return;
      list = snap.docs.map((d) => d.data()).filter(isPerson);
      const same = who && list.find((p) => p.room === who.room);
      if (listed && who && !same) return leave(); // deleted on another device
      listed = Boolean(same);
      onPeople(names(list), older && !list.length);
      if (same && same.initials !== who.initials) {
        who = same; // the initials were changed on another device
        if ("settings" in got && "lines" in got) onData({ who, ...got });
      }
      begin();
    });
    listen(lastDoc, (snap, isReal) => {
      if (!isReal) return;
      last = snap.exists ? snap.data().room ?? null : null;
      begin();
    });

    return {
      place: "account",
      async login(initials, today) {
        let person = list.find((p) => p.initials === initials);
        if (!person) {
          person = newPerson(list, initials, today, await hasOlder());
          await trying(() => personDoc(person).set(person));
        }
        await trying(() => lastDoc.set({ room: person.room }));
        enter(person);
      },
      async logout() {
        await trying(() => lastDoc.set({ room: null }));
        leave();
      },
      async rename(initials) {
        const renamed = { ...who, initials };
        await trying(() => personDoc(renamed).set(renamed));
        who = renamed;
        list = list.map((p) => (p.room === who.room ? who : p));
        onPeople(names(list), false);
        onData({ who, ...got });
      },
      // The person goes last, so if this stops half way it can be done again.
      async forget() {
        const person = who;
        const ids = Object.keys(got.lines);
        while (ids.length) await Promise.all(ids.splice(0, 5).map((one) => trying(() => lineDocs(person).doc(one).delete())));
        await trying(() => settingsDoc(person).delete());
        await trying(() => lastDoc.set({ room: null }));
        listed = false; // so the list below does not take this for another device's doing
        await trying(() => personDoc(person).delete());
        list = list.filter((p) => p.room !== person.room);
        leave();
      },
      put: (lineId, line) => trying(() => lineDocs(who).doc(lineId).set(line)),
      remove: (lineId) => trying(() => lineDocs(who).doc(lineId).delete()),
      saveSettings: (settings) => trying(() => settingsDoc(who).set(settings)),
    };
  }

  root.Store = {
    open(handlers) {
      const onClaude = root.claude && typeof root.claude.use === "function";
      return Promise.resolve(onClaude ? accountStore(handlers) : browserStore(handlers));
    },
  };
})(self);
