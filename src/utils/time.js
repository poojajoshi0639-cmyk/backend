function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function today() {
  return localDateKey(new Date());
}

function isSundayDate(dateKey) {
  if (!dateKey) return false;
  const date = new Date(`${dateKey}T00:00:00`);
  return !Number.isNaN(date.getTime()) && date.getDay() === 0;
}

function timeString(date) {
  return date.toTimeString().slice(0, 8);
}

function checkoutDeadline(date, shiftStartTime, shiftEndTime) {
  if (!shiftEndTime) return null;
  const shiftEnd = String(shiftEndTime).slice(0, 8);
  const shiftStart = String(shiftStartTime || '00:00:00').slice(0, 8);
  const deadline = new Date(`${date}T${shiftEnd}`);
  if (shiftEnd <= shiftStart) deadline.setDate(deadline.getDate() + 1);
  deadline.setHours(deadline.getHours() + 2);
  return deadline;
}

function elapsedSeconds(start, end) {
  const sessionStart = new Date(start);
  const sessionEnd = new Date(end);
  if (Number.isNaN(sessionStart.getTime()) || Number.isNaN(sessionEnd.getTime()) || sessionEnd <= sessionStart) {
    return 0;
  }
  return Math.max(0, Math.floor((sessionEnd.getTime() - sessionStart.getTime()) / 1000));
}

function formatWorkingHours(seconds) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

function sessionWorkingSeconds(row, now = new Date()) {
  if (!row || !row.rawCheckIn) return 0;
  if (row.rawCheckOut) return elapsedSeconds(row.rawCheckIn, row.rawCheckOut);
  if (!row.checkOut) return elapsedSeconds(row.rawCheckIn, now);
  return 0;
}

function summarizeSessions(rows, now = new Date()) {
  if (!rows || rows.length === 0) {
    return {
      checkIn: null,
      checkOut: null,
      workingHours: null,
      workingSeconds: 0,
      completedWorkingSeconds: 0,
      activeSessionStartedAt: null,
      sessionCount: 0,
      status: null
    };
  }

  const active= rows.find((row) => row.rawCheckIn && !row.checkOut);
  const completedWorkingSeconds = rows.reduce(
    (total, row) => total + (row.rawCheckOut ? elapsedSeconds(row.rawCheckIn, row.rawCheckOut) : 0),
    0
  );
  const sessionCount = rows.filter((row) => row.rawCheckIn || row.checkIn || row.checkOut).length;
  const workingSeconds = completedWorkingSeconds + (active ? elapsedSeconds(active.rawCheckIn, now) : 0);
  const late = rows.some((row) => row.status === 'Late');
  const present = rows.some((row) => row.checkIn);

  return {
    checkIn: active ? active.checkIn : rows[0].checkIn,
    checkOut: active ? null : rows[rows.length - 1].checkOut,
    workingHours: formatWorkingHours(workingSeconds),
    workingSeconds,
    completedWorkingSeconds,
    activeSessionStartedAt: active ? new Date(active.rawCheckIn).toISOString() : null,
    sessionCount,
    status: present ? (late ? 'Late' : 'Present') : 'Absent'
  };
}

module.exports = {
  localDateKey,
  today,
  isSundayDate,
  timeString,
  checkoutDeadline,
  elapsedSeconds,
  formatWorkingHours,
  sessionWorkingSeconds,
  summarizeSessions
};
