/* The sums behind the watch fund. Nothing in here touches the page, so it can be
 * tested on its own:  node --test
 *
 * Money is always whole pence, so 0.1 + 0.2 never goes wrong.
 * Dates are "YYYY-MM-DD" on the viewer's own calendar. They are turned into day
 * numbers for counting, so the clocks changing never moves a Tuesday. */
(function (root) {
  "use strict";

  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];
  const MOST = 100000000; // £1,000,000: the most one line can hold

  // What a fund does until its Settings are changed: £50 every Tuesday.
  const DEFAULTS = {
    opening: 0,
    weekly: [{ from: "2026-12-26", amount: 5000, day: 2 }],
    target: { name: "", price: 0 },
  };

  /* ---------- dates ---------- */

  const two = (n) => String(n).padStart(2, "0");
  const today = (now = new Date()) => now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate());

  function dayNumber(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  }
  const isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const isDate = (s) => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) && isoOf(dayNumber(s)) === s;
  const weekdayOf = (n) => (((n + 4) % 7) + 7) % 7; // day 0, 1 January 1970, was a Thursday
  const weekday = (iso) => weekdayOf(dayNumber(iso));
  const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);

  // "Tue 29 Dec", with the year added once it is not this year's
  function shortDate(iso, now) {
    const [y, m, d] = iso.split("-").map(Number);
    const year = now && now.slice(0, 4) !== iso.slice(0, 4) ? " " + y : "";
    return DAYS[weekday(iso)].slice(0, 3) + " " + d + " " + MONTHS[m - 1].slice(0, 3) + year;
  }
  // "Tuesday 29 December 2026"
  function longDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return DAYS[weekday(iso)] + " " + d + " " + MONTHS[m - 1] + " " + y;
  }
  const monthName = (iso) => MONTHS[Number(iso.slice(5, 7)) - 1] + " " + iso.slice(0, 4);

  /* ---------- money ---------- */

  // "12", "12.5", "£1,250.00" become pence. Anything unclear is null, never a guess.
  function parseMoney(text) {
    const s = String(text).trim().replace(/^£/, "").replace(/\s+/g, "");
    if (!/\d/.test(s) || !/^(\d{1,3}(,\d{3})+|\d*)(\.\d{0,2})?$/.test(s)) return null;
    const [pounds, pence = ""] = s.replace(/,/g, "").split(".");
    const total = Number(pounds || 0) * 100 + Number(pence.padEnd(2, "0"));
    return total <= MOST ? total : null;
  }

  // 1250 is "£12.50". { short } drops ".00", { plus } puts + on money coming in.
  function money(pence, { short = false, plus = false } = {}) {
    const n = Math.abs(pence);
    const pounds = String(Math.floor(n / 100)).replace(/\B(?=(\d{3})+$)/g, ",");
    const rest = short && n % 100 === 0 ? "" : "." + two(n % 100);
    return (pence < 0 ? "\u2212" : plus && pence > 0 ? "+" : "") + "£" + pounds + rest;
  }

  /* ---------- the weekly money ---------- */

  // The weekly amount and day in force on a date: the last rule that began on or before it.
  function ruleOn(weekly, iso) {
    let found = weekly[0];
    for (const rule of weekly) if (rule.from <= iso) found = rule;
    return found;
  }

  // Every weekly payment from one date to another, both included, oldest first.
  function payments(weekly, from, to) {
    const out = [];
    weekly.forEach((rule, i) => {
      if (!rule.amount) return;
      const next = weekly[i + 1];
      const start = Math.max(dayNumber(from), dayNumber(rule.from));
      const end = Math.min(dayNumber(to), next ? dayNumber(next.from) - 1 : Infinity);
      const first = start + ((rule.day - weekdayOf(start) + 7) % 7);
      for (let n = first; n <= end; n += 7) out.push({ date: isoOf(n), amount: rule.amount });
    });
    return out;
  }

  // The next payment after today, or null when there is no weekly money.
  function nextPayment(weekly, now) {
    const n = dayNumber(now);
    const start = Math.max(n + 1, dayNumber(weekly[0].from));
    const p = payments(weekly, isoOf(n + 1), isoOf(start + 14))[0];
    return p ? { ...p, days: daysBetween(now, p.date) } : null;
  }

  // A new weekly amount or day. It starts with the next payment; money already added stays as it was.
  function changeWeekly(weekly, { amount, day }, now) {
    const paidToday = payments(weekly, now, now).length > 0;
    const from = paidToday ? isoOf(dayNumber(now) + 1) : now;
    return [...weekly.filter((rule) => rule.from < from), { from, amount, day }];
  }

  /* ---------- the fund ---------- */

  /* Every line up to today, oldest first, each with the fund after it.
   * Weekly money is worked out from the calendar, not saved, so it is right however long
   * the page has been shut and can never be added twice. A saved "week" line only
   * changes what one payday brought in. */
  function ledger(settings, entries, now) {
    const changed = new Map(entries.filter((e) => e.kind === "week").map((e) => [e.date, e.amount]));
    const rows = payments(settings.weekly, settings.weekly[0].from, now).map((p) => ({
      id: "week-" + p.date,
      kind: "week",
      date: p.date,
      note: "",
      at: 0,
      usual: p.amount,
      amount: changed.has(p.date) ? changed.get(p.date) : p.amount,
      changed: changed.has(p.date) && changed.get(p.date) !== p.amount,
    }));
    for (const e of entries) if (e.kind !== "week") rows.push({ ...e });
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.at - b.at || (a.id < b.id ? -1 : 1)));

    let balance = settings.opening;
    for (const row of rows) {
      balance += row.kind === "spend" ? -row.amount : row.amount;
      row.balance = balance;
    }
    return { rows, balance };
  }

  // Money in and money spent over some lines.
  function totals(rows) {
    const sum = { in: 0, spent: 0 };
    for (const row of rows) sum[row.kind === "spend" ? "spent" : "in"] += row.amount;
    return sum;
  }

  // One line per week, newest first. A week runs from one payday to the day before the next.
  function weeks(rows, day, now) {
    const startOf = (iso) => {
      const n = dayNumber(iso);
      return n - ((weekdayOf(n) - day + 7) % 7);
    };
    const found = new Map();
    for (const row of rows) {
      const start = startOf(row.date);
      if (!found.has(start)) found.set(start, []);
      found.get(start).push(row);
    }
    if (!found.size) return [];
    const out = [];
    const oldest = Math.min(...found.keys());
    for (let n = Math.max(startOf(now), ...found.keys()); n >= oldest; n -= 7) {
      const sum = totals(found.get(n) || []);
      out.push({ start: isoOf(n), current: n === startOf(now), in: sum.in, spent: sum.spent, kept: sum.in - sum.spent });
    }
    return out;
  }

  // The payday that brings the fund up to a price if nothing more is spent.
  function reach(weekly, balance, price, now) {
    if (balance >= price) return { ready: true };
    let sum = balance;
    const farthest = isoOf(dayNumber(now) + 365 * 50);
    for (const p of payments(weekly, isoOf(dayNumber(now) + 1), farthest)) {
      sum += p.amount;
      if (sum >= price) return { ready: false, date: p.date };
    }
    return { ready: false, date: null };
  }

  /* ---------- checking saved data ---------- */

  // "a. b." becomes "AB". Anything that is not 1 to 4 letters or numbers is "", never a guess.
  function cleanInitials(text) {
    const s = isText(text, 40).normalize("NFC").replace(/[\s.'\-]/g, "").toUpperCase();
    return /^\p{L}[\p{L}\p{M}\p{N}]{0,3}$/u.test(s) ? s : "";
  }

  // Saved figures can be old or half-written: keep what makes sense, use the defaults for the rest.
  const isPence = (n) => Number.isInteger(n) && n >= 0 && n <= MOST;
  const isText = (s, most) => (typeof s === "string" ? s.slice(0, most) : "");

  // since is the day someone first logged in, which is when their weekly money starts.
  function cleanSettings(raw, since) {
    const s = raw && typeof raw === "object" ? raw : {};
    const t = s.target && typeof s.target === "object" ? s.target : {};
    const weekly = (Array.isArray(s.weekly) ? s.weekly : [])
      .filter((r) => r && isDate(r.from) && isPence(r.amount) && [0, 1, 2, 3, 4, 5, 6].includes(r.day))
      .map(({ from, amount, day }) => ({ from, amount, day }))
      .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    return {
      opening: isPence(s.opening) ? s.opening : DEFAULTS.opening,
      weekly: weekly.length ? weekly : DEFAULTS.weekly.map((r) => ({ ...r, from: isDate(since) ? since : r.from })),
      target: { name: isText(t.name, 60), price: isPence(t.price) ? t.price : 0 },
    };
  }

  function cleanEntry(id, raw) {
    if (!raw || typeof raw !== "object" || !["spend", "save", "week"].includes(raw.kind)) return null;
    if (!isPence(raw.amount) || !isDate(raw.date)) return null;
    return {
      id,
      kind: raw.kind,
      amount: raw.amount,
      date: raw.date,
      note: isText(raw.note, 60),
      at: Number.isFinite(raw.at) ? raw.at : 0,
    };
  }

  /* ---------- a copy to take somewhere else ---------- */

  // Everything saved for one person, as text that can go through a message or a note.
  function makeCopy({ initials, settings, entries }, now) {
    const lines = Object.fromEntries(entries.map(({ id, ...line }) => [id, line]));
    const bytes = new TextEncoder().encode(JSON.stringify({ initials, made: now, settings, lines }));
    let code = "";
    for (const byte of bytes) code += String.fromCharCode(byte);
    return "Watch fund copy for " + initials + ", " + longDate(now) + ". Keep all of it, down to the last dot.\nWF:" + btoa(code) + ".";
  }

  // Reads one back, or says why it cannot: "none" (no copy in there) or "part" (some of it is missing).
  function readCopy(text) {
    const found = /WF:([^.]*)(\.?)/.exec(String(text));
    if (!found) return { problem: "none" };
    try {
      if (!found[2]) throw new Error("no last dot");
      const code = atob(found[1].replace(/[^A-Za-z0-9+/=]/g, "")); // messages can add spaces and new lines
      const all = JSON.parse(new TextDecoder().decode(Uint8Array.from(code, (c) => c.charCodeAt(0))));
      return {
        initials: cleanInitials(all.initials),
        made: isDate(all.made) ? all.made : null,
        settings: cleanSettings(all.settings),
        entries: Object.entries(all.lines).filter(([id]) => /^[A-Za-z0-9-]{1,40}$/.test(id))
          .map(([id, line]) => cleanEntry(id, line)).filter(Boolean),
      };
    } catch {
      return { problem: "part" };
    }
  }

  const Fund = {
    DAYS, DEFAULTS, today, isDate, weekday, daysBetween, shortDate, longDate, monthName,
    parseMoney, money, ruleOn, payments, nextPayment, changeWeekly,
    ledger, totals, weeks, reach, cleanInitials, cleanSettings, cleanEntry, makeCopy, readCopy,
  };
  if (typeof module === "object" && module.exports) module.exports = Fund;
  else root.Fund = Fund;
})(typeof self === "undefined" ? this : self);
