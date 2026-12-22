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

  // NOAA's fractional-year approximation for solar position:
  // https://gml.noaa.gov/grad/solcalc/solareqns.PDF
  // Sunrise/sunset use a conventional zenith of 90.833° (refraction and solar disk).
  // Times describe a flat horizon; mountains and atmospheric conditions can differ.
  function getSolarTimes(date, latitude, longitude, timeZone) {
    const localDate = new Intl.DateTimeFormat("en-CA", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date);
    const part = (name) => Number(localDate.find((item) => item.type === name).value);
    const year = part("year");
    const midnight = Date.UTC(year, part("month") - 1, part("day"));
    const start = Date.UTC(year, 0, 1);
    const day = (midnight - start) / 86400000;
    const yearLength = (Date.UTC(year + 1, 0, 1) - start) / 86400000;
    const radians = Math.PI / 180;
    const lat = latitude * radians;

    function event(isSunrise) {
      // Re-evaluate at the predicted event to account for changing declination.
      let minutes = 720 - 4 * longitude;
      for (let i = 0; i < 3; i++) {
        const gamma = 2 * Math.PI / yearLength * (day + (minutes - 720) / 1440);
        const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma)
          - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma)
          - 0.040849 * Math.sin(2 * gamma));
        const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
          - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
          - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
        const cosHour = Math.cos(90.833 * radians) / (Math.cos(lat) * Math.cos(decl))
          - Math.tan(lat) * Math.tan(decl);
        if (!Number.isFinite(cosHour) || cosHour < -1 || cosHour > 1) return null;
        const hourAngle = Math.acos(cosHour) / radians * (isSunrise ? 1 : -1);
        minutes = 720 - 4 * (longitude + hourAngle) - eqTime;
      }
      const instant = new Date(midnight + Math.round(minutes) * 60000);
      const parts = new Intl.DateTimeFormat("es-AR", {
        timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).formatToParts(instant);
      return parts.find((item) => item.type === "hour").value + ":" +
        parts.find((item) => item.type === "minute").value;
    }

    return { sunrise: event(true), sunset: event(false) };
  }

  return { classify, convertTo24Hour, getSolarTimes };
});
