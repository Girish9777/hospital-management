function clinicTimeZone() {
  return process.env.CLINIC_TIME_ZONE || "Asia/Kolkata";
}

function clinicDateTime(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: clinicTimeZone(), year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

function todayDate(now) { return clinicDateTime(now).date; }

function isPastSlot(date, time) {
  const current = clinicDateTime();
  return `${date}T${time}` < `${current.date}T${current.time}`;
}

module.exports = { clinicTimeZone, clinicDateTime, todayDate, isPastSlot };
