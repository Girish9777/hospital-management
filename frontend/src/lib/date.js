let timeZone = "Asia/Kolkata";

export function setClinicTimeZone(value) {
  const next = value || "Asia/Kolkata";
  new Intl.DateTimeFormat("en-CA", { timeZone: next }).format();
  timeZone = next;
}

export function clinicTimeZone() { return timeZone; }

export function today(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
