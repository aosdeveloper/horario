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
