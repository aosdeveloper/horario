(function (root, factory) {
  const tools = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = tools;
  else tools.init(root, root.document);
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const TIMER_KEY = "horario.timer.v1";
  const MENDOZA = { latitude: -32.89, longitude: -68.85 };
  const MAX_DURATION = 10080;
  const WEATHER_REFRESH_MS = 10 * 60 * 1000;

  function durationDeadline(minutes, now = Date.now()) {
    const n = Number(minutes);
    return Number.isInteger(n) && n >= 1 && n <= MAX_DURATION ? now + n * 60000 : null;
  }

  function alarmDeadline(value, now = Date.now()) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
    const [hour, minute] = value.split(":").map(Number);
    const target = new Date(now);
    target.setHours(hour, minute, 0, 0);
    if (target.getTime() <= now) target.setDate(target.getDate() + 1);
    return target.getTime();
  }

  function remaining(target, now = Date.now()) {
    const seconds = Math.max(0, Math.ceil((target - now) / 1000));
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(value => String(value).padStart(2, "0")).join(":");
  }

  function parseTimer(raw) {
    try {
      const data = JSON.parse(raw);
      return data && Number.isFinite(data.target) && data.target > 0 &&
        ["duration", "alarm"].includes(data.mode) ? { target: data.target, mode: data.mode } : null;
    } catch (_) { return null; }
  }

  function approximateLocation(latitude, longitude) {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    return { latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100 };
  }

  function weatherUrl(coords) {
    const params = new URLSearchParams({
      latitude: String(coords.latitude),
      longitude: String(coords.longitude),
      current: "temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
      timezone: "auto",
      forecast_days: "5"
    });
    return "https://api.open-meteo.com/v1/forecast?" + params.toString();
  }

  function weatherCondition(code, isDay = 1) {
    if (code === 0) return [isDay === 0 ? "🌙" : "☀️", "Despejado"];
    if (code === 1 || code === 2) return ["🌤️", "Parcialmente nublado"];
    if (code === 3) return ["☁️", "Nublado"];
    if ([45, 48].includes(code)) return ["🌫️", "Niebla"];
    if ([51, 53, 55, 56, 57].includes(code)) return ["🌦️", "Llovizna"];
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return ["🌧️", "Lluvia"];
    if ([71, 73, 75, 77, 85, 86].includes(code)) return ["❄️", "Nieve"];
    if ([95, 96, 99].includes(code)) return ["⛈️", "Tormenta"];
    return ["—", "Sin datos"];
  }

  const validNumber = value => typeof value === "number" && Number.isFinite(value);
  const numberLabel = (value, unit) => validNumber(value) ? Math.round(value) + unit : "—";

  function parseWeather(data) {
    const c = data && data.current, d = data && data.daily;
    if (!c || !validNumber(c.temperature_2m) || !d || !Array.isArray(d.time) || !d.time.length) {
      throw new Error("Pronóstico inválido");
    }
    return {
      current: {
        temperature: numberLabel(c.temperature_2m, "°"),
        feels: numberLabel(c.apparent_temperature, "°"),
        wind: numberLabel(c.wind_speed_10m, " km/h"),
        condition: weatherCondition(c.weather_code, c.is_day)
      },
      days: d.time.slice(0, 5).map((date, i) => ({
        date: String(date),
        condition: weatherCondition(d.weather_code?.[i]),
        high: numberLabel(d.temperature_2m_max?.[i], "°"),
        low: numberLabel(d.temperature_2m_min?.[i], "°"),
        rain: numberLabel(d.precipitation_probability_max?.[i], "%")
      }))
    };
  }

  // Each disclosure is independent; closing one never resets its tool.
  function bindDisclosure(doc, id, onChange = () => {}) {
    const button = doc.getElementById(id + "-toggle");
    const panel = doc.getElementById(id + "-panel");
    const label = doc.getElementById(id + "-toggle-label");
    const card = doc.getElementById(id + "-tool");
    const section = doc.getElementById("tools-section");
    if (!button || !panel || !label) return;
    function syncLayout() {
      card?.classList.toggle("is-collapsed", panel.hidden);
      section?.classList.toggle("has-open-tool", ["timer", "weather"].some(name =>
        doc.getElementById(name + "-panel")?.hidden === false));
    }
    function setExpanded(expanded) {
      panel.hidden = !expanded;
      button.setAttribute("aria-expanded", String(expanded));
      label.textContent = expanded ? "Ocultar" : "Mostrar";
      syncLayout();
      onChange(expanded);
    }
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    label.textContent = "Mostrar";
    syncLayout();
    button.addEventListener("click", () => setExpanded(panel.hidden));
  }

  function initTimer(win, doc) {
    const el = id => doc.getElementById(id);
    const card = el("timer-tool");
    if (!card) return;
    const display = el("timer-display"), status = el("timer-status"), soundStatus = el("timer-sound-status");
    const panel = el("timer-panel"), summary = el("timer-summary");
    const forms = el("timer-forms"), cancel = el("timer-cancel"), stop = el("timer-stop"), enable = el("timer-enable-sound");
    let state = null;
    try { state = parseTimer(win.localStorage.getItem(TIMER_KEY)); } catch (_) {}
    let audio = null, nextBeep = 0, ringingAt = null;
    let audioReady = false, recovering = false, recoveryFailed = false, wasBackgrounded = false;
    let recoveryId = 0;
    const recoveryTimers = new Set(), oscillators = new Set();

    function save(value) {
      state = value;
      try {
        if (state) win.localStorage.setItem(TIMER_KEY, JSON.stringify(state));
        else win.localStorage.removeItem(TIMER_KEY);
      } catch (_) { /* The timer remains usable without storage. */ }
    }
    function stopBeeps() {
      for (const oscillator of oscillators) {
        try { oscillator.stop(); } catch (_) {}
      }
      oscillators.clear();
    }
    function cancelRecovery() {
      recoveryId++;
      for (const timer of recoveryTimers) win.clearTimeout(timer);
      recoveryTimers.clear();
      recovering = false;
    }
    function recoveryTimeout(callback, delay) {
      const id = win.setTimeout(() => { recoveryTimers.delete(id); callback(); }, delay);
      recoveryTimers.add(id);
    }

    // WebKit may suspend/interrupt a previously authorized AudioContext, or leave
    // it reporting "running" while its clock is frozen. Retry on foreground;
    // if autoplay rules still prevent it, the next deliberate tap can recreate it.
    function recoverSound({ gesture = false, probe = false } = {}) {
      if (!state || doc.hidden) return;
      if (recovering) {
        if (!gesture) return;
        cancelRecovery();
        recoveryFailed = true;
      }
      if (!gesture && !audio) { render(); return; }
      const token = ++recoveryId;
      recovering = true;
      audioReady = false;
      const finish = (ok) => {
        if (token !== recoveryId) return;
        cancelRecovery();
        audioReady = ok;
        recoveryFailed = !ok;
        soundStatus.textContent = ok ? "" :
          "El navegador interrumpió el sonido. Tocá Reactivar sonido o cualquier control para recuperarlo.";
        if (ok) { ringingAt = null; nextBeep = 0; }
        render();
      };
      try {
        const Audio = win.AudioContext || win.webkitAudioContext;
        if (!Audio) throw new Error("Audio no disponible");
        if (gesture && audio && (recoveryFailed || audio.state === "closed" || audio.state === "interrupted")) {
          const old = audio;
          stopBeeps();
          audio = null;
          try { old.close?.().catch(() => {}); } catch (_) {}
        }
        if (!audio) {
          audio = new Audio();
          const context = audio;
          context.addEventListener?.("statechange", () => {
            if (context !== audio || !state || recovering) return;
            if (context.state !== "running") {
              audioReady = false;
              stopBeeps();
              render();
            } else if (!audioReady && !doc.hidden) {
              recoverSound({ probe: true });
            }
          });
        }
        const context = audio;
        recoveryTimeout(() => finish(false), 1600);
        Promise.resolve(context.resume()).then(() => {
          if (token !== recoveryId) return;
          if (context.state !== "running") { finish(false); return; }
          if (!probe) { finish(true); return; }
          const before = context.currentTime;
          recoveryTimeout(() => finish(context.state === "running" && context.currentTime > before + .001), 250);
        }, () => finish(false));
        render();
      } catch (_) { finish(false); }
    }

    function beep() {
      if (!audioReady || !audio || audio.state !== "running") return;
      // Bound scheduled nodes so a suspended audio clock cannot accumulate a burst.
      stopBeeps();
      try {
        for (let i = 0; i < 3; i++) {
          const t = audio.currentTime + i * .27;
          const oscillator = audio.createOscillator(), gain = audio.createGain();
          oscillator.type = "sine";
          oscillator.frequency.value = 850;
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.exponentialRampToValueAtTime(.14, t + .025);
          gain.gain.exponentialRampToValueAtTime(.001, t + .19);
          oscillator.connect(gain).connect(audio.destination);
          oscillators.add(oscillator);
          oscillator.onended = () => oscillators.delete(oscillator);
          oscillator.start(t);
          oscillator.stop(t + .2);
        }
      } catch (_) {
        audioReady = false;
        recoveryFailed = true;
        soundStatus.textContent = "No se pudo reproducir el sonido. Tocá Reactivar sonido.";
      }
    }
    function render() {
      const now = Date.now(), ringing = !!state && now >= state.target;
      card.classList.toggle("is-ringing", ringing);
      forms.hidden = !!state;
      cancel.hidden = !state || ringing;
      stop.hidden = !ringing;
      if (audio?.state !== "running") audioReady = false;
      enable.hidden = !state || recovering || audioReady;
      enable.textContent = "Reactivar sonido";
      display.textContent = state ? remaining(state.target, now) : "00:00:00";
      const message = !state ? "Elegí los minutos o la hora de la alarma."
        : ringing ? "¡Tiempo cumplido!" : (state.mode === "alarm" ? "Alarma: " : "Finaliza: ") +
          new Date(state.target).toLocaleString("es-AR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
      if (status.textContent !== message) status.textContent = message;
      const summaryMessage = !state ? "" : ringing ? "¡Tiempo cumplido!" :
        state.mode === "alarm" ? "Alarma programada" : "Temporizador en curso";
      summary.hidden = !summaryMessage || !panel.hidden;
      if (summary.textContent !== summaryMessage) summary.textContent = summaryMessage;
      if (ringing && audioReady && audio?.state === "running") {
        // Count the audible alert window from successful recovery, not from the
        // elapsed deadline (which may have passed while the app was suspended).
        if (ringingAt === null) { ringingAt = now; nextBeep = 0; }
        if (now - ringingAt < 60000 && now >= nextBeep) {
          beep(); nextBeep = now + 1500;
        }
      } else if (!ringing || !audioReady) {
        ringingAt = null;
        nextBeep = 0;
      }
    }
    function start(target, mode) {
      if (!target || state) return;
      save({ target, mode });
      render();
      recoverSound({ gesture: true });
    }
    el("timer-duration-form").addEventListener("submit", event => {
      event.preventDefault();
      start(durationDeadline(el("timer-minutes").value), "duration");
    });
    el("timer-alarm-form").addEventListener("submit", event => {
      event.preventDefault();
      start(alarmDeadline(el("timer-time").value), "alarm");
    });
    const clear = () => {
      save(null);
      cancelRecovery();
      stopBeeps();
      soundStatus.textContent = "";
      render();
    };
    cancel.addEventListener("click", clear);
    stop.addEventListener("click", clear);
    enable.addEventListener("click", () => {
      ringingAt = null;
      recoverSound({ gesture: true, probe: true });
    });
    win.addEventListener("storage", event => {
      if (event.key === TIMER_KEY) {
        state = parseTimer(event.newValue);
        if (!state) { cancelRecovery(); stopBeeps(); }
        render();
      }
    });
    function onBackground() {
      wasBackgrounded = true;
      // Do not stop a context that still works in desktop browsers.
      if (recovering) { cancelRecovery(); audioReady = false; }
      render();
    }
    function onForeground() {
      if (doc.hidden) return;
      const returned = wasBackgrounded;
      wasBackgrounded = false;
      if (state && returned) {
        stopBeeps();
        ringingAt = null;
        nextBeep = 0;
      }
      if (state && audio && (returned || !audioReady || audio.state !== "running")) {
        recoverSound({ probe: true });
      } else if (state && !audio) {
        soundStatus.textContent = "La app conservó la alarma. Tocá un control para reactivar el sonido.";
      }
      render();
    }
    function onGesture(event) {
      if (!state || doc.hidden || (audioReady && audio?.state === "running")) return;
      if (event.target?.closest?.("#timer-cancel,#timer-stop,#timer-enable-sound")) return;
      recoverSound({ gesture: true, probe: true });
    }
    doc.addEventListener("visibilitychange", () => doc.hidden ? onBackground() : onForeground());
    win.addEventListener("pagehide", onBackground);
    win.addEventListener("pageshow", onForeground);
    win.addEventListener("focus", onForeground);
    doc.addEventListener("pointerdown", onGesture);
    doc.addEventListener("keydown", onGesture);
    if (state && !audio) soundStatus.textContent = "La app conservó la alarma. Tocá un control para reactivar el sonido.";
    bindDisclosure(doc, "timer", render);
    win.setInterval(render, 250);
    render();
  }

  function initWeather(win, doc) {
    const el = id => doc.getElementById(id);
    if (!el("weather-tool")) return;
    const locate = el("weather-locate"), refresh = el("weather-refresh"), reset = el("weather-default");
    const status = el("weather-status"), label = el("weather-location"), results = el("weather-result");
    const panel = el("weather-panel");
    let coords = MENDOZA, custom = false, version = 0, locating = false, lastSuccess = 0, firstOpen = true;
    let lastAttempt = null, refreshTimer = null;

    function render(data) {
      const c = data.current;
      el("weather-icon").textContent = c.condition[0];
      el("weather-temp").textContent = c.temperature;
      el("weather-condition").textContent = c.condition[1];
      el("weather-detail").textContent = "Sensación " + c.feels + " · Viento " + c.wind;
      const days = el("weather-days");
      days.replaceChildren();
      for (const day of data.days) {
        const card = doc.createElement("div");
        card.className = "weather-day";
        const date = new Date(day.date + "T12:00:00");
        const name = doc.createElement("strong");
        name.textContent = Number.isNaN(date.getTime()) ? day.date :
          date.toLocaleDateString("es-AR", { weekday: "short", day: "numeric" });
        const icon = doc.createElement("span");
        icon.className = "day-icon";
        icon.textContent = day.condition[0];
        icon.title = day.condition[1];
        icon.setAttribute("aria-label", day.condition[1]);
        const temp = doc.createElement("span");
        temp.textContent = day.low + " / " + day.high;
        const rain = doc.createElement("span");
        rain.textContent = "Lluvia " + day.rain;
        card.append(name, icon, temp, rain);
        days.append(card);
      }
      results.hidden = false;
    }

    function clearRefreshTimer() {
      if (refreshTimer !== null) win.clearTimeout(refreshTimer);
      refreshTimer = null;
    }

    // Anchor each refresh to the last request, not the page's startup time.
    // Resume immediately after a long suspension, without polling while hidden.
    function scheduleRefresh() {
      clearRefreshTimer();
      if (panel.hidden || doc.hidden || refresh.disabled) return;
      const delay = lastAttempt === null ? 0 : WEATHER_REFRESH_MS - (Date.now() - lastAttempt);
      if (delay <= 0) load();
      else refreshTimer = win.setTimeout(scheduleRefresh, Math.min(delay, WEATHER_REFRESH_MS));
    }

    async function load() {
      clearRefreshTimer();
      lastAttempt = Date.now();
      const token = ++version;
      status.textContent = "Consultando el pronóstico…";
      refresh.disabled = true;
      let controller, timeout;
      try {
        controller = new AbortController();
        timeout = win.setTimeout(() => controller.abort(), 12000);
        const response = await win.fetch(weatherUrl(coords), { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = parseWeather(await response.json());
        if (token !== version) return;
        render(data);
        lastSuccess = Date.now();
        status.textContent = "Actualizado " + new Date(lastSuccess).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
      } catch (_) {
        if (token !== version) return;
        status.textContent = results.hidden ? "No se pudo cargar el pronóstico. Revisá la conexión y reintentá."
          : "No se pudo actualizar. Se muestra el último pronóstico de esta sesión.";
      } finally {
        if (timeout) win.clearTimeout(timeout);
        if (token === version) {
          refresh.disabled = false;
          scheduleRefresh();
        }
      }
    }

    function setLocation(next, isCustom) {
      coords = next;
      custom = isCustom;
      results.hidden = true;
      lastSuccess = 0;
      label.textContent = custom ? "Tu ubicación aproximada" : "Mendoza (ubicación de referencia)";
      reset.hidden = !custom;
      load();
    }

    function locateCurrent() {
      const geo = win.navigator.geolocation;
      if (locating) return;
      if (!geo) {
        label.textContent = (custom ? "Tu ubicación aproximada" : "Mendoza (ubicación de referencia)") + " · ubicación no disponible";
        return;
      }
      locating = true;
      locate.disabled = true;
      const finish = () => { locating = false; locate.disabled = false; };
      geo.getCurrentPosition(position => {
        finish();
        const next = approximateLocation(position.coords.latitude, position.coords.longitude);
        if (next) {
          try { win.localStorage.setItem("horario.weather.useLocation", "true"); } catch (_) {}
          setLocation(next, true);
        } else label.textContent = (custom ? "Tu ubicación aproximada" : "Mendoza (ubicación de referencia)") + " · ubicación no disponible";
      }, () => {
        finish();
        label.textContent = (custom ? "Tu ubicación aproximada" : "Mendoza (ubicación de referencia)") + " · ubicación no disponible";
      }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 });
    }
    locate.addEventListener("click", locateCurrent);
    refresh.addEventListener("click", load);
    reset.addEventListener("click", () => {
      try { win.localStorage.removeItem("horario.weather.useLocation"); } catch (_) {}
      setLocation(MENDOZA, false);
    });
    // Do not request weather or geolocation until the forecast is opened.
    bindDisclosure(doc, "weather", expanded => {
      scheduleRefresh();
      if (!expanded) return;
      if (!firstOpen) return;
      firstOpen = false;
      // Remember only the preference, not coordinates; do not prompt on startup.
      try {
        if (win.localStorage.getItem("horario.weather.useLocation") === "true" && win.navigator.permissions) {
          win.navigator.permissions.query({ name: "geolocation" }).then(permission => {
            if (permission.state === "granted" && !panel.hidden) locateCurrent();
          }).catch(() => {});
        }
      } catch (_) {}
    });
    doc.addEventListener("visibilitychange", scheduleRefresh);
    win.addEventListener("pageshow", scheduleRefresh);
    win.addEventListener("focus", scheduleRefresh);
  }

  function init(win, doc) { initTimer(win, doc); initWeather(win, doc); }
  return { durationDeadline, alarmDeadline, remaining, parseTimer, approximateLocation,
    weatherUrl, weatherCondition, parseWeather, bindDisclosure, initTimer, initWeather, init };
});
