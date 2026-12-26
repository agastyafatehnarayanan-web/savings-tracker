// Run with:  node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../js/fund.js");

const fresh = () => F.cleanSettings(null);
const spend = (id, date, amount, at = 1) => ({ id, kind: "spend", date, amount, note: "", at });
const save = (id, date, amount, at = 1) => ({ id, kind: "save", date, amount, note: "", at });
const balance = (now, entries = [], settings = fresh()) => F.ledger(settings, entries, now).balance;

test("£50 goes in every Tuesday, starting Tuesday 29 December 2026", () => {
  assert.equal(F.longDate("2026-12-26"), "Saturday 26 December 2026");
  assert.equal(balance("2026-12-26"), 0);
  assert.equal(balance("2026-12-28"), 0);
  assert.equal(balance("2026-12-29"), 5000);
  assert.equal(balance("2027-01-04"), 5000);
  assert.equal(balance("2027-01-05"), 10000);
});

test("a page left shut for weeks catches up, and never pays twice", () => {
  assert.equal(balance("2027-03-30"), 14 * 5000);
  assert.equal(balance("2027-03-30"), 14 * 5000);
  const dates = F.payments(fresh().weekly, "2026-12-01", "2027-12-31").map((p) => p.date);
  assert.equal(dates.length, 53);
  assert.equal(new Set(dates).size, 53);
  assert.ok(dates.every((d) => F.weekday(d) === 2));
});

test("Tuesdays stay Tuesdays across the clocks changing and leap years", () => {
  const dates = F.payments(fresh().weekly, "2026-12-26", "2032-12-31").map((p) => p.date);
  for (let i = 1; i < dates.length; i++) assert.equal(F.daysBetween(dates[i - 1], dates[i]), 7);
  assert.ok(dates.includes("2028-02-29")); // a leap day that is a Tuesday
  for (const zone of ["Europe/London", "America/New_York", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    process.env.TZ = zone;
    assert.equal(balance("2027-03-30"), 14 * 5000, zone);
  }
  delete process.env.TZ;
});

test("today is the viewer's own date, not London's or UTC's", () => {
  assert.equal(F.today(new Date(2026, 11, 29, 0, 0, 1)), "2026-12-29");
  assert.equal(F.today(new Date(2026, 11, 28, 23, 59, 59)), "2026-12-28");
});

test("spending comes off and extra savings go on", () => {
  const entries = [spend("a", "2026-12-30", 1250), save("b", "2026-12-31", 2000)];
  const book = F.ledger(fresh(), entries, "2026-12-31");
  assert.deepEqual(book.rows.map((r) => [r.id, r.balance]), [["week-2026-12-29", 5000], ["a", 3750], ["b", 5750]]);
  assert.equal(book.balance, 5750);
  assert.equal(balance("2026-12-27", [spend("a", "2026-12-27", 1200)]), -1200);
});

test("pennies add up exactly", () => {
  const entries = Array.from({ length: 1000 }, (_, i) => spend("e" + i, "2026-12-30", 10, i));
  assert.equal(balance("2026-12-30", entries), 5000 - 10000);
  assert.equal(F.parseMoney("0.10") + F.parseMoney("0.20"), F.parseMoney("0.30"));
});

test("amounts are read the way people type them", () => {
  const good = { 12: 1200, "12.5": 1250, "12.50": 1250, "£12.50": 1250, " £ 12.50 ": 1250, "1,250": 125000,
    "1,250.99": 125099, ".5": 50, "0.05": 5, "12.": 1200, 0: 0, "1000000": 100000000 };
  for (const [text, pence] of Object.entries(good)) assert.equal(F.parseMoney(text), pence, text);
  for (const text of ["", " ", ".", "£", "abc", "-5", "+5", "12,50", "1,2,3", "12.505", "1.2.3", "1e3", "12 pounds", "1000000.01", "Infinity"]) {
    assert.equal(F.parseMoney(text), null, JSON.stringify(text));
  }
});

test("amounts are written properly", () => {
  assert.equal(F.money(0), "£0.00");
  assert.equal(F.money(5), "£0.05");
  assert.equal(F.money(123456789), "£1,234,567.89");
  assert.equal(F.money(-1200), "\u2212£12.00");
  assert.equal(F.money(5000, { short: true }), "£50");
  assert.equal(F.money(5050, { short: true }), "£50.50");
  assert.equal(F.money(5000, { plus: true }), "+£50.00");
});

test("the next payment is counted from tomorrow", () => {
  const { weekly } = fresh();
  assert.deepEqual(F.nextPayment(weekly, "2026-12-26"), { date: "2026-12-29", amount: 5000, days: 3 });
  assert.deepEqual(F.nextPayment(weekly, "2026-12-28"), { date: "2026-12-29", amount: 5000, days: 1 });
  assert.deepEqual(F.nextPayment(weekly, "2026-12-29"), { date: "2027-01-05", amount: 5000, days: 7 });
  assert.equal(F.nextPayment([{ from: "2026-12-26", amount: 0, day: 2 }], "2026-12-26"), null);
  assert.equal(F.nextPayment(weekly, "2026-12-01").date, "2026-12-29"); // a device whose clock is behind
});

test("changing the weekly money leaves past weeks alone", () => {
  let weekly = F.changeWeekly(fresh().weekly, { amount: 6000, day: 2 }, "2027-01-14");
  const s = { ...fresh(), weekly };
  assert.equal(balance("2027-01-12", [], s), 15000); // three at £50
  assert.equal(balance("2027-01-19", [], s), 21000); // then one at £60
  weekly = F.changeWeekly(weekly, { amount: 6000, day: 5 }, "2027-01-14"); // again the same day: replaces
  assert.equal(weekly.length, 2);
  assert.equal(F.nextPayment(weekly, "2027-01-14").date, "2027-01-15");
});

test("changing it on payday keeps the money that already went in", () => {
  const weekly = F.changeWeekly(fresh().weekly, { amount: 1000, day: 2 }, "2026-12-29");
  assert.equal(balance("2026-12-29", [], { ...fresh(), weekly }), 5000);
  assert.equal(balance("2027-01-05", [], { ...fresh(), weekly }), 6000);
});

test("one week can bring in less, or nothing", () => {
  const less = { id: "week-2027-01-05", kind: "week", date: "2027-01-05", amount: 3000, note: "", at: 1 };
  assert.equal(balance("2027-01-12", [less]), 13000);
  assert.equal(balance("2027-01-12", [{ ...less, amount: 0 }]), 10000);
  const row = F.ledger(fresh(), [less], "2027-01-12").rows[1];
  assert.deepEqual([row.id, row.usual, row.amount, row.changed], ["week-2027-01-05", 5000, 3000, true]);
  // a change to a day that is no longer a payday counts for nothing
  assert.equal(balance("2027-01-12", [{ ...less, id: "week-2027-01-06", date: "2027-01-06" }]), 15000);
});

test("weeks run from payday to payday", () => {
  const entries = [spend("early", "2026-12-26", 300), spend("mon", "2027-01-04", 1000), spend("tue", "2027-01-05", 7000)];
  const book = F.ledger(fresh(), entries, "2027-01-06");
  assert.deepEqual(F.weeks(book.rows, 2, "2027-01-06"), [
    { start: "2027-01-05", current: true, in: 5000, spent: 7000, kept: -2000 },
    { start: "2026-12-29", current: false, in: 5000, spent: 1000, kept: 4000 },
    { start: "2026-12-22", current: false, in: 0, spent: 300, kept: -300 },
  ]);
  assert.deepEqual(F.weeks([], 2, "2026-12-26"), []);
});

test("it works out which Tuesday a watch is affordable", () => {
  const { weekly } = fresh();
  assert.deepEqual(F.reach(weekly, 0, 15000, "2026-12-26"), { ready: false, date: "2027-01-12" });
  assert.deepEqual(F.reach(weekly, 1, 15000, "2026-12-26"), { ready: false, date: "2027-01-12" });
  assert.deepEqual(F.reach(weekly, 0, 15001, "2026-12-26"), { ready: false, date: "2027-01-19" });
  assert.deepEqual(F.reach(weekly, 15000, 15000, "2026-12-26"), { ready: true });
  assert.deepEqual(F.reach([{ from: "2026-12-26", amount: 0, day: 2 }], 0, 100, "2026-12-26"), { ready: false, date: null });
});

test("initials are tidied up, and nonsense is refused", () => {
  const good = { "ab": "AB", " a. b. ": "AB", "A-B": "AB", "o'n": "ON", "jo2": "JO2", "wxyz": "WXYZ", "é ñ": "ÉÑ", "e\u0301": "É" };
  for (const [typed, shown] of Object.entries(good)) assert.equal(F.cleanInitials(typed), shown, typed);
  for (const typed of ["", " ", "...", "2AB", "ABCDE", "a@b", "a/b", "<b>", "🙂", null, undefined, {}]) assert.equal(F.cleanInitials(typed), "", String(typed));
});

test("someone new starts on the day they first log in", () => {
  const since = (day) => F.cleanSettings(null, day);
  assert.equal(balance("2027-03-01", [], since("2027-03-01")), 0); // a Monday
  assert.equal(balance("2027-03-02", [], since("2027-03-01")), 5000);
  assert.equal(balance("2027-03-02", [], since("2027-03-02")), 5000); // logging in on a payday counts
  assert.equal(balance("2027-03-02", [], since("2027-03-03")), 0);
  assert.equal(since("nonsense").weekly[0].from, "2026-12-26");
  const own = { weekly: [{ from: "2027-01-01", amount: 700, day: 5 }] };
  assert.equal(F.cleanSettings(own, "2027-03-01").weekly[0].from, "2027-01-01"); // their own settings win
});

test("a copy brings back exactly the same fund, even after going through a message", () => {
  const settings = F.cleanSettings({ opening: 1234, weekly: [{ from: "2026-12-26", amount: 5000, day: 2 }, { from: "2027-01-06", amount: 2500, day: 5 }], target: { name: "Seiko “5” 時計", price: 32000 } });
  const entries = [{ ...spend("l1", "2027-01-01", 1050, 7), note: "Dial £ 🙂 é" }, save("l2", "2027-01-02", 2000, 8), { id: "week-2027-01-05", kind: "week", date: "2027-01-05", amount: 0, note: "", at: 9 }];
  const copy = F.makeCopy({ initials: "AB", settings, entries }, "2027-01-06");
  const same = { initials: "AB", made: "2027-01-06", settings, entries };
  assert.deepEqual(F.readCopy(copy), same);
  assert.deepEqual(F.readCopy("From: me\n> " + copy.replace(/(.{60})/g, "$1\n> ") + "\n\nSent from my phone."), same);
});

test("a copy with something missing is refused, and so is anything else", () => {
  const copy = F.makeCopy({ initials: "AB", settings: fresh(), entries: [spend("l1", "2027-01-01", 1050)] }, "2027-01-06");
  const code = copy.indexOf("WF:") + 3;
  for (let end = code; end < copy.length; end++) assert.deepEqual(F.readCopy(copy.slice(0, end)), { problem: "part" }, "cut at " + end);
  assert.deepEqual(F.readCopy(copy.slice(0, code + 20) + copy.slice(code + 41)), { problem: "part" });
  for (const text of ["", "hello", "£50.", copy.slice(0, code - 3)]) assert.deepEqual(F.readCopy(text), { problem: "none" }, text);
});

test("the home screen version keeps every file the page needs", () => {
  const fs = require("node:fs");
  const read = (file) => fs.readFileSync(__dirname + "/../" + file);
  const page = String(read("index.html"));
  const needed = [...page.matchAll(/<(?:script|link)[^>]* (?:src|href)="([^":]+)"/g)].map((m) => m[1]);
  assert.ok(needed.includes("js/app.js") && needed.includes("style.css") && needed.includes("manifest.json"));
  const kept = JSON.parse(/const FILES = (\[[^\]]*\])/.exec(String(read("sw.js")))[1]);
  for (const file of needed) if (!file.endsWith(".svg")) assert.ok(kept.includes(file), file + " is not in sw.js"); // the svg is only for browser tabs
  for (const file of kept) if (file !== "./") assert.ok(read(file).length > 0, file);
  for (const { src, sizes } of JSON.parse(String(read("manifest.json"))).icons) {
    const png = read(src);
    assert.equal(png.readUInt32BE(16) + "x" + png.readUInt32BE(20), sizes, src);
  }
});

test("damaged saved data is dropped, not trusted", () => {
  for (const bad of [null, 5, "x", [], { weekly: "x" }, { weekly: [{}] }, { weekly: [{ from: "2026-13-01", amount: 1, day: 2 }] }, { opening: -5 }, { opening: NaN }]) {
    assert.deepEqual(F.cleanSettings(bad), F.DEFAULTS);
  }
  const ok = { kind: "spend", amount: 100, date: "2026-12-26" };
  assert.deepEqual(F.cleanEntry("a", ok), { id: "a", kind: "spend", amount: 100, date: "2026-12-26", note: "", at: 0 });
  for (const bad of [null, {}, { ...ok, kind: "x" }, { ...ok, amount: 1.5 }, { ...ok, amount: "100" }, { ...ok, date: "2026-02-30" }, { ...ok, date: 5 }]) {
    assert.equal(F.cleanEntry("a", bad), null);
  }
});
