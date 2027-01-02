const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {
  durationDeadline, alarmDeadline, remaining, parseTimer, approximateLocation,
  weatherUrl, weatherCondition, parseWeather, bindDisclosure, initTimer, initWeather
} = require("../assets/js/horario-tools.js");

test("temporizador valida los minutos y calcula un plazo absoluto", () => {
  const now = 100000;
  assert.equal(durationDeadline("15", now), now + 900000);
  for (const v of ["", "0", "-1", "1.5", "10081", "NaN"]) assert.equal(durationDeadline(v, now), null);
  assert.equal(remaining(now + 900000, now), "00:15:00");
  assert.equal(remaining(now + 899001, now), "00:15:00");
  assert.equal(remaining(now + 1000, now + 2000), "00:00:00");
  assert.equal(remaining(now + 90000000, now), "25:00:00");
});

test("alarma local programa hoy o mañana si la hora ya pasó", () => {
  const now = new Date(2026, 11, 30, 13, 30, 30).getTime();
  assert.equal(alarmDeadline("14:00", now), new Date(2026, 11, 30, 14).getTime());
  assert.equal(alarmDeadline("13:30", now), new Date(2026, 11, 31, 13, 30).getTime());
  assert.equal(alarmDeadline("00:00", now), new Date(2026, 11, 31).getTime());
  assert.equal(alarmDeadline("00:00", new Date(2026, 11, 31, 23, 59).getTime()), new Date(2027, 0, 1).getTime());
  for (const x of ["24:00", "8:30", "13:60", ""]) assert.equal(alarmDeadline(x, now), null);
});

test("persistencia rechaza registros inválidos", () => {
  assert.deepEqual(parseTimer('{"target":12345,"mode":"alarm"}'), {target:12345,mode:"alarm"});
  for (const x of [null, "invalid", "{}", '{"target":0,"mode":"duration"}', '{"target":123,"mode":"bad"}']) assert.equal(parseTimer(x), null);
});

function fakePage() {
  const elems = new Map(), intervals = [], events = new Map(), store = new Map();
  function element(id) {
    if (!elems.has(id)) elems.set(id, {
      textContent: "", hidden: false, disabled: false, value: "",
      listeners: {}, attributes: {}, children: [], classList: { toggle() {} },
      addEventListener(name, fn) { this.listeners[name] = fn; },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute(name,value) { this.attributes[name] = value; }
    });
    return elems.get(id);
  }
  let nextNode = 0;
  const doc = {getElementById:element, createElement:() => element("node"+nextNode++), addEventListener:(n,f)=>events.set(n,f)};
  const win = {
    localStorage: {getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    setInterval: (f,m) => intervals.push({f,m}), addEventListener:(n,f)=>events.set(n,f),
    setTimeout, clearTimeout, navigator: {}
  };
  return {win, doc, element, intervals, store, events};
}

test("interacción: iniciar, persistir, vencer, sonar y detener", async () => {
  const page = fakePage();
  let beeps = 0;
  page.win.AudioContext = class {
    state = "running"; currentTime = 0;
    async resume() {}
    createOscillator() {return {frequency:{}, connect:()=>({connect(){}}), start(){beeps++;},stop(){}};}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}};}
  };
  let now = new Date(2026, 11, 30, 13).getTime();
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    initTimer(page.win, page.doc);
    assert.equal(page.element("timer-panel").hidden, true);
    page.element("timer-toggle").listeners.click();
    assert.equal(page.element("timer-panel").hidden, false);
    page.element("timer-minutes").value = "1";
    page.element("timer-duration-form").listeners.submit({preventDefault(){}});
    await Promise.resolve();
    assert.equal(page.element("timer-display").textContent, "00:01:00");
    assert.equal(parseTimer(page.store.get("horario.timer.v1")).target, now + 60000);
    page.element("timer-toggle").listeners.click();
    assert.equal(page.element("timer-panel").hidden, true);
    assert.equal(page.element("timer-summary").textContent, "Temporizador en curso");
    assert.equal(page.element("timer-summary").hidden, false);
    now += 62000;
    page.intervals[0].f();
    assert.equal(page.element("timer-status").textContent, "¡Tiempo cumplido!");
    assert.equal(page.element("timer-stop").hidden, false);
    assert.equal(beeps, 3);
    assert.equal(page.element("timer-panel").hidden, true);
    assert.equal(page.element("timer-summary").textContent, "¡Tiempo cumplido!");
    assert.equal(page.element("timer-summary").hidden, false);
    page.element("timer-toggle").listeners.click();
    assert.equal(page.element("timer-summary").hidden, true);
    page.element("timer-stop").listeners.click();
    assert.equal(page.element("timer-stop").hidden, true);
    assert.equal(page.store.size, 0);
    now += 5000;
    page.intervals[0].f();
    assert.equal(beeps, 3);
    page.element("timer-time").value = "14:00";
    page.element("timer-alarm-form").listeners.submit({preventDefault(){}});
    assert.equal(parseTimer(page.store.get("horario.timer.v1")).mode, "alarm");
    assert.match(page.element("timer-status").textContent, /14:00/);
    page.element("timer-cancel").listeners.click();
    assert.equal(page.store.size, 0);
  } finally { Date.now = originalNow; }
});

test("una recarga restaura el temporizador y el aviso vencido", () => {
  const page = fakePage();
  page.store.set("horario.timer.v1", JSON.stringify({target:Date.now()-1000,mode:"duration"}));
  initTimer(page.win, page.doc);
  assert.equal(page.element("timer-display").textContent, "00:00:00");
  assert.equal(page.element("timer-status").textContent, "¡Tiempo cumplido!");
  assert.equal(page.element("timer-enable-sound").hidden, false);
});

const weatherFixture = {
  current: {temperature_2m:27.6,apparent_temperature:29,wind_speed_10m:13.1,weather_code:0,is_day:1},
  daily: {time:["2026-12-30","2026-12-31"],weather_code:[0,95],temperature_2m_min:[17,19],temperature_2m_max:[31,29],precipitation_probability_max:[0,80]}
};
test("pronóstico redondea la ubicación y usa variables y unidades documentadas", () => {
  const coords = approximateLocation(-32.889123,-68.845123);
  assert.deepEqual(coords,{latitude:-32.89,longitude:-68.85});
  assert.equal(approximateLocation(100,0),null);
  const url = new URL(weatherUrl(coords));
  assert.equal(url.hostname,"api.open-meteo.com");
  assert.equal(url.searchParams.get("latitude"),"-32.89");
  assert.equal(url.searchParams.get("timezone"),"auto");
  assert.equal(url.searchParams.get("forecast_days"),"5");
  assert.ok(!url.searchParams.has("apikey"));
  assert.equal(parseWeather(weatherFixture).current.temperature, "28°");
  assert.equal(parseWeather(weatherFixture).days[1].condition[1], "Tormenta");
  assert.equal(parseWeather(weatherFixture).days[1].rain,"80%");
  assert.equal(weatherCondition(0,0)[0],"🌙");
  assert.throws(()=>parseWeather({}));
});

function mockWeatherClock(page) {
  let now = new Date(2027, 0, 2, 12, 0).getTime(), counter = 0;
  const originalNow = Date.now, timers = new Map();
  Date.now = () => now;
  page.win.setTimeout = (fn, delay) => {
    const id = ++counter;
    timers.set(id, {fn, due: now + delay});
    return id;
  };
  page.win.clearTimeout = id => timers.delete(id);
  return {
    timers,
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.due <= now && timers.delete(id)) timer.fn();
      }
    },
    restore() { Date.now = originalNow; }
  };
}
test("pronóstico funciona sin solicitar ubicación hasta que se pulse el botón, y maneja fallos", async (t) => {
  const page = fakePage(), requests = [];
  const clock = mockWeatherClock(page);
  t.after(clock.restore);
  let geolocationRequests = 0, fail = false;
  page.win.fetch = async (url) => {requests.push(url); if(fail) throw new Error("offline"); return {ok:true,json:async()=>weatherFixture};};
  page.win.navigator.geolocation = {getCurrentPosition(success){geolocationRequests++;success({coords:{latitude:-33.112345,longitude:-68.23456}});}};
  initWeather(page.win,page.doc);
  await new Promise(setImmediate);
  assert.equal(page.element("weather-panel").hidden, true);
  assert.equal(requests.length,0);
  page.element("weather-toggle").listeners.click();
  await new Promise(setImmediate);
  assert.equal(geolocationRequests,0);
  assert.match(requests[0], /latitude=-32.89/);
  assert.equal(page.element("weather-temp").textContent, "28°");
  page.element("weather-toggle").listeners.click();
  assert.equal(clock.timers.size,0);
  assert.equal(requests.length,1);
  page.element("weather-toggle").listeners.click();
  assert.equal(requests.length,1);
  page.element("weather-locate").listeners.click();
  await new Promise(setImmediate);
  assert.equal(geolocationRequests,1);
  assert.match(requests[1], /latitude=-33.11&longitude=-68.23/);
  assert.equal(page.element("weather-location").textContent,"Tu ubicación aproximada");
  fail = true;
  page.element("weather-refresh").listeners.click();
  await new Promise(setImmediate);
  assert.match(page.element("weather-status").textContent,/último pronóstico/);
  assert.equal(page.element("weather-result").hidden,false);
  page.element("weather-default").listeners.click();
  await new Promise(setImmediate);
  assert.equal(page.element("weather-result").hidden,true);
  assert.match(page.element("weather-status").textContent,/No se pudo cargar/);
});

test("pronóstico se consulta cada diez minutos y recupera la actualización tras suspensión", async (t) => {
  const page = fakePage(), requests = [];
  const clock = mockWeatherClock(page);
  t.after(clock.restore);
  let fail = false;
  page.win.fetch = async (url, options) => {
    requests.push({url, options});
    if (fail) throw new Error("offline");
    return {ok:true,json:async()=>weatherFixture};
  };
  initWeather(page.win,page.doc);
  clock.advance(600000);
  assert.equal(requests.length,0);
  page.element("weather-toggle").listeners.click();
  await new Promise(setImmediate);
  assert.equal(requests.length,1);
  assert.equal(requests[0].options.cache,"no-store");
  clock.advance(599999);
  assert.equal(requests.length,1);
  clock.advance(1);
  await new Promise(setImmediate);
  assert.equal(requests.length,2);
  page.doc.hidden = true;
  page.events.get("visibilitychange")();
  clock.advance(1200000);
  assert.equal(requests.length,2);
  assert.equal(clock.timers.size,0);
  page.doc.hidden = false;
  page.events.get("visibilitychange")();
  page.events.get("focus")(); // no overlapping request
  await new Promise(setImmediate);
  assert.equal(requests.length,3);
  page.element("weather-toggle").listeners.click();
  clock.advance(600000);
  assert.equal(requests.length,3);
  fail = true;
  page.element("weather-toggle").listeners.click();
  await new Promise(setImmediate);
  assert.equal(requests.length,4);
  assert.match(page.element("weather-status").textContent,/último pronóstico/);
  assert.equal(clock.timers.size,1);
  // The last attempt failed, so focus does not cause a request storm.
  page.events.get("focus")();
  assert.equal(requests.length,4);
  fail = false;
  clock.advance(600000);
  await new Promise(setImmediate);
  assert.equal(requests.length,5);
  assert.match(page.element("weather-status").textContent,/Actualizado/);
  page.element("weather-refresh").listeners.click();
  await new Promise(setImmediate);
  assert.equal(requests.length,6);
  clock.advance(599999);
  assert.equal(requests.length,6);
  clock.advance(1);
  await new Promise(setImmediate);
  assert.equal(requests.length,7);
});

test("accesos oficiales de alertas no se presentan como notificaciones integradas", () => {
  const html = fs.readFileSync(require.resolve("../index.html"), "utf8");
  assert.match(html,/Alertas oficiales · Mendoza/);
  assert.match(html,/https:\/\/mxm\.mendoza\.gov\.ar\//);
  assert.match(html,/https:\/\/www\.argentina\.gob\.ar\/smn/);
  assert.match(html,/https:\/\/www\.mendoza\.gov\.ar\/contingencias\//);
  assert.match(html,/no se reciben alertas automáticamente en Horario/);
});

test("Herramientas aparece debajo del calendario y se guarda el script PWA versionado", () => {
  const html = fs.readFileSync(require.resolve("../index.html"), "utf8");
  const sw = fs.readFileSync(require.resolve("../sw.js"), "utf8");
  assert.ok(html.indexOf('id="calendar"') < html.indexOf('id="tools-title"'));
  assert.ok(html.indexOf('id="tools-title"') < html.indexOf('col-custom-right'));
  const path = html.match(/src="(\.\/assets\/js\/horario-tools\.js\?v=\d+)"/)?.[1];
  assert.ok(path && sw.includes(JSON.stringify(path)));
});


test("los paneles se abren y cierran de manera independiente", () => {
  const page = fakePage();
  bindDisclosure(page.doc, "timer");
  bindDisclosure(page.doc, "weather");
  for (const id of ["timer","weather"]) {
    assert.equal(page.element(id+"-panel").hidden,true);
    assert.equal(page.element(id+"-toggle").attributes["aria-expanded"],"false");
    assert.equal(page.element(id+"-toggle-label").textContent,"Mostrar");
  }
  page.element("timer-toggle").listeners.click();
  assert.equal(page.element("timer-panel").hidden,false);
  assert.equal(page.element("weather-panel").hidden,true);
  assert.equal(page.element("timer-toggle").attributes["aria-expanded"],"true");
  assert.equal(page.element("timer-toggle-label").textContent,"Ocultar");
  page.element("weather-toggle").listeners.click();
  assert.equal(page.element("timer-panel").hidden,false);
  assert.equal(page.element("weather-panel").hidden,false);
  page.element("timer-toggle").listeners.click();
  assert.equal(page.element("timer-panel").hidden,true);
  assert.equal(page.element("weather-panel").hidden,false);
  page.element("weather-toggle").listeners.click();
  assert.equal(page.element("weather-panel").hidden,true);
  const html = fs.readFileSync(require.resolve("../index.html"),"utf8");
  for (const id of ["timer","weather"]) {
    assert.match(html,new RegExp('id="'+id+'-panel"[^>]*hidden'));
    assert.match(html,new RegExp('id="'+id+'-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="'+id+'-panel"'));
  }
});

function mockAudio(page, { hangOnResume = false } = {}) {
  const contexts = [], scheduled = new Map();
  let beeps = 0, counter = 0;
  page.win.setTimeout = (fn, ms) => { const id = ++counter; scheduled.set(id, {fn,ms}); return id; };
  page.win.clearTimeout = id => scheduled.delete(id);
  page.win.AudioContext = class {
    constructor() { this.state="running"; this.currentTime=0; this.resumes=0; contexts.push(this); }
    resume() {
      this.resumes++;
      if (hangOnResume && this.state === "interrupted") return new Promise(()=>{});
      this.state="running";
      return Promise.resolve();
    }
    close() { this.state="closed"; return Promise.resolve(); }
    createOscillator() {return {frequency:{},connect:()=>({connect(){}}),start(){beeps++;},stop(){}};}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}};}
  };
  return {
    contexts,
    get beeps(){return beeps;},
    fire(ms) {
      for (const [id,timer] of [...scheduled]) {
        if (timer.ms===ms && scheduled.has(id)) {scheduled.delete(id);timer.fn();}
      }
    }
  };
}

test("recupera automáticamente un audio interrumpido al volver y avisa aunque el plazo haya vencido hace más de un minuto", async () => {
  const page = fakePage(), audio = mockAudio(page);
  let now = new Date(2026,11,30,13).getTime();
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    initTimer(page.win,page.doc);
    page.element("timer-minutes").value = "1";
    page.element("timer-duration-form").listeners.submit({preventDefault(){}});
    await Promise.resolve();
    assert.equal(page.element("timer-enable-sound").hidden,true);
    const context=audio.contexts[0];
    page.doc.hidden=true;
    context.state="interrupted";
    page.events.get("visibilitychange")();
    now += 180000;
    page.intervals[0].f();
    assert.equal(audio.beeps,0);
    assert.equal(page.element("timer-status").textContent,"¡Tiempo cumplido!");
    page.doc.hidden=false;
    page.events.get("visibilitychange")();
    await Promise.resolve();
    assert.equal(context.resumes,2);
    context.currentTime += .3;
    audio.fire(250);
    assert.equal(page.element("timer-enable-sound").hidden,true);
    assert.equal(page.element("timer-status").textContent,"¡Tiempo cumplido!");
    assert.equal(audio.beeps,3);
    assert.equal(page.element("timer-panel").hidden,true);
    page.element("timer-stop").listeners.click();
    assert.equal(page.store.size,0);
  } finally { Date.now=originalNow; }
});

test("si iOS bloquea la reanudación, un toque normal recupera un contexto nuevo", async () => {
  const page=fakePage(),audio=mockAudio(page,{hangOnResume:true});
  initTimer(page.win,page.doc);
  page.element("timer-minutes").value="3";
  page.element("timer-duration-form").listeners.submit({preventDefault(){}});
  await Promise.resolve();
  page.doc.hidden=true;
  audio.contexts[0].state="interrupted";
  page.events.get("visibilitychange")();
  page.doc.hidden=false;
  page.events.get("visibilitychange")();
  audio.fire(1600);
  assert.equal(page.element("timer-enable-sound").hidden,false);
  assert.match(page.element("timer-sound-status").textContent,/interrumpió/);
  page.events.get("pointerdown")({target:{closest:()=>null}});
  await Promise.resolve();
  assert.equal(audio.contexts.length,2);
  audio.contexts[1].currentTime += .3;
  audio.fire(250);
  assert.equal(page.element("timer-enable-sound").hidden,true);
  assert.equal(page.element("timer-sound-status").textContent,"");
  page.element("timer-cancel").listeners.click();
});

test("un audio que aparenta estar activo pero tiene el reloj congelado pide reactivación", async () => {
  const page=fakePage(),audio=mockAudio(page);
  initTimer(page.win,page.doc);
  page.element("timer-minutes").value="2";
  page.element("timer-duration-form").listeners.submit({preventDefault(){}});
  await Promise.resolve();
  page.doc.hidden=true;
  page.events.get("visibilitychange")();
  page.doc.hidden=false;
  page.events.get("visibilitychange")();
  await Promise.resolve();
  // Simular el caso WebKit: estado running, currentTime congelado.
  audio.fire(250);
  assert.equal(page.element("timer-enable-sound").hidden,false);
  page.element("timer-enable-sound").listeners.click();
  await Promise.resolve();
  audio.contexts.at(-1).currentTime += .3;
  audio.fire(250);
  assert.equal(audio.contexts.length,2);
  assert.equal(page.element("timer-enable-sound").hidden,true);
  page.element("timer-cancel").listeners.click();
});
