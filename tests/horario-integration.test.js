const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { getSolarTimes } = require("../assets/js/horario-utils.js");
const utils = require("../assets/js/horario-utils.js");

test("la aplicación muestra el sol incluso con servicios de red desconectados", async () => {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        textContent: "", innerHTML: "", style: {}, clientWidth: 500,
        addEventListener() {}, setAttribute() {}
      });
    }
    return elements.get(id);
  };
  const intervals = new Map();
  const requests = [];
  const windowListeners = new Map();
  let now = Date.parse("2026-12-22T15:00:00Z");
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const document = {
    getElementById: element,
    querySelector: element,
    createElement: () => ({
      getContext: () => ({ measureText: () => ({ width: 100 }) })
    })
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../script.js"), "utf8"), {
    document,
    window: { HorarioUtils: utils, addEventListener: (name, fn) => windowListeners.set(name, fn) },
    navigator: {},
    localStorage: { getItem: () => null, setItem() {} },
    getComputedStyle: () => ({ fontWeight: "400", fontFamily: "sans-serif" }),
    setTimeout() {},
    setInterval: (fn, ms) => intervals.set(ms, fn),
    console: { warn() {}, error() {} },
    Date: Clock,
    Intl,
    fetch: async (url) => { requests.push(url); throw new Error("offline"); }
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(element("sunrise").textContent, "06:24");
  assert.equal(element("sunset").textContent, "20:44");
  const time = element(".time-container");
  assert.ok(time.textContent);
  // Simula el paso de móvil a escritorio y el límite de ancho del contenido.
  const sizes = [];
  for (const width of [351, 744, 967, 968, 1076, 1076]) {
    time.clientWidth = width;
    windowListeners.get("resize")();
    sizes.push(parseFloat(time.style.fontSize));
  }
  assert.ok(sizes.every((size, index) => !index || size >= sizes[index - 1]));
  assert.equal(sizes.at(-1), sizes.at(-2));
  assert.ok(element("calendar-title").textContent.includes("2026"));
  assert.ok(requests.some((url) => /date\.nager\.at/.test(url)));
  assert.ok(requests.some((url) => /utctime\.app/.test(url)));
  assert.ok(!requests.some((url) => /weatherapi/i.test(url)));

  now = Date.parse("2026-06-21T15:00:00Z");
  intervals.get(60 * 1000)();
  const expected = getSolarTimes(new Date(now), -32.889, -68.845, "America/Argentina/Mendoza");
  assert.equal(element("sunrise").textContent, expected.sunrise);
  assert.equal(element("sunset").textContent, expected.sunset);
});

// El cálculo de fitTime debe prevalecer al cruzar cualquier breakpoint.
test("el CSS del reloj no invalida el ajuste de tamaño de fitTime", () => {
  const css = fs.readFileSync(require.resolve("../styles.css"), "utf8");
  assert.ok(!/\.time-container\s*\{[^}]*font-size\s*:[^;}]*!important/i.test(css),
    "El tamaño del reloj no debe quedar limitado por una regla CSS !important");
});

test("la hoja de estilos versionada también se guarda para uso sin conexión", () => {
  const html = fs.readFileSync(require.resolve("../index.html"), "utf8");
  const sw = fs.readFileSync(require.resolve("../sw.js"), "utf8");
  const cssPath = html.match(/href="(\.\/styles\.css\?v=\d+)"/)?.[1];
  assert.ok(cssPath, "Versionar el CSS evita mostrar los estilos anteriores desde la caché");
  assert.ok(sw.includes(JSON.stringify(cssPath)), "El CSS versionado debe formar parte del app shell");
});

test("el tablero pone calendario y feriados arriba y herramientas en una fila completa", () => {
  const html = fs.readFileSync(require.resolve("../index.html"), "utf8");
  const css = fs.readFileSync(require.resolve("../styles.css"), "utf8");
  assert.match(html, /<main class="dashboard-grid">/);
  assert.match(css, /grid-template-areas:\s*"calendar holidays"\s*"tools tools"/);
  assert.match(css, /grid-template-areas:\s*"calendar"\s*"tools"\s*"holidays"/);
  assert.match(css, /\.tool-card:not\(\.is-collapsed\)\s*\{\s*grid-column:\s*1\/-1/);
  assert.doesNotMatch(css, /overflow-y:\s*hidden/);
});

test("la interfaz visual no depende de recursos externos para funcionar sin conexión", () => {
  const html = fs.readFileSync(require.resolve("../index.html"), "utf8");
  const css = fs.readFileSync(require.resolve("../styles.css"), "utf8");
  assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)="https?:/i);
  assert.doesNotMatch(css, /@import\b|url\(\s*['"]?https?:/i);
  assert.match(css, /body\.dark-mode\s*\{/);
  assert.match(css, /\[hidden\],\s*\.d-none\s*\{\s*display:\s*none/);
});

test("los feriados pasados se distinguen de hoy y los futuros; el título sigue al mes", async () => {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id,{textContent:"",innerHTML:"",style:{},clientWidth:500,addEventListener(){},setAttribute(){}});
    return elements.get(id);
  };
  let now = new Date(2027,0,2,12).getTime();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now(){return now;}
  }
  const holidays = [
    {date:"2026-12-25",localName:"Navidad"},
    {date:"2027-01-01",localName:"Año Nuevo"},
    {date:"2027-01-02",localName:"Feriado ficticio de hoy"},
    {date:"2027-01-03",localName:"Feriado ficticio futuro"},
    {date:"2027-02-08",localName:"Carnaval"}
  ];
  const ctx=vm.createContext({
    document:{getElementById:element,querySelector:element,createElement:()=>({getContext:()=>({measureText:()=>({width:100})})})},
    window:{HorarioUtils:utils,addEventListener(){}},navigator:{},
    localStorage:{getItem:()=>null,setItem(){}},getComputedStyle:()=>({fontWeight:"700",fontFamily:"Arial"}),
    setTimeout(){},setInterval(){},console:{warn(){},error(){}},Date:Clock,Intl,
    fetch:async url=>({ok:true,json:async()=>url.includes("date.nager.at")?holidays.filter(h=>h.date.startsWith(url.split("/").at(-2))):{unix_ms:now}})
  });
  vm.runInContext(fs.readFileSync(require.resolve("../script.js"),"utf8"),ctx);
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  await flush();
  assert.equal(element("holiday-list-title").textContent,"Feriados del mes · Enero 2027");
  let html=element("calendar").innerHTML;
  assert.match(html, /class='holiday-inamovible holiday-past'[^>]*><button[^>]*data-holiday-date='2027-01-01'[^>]*Ya pasó/);
  assert.match(html, /class='holiday-inamovible today'[^>]*><button[^>]*data-holiday-date='2027-01-02'/);
  assert.match(html, /class='holiday-inamovible'[^>]*><button[^>]*data-holiday-date='2027-01-03'/);
  assert.match(element("holidayList").innerHTML,/is-past.*bullet-past.*Año Nuevo.*Ya pasó/);
  assert.match(element("holidayList").innerHTML,/is-today.*Feriado ficticio de hoy.*Hoy/);
  element("prevMonth").onclick(); await flush();
  assert.equal(element("holiday-list-title").textContent,"Feriados del mes · Diciembre 2026");
  assert.match(element("calendar").innerHTML,/holiday-past[^>]*><button[^>]*data-holiday-date='2026-12-25'/);
  element("nextMonth").onclick(); await flush();
  element("nextMonth").onclick(); await flush();
  assert.equal(element("holiday-list-title").textContent,"Feriados del mes · Febrero 2027");
  assert.match(element("calendar").innerHTML,/class='holiday-inamovible'[^>]*><button[^>]*data-holiday-date='2027-02-08'/);
  assert.doesNotMatch(element("holidayList").innerHTML,/Ya pasó/);
  element("prevMonth").onclick(); await flush();
  // Al cambiar de día se recalcula el estado sin recargar manualmente.
  now=new Date(2027,0,3,12).getTime();
  vm.runInContext("updateTime()",ctx); await flush();
  assert.match(element("calendar").innerHTML,/holiday-past[^>]*><button[^>]*data-holiday-date='2027-01-02'/);
  assert.match(element("calendar").innerHTML,/class='holiday-inamovible today'[^>]*><button[^>]*data-holiday-date='2027-01-03'/);
});

test("la navegación del calendario tiene botones reducidos un 20 % (38,4 px de alto) y mantiene el mes en una sola fila en móvil",()=>{
  const css=fs.readFileSync(require.resolve("../styles.css"),"utf8");
  assert.match(css,/#calendar-controls \.btn\s*\{[^}]*min-width:\s*38\.4px;[^}]*min-height:\s*38\.4px/);
  assert.match(css,/grid-template-areas:\s*"prev-year prev-month caption next-month next-year today"/);
  assert.equal([...css.matchAll(/grid-template-areas:\s*"[^"]*caption[^"]*"/g)].length,1,"Una única fila de navegación para todos los anchos");
  assert.match(css,/#calendar-title\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css,/@media \(max-width: 360px\) \{[^}]*#calendar-controls[^}]*\}[^}]*#calendar-controls \.btn[^}]*min-width:\s*30px/);
  assert.match(css,/#calendar-controls \.btn\s*\{[^}]*min-width:\s*35\.2px;[^}]*min-height:\s*38\.4px/);
  assert.match(css,/#calendar-controls \.btn\s*\{[^}]*font-size:\s*1\.32rem/);
});
