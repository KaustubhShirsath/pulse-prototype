/*
 * PROTOTYPE (10 Dec 2026): loaded into the generated service worker (vite.config.ts →
 * workbox.importScripts). Makes a new deploy of the public demo reach pages that still run an
 * older build which cannot switch by itself.
 *
 * When a new worker takes over from an older one, it asks every open page "may I reload you?"
 * (`pulse-proto:may-reload`, over a MessageChannel). A page of this build or later answers at once
 * (src/utils/helpers/pwaFreshDeploy.ts `answerReloadQuestions`) and keeps its own rule: reload
 * while the load is fresh and untouched, else the "New content available" toast. A page that does
 * not answer within ANSWER_WAIT_MS runs an older build — one that would keep showing the old app
 * until it is reloaded by hand — so the worker reloads it onto the new build.
 *
 * Only on an update (a first install has no older pages) and never for the sample PDFs. The
 * navigations are started, never awaited: a navigation waits for the worker to finish activating.
 */
((sw) => {
  const MAY_RELOAD = "pulse-proto:may-reload";
  const ANSWER_WAIT_MS = 1500;
  const SKIP_URL = /\/sample-docs\//;
  let isUpdate = false;

  const askPage = (page) =>
    new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(false), ANSWER_WAIT_MS);
      channel.port1.onmessage = () => {
        clearTimeout(timer);
        resolve(true);
      };
      try {
        page.postMessage({ type: MAY_RELOAD }, [channel.port2]);
      } catch {
        clearTimeout(timer);
        resolve(false);
      }
    });

  const reloadIfOlder = async (page) => {
    if (SKIP_URL.test(page.url)) return;
    const answered = await askPage(page);
    if (answered || typeof page.navigate !== "function") return;
    // Not awaited: the navigation completes on its own once this worker is active.
    page.navigate(page.url).catch(() => undefined);
  };

  const reloadOldPages = async () => {
    const pages = await sw.clients.matchAll({ type: "window" });
    await Promise.all(pages.map(reloadIfOlder));
  };

  sw.addEventListener("install", () => {
    isUpdate = sw.registration.active !== null;
  });

  sw.addEventListener("activate", (event) => {
    if (!isUpdate) return;
    // Claim first (workbox's clientsClaim does too): navigate() works only on controlled pages.
    // Held in waitUntil so the worker is not stopped mid-question.
    event.waitUntil(
      sw.clients
        .claim()
        .then(reloadOldPages)
        .catch(() => undefined),
    );
  });
})(self);
