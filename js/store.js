/* Where the figures are kept, and whose they are.
 *
 * People log in with their initials, and each of them has a room: the place their own
 * settings and lines are kept. Initials only say whose room to open. They are not a password.
 *
 * On claude.ai the page has its own small database. Everything sits in a part of it that
 * only the signed-in person can read, and follows them from phone to computer. Anywhere
 * else (GitHub Pages, the home screen, or the file opened from disk) it stays in this browser,
 * and a fund with a code is also kept the same on that person's other devices. See sync.js.
 *
 * Store.open({ onPeople, onData, onState, onStep }) picks the right one and resolves to
 *   { place, login(initials, today), logout(), rename(initials), forget(everywhere),
 *     put(id, line), remove(id), saveSettings(settings), replace({ settings, lines }) },
 * or null if neither works. There is no replace on claude.ai. Where codes work there are also
 *   { share(), look(code), join(found, together), unshare() }.
 *
 * onPeople(list, older) gives the initials saved here. older is true while there are figures
 *   from before there were logins: the first person to log in carries them on.
 * onData({ who, settings, lines }) runs on every change, made here or somewhere else.
 *   who.code is there once the fund has a code.
 * onState(name) is one of: opening, slow, out, ready, lost, unreachable, blocked.
 * onStep(name, initials) says how a fund with a code is keeping up with the other devices:
 *   checking, sending, same, offline, full, refused, or "" with no code. It is off or gone when
 *   another device has turned the code off, or deleted the fund. */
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

  function browserStore({ onPeople, onData, onState, onStep = () => {} }) {
    const { Fund, Sync } = root;
    const PEOPLE = KEY + "-people";
    const online = Sync ? Sync.online() : null;
    const under = new Map(); // exchanges under way, by code: true once there is something newer to send
    let closing = ""; // the code being turned off here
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
    // marks are the times each part last changed. Only a fund with a code has them.
    function figures(person) {
      const kept = load(KEY + person.room);
      return { who: person, settings: kept.settings || null, lines: kept.lines || {}, marks: kept.marks || {} };
    }
    function keep({ who: person, settings, lines, marks }) {
      save(KEY + person.room, person.code ? { settings, lines, marks } : { settings, lines });
    }
    const hasOlder = (list) => !list.length && localStorage.getItem(KEY) !== null;

    function enter(person, list) {
      const code = who && who.code;
      who = person;
      onPeople(names(list), false);
      onData(figures(who));
      onState("ready");
      if (!person.code) return onStep("");
      if (person.code === code) return;
      onStep("checking");
      exchange(person.code, true);
    }
    function leave(list) {
      who = null;
      onPeople(names(list), hasOlder(list));
      onState("out");
      onStep("");
    }

    // The usual settings stand in for ones never saved, so that they do not count as a change.
    const partsOf = (all) => Sync.toParts({ ...all, settings: Fund.cleanSettings(all.settings, all.who.since) });
    // Reads again before every change, so two open tabs do not undo each other.
    async function change(edit) {
      const all = figures(who);
      const { code } = who;
      const before = code && partsOf(all);
      edit(all);
      if (code) all.marks = Sync.mark(all.marks, before, partsOf(all));
      keep(all);
      onData(all);
      if (code) exchange(code);
    }

    /* The same fund on other devices. Everything is saved here first, so the page never waits
     * for the internet. Then this fund and its box are brought together: straight after a change
     * here, and now and then to pick up changes from elsewhere. */
    async function exchange(code, look) {
      if (!online || code === closing) return;
      if (under.has(code)) {
        if (!look) under.set(code, true);
        return;
      }
      const tell = (name) => { if (who && who.code === code) onStep(name); };
      under.set(code, false);
      if (!look) tell("sending");
      const mine = () => {
        const owner = people().list.find((p) => p.code === code);
        if (!owner) throw { code: "none" }; // taken off this device while the box was being read
        return Sync.toParts(figures(owner));
      };
      try {
        take(code, await online.meet(code, mine, look));
        tell("same");
      } catch (e) {
        tell(["offline", "full"].includes(e.code) ? e.code : "refused");
      }
      const again = under.get(code);
      under.delete(code);
      if (again) exchange(code);
    }

    // Saves what a box and this device have between them.
    function take(code, { parts, over }) {
      const { list, last } = people();
      const person = list.find((p) => p.code === code);
      if (!person || code === closing) return;
      if (over) {
        if (over === "gone") dropFund(person);
        else dropCode(person);
        return onStep(over, person.initials);
      }
      const here = Sync.toParts(figures(person));
      const next = Sync.fromParts(Sync.merge(parts, here)); // something may have changed here meanwhile
      let initials = Fund.cleanInitials(next.initials);
      if (!initials || list.some((p) => p !== person && p.initials === initials)) {
        initials = person.initials; // someone else here has the new ones
        next.marks["/initials"] = here["/initials"][0];
      }
      const all = { ...next, who: { ...person, initials, since: next.since } };
      if (Sync.same(Sync.toParts(all), here)) return;
      keep(all);
      const updated = list.map((p) => (p === person ? all.who : p));
      save(PEOPLE, { list: updated, last });
      if (!who || who.room !== person.room) return;
      who = all.who;
      onPeople(names(updated), false);
      onData(all);
    }

    // Takes the code off a fund. The figures stay.
    function dropCode({ room }) {
      const { list, last } = people();
      const plain = { ...list.find((p) => p.room === room) };
      delete plain.code;
      save(PEOPLE, { list: list.map((p) => (p.room === room ? plain : p)), last });
      keep(figures(plain));
      if (!who || who.room !== room) return;
      who = plain;
      onData(figures(who));
      onStep("");
    }
    function dropFund({ room }) {
      const { list, last } = people();
      const rest = list.filter((p) => p.room !== room);
      localStorage.removeItem(KEY + room);
      save(PEOPLE, { list: rest, last: last === room ? null : last });
      if (who && who.room === room) leave(rest);
    }

    // Empties the box, and the other devices see why the next time they look.
    async function close(code, over) {
      closing = code;
      try {
        await online.finish(code, over);
      } catch (e) {
        closing = "";
        throw e;
      }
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

    const store = {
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
        onPeople(names(list), false);
        await change((all) => { all.who = who = renamed; });
      },
      async forget(everywhere) {
        const person = who;
        if (everywhere) await close(person.code, "gone");
        dropFund(person);
      },
      put: (id, line) => change((all) => { all.lines[id] = line; }),
      remove: (id) => change((all) => { delete all.lines[id]; }),
      saveSettings: (settings) => change((all) => { all.settings = settings; }),
      replace: ({ settings, lines }) => change((all) => { Object.assign(all, { settings, lines }); }),
    };
    if (!online) return store;

    const wake = () => { if (who && who.code && !document.hidden) exchange(who.code, true); };
    setInterval(wake, 30000);
    document.addEventListener("visibilitychange", wake);
    for (const name of ["focus", "online"]) addEventListener(name, wake);

    // Whoever has these initials here already.
    const namesake = (list, initials) => list.find((p) => p.initials === initials) || (hasOlder(list) ? { initials, room: "" } : null);

    return Object.assign(store, {
      // Puts the fund in a box of its own and gives it a code.
      async share() {
        const { room } = who;
        const sent = Sync.toParts(figures(who));
        let code = Sync.newCode();
        while (!(await online.start(code, sent))) code = Sync.newCode();
        const { list, last } = people();
        const person = { ...list.find((p) => p.room === room), code };
        const all = figures(person);
        keep({ ...all, marks: Sync.mark({}, sent, Sync.toParts(all)) }); // in case another tab changed something meanwhile
        save(PEOPLE, { list: list.map((p) => (p.room === room ? person : p)), last });
        who = person;
        onData(figures(who));
        exchange(code);
      },
      // What a code opens. here is the fund that person already has on this device, if any.
      async look(code) {
        const { initials, since, settings, lines, marks } = Sync.fromParts(await online.look(code));
        const { list } = people();
        const found = { who: { initials: Fund.cleanInitials(initials), since, code }, settings, lines, marks };
        if (!found.who.initials) throw { code: "refused" };
        const here = list.some((p) => p.code === code) ? null : namesake(list, found.who.initials);
        return { ...found, here: here && figures(here) };
      },
      // Opens what look found. The fund with those initials here makes way for it, or with
      // together, everything the code's fund does not have is added to it.
      async join(found, together) {
        const { list } = people();
        let person = list.find((p) => p.code === found.who.code);
        if (!person) {
          const { initials, since } = found.who;
          const here = namesake(list, initials);
          person = { ...(here || newPerson(list, initials, since, false)), ...found.who };
          const all = { ...found, who: person };
          if (here && together) {
            const [ours, theirs] = [figures(here), found].map(({ settings }) => Fund.cleanSettings(settings, since));
            all.lines = { ...figures(here).lines, ...found.lines };
            all.settings = { ...theirs, opening: theirs.opening || ours.opening, target: theirs.target.price || theirs.target.name ? theirs.target : ours.target };
            all.marks = Sync.mark(found.marks, partsOf({ ...found, who: person }), partsOf(all));
          }
          keep(all);
          if (list.includes(here)) list[list.indexOf(here)] = person;
          else list.push(person);
        }
        save(PEOPLE, { list, last: person.room });
        enter(person, list);
      },
      // Turns the code off. The figures stay on every device that has them.
      async unshare() {
        const person = who;
        await close(person.code, "off");
        dropCode(person);
      },
    });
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
