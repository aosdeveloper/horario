(function (root, factory) {
  const update = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = update;
  else update.init(root, root.document);
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const CHECK_MS = 60000;
  const RETRY_MS = 120000;

  function shouldDeferReload(win, doc) {
    // Never interrupt a running or expired-but-not-dismissed alarm.
    try {
      const timer = JSON.parse(win.localStorage.getItem("horario.timer.v1"));
      if (timer && Number.isFinite(timer.target)) return true;
    } catch (_) {}
    return ["timer-cancel", "timer-stop"].some(id => {
      const element = doc.getElementById(id);
      return element && !element.hidden;
    });
  }

  function updateUrl(href, version, now = Date.now()) {
    const next = new URL(href);
    next.searchParams.set("v", String(version));
    next.searchParams.set("actualizado", String(now));
    return next.toString();
  }

  function mayAutoReload(href, version, now = Date.now()) {
    const url = new URL(href);
    const previous = Number(url.searchParams.get("actualizado"));
    // A CDN may briefly serve the previous HTML. Do not get stuck reloading.
    return Number(url.searchParams.get("v")) !== version || !previous || now - previous >= RETRY_MS;
  }

  function init(win, doc) {
    const meta = doc.querySelector('meta[name="horario-version"]');
    const currentVersion = Number(meta?.content);
    const button = doc.getElementById("refreshAppBtn");
    const status = doc.getElementById("app-update-status");
    if (!button || !status || !Number.isInteger(currentVersion) || currentVersion <= 0) return;

    let registration, lastCheck = -Infinity, checking = false, pendingVersion = currentVersion, reloading = false;
    let manualReload = false;
    function setStatus(message) {
      if (status.textContent !== message) status.textContent = message;
    }
    function applyPending() {
      if (pendingVersion <= currentVersion || reloading) return;
      if (shouldDeferReload(win, doc)) {
        setStatus("Actualización disponible. Se aplicará al cancelar o detener la alarma.");
        return;
      }
      if (doc.hidden) return;
      if (!manualReload && !mayAutoReload(win.location.href, pendingVersion)) {
        setStatus("Actualización pendiente. Podés reintentar con el botón de actualizar.");
        return;
      }
      reloading = true;
      setStatus("Actualizando Horario…");
      win.location.replace(updateUrl(win.location.href, pendingVersion));
    }

    async function check({ manual = false, force = false } = {}) {
      if (checking) return;
      if (!manual && !force && Date.now() - lastCheck < 15000) return;
      if (doc.hidden && !manual) return;
      checking = true;
      lastCheck = Date.now();
      if (manual) setStatus("Buscando actualizaciones…");
      try {
        if (registration?.update) registration.update().catch(() => {});
        const url = new URL("./version.json", win.location.href);
        url.searchParams.set("t", String(Date.now()));
        const response = await win.fetch(url.toString(), { cache: "no-store" });
        if (!response.ok) throw new Error("No se pudo consultar la versión");
        const { version } = await response.json();
        if (!Number.isInteger(version) || version <= 0) throw new Error("Versión inválida");
        if (version > currentVersion) {
          pendingVersion = Math.max(pendingVersion, version);
          if (manual) manualReload = true;
          applyPending();
        } else if (manual) {
          setStatus("Horario está actualizado (v" + currentVersion + ").");
        }
      } catch (_) {
        if (manual) setStatus("No se pudo comprobar la actualización. Revisá la conexión y reintentá.");
      } finally {
        checking = false;
      }
    }
    button.addEventListener("click", () => {
      if (pendingVersion > currentVersion) {
        manualReload = true;
        applyPending();
      } else check({ manual: true });
    });
    const serviceWorker = win.navigator.serviceWorker;
    if (serviceWorker) {
      serviceWorker.addEventListener("controllerchange", () => check({ force: true }));
      serviceWorker.register("./sw.js", { updateViaCache: "none" })
        .then(value => { registration = value; })
        .catch(() => {});
    }
    doc.addEventListener("visibilitychange", () => {
      if (!doc.hidden) { applyPending(); check(); }
    });
    win.addEventListener("focus", () => { applyPending(); check(); });
    win.setInterval(check, CHECK_MS);
    win.setInterval(applyPending, 2000);
    check({ force: true });
  }

  return { init, shouldDeferReload, updateUrl, mayAutoReload };
});
