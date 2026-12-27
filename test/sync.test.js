// Checks on codes and on keeping a fund the same on several devices. Run them with:  node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Sync = require("../js/sync.js");

const LETTERS = "BCDFGHJKMNPQRSTWXYZ";
const spend = (amount, note = "") => ({ kind: "spend", amount, note, date: "2027-01-05", at: 1 });

test("codes are 12 letters, and no two are the same", () => {
  const codes = new Set(Array.from({ length: 2000 }, Sync.newCode));
  assert.equal(codes.size, 2000);
  for (const code of codes) {
    assert.match(code, /^[BCDFGHJKMNPQRSTWXYZ]{4}(-[BCDFGHJKMNPQRSTWXYZ]{4}){2}$/);
    assert.equal(Sync.readCode(code), code);
  }
});

test("a code is found however it was typed or sent", () => {
  const code = Sync.newCode();
  const plain = code.replace(/-/g, "");
  for (const typed of [plain, plain.toLowerCase(), code.replace(/-/g, " "), " " + code + "\n", "My code is " + code + ".", "Watch fund code: " + code.toLowerCase() + " x", plain.replace(/(..)/g, "$1 ")]) {
    assert.equal(Sync.readCode(typed), code, typed);
  }
  for (const other of ["", "hello", "WATCH FUND CODE", code.slice(0, -1), code + "B", plain.replace(/./, "4"), null, undefined, {}]) assert.equal(Sync.readCode(other), "", String(other));
});

test("one wrong letter, or two swapped, is always caught", () => {
  for (let n = 0; n < 60; n++) {
    const letters = Sync.newCode().replace(/-/g, "");
    for (let i = 0; i < 12; i++) {
      for (const other of LETTERS) if (other !== letters[i]) assert.equal(Sync.readCode(letters.slice(0, i) + other + letters.slice(i + 1)), "");
      for (let j = i + 1; j < 12; j++) {
        const swapped = [...letters];
        [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
        if (letters[i] !== letters[j]) assert.equal(Sync.readCode(swapped.join("")), "");
      }
    }
  }
});

// What a device keeps, and one change to it, just as store.js does them.
const fresh = () => ({ who: { initials: "AB", since: "2027-01-01" }, settings: null, lines: {}, marks: {} });
function change(device, edit) {
  const before = Sync.toParts(device);
  edit(device);
  device.marks = Sync.mark(device.marks, before, Sync.toParts(device));
}
function take(device, parts) {
  const { initials, since, settings, lines, marks } = Sync.fromParts(Sync.merge(parts, Sync.toParts(device)));
  Object.assign(device, { who: { initials, since }, settings, lines, marks });
}

test("a fund goes into parts and comes back exactly the same", () => {
  const device = { who: { initials: "AB" }, settings: { opening: 5, target: { name: "é", price: 1 } }, lines: { l1: spend(5), "week-2027-01-05": { kind: "week", amount: 0 } }, marks: { l1: 7, gone: 9, "/target": 3 } };
  const parts = Sync.toParts(device);
  assert.deepEqual(parts, { "/initials": [1, "AB"], "/opening": [1, 5], "/target": [3, { name: "é", price: 1 }], l1: [7, spend(5)], "week-2027-01-05": [1, { kind: "week", amount: 0 }], gone: [9] });
  const again = fresh();
  Object.assign(again, Sync.fromParts(parts), { who: { initials: "AB" } });
  assert.ok(Sync.same(Sync.toParts(again), parts));
  assert.deepEqual([again.settings, again.lines], [device.settings, device.lines]);
  // something a later version of the page added is left alone, not taken for a deletion
  assert.deepEqual(Sync.fromParts({ ...parts, "/colour": [4, "red"] }).marks["/colour"], undefined);
  assert.deepEqual(Sync.merge({ "/colour": [4, "red"] }, parts)["/colour"], [4, "red"]);
});

test("the later change wins, even on a device whose clock is behind", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 5000 });
  const a = fresh();
  const b = fresh();
  change(a, (d) => { d.lines.l1 = spend(100); });
  take(b, Sync.toParts(a));
  t.mock.timers.setTime(1000); // b thinks it is earlier
  change(b, (d) => { d.lines.l1 = spend(200); });
  take(a, Sync.toParts(b));
  assert.equal(a.lines.l1.amount, 200);
  change(b, (d) => { delete d.lines.l1; });
  take(a, Sync.toParts(b));
  assert.deepEqual(a.lines, {});
  take(b, { l1: [5000, spend(100)] }); // an old copy turns up late
  assert.deepEqual(b.lines, {});
});

test("changes to different things on two devices are all kept", () => {
  const a = fresh();
  const b = fresh();
  change(a, (d) => { d.settings = { opening: 5000 }; d.lines.l1 = spend(1); });
  change(b, (d) => { d.settings = { target: { name: "Seiko", price: 1 } }; d.lines.l2 = spend(2); });
  change(b, (d) => { d.who = { ...d.who, initials: "CD" }; });
  const [there, back] = [Sync.toParts(a), Sync.toParts(b)];
  take(a, back);
  take(b, there);
  assert.deepEqual(a, b);
  assert.deepEqual(a.settings, { opening: 5000, target: { name: "Seiko", price: 1 } });
  assert.deepEqual(Object.keys(a.lines).sort(), ["l1", "l2"]);
  assert.equal(a.who.initials, "CD");
});

test("three devices always end up the same, whatever order things happen in", () => {
  let seed = 7;
  const chance = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let round = 0; round < 150; round++) {
    const devices = [fresh(), fresh(), fresh()];
    let box = Sync.toParts(devices[0]);
    const meet = (device) => { // what happens when a device and the box are brought together
      box = Sync.merge(box, Sync.toParts(device));
      take(device, box);
    };
    for (let i = 0; i < 40; i++) {
      const device = devices[chance(3)];
      const id = "l" + chance(6);
      const what = chance(10);
      if (what < 4) meet(device);
      else change(device, (d) => {
        if (what < 7) d.lines[id] = spend(chance(1000));
        else if (what < 9) delete d.lines[id];
        else d.settings = { ...d.settings, [["opening", "weekly", "target"][chance(3)]]: chance(50) };
      });
    }
    for (const device of [...devices, ...devices]) meet(device);
    assert.deepEqual(devices[1], devices[0]);
    assert.deepEqual(devices[2], devices[0]);
    assert.ok(Sync.same(box, Sync.toParts(devices[0])));
  }
});

/* A stand-in for Firebase that keeps boxes in this program. It turns down a change made to an
 * old copy, as the real one does. */
function pretend(t) {
  const place = { boxes: new Map(), sent: [], asked: 0, answer: null, before: null, clock: 0 };
  t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
    place.asked++;
    if (body) place.sent.push(body);
    if (place.before) await place.before(method);
    if (place.answer instanceof Error) throw place.answer;
    const reply = (status, data) => ({ status, json: async () => data });
    if (place.answer) return reply(place.answer, { error: { status: "?" } });
    if (method === "GET") {
      const box = place.boxes.get(url.split("/boxes/")[1]);
      return box ? reply(200, { updateTime: box.time, fields: { box: { bytesValue: box.inside } } }) : reply(404, {});
    }
    assert.match(url, /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/demo\/databases\/\(default\)\/documents:commit$/);
    const { update, currentDocument: only } = JSON.parse(body).writes[0];
    const name = update.name.split("/boxes/")[1];
    const box = place.boxes.get(name);
    if (only && only.exists === false && box) return reply(409, { error: { status: "ALREADY_EXISTS" } });
    if (only && only.updateTime && (!box || box.time !== only.updateTime)) return reply(400, { error: { status: "FAILED_PRECONDITION" } });
    const time = "t" + ++place.clock;
    place.boxes.set(name, { time, inside: update.fields.box.bytesValue });
    return reply(200, { writeResults: [{ updateTime: time }] });
  });
  return place;
}

test("only a scrambled box leaves the device, and only the code opens it", async (t) => {
  const place = pretend(t);
  const code = Sync.newCode();
  const parts = { "/initials": [1, "QZ"], l1: [5, spend(123456, "Speedmaster")] };
  assert.equal(await Sync.online("demo").start(code, parts), true);
  const [name] = place.boxes.keys();
  assert.match(name, /^[0-9a-f]{64}$/);
  const { inside } = place.boxes.get(name);
  const sent = place.sent.join() + Buffer.from(inside, "base64").toString("latin1");
  for (const secret of ["QZ\"", "Speedmaster", "123456", "spend", code, code.replace(/-/g, "")]) assert.ok(!sent.includes(secret), secret);

  assert.deepEqual(await Sync.online("demo").look(code), parts);
  assert.equal(await Sync.online("demo").start(code, {}), false); // never on top of someone else's
  await assert.rejects(Sync.online("demo").look(Sync.newCode()), { code: "none" });
  place.boxes.set(name, { time: "x", inside: Buffer.from("hello there, this is not a box").toString("base64") });
  await assert.rejects(Sync.online("demo").look(code), { code: "refused" });
  await assert.rejects(Sync.online("demo").meet(code, () => parts, true), { code: "refused" }); // and it is not written over
  assert.equal(place.boxes.get(name).time, "x");
});

test("two devices saving at the same moment both get in", async (t) => {
  const place = pretend(t);
  const code = Sync.newCode();
  const [a, b] = [Sync.online("demo"), Sync.online("demo")];
  await a.start(code, { l0: [1, spend(1)] });
  await Promise.all([a.look(code), b.look(code)]);
  const mine = { a: { l0: [1, spend(1)], la: [2, spend(2)] }, b: { l0: [1, spend(1)], lb: [3, spend(3)] } };
  await Promise.all([a.meet(code, () => mine.a), b.meet(code, () => mine.b)]);
  assert.deepEqual(Object.keys(await a.look(code)).sort(), ["l0", "la", "lb"]);
  place.asked = 0;
  assert.deepEqual(Object.keys((await b.meet(code, () => mine.b, true)).parts).sort(), ["l0", "la", "lb"]);
  assert.equal(place.asked, 1); // nothing new to send, so it only looks
  await b.meet(code, () => ({ ...mine.b, lc: [4, spend(4)] }));
  assert.equal(place.asked, 2); // a change goes straight in, without looking first
});

test("a box that goes missing is put back from a device that has the fund", async (t) => {
  const place = pretend(t);
  const code = Sync.newCode();
  const device = Sync.online("demo");
  const parts = { l1: [1, spend(1)] };
  await device.start(code, parts);
  place.boxes.clear();
  assert.deepEqual(await device.meet(code, () => parts, true), { parts });
  assert.equal(place.boxes.size, 1);
});

test("turning a code off empties the box and tells the other devices", async (t) => {
  pretend(t);
  const code = Sync.newCode();
  const [a, b] = [Sync.online("demo"), Sync.online("demo")];
  const parts = { l1: [1, spend(1)] };
  await a.start(code, parts);
  await b.look(code);
  await a.finish(code, "off");
  assert.deepEqual(await b.meet(code, () => ({ ...parts, l2: [2, spend(2)] })), { over: "off" });
  await assert.rejects(b.look(code), { code: "none" });
});

test("no internet, a used-up day and a refusal are told apart", async (t) => {
  const place = pretend(t);
  const code = Sync.newCode();
  const device = Sync.online("demo");
  for (const [answer, name] of [[new TypeError("Failed to fetch"), "offline"], [429, "full"], [403, "refused"], [500, "refused"]]) {
    place.answer = answer;
    await assert.rejects(device.look(code), { code: name });
    await assert.rejects(device.start(code, {}), { code: name });
    await assert.rejects(device.finish(code, "off"), { code: name });
    await assert.rejects(device.meet(code, () => ({})), { code: name });
  }
});

test("nonsense inside a box is left out", async (t) => {
  pretend(t);
  const code = Sync.newCode();
  const bad = JSON.parse('{"__proto__":[1,2],"a b":[1,2],"/x/y":[1,2],"l1":5,"l2":[],"l3":["1",2],"l4":[1.5,2],"l5":[-1,2],"l6":[1e300,2],"l7":[9,null],"constructor":[3,"ok"]}');
  await Sync.online("demo").start(code, bad);
  const parts = await Sync.online("demo").look(code);
  assert.deepEqual(parts, { l7: [9], constructor: [3, "ok"] });
  assert.deepEqual(Sync.merge(parts, {}), parts);
  assert.equal(Sync.fromParts(parts).lines.constructor, "ok");
  assert.equal({}.a, undefined);
});

test("without a project there are no codes", () => {
  assert.equal(Sync.online(""), null);
});
