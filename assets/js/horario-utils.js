(function (root, factory) {
  const utils = factory();
  if (typeof module === "object" && module.exports) module.exports = utils;
  if (root) root.HorarioUtils = utils;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const trasladables = [
    "Paso a la Inmortalidad del General Martín Miguel de Güemes",
    "Paso a la Inmortalidad del General José de San Martín",
    "Día del Respeto a la Diversidad Cultural",
    "Día de la Soberanía Nacional"
  ];
  const puenteKeys = ["fines turísticos", "turístico", "puente", "no laborable"];

  function classify(name) {
    const normalizedName = name.toLowerCase();
    if (puenteKeys.some((key) => normalizedName.includes(key))) return "puente";
    if (trasladables.some((holiday) => normalizedName.includes(holiday.toLowerCase()))) return "trasladable";
    return "inamovible";
  }

  function convertTo24Hour(time) {
    const [hours, minutes] = time.split(":");
    const isPM = time.includes("PM");
    let hour24 = parseInt(hours, 10);
    if (isPM && hour24 !== 12) hour24 += 12;
    if (!isPM && hour24 === 12) hour24 = 0;
    return `${String(hour24).padStart(2, "0")}:${minutes.slice(0, 2)}`;
  }

  return { classify, convertTo24Hour };
});
