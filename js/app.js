/* The page: draws the fund and handles typing, changing and undoing.
 * The sums are in fund.js, and saving is in store.js. */
(function () {
  "use strict";

  const F = window.Fund;
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(pointer: coarse)");

  let settings = F.cleanSettings(null);
  let saved = {}; // the lines exactly as saved, by id
  let entries = []; // the same lines, checked
  let store = null;
  let state = "opening";
  let busy = false;
  let dateEdited = false; // until a day is picked, "When?" means today, even if the page stays open for days
  let showing = 12; // history lines on the page
  let editing = null; // the line open in the edit box

  const ready = () => state === "ready" && store !== null;
  const newId = () => "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const tidy = (text) => text.replace(/\s+/g, " ").trim();
  const plain = (pence) => F.money(pence).replace(/[£,]/g, "");
  const kindOf = (name) => document.querySelector("input[name=" + name + "]:checked").value;
  const book = () => F.ledger(settings, entries, F.today());

  // Builds an element. Text is only ever set as text, so nothing typed can act as HTML.
  function el(tag, props = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (name === "text") node.textContent = value;
      else if (name === "onclick") node.addEventListener("click", value);
      else if (value !== null && value !== undefined) node.setAttribute(name, value);
    }
    node.append(...kids.filter((kid) => kid !== null));
    return node;
  }

  /* ---------- the dial ---------- */

  // A point on the dial: r out from the centre, turned clockwise from 12 o'clock.
  function spot(r, turn) {
    const a = (turn * Math.PI) / 180;
    return (200 + r * Math.sin(a)).toFixed(1) + " " + (200 - r * Math.cos(a)).toFixed(1);
  }

  // Payday is at 12 o'clock, the arrow is at today, and the blue arc is the wait until payday.
  function drawDial(now) {
    const { day } = F.ruleOn(settings.weekly, now);
    const since = (F.weekday(now) - day + 7) % 7;
    const dial = $("dial");
    const key = day + "/" + since;
    if (dial.dataset.drawn === key) return;
    dial.dataset.drawn = key;

    const step = 360 / 7;
    const turn = since * step;
    const each = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join("");
    dial.innerHTML = `
      <defs>
        <linearGradient id="steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="steel-1"/><stop offset=".5" class="steel-2"/><stop offset="1" class="steel-3"/></linearGradient>
        <linearGradient id="steel-back" x1="1" y1="1" x2="0" y2="0"><stop offset="0" class="steel-1"/><stop offset=".6" class="steel-2"/><stop offset="1" class="steel-3"/></linearGradient>
      </defs>
      <circle class="cast" cx="206" cy="211" r="191"/>
      <rect class="crown" x="394" y="179" width="18" height="42" rx="4" fill="url(#steel)"/>
      ${each(6, (i) => `<path class="ridge" d="M400 ${185 + i * 6}h11"/>`)}
      <circle cx="200" cy="200" r="190" fill="none" stroke="url(#steel)" stroke-width="17"/>
      <circle cx="200" cy="200" r="183" fill="none" stroke="url(#steel-back)" stroke-width="5"/>
      <circle class="rim" cx="200" cy="200" r="198.5"/>
      <circle class="print" cx="200" cy="200" r="142"/>
      <circle class="print" cx="200" cy="200" r="134"/>
      <path class="print" d="${each(84, (i) => `M${spot(134, (i * 360) / 84)}L${spot(142, (i * 360) / 84)}`)}"/>
      ${since ? `<path class="togo" d="M${spot(138, turn)}A138 138 0 ${since < 4 ? 1 : 0} 1 ${spot(138, 0)}"/>` : ""}
      ${each(7, (i) => {
        const [x, y] = spot(164, i * step).split(" ");
        return `<text x="${x}" y="${y}" dy=".35em"${i === since ? ' class="now"' : ""}>${F.DAYS[(day + i) % 7].slice(0, 3)}</text>`;
      })}
      ${each(7, (i) => `<g transform="rotate(${(i * step).toFixed(2)} 200 200)">${i
        ? '<path class="lit" d="M196 69h4v16h-4z"/><path class="unlit" d="M200 69h4v16h-4z"/>'
        : '<path class="lit" d="M187 68h13v18z"/><path class="unlit" d="M213 68h-13v18z"/>'}</g>`)}
      <circle class="disc" cx="200" cy="200" r="111"/>
      ${each(8, (i) => `<circle class="snail" cx="200" cy="200" r="${104 - i * 4}"/>`)}
      <g transform="rotate(${turn.toFixed(2)} 200 200)"><path class="hand" d="M200 51v41h-14z"/><path class="hand-far" d="M200 51v41h14z"/></g>`;
  }

  let shownBalance = null;
  let ticking = 0;
  function showBalance(pence) {
    const node = $("balance");
    const paint = (n) => {
      node.textContent = F.money(n);
      node.style.setProperty("--len", node.textContent.length);
    };
    cancelAnimationFrame(ticking);
    const from = shownBalance;
    shownBalance = pence;
    $("balance-label").textContent = pence < 0 ? "Overspent" : "In the fund";
    document.querySelector(".watch").classList.toggle("over", pence < 0);
    if (from === null || from === pence || calm.matches || document.hidden) return paint(pence);
    const began = performance.now();
    const frame = (t) => {
      const k = Math.min(1, Math.max(0, (t - began) / 450));
      paint(Math.round(from + (pence - from) * (1 - (1 - k) ** 3)));
      if (k < 1) ticking = requestAnimationFrame(frame);
    };
    ticking = requestAnimationFrame(frame);
  }

  function nextText(now, rows) {
    const today = rows.find((r) => r.id === "week-" + now);
    if (today && today.amount) return F.money(today.amount, { short: true }) + " went in today";
    const next = F.nextPayment(settings.weekly, now);
    if (!next) return "No weekly money set";
    const sum = F.money(next.amount, { short: true });
    const name = F.DAYS[F.weekday(next.date)];
    return next.days === 1 ? sum + " goes in tomorrow" : sum + " goes in on " + name + ", in " + next.days + " days";
  }

  /* ---------- the entry form ---------- */

  function showEntry(balance) {
    const spending = kindOf("kind") === "spend";
    const pence = F.parseMoney($("amount").value);
    $("note-label").textContent = spending ? "What on?" : "Where from?";
    $("note").placeholder = spending ? "Strap, crystal" : "Birthday money";
    $("add").disabled = !ready() || busy;
    if (busy) {
      $("add").textContent = "Saving…";
      return;
    }
    $("add").textContent = pence
      ? (spending ? "Take off " : "Add ") + F.money(pence)
      : spending ? "Take it off the fund" : "Add it to the fund";
    if ($("amount").getAttribute("aria-invalid")) return; // leave the problem on show until they type
    const after = balance + (spending ? -pence : pence);
    $("amount-hint").textContent = !pence ? (spending ? "" : "On top of the weekly money")
      : after < 0 ? F.money(-after) + " more than you have"
        : (spending ? "Leaves " : "Makes ") + F.money(after);
  }

  function complain(input, hint, message) {
    hint.textContent = message;
    hint.classList.add("bad");
    hint.hidden = false;
    input.setAttribute("aria-invalid", "true");
    input.focus();
  }
  function forgive(input, hint) {
    if (!input.getAttribute("aria-invalid")) return;
    input.removeAttribute("aria-invalid");
    hint.textContent = "";
    if (hint.id === "amount-hint") hint.classList.remove("bad");
  }

  function clearEntry() {
    for (const id of ["amount", "note"]) $(id).value = "";
    dateEdited = false;
    $("date").value = F.today();
  }

  $("entry").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!ready() || busy) return;
    const kind = kindOf("kind");
    const amount = F.parseMoney($("amount").value);
    if (!amount) return complain($("amount"), $("amount-hint"), "Type an amount, like 12.50");
    const now = F.today();
    const date = dateEdited && $("date").value ? $("date").value : now;
    if (!F.isDate(date) || date > now) return complain($("date"), $("date-hint"), "Pick today or an earlier day.");
    const note = tidy($("note").value);
    const after = book().balance + (kind === "spend" ? -amount : amount);
    const line = { kind, amount, note, date, at: Date.now() };
    const message = F.money(amount) + (kind === "spend" ? " off" : " added") + (note ? " for " + note : "") + ". "
      + (after < 0 ? F.money(-after) + " overspent." : F.money(after) + " in the fund.");
    const problem = await change(newId(), line, message);
    if (problem) return say(problem);
    clearEntry();
    render();
    if (touch.matches) document.activeElement.blur(); // puts the phone's keyboard away
    else $("amount").focus();
  });
  $("amount").addEventListener("input", () => {
    forgive($("amount"), $("amount-hint"));
    showEntry(book().balance);
  });
  $("date").addEventListener("input", () => {
    dateEdited = true;
    forgive($("date"), $("date-hint"));
    $("date-hint").hidden = true;
  });
  for (const id of ["kind-spend", "kind-save"]) $(id).addEventListener("change", () => showEntry(book().balance));

  /* ---------- saving, with undo ---------- */

  function whyNot(e) {
    if (e && e.code === "quota_exceeded") return "That did not save: this page's storage is full.";
    if (store && store.place === "browser") return "That did not save: this browser would not store it.";
    if (e && e.code === "invalid_argument") return "That did not save: you can look at this page but not save in it.";
    return "That did not save. Check your connection and try again.";
  }

  async function saving(work) {
    busy = true;
    render();
    try {
      await work();
      return null;
    } catch (e) {
      return whyNot(e);
    } finally {
      busy = false;
      render();
    }
  }

  // Saves a line, or takes it away when line is null. Resolves to a problem to show, or null.
  async function change(id, line, message) {
    const before = saved[id] || null;
    const put = (what) => saving(() => (what ? store.put(id, what) : store.remove(id)));
    const problem = await put(line);
    if (!problem) say(message, async () => say((await put(before)) || "Undone."));
    return problem;
  }

  async function changeSettings(next, message) {
    const before = settings;
    const problem = await saving(() => store.saveSettings(next));
    if (!problem) say(message, async () => say((await saving(() => store.saveSettings(before))) || "Undone."));
    return problem;
  }

  let hiding = 0;
  function say(message, undo) {
    clearTimeout(hiding);
    $("toast-text").textContent = message;
    $("live").textContent = message;
    $("undo").hidden = !undo;
    $("undo").onclick = undo ? () => { $("toast").hidden = true; undo(); } : null;
    $("toast").hidden = false;
    const hide = () => {
      if ($("toast").matches(":hover, :focus-within")) hiding = setTimeout(hide, 3000);
      else $("toast").hidden = true;
    };
    hiding = setTimeout(hide, undo ? 10000 : 6000);
  }

  /* ---------- history ---------- */

  const isIn = (row) => row.kind !== "spend";
  function titleOf(row) {
    if (row.kind !== "week") return row.note || (isIn(row) ? "Saved" : "Spent");
    const name = "Weekly " + F.money(row.usual, { short: true });
    return !row.changed ? name : name + (row.amount ? ", changed" : ", did not come in");
  }
  const signed = (row) => F.money(isIn(row) ? row.amount : -row.amount, { plus: true });
  const inFund = (pence) => (pence < 0 ? F.money(-pence) + " over" : F.money(pence) + " left");

  const PENCIL = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 15l.8-3.4L12.2 3.2l2.6 2.6-8.4 8.4z"/></svg><span class="sr">Change this line</span>';
  function lineOf(row, now) {
    const button = el("button", { type: "button", class: "line", "data-id": row.id, onclick: () => openEdit(row) },
      el("span", { class: "what", text: titleOf(row) }),
      el("span", { class: "sum" + (isIn(row) ? " in" : ""), text: signed(row) }),
      el("span", { class: "when", text: F.shortDate(row.date, now) }),
      el("span", { class: "left", text: inFund(row.balance) }));
    button.insertAdjacentHTML("beforeend", PENCIL);
    return el("li", {}, button);
  }

  function showHistory(all, now) {
    const find = tidy($("find").value).toLowerCase();
    const only = $("only").value;
    const looking = find !== "" || only !== "all";
    const rows = all.filter((row) => (only === "all" || (only === "spend") === !isIn(row))
      && (!find || (titleOf(row) + " " + F.longDate(row.date) + " " + plain(row.amount)).toLowerCase().includes(find))).reverse();

    $("tools").hidden = $("copy").hidden = all.length === 0;
    const sum = F.totals(rows);
    $("found").textContent = !looking || !all.length ? "" : rows.length === 0 ? "Nothing matches."
      : rows.length + (rows.length === 1 ? " line" : " lines") + ": " + F.money(sum.spent) + " spent, " + F.money(sum.in) + " in.";
    $("older").hidden = rows.length <= showing;

    const box = $("lines");
    const held = box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    const parts = [];
    if (!all.length && !settings.opening) {
      const next = F.nextPayment(settings.weekly, now);
      parts.push(el("p", { class: "empty", text: "Nothing yet. Type what you spend at the top and it shows up here."
        + (next ? " The first " + F.money(next.amount, { short: true }) + " goes in by itself on " + F.longDate(next.date) + "." : "") }));
    }
    const months = new Map();
    for (const row of rows.slice(0, showing)) {
      const month = row.date.slice(0, 7);
      if (!months.has(month)) months.set(month, []);
      months.get(month).push(row);
    }
    for (const [month, some] of months) {
      const whole = F.totals(all.filter((row) => row.date.startsWith(month)));
      parts.push(el("section", { class: "month" },
        el("h3", {}, F.monthName(month),
          looking ? null : el("span", { text: F.money(whole.spent) + " spent, " + F.money(whole.in) + " in" })),
        el("ol", {}, ...some.map((row) => lineOf(row, now)))));
    }
    if (settings.opening && !looking && rows.length <= showing) {
      const start = el("button", { type: "button", class: "line", "data-id": "opening", onclick: () => openSettings("set-opening-amount") },
        el("span", { class: "what", text: "Starting amount" }),
        el("span", { class: "sum in", text: F.money(settings.opening, { plus: true }) }));
      start.insertAdjacentHTML("beforeend", PENCIL);
      parts.push(el("section", { class: "month" }, el("ol", {}, el("li", {}, start))));
    }
    box.replaceChildren(...parts);
    if (held) focusLine(held);
  }
  function focusLine(id) {
    const line = document.querySelector('.line[data-id="' + CSS.escape(id) + '"]');
    (line || $("history-title")).focus();
  }
  function showPastNotes() {
    const spending = kindOf("kind") === "spend";
    const notes = entries.filter((e) => e.note && (e.kind === "spend") === spending).sort((a, b) => b.at - a.at).map((e) => e.note);
    $("past-notes").replaceChildren(...[...new Set(notes)].slice(0, 30).map((note) => el("option", { value: note })));
  }

  $("find").addEventListener("input", render);
  $("only").addEventListener("change", render);
  $("older").addEventListener("click", () => {
    showing += 50;
    render();
  });
  $("copy").addEventListener("click", async () => {
    const rows = [["Date", "What", "In", "Spent", "Fund"]];
    if (settings.opening) rows.push(["", "Starting amount", plain(settings.opening), "", plain(settings.opening)]);
    for (const row of book().rows) {
      const sum = plain(row.amount);
      rows.push([row.date, titleOf(row), isIn(row) ? sum : "", isIn(row) ? "" : sum, plain(row.balance).replace("\u2212", "-")]);
    }
    try {
      await navigator.clipboard.writeText(rows.map((cells) => cells.join("\t")).join("\n"));
      say("Copied. Paste it into a spreadsheet.");
    } catch {
      say("This browser would not let the page copy.");
    }
  });

  /* ---------- week by week ---------- */

  function showWeeks(all, now) {
    const { day } = F.ruleOn(settings.weekly, now);
    const weeks = F.weeks(all, day, now).slice(0, 12);
    if (!weeks.length) {
      $("weeks").replaceChildren(el("p", { class: "empty", text: "Each week shows here as a bar: what you spent, and what you kept." }));
      return;
    }
    const longest = Math.max(1, ...weeks.map((w) => Math.max(w.in, w.spent)));
    const part = (name, pence) => (pence > 0 ? el("i", { class: name, style: "width:" + ((pence / longest) * 100).toFixed(2) + "%" }) : null);
    const head = (key, text) => el("th", { scope: "col" }, key ? el("i", { class: "key " + key }) : null, text);
    $("weeks").replaceChildren(el("table", { class: "weeks" },
      el("thead", {}, el("tr", {}, head("", "Week from"), head("", "In"), head("spent", "Spent"), head("kept", "Kept"))),
      el("tbody", {}, ...weeks.flatMap((w) => [
        el("tr", {},
          el("th", { scope: "row", text: w.current ? "This week" : F.shortDate(w.start, now).slice(4) }),
          el("td", { text: F.money(w.in) }),
          el("td", { text: F.money(w.spent) }),
          el("td", { class: w.kept < 0 ? "less" : "", text: F.money(w.kept) })),
        el("tr", { class: "bar", "aria-hidden": "true" }, el("td", { colspan: "4" },
          el("div", { class: "split-bar" }, part("spent", w.spent), part("kept", w.kept)))),
      ]))));
  }

  /* ---------- saving for one watch ---------- */

  function showTarget(balance, now) {
    const { name, price } = settings.target;
    $("target-title").textContent = price ? "Saving for " + (name || "a watch") : "Saving for";
    $("set-target").textContent = price ? "Change" : "Set a target";
    if (!price) {
      $("target").replaceChildren(el("p", { class: "empty", text: "Got one watch in mind? Put in its price to see which " + F.DAYS[F.ruleOn(settings.weekly, now).day] + " you can buy it." }));
      return;
    }
    const got = Math.max(0, Math.min(balance, price));
    const { ready: enough, date } = F.reach(settings.weekly, balance, price, now);
    const words = F.money(Math.max(0, balance)) + " of " + F.money(price);
    $("target").replaceChildren(
      el("div", { class: "meter", role: "meter", "aria-label": "Saved so far", "aria-valuemin": 0, "aria-valuemax": price, "aria-valuenow": got, "aria-valuetext": words },
        el("i", { style: "width:" + ((got / price) * 100).toFixed(2) + "%" })),
      el("p", {}, el("strong", { text: words })),
      enough ? el("p", { text: "You have enough for it now." })
        : date ? el("p", {}, "You can buy it on ", el("strong", { text: F.longDate(date) }), " if you spend nothing before then.")
          : el("p", { text: "It needs some weekly money to get there." }));
  }

  /* ---------- changing a line ---------- */

  function openEdit(row) {
    if (!ready() || busy) return;
    editing = row;
    const week = row.kind === "week";
    $("edit-title").textContent = week ? "Money for " + F.shortDate(row.date, F.today()) : "Change this line";
    $("edit-about").textContent = week ? "This only changes what came in that week." : "";
    $("edit-about").hidden = !week;
    $("edit-kinds").hidden = $("edit-rest").hidden = week;
    if (!week) $(row.kind === "spend" ? "edit-spend" : "edit-save").checked = true;
    $("edit-amount").value = plain(row.amount);
    $("edit-note").value = row.note;
    $("edit-date").value = row.date;
    $("edit-date").max = F.today();
    $("edit-delete").textContent = week ? "Nothing came in" : "Delete";
    $("edit-delete").hidden = week && row.amount === 0;
    $("edit-usual").hidden = !(week && row.changed);
    $("edit-usual").textContent = "Back to " + F.money(row.usual, { short: true });
    clearProblem("edit");
    $("edit").showModal();
    $("edit-amount").focus();
    if (!touch.matches) $("edit-amount").select();
  }
  function clearProblem(box) {
    $(box + "-problem").textContent = "";
    for (const input of $(box).querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
  }
  async function finishEdit(line, message) {
    const problem = await change(editing.id, line, message);
    if (problem) $("edit-problem").textContent = problem;
    else $("edit").close();
  }
  $("edit-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) return;
    clearProblem("edit");
    const amount = F.parseMoney($("edit-amount").value);
    if (editing.kind === "week") {
      if (amount === null) return complain($("edit-amount"), $("edit-problem"), "Type an amount, like 12.50");
      const line = amount === editing.usual ? null : { kind: "week", amount, note: "", date: editing.date, at: Date.now() };
      return finishEdit(line, F.money(amount) + " came in on " + F.shortDate(editing.date, F.today()) + ".");
    }
    if (!amount) return complain($("edit-amount"), $("edit-problem"), "Type an amount, like 12.50");
    const date = $("edit-date").value;
    if (!F.isDate(date) || date > F.today()) return complain($("edit-date"), $("edit-problem"), "Pick today or an earlier day.");
    finishEdit({ kind: kindOf("edit-kind"), amount, note: tidy($("edit-note").value), date, at: editing.at }, "Changed.");
  });
  $("edit-delete").addEventListener("click", () => {
    if (busy) return;
    if (editing.kind !== "week") return finishEdit(null, titleOf(editing) + ", " + F.money(editing.amount) + ", deleted.");
    finishEdit({ kind: "week", amount: 0, note: "", date: editing.date, at: Date.now() }, "Nothing came in on " + F.shortDate(editing.date, F.today()) + ".");
  });
  $("edit-usual").addEventListener("click", () => {
    if (!busy) finishEdit(null, "Back to " + F.money(editing.usual, { short: true }) + ".");
  });
  $("edit").addEventListener("close", () => {
    if (editing) focusLine(editing.id);
    editing = null;
  });

  /* ---------- settings ---------- */

  $("set-day").append(...[1, 2, 3, 4, 5, 6, 0].map((day) => el("option", { value: day, text: F.DAYS[day] })));

  function openSettings(focus) {
    if (!ready() || busy) return;
    const rule = F.ruleOn(settings.weekly, F.today());
    $("set-weekly").value = plain(rule.amount);
    $("set-day").value = rule.day;
    $("set-opening-amount").value = settings.opening ? plain(settings.opening) : "";
    $("set-name").value = settings.target.name;
    $("set-price").value = settings.target.price ? plain(settings.target.price) : "";
    clearProblem("settings");
    $("settings").showModal();
    $(focus).focus();
  }
  $("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    clearProblem("settings");
    const read = {};
    for (const id of ["set-weekly", "set-opening-amount", "set-price"]) {
      read[id] = $(id).value.trim() === "" ? 0 : F.parseMoney($(id).value);
      if (read[id] === null) return complain($(id), $("settings-problem"), "Type an amount, like 12.50");
    }
    const now = F.today();
    const rule = F.ruleOn(settings.weekly, now);
    const amount = read["set-weekly"];
    const day = Number($("set-day").value);
    const next = {
      opening: read["set-opening-amount"],
      target: { name: tidy($("set-name").value), price: read["set-price"] },
      weekly: amount === rule.amount && day === rule.day ? settings.weekly : F.changeWeekly(settings.weekly, { amount, day }, now),
    };
    const problem = JSON.stringify(next) === JSON.stringify({ opening: settings.opening, target: settings.target, weekly: settings.weekly })
      ? null : await changeSettings(next, "Settings saved.");
    if (problem) $("settings-problem").textContent = problem;
    else $("settings").close();
  });
  $("open-settings").addEventListener("click", () => openSettings("set-weekly"));
  $("set-opening").addEventListener("click", () => openSettings("set-opening-amount"));
  $("set-target").addEventListener("click", () => openSettings("set-name"));

  for (const button of document.querySelectorAll("[data-close]")) button.addEventListener("click", () => $(button.dataset.close).close());
  for (const id of ["edit", "settings"]) {
    // A press that starts and ends outside the box closes it.
    let outside = false;
    $(id).addEventListener("pointerdown", (e) => { outside = e.target === $(id); });
    $(id).addEventListener("click", (e) => { if (outside && e.target === $(id)) $(id).close(); });
  }

  /* ---------- putting it together ---------- */

  const STATUS = {
    slow: "Still opening your figures. Check your connection if this goes on.",
    lost: "This page has lost touch with your saved figures. Reload it to carry on.",
    unreachable: "Your saved figures cannot be reached from here. Reload the page, or open it on claude.ai while signed in.",
    blocked: "This browser is blocking saved data, so the page cannot keep your figures. Allow it for this site, then reload.",
  };
  const PLACE = {
    account: "Your figures are saved to your Claude account, so your phone and computer show the same thing. Only you can see them.",
    browser: "Your figures are saved in this browser only. Another phone or computer will not show them, and clearing this browser's data clears them too.",
  };
  let opened = false; // true once saved figures have arrived

  function render() {
    const now = F.today();
    const { rows, balance } = book();
    document.body.dataset.state = state;
    drawDial(now);
    $("status").hidden = !STATUS[state];
    $("status").textContent = STATUS[state] || "";
    $("place").textContent = (store && PLACE[store.place]) || "";
    $("open-settings").disabled = $("set-target").disabled = !ready();
    $("date").max = now;
    if (!dateEdited) $("date").value = now;
    showEntry(balance);
    if (!opened) {
      $("balance-label").textContent = STATUS[state] && state !== "slow" ? "Not available" : "Opening…";
      return;
    }
    showBalance(balance);
    $("next").textContent = nextText(now, rows);
    $("first-run").hidden = !ready() || entries.length > 0 || settings.opening > 0;
    showHistory(rows, now);
    showWeeks(rows, now);
    showTarget(balance, now);
    showPastNotes();
  }

  // Tuesday's money appears by itself, even if the page is left open overnight.
  let day = F.today();
  function newDay() {
    if (F.today() === day) return;
    day = F.today();
    render();
  }
  setInterval(newDay, 20000);
  document.addEventListener("visibilitychange", newDay);

  function start(was) {
    if (was && was.amount !== undefined) { // put back what was typed before the page reloaded itself
      $(was.kind === "save" ? "kind-save" : "kind-spend").checked = true;
      for (const id of ["amount", "note", "find"]) $(id).value = was[id] || "";
      if (was.date) {
        $("date").value = was.date;
        dateEdited = true;
      }
    }
    render();
    window.Store.open({
      onData(all) {
        opened = true;
        settings = F.cleanSettings(all.settings);
        saved = all.lines;
        entries = Object.entries(saved).map(([id, line]) => F.cleanEntry(id, line)).filter(Boolean);
        render();
      },
      onState(name) {
        if (state === name) return;
        state = name;
        render();
      },
    }).then((found) => {
      store = found;
      render();
    });
  }

  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) {
    hot.snapshot(() => ({ kind: kindOf("kind"), amount: $("amount").value, note: $("note").value, date: dateEdited ? $("date").value : "", find: $("find").value }));
  }
  if (hot && hot.ready) hot.ready(start);
  else start(hot && hot.data);
})();
