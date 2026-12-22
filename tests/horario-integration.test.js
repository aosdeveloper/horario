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
    window: { HorarioUtils: utils, addEventListener() {} },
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
  assert.ok(element(".time-container").textContent);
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
