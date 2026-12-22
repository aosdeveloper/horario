const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { classify, convertTo24Hour } = require("../assets/js/horario-utils.js");

describe("classify", () => {
  it("clasifica los días turísticos como no laborables", () => {
    assert.equal(classify("Fines turísticos"), "puente");
    assert.equal(classify("Día no laborable"), "puente");
  });

  it("clasifica los feriados trasladables conocidos", () => {
    assert.equal(classify("Paso a la Inmortalidad del General José de San Martín"), "trasladable");
    assert.equal(classify("Día de la Soberanía Nacional"), "trasladable");
  });

  it("usa inamovible como categoría por defecto", () => {
    assert.equal(classify("Día de la Independencia"), "inamovible");
  });
});

describe("convertTo24Hour", () => {
  it("convierte horas de la mañana y conserva minutos", () => {
    assert.equal(convertTo24Hour("6:05 AM"), "06:05");
  });

  it("convierte horas de la tarde", () => {
    assert.equal(convertTo24Hour("1:45 PM"), "13:45");
  });

  it("maneja correctamente el mediodía y la medianoche", () => {
    assert.equal(convertTo24Hour("12:30 PM"), "12:30");
    assert.equal(convertTo24Hour("12:30 AM"), "00:30");
  });
});

const { getSolarTimes } = require("../assets/js/horario-utils.js");
const tz = "America/Argentina/Mendoza";
const solarTimes = (iso) => getSolarTimes(new Date(iso), -32.889, -68.845, tz);
const minutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

describe("getSolarTimes", () => {
  it("aproxima los horarios publicados de Mendoza en el solsticio austral", () => {
    const { sunrise, sunset } = solarTimes("2026-12-22T15:00:00Z");
    // Valores de referencia: 06:24 y 20:43, hora de Mendoza.
    assert.ok(Math.abs(minutes(sunrise) - minutes("06:24")) <= 3);
    assert.ok(Math.abs(minutes(sunset) - minutes("20:43")) <= 3);
  });

  it("produce días más cortos durante el invierno austral", () => {
    const summer = solarTimes("2026-12-22T15:00:00Z");
    const winter = solarTimes("2026-06-21T15:00:00Z");
    assert.ok(minutes(winter.sunrise) > minutes(summer.sunrise));
    assert.ok(minutes(winter.sunset) < minutes(summer.sunset));
    assert.ok(minutes(winter.sunset) - minutes(winter.sunrise) < 10 * 60 + 10);
  });

  it("respeta la fecha de Mendoza aunque UTC ya haya cambiado de día", () => {
    assert.deepEqual(solarTimes("2026-12-22T02:59:00Z"),
      solarTimes("2026-12-21T12:00:00Z"));
    assert.deepEqual(solarTimes("2026-12-22T03:00:00Z"),
      solarTimes("2026-12-22T15:00:00Z"));
  });

  it("maneja el año bisiesto y la ausencia de amanecer o atardecer polar", () => {
    const leap = solarTimes("2028-02-29T15:00:00Z");
    assert.match(leap.sunrise, /^\d{2}:\d{2}$/);
    assert.match(leap.sunset, /^\d{2}:\d{2}$/);
    assert.deepEqual(getSolarTimes(new Date("2026-06-21T12:00:00Z"), 89, 0, "UTC"),
      { sunrise: null, sunset: null });
  });
});
