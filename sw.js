const CACHE = 'ironpulse-v74';
/* Asset URLs carry the release version (?v=74) and are precached
 * atomically with cache.addAll: a page can never pair a new shell with
 * stale scripts/styles from a previous release (the Android stale-mix
 * failure), because each release requests its own asset URLs. Bump
 * the version here, in index.html asset URLs, and in the
 * firebase-config import together on every cached-file change. */
const ASSETS = [
  './',
  'index.html',
  'css/fonts.css?v=74',
  'css/styles.css?v=74',
  'js/library.js?v=74',
  'js/logic.js?v=74',
  'js/guides.js?v=74',
  'js/app.js?v=74',
  'js/firebase-config.js?v=74',
  'js/firebase-sync.js?v=74',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-christmas.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; /* Firebase/CDN: network */
  if (event.request.mode === 'navigate') {
    /* Fresh shell when online; cached shell offline. The shell's
     * versioned asset URLs then resolve to that release's files. */
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('index.html', copy));
          return response;
        })
        .catch(() => caches.match('index.html'))
    );
    return;
  }
  /* Same-origin assets: cache-first from this release's precache.
   * Versioned URLs make a stale mix impossible; a cache miss (first
   * visit before install finished) falls back to network and fills. */
  event.respondWith(
    caches.match(event.request).then((cached) => cached ||
      fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      }))
  );
});

/* ---------- daily reminder (periodic background sync) ----------
 * Best-effort only: there is no push server. Where the browser
 * offers periodic background sync (Chrome installed PWAs, timing
 * browser-controlled), this checks the IndexedDB mirror the app
 * maintains (settings + today's summary text) and shows at most
 * one notification a day, inside the same 6-hour catch-up window
 * as js/logic.js reminderDue, never after today's session is
 * completed. Snooze / turn-off actions write back to the same
 * mirror with a newer updatedAt; the app merges them on open. */
const REMINDER_TAG = 'ironpulse-daily-reminder';
const REMINDER_WINDOW_MS = 360 * 60000;
const REMINDER_MAX_SNOOZES = 2;

function reminderDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ironpulse-reminders', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('kv');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readReminderRecord() {
  return reminderDb().then((db) => new Promise((resolve, reject) => {
    const request = db.transaction('kv', 'readonly')
      .objectStore('kv').get('reminder');
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  })).catch(() => null);
}

function writeReminderRecord(record) {
  return reminderDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(record, 'reminder');
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  })).catch(() => false);
}

function localIsoDay(date) {
  const pad = (n) => (n < 10 ? '0' : '') + n;
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) +
    '-' + pad(date.getDate());
}

/* Mirror of logic.reminderDue — keep the rules in step. */
function reminderDueInWorker(record, now) {
  const settings = (record && record.settings) || {};
  if (!settings.enabled) return false;
  const date = localIsoDay(now);
  if (settings.lastNotifiedDate === date) return false;
  if (record.completedDate === date) return false;
  if (settings.snoozedUntil && settings.snoozedUntil > now.getTime()) {
    return false;
  }
  const parts = String(settings.time || '07:00').split(':');
  const dueAt = new Date(now.getFullYear(), now.getMonth(),
    now.getDate(), Number(parts[0]) || 0, Number(parts[1]) || 0);
  const endOfDay = new Date(now.getFullYear(), now.getMonth(),
    now.getDate(), 23, 59, 59, 999);
  let windowEndsAt = Math.min(
    dueAt.getTime() + REMINDER_WINDOW_MS, endOfDay.getTime());
  if (settings.snoozeDate === date && settings.snoozedUntil) {
    windowEndsAt = Math.max(windowEndsAt, Math.min(
      settings.snoozedUntil + 30 * 60000, endOfDay.getTime()));
  }
  return now.getTime() >= dueAt.getTime() &&
    now.getTime() <= windowEndsAt;
}

async function checkReminderInWorker() {
  const record = await readReminderRecord();
  if (!record || !reminderDueInWorker(record, new Date())) return;
  const today = localIsoDay(new Date());
  const fresh = record.summaryDate === today;
  const title = fresh && record.notificationTitle
    ? record.notificationTitle : 'IronPulse · Today\u2019s session';
  const body = fresh && record.notificationBody
    ? record.notificationBody
    : 'Your session is waiting — open IronPulse for today\u2019s ' +
      'morning summary.';
  const options = {
    body,
    tag: REMINDER_TAG,
    icon: 'icons/icon.svg',
    badge: 'icons/icon.svg',
    data: { url: './#today' },
    actions: [
      { action: 'snooze', title: 'Snooze 1 hour' },
      { action: 'disable', title: 'Turn off' }
    ]
  };
  try {
    await self.registration.showNotification(title, options);
  } catch (err) {
    delete options.actions;
    await self.registration.showNotification(title, options);
  }
  record.settings.lastNotifiedDate = today;
  record.settings.updatedAt = Date.now();
  record.updatedAt = Date.now();
  await writeReminderRecord(record);
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === REMINDER_TAG) {
    event.waitUntil(checkReminderInWorker().catch(() => {}));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const action = event.action;
  if (action === 'snooze' || action === 'disable') {
    event.waitUntil((async () => {
      const record = await readReminderRecord();
      if (!record || !record.settings) return;
      const settings = record.settings;
      const now = new Date();
      const today = localIsoDay(now);
      if (action === 'disable') {
        settings.enabled = false;
        if (self.registration.periodicSync) {
          await self.registration.periodicSync
            .unregister(REMINDER_TAG).catch(() => {});
        }
      } else {
        /* Mirror of logic.snoozeReminder: re-arm once after an
         * hour, capped per day, then park until tomorrow. */
        const count = settings.snoozeDate === today
          ? (settings.snoozeCount || 0) : 0;
        settings.snoozeDate = today;
        if (count >= REMINDER_MAX_SNOOZES) {
          settings.snoozeCount = count;
          settings.lastNotifiedDate = today;
          const parts = String(settings.time || '07:00').split(':');
          const tomorrow = new Date(now.getFullYear(),
            now.getMonth(), now.getDate() + 1,
            Number(parts[0]) || 0, Number(parts[1]) || 0);
          settings.snoozedUntil = tomorrow.getTime();
        } else {
          settings.snoozeCount = count + 1;
          settings.snoozedUntil = now.getTime() + 60 * 60000;
          if (settings.lastNotifiedDate === today) {
            settings.lastNotifiedDate = null;
          }
        }
      }
      settings.updatedAt = Date.now();
      record.updatedAt = Date.now();
      await writeReminderRecord(record);
    })().catch(() => {}));
    return;
  }
  const target = (event.notification.data &&
    event.notification.data.url) || './#today';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            if ('navigate' in client) {
              client.navigate(target).catch(() => {});
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(target);
      })
      .catch(() => {})
  );
});
