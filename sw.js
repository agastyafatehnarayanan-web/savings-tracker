/* Lets the tracker open with no internet once it has been opened before.
 *
 * It keeps a copy of the page's files, but always asks for the newest ones first, so a
 * change to the site shows up the next time it is opened. It never touches anyone's
 * figures: those are saved by store.js. */
"use strict";

const COPY = "watch-fund";
const FILES = ["./", "style.css", "js/fund.js", "js/sync.js", "js/store.js", "js/app.js", "manifest.json", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png"];
const PATIENCE = 3000; // how long to wait for a slow connection before using the copy
let useCopyUntil = 0; // once one file is late, the rest of that page comes from the copy too

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(COPY).then((copy) => copy.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const { origin, hostname } = new URL(e.request.url);
  if (origin === location.origin) e.respondWith(newest(e.request));
  else if (hostname === "fonts.googleapis.com" || hostname === "fonts.gstatic.com") e.respondWith(kept(e.request));
});

async function ask(request, copy, options) {
  const answer = await fetch(request.url, options);
  if (answer.ok) copy.put(request.url, answer.clone()).catch(() => {}); // a full phone still gets the page
  return answer;
}

// The page's own files: the newest if they arrive in time, else the copy.
async function newest(request) {
  const copy = await caches.open(COPY);
  const old = await copy.match(request.url, { ignoreSearch: true });
  if (!old) return ask(request, copy, { cache: "no-cache" });
  if (Date.now() < useCopyUntil) return old;
  const answer = await Promise.race([
    ask(request, copy, { cache: "no-cache" }).catch(() => null),
    new Promise((done) => setTimeout(done, PATIENCE, null)),
  ]);
  if (answer && answer.ok) return answer;
  useCopyUntil = Date.now() + 10000;
  return old;
}

// Fonts never change, so one copy is enough.
async function kept(request) {
  const copy = await caches.open(COPY);
  return (await copy.match(request.url)) || ask(request, copy, {});
}
