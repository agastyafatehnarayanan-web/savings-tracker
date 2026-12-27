/* The same fund on more than one device.
 *
 * A fund that is on several devices has a code of 12 letters. Each device works two things out
 * of the code: the name of a box in the online memory, and the key that locks the box. Only the
 * locked box leaves the device. Whoever runs the online memory can see that a box changed, but
 * not whose it is or what is in it, and nobody can look through the boxes.
 *
 * A box holds a fund in parts: every line, each setting and the initials, each with the time it
 * last changed. A deleted line leaves its time behind. When two devices have both changed
 * things, the later change to each part wins, so they always end up the same.
 *
 * Nothing in here touches the page or what is saved on the device, so it can be tested on its
 * own:  node --test */
(function (root) {
  "use strict";

  // The ID of the Firebase project that is the online memory. The README says how to make one.
  // While this is empty the page offers no codes, and every device keeps its own figures.
  const PROJECT = "";
  const ADDRESS = "https://firestore.googleapis.com/v1/";

  /* ---------- codes ---------- */

  const LETTERS = "BCDFGHJKMNPQRSTWXYZ"; // hard to mix up, and with no vowels they spell nothing

  // The twelfth letter is worked out from the other eleven, so a slip in typing is caught at once.
  function lastLetter(letters) {
    let sum = 0;
    for (let i = 0; i < 11; i++) sum += (i + 1) * LETTERS.indexOf(letters[i]);
    return LETTERS[sum % LETTERS.length];
  }
  const grouped = (letters) => letters.match(/.{4}/g).join("-");

  function newCode() {
    let letters = "";
    while (letters.length < 11) {
      const [n] = crypto.getRandomValues(new Uint8Array(1));
      if (n < 247) letters += LETTERS[n % 19]; // 247 is 13 x 19, so every letter is equally likely
    }
    return grouped(letters + lastLetter(letters));
  }

  // Finds the code in what was typed or pasted. Anything that is not one is "", never a guess.
  function readCode(text) {
    const s = String(text).toUpperCase();
    const maybe = [s.replace(/[^A-Z]/g, "")];
    for (const [, a, b, c] of s.matchAll(/(?:^|[^A-Z])(?=([A-Z]{4})[\s-]*([A-Z]{4})[\s-]*([A-Z]{4})(?![A-Z]))/g)) maybe.push(a + b + c);
    const found = maybe.find((m) => m.length === 12 && [...m].every((letter) => LETTERS.includes(letter)) && m[11] === lastLetter(m));
    return found ? grouped(found) : "";
  }

  /* ---------- a fund in parts ---------- */

  // A part is [time, value], or only [time] once it is deleted. Whatever was there when the code
  // was made has the time 1, so any change beats it. Lines go by their id, which never has a slash.
  const SETTINGS = ["opening", "weekly", "target"];

  // marks are the times, kept on the device next to the settings and lines.
  function toParts({ who, settings, lines, marks }) {
    const time = (key) => (Object.hasOwn(marks, key) ? marks[key] : 1);
    const parts = { "/initials": [time("/initials"), who.initials] };
    if (who.since) parts["/since"] = [1, who.since]; // never changes
    for (const name of SETTINGS) {
      if (settings && settings[name] !== undefined) parts["/" + name] = [time("/" + name), settings[name]];
    }
    for (const id of Object.keys(lines)) parts[id] = [time(id), lines[id]];
    for (const key of Object.keys(marks)) if (!Object.hasOwn(parts, key)) parts[key] = [marks[key]];
    return parts;
  }
  function fromParts(parts) {
    const all = { initials: "", since: undefined, settings: null, lines: {}, marks: {} };
    for (const [key, [time, value]] of Object.entries(parts)) {
      const name = key[0] === "/" ? key.slice(1) : "";
      if (name === "since") all.since = value;
      if (name && name !== "initials" && !SETTINGS.includes(name)) continue;
      all.marks[key] = time;
      if (value === undefined) continue;
      if (name === "initials") all.initials = value;
      else if (name) all.settings = { ...all.settings, [name]: value };
      else all.lines[key] = value;
    }
    return all;
  }

  const same = (a, b) => {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length
      && keys.every((key) => Object.hasOwn(b, key) && JSON.stringify(a[key]) === JSON.stringify(b[key]));
  };

  // The later change wins. If two have the very same time, every device still picks the same one.
  function later(a, b) {
    if (!a || !b) return a || b;
    if (a[0] !== b[0]) return a[0] > b[0] ? a : b;
    return JSON.stringify(a) > JSON.stringify(b) ? a : b;
  }
  function merge(a, b) {
    const both = {};
    for (const key of [...Object.keys(a), ...Object.keys(b)]) {
      both[key] = later(Object.hasOwn(a, key) && a[key], Object.hasOwn(b, key) && b[key]);
    }
    return both;
  }

  // The times to keep after a change here. It counts as later than everything this device has
  // seen, even when its clock is behind the others.
  function mark(marks, before, after) {
    let now = Date.now();
    for (const time of Object.values(marks)) if (time >= now) now = time + 1;
    const next = { ...marks };
    const value = (parts, key) => JSON.stringify(Object.hasOwn(parts, key) ? parts[key][1] : undefined);
    for (const key of [...Object.keys(before), ...Object.keys(after)]) {
      if (value(before, key) !== value(after, key)) next[key] = now;
    }
    return next;
  }

  // Leaves out anything in a box that is not a part. What a part says is checked when it is shown.
  function tidy(raw) {
    const parts = {};
    for (const [key, part] of Object.entries(raw)) {
      if (!/^\/?[A-Za-z0-9-]{1,40}$/.test(key) || !Array.isArray(part)) continue;
      const [time, value] = part;
      if (Number.isSafeInteger(time) && time > 0) parts[key] = value === undefined || value === null ? [time] : [time, value];
    }
    return parts;
  }

  /* ---------- locked boxes ---------- */

  const VERSION = 1; // the first byte of every box, so a later way of packing them can be told apart
  const bytesOf = (text) => new TextEncoder().encode(text);

  // Slow on purpose: guessing codes takes this long for every guess.
  async function boxFor(code) {
    const letters = await crypto.subtle.importKey("raw", bytesOf(code.replace(/-/g, "")), "PBKDF2", false, ["deriveBits"]);
    const recipe = { name: "PBKDF2", hash: "SHA-256", salt: bytesOf("Watch fund code"), iterations: 300000 };
    const bits = new Uint8Array(await crypto.subtle.deriveBits(recipe, letters, 512));
    return {
      name: Array.from(bits.slice(0, 32), (byte) => byte.toString(16).padStart(2, "0")).join(""),
      key: await crypto.subtle.importKey("raw", bits.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]),
    };
  }

  async function lock(box, inside) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, box.key, bytesOf(JSON.stringify(inside))));
    let text = String.fromCharCode(VERSION, ...iv);
    for (const byte of locked) text += String.fromCharCode(byte);
    return btoa(text);
  }
  async function unlock(box, locked) {
    try {
      const bytes = Uint8Array.from(atob(locked), (c) => c.charCodeAt(0));
      if (bytes[0] !== VERSION) throw new Error("packed in a newer way");
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(1, 13) }, box.key, bytes.slice(13));
      const inside = JSON.parse(new TextDecoder().decode(plain));
      return inside.over ? { over: inside.over } : { parts: tidy(inside.parts) };
    } catch {
      throw { code: "refused" };
    }
  }

  /* ---------- the online memory ---------- */

  /* online() gives null where codes cannot work, or:
   *   start(code, parts)      puts a fund in a new box; false if that code already has one
   *   look(code)              the parts in a box
   *   meet(code, mine, look)  brings a box and this device together
   *   finish(code, over)      empties a box: "off" when the code is turned off, "gone" when the fund is deleted
   * They fail with { code }: "none" (no such box), "offline", "full" (the free amount is used up
   * for today) or "refused" (anything else). */
  function online(project = PROJECT, address = ADDRESS) {
    if (!project || typeof crypto === "undefined" || !crypto.subtle || !Object.hasOwn) return null;
    const documents = "projects/" + project + "/databases/(default)/documents";
    const boxes = new Map(); // boxes by code
    const seen = new Map(); // what each box held when this device last read or wrote it

    function find(code) {
      if (!boxes.has(code)) boxes.set(code, boxFor(code));
      return boxes.get(code);
    }

    async function ask(path, body) {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 20000);
      try {
        const answer = await fetch(address + documents + path, {
          method: body ? "POST" : "GET",
          body,
          cache: "no-store",
          signal: stop.signal,
          keepalive: Boolean(body) && body.length < 30000, // so it still arrives if the page is shut straight after
        });
        return { status: answer.status, data: await answer.json() };
      } catch {
        throw { code: "offline" };
      } finally {
        clearTimeout(timer);
      }
    }
    const wrong = (status) => ({ code: status === 429 ? "full" : "refused" });

    async function read(box) {
      const { status, data } = await ask("/boxes/" + box.name);
      if (status === 404) return null;
      if (status !== 200) throw wrong(status);
      const there = { time: data.updateTime, inside: await unlock(box, data.fields.box.bytesValue) };
      seen.set(box.name, there);
      return there;
    }

    // Goes in only if the box is still as it was: there is what this device read, or null for no
    // box yet. False means another device got in first. Without there, it goes in regardless.
    async function write(box, inside, there) {
      const change = { update: { name: documents + "/boxes/" + box.name, fields: { box: { bytesValue: await lock(box, inside) } } } };
      if (there !== undefined) change.currentDocument = there ? { updateTime: there.time } : { exists: false };
      const { status, data } = await ask(":commit", JSON.stringify({ writes: [change] }));
      if (status === 200) {
        seen.set(box.name, { time: data.writeResults[0].updateTime, inside });
        return true;
      }
      seen.delete(box.name);
      const beaten = status === 409 || (status === 404 && there) || (status === 400 && data.error.status === "FAILED_PRECONDITION");
      if (beaten) return false;
      throw wrong(status);
    }

    return {
      async start(code, parts) {
        return write(await find(code), { parts }, null);
      },
      async look(code) {
        const there = await read(await find(code));
        if (!there || there.inside.over) throw { code: "none" };
        return there.inside.parts;
      },
      // mine() gives this device's parts as they are at that moment. Resolves to { parts } once
      // the box has everything, or to { over }. A change made here goes straight into the box as
      // this device last saw it. If another device has been there since, or look is true, it is read first.
      async meet(code, mine, look) {
        const box = await find(code);
        for (let turn = 0; turn < 6; turn++) {
          if (turn) await new Promise((done) => setTimeout(done, turn * 300 * Math.random()));
          const there = look || turn || !seen.has(box.name) ? await read(box) : seen.get(box.name);
          if (there && there.inside.over) return there.inside;
          const here = mine();
          const parts = there ? merge(there.inside.parts, here) : here;
          if ((there && same(parts, there.inside.parts)) || (await write(box, { parts }, there))) return { parts };
        }
        throw { code: "refused" };
      },
      async finish(code, over) {
        await write(await find(code), { over });
      },
    };
  }

  const Sync = { newCode, readCode, toParts, fromParts, same, merge, mark, online };
  if (typeof module === "object" && module.exports) module.exports = Sync;
  else root.Sync = Sync;
})(typeof self === "undefined" ? this : self);
