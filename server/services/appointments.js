function canTransitionAppointment(currentStatus, nextStatus) {
  if (currentStatus === nextStatus) {
    return true;
  }
  if (currentStatus === "booked") {
    return nextStatus === "completed" || nextStatus === "cancelled";
  }
  if (currentStatus === "cancelled") {
    return nextStatus === "booked";
  }
  return false;
}

module.exports = { canTransitionAppointment };
