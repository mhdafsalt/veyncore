/**
 * India Standard Time (IST / Asia/Kolkata, UTC+05:30) Scheduling Utilities
 * Ensures consistent Admin scheduling & display regardless of browser or server local timezone.
 */

const IST_TIME_ZONE = 'Asia/Kolkata';

export function getCurrentIstDateTimeInputs(referenceDate = new Date()) {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(referenceDate);

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(referenceDate);

  let hour = timeParts.find((p) => p.type === 'hour')?.value || '00';
  if (hour === '24') hour = '00';
  const minute = timeParts.find((p) => p.type === 'minute')?.value || '00';

  return { date, time: `${hour}:${minute}` };
}

export function utcToIstDateTimeInputs(utcInput) {
  if (!utcInput) return { date: '', time: '' };
  const d = new Date(utcInput);
  if (isNaN(d.getTime())) return { date: '', time: '' };
  return getCurrentIstDateTimeInputs(d);
}

export function istDateTimeToUtcDate(dateStr, timeStr) {
  const cleanDate = String(dateStr || '').trim();
  const cleanTime = String(timeStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || !/^\d{2}:\d{2}(:\d{2})?$/.test(cleanTime)) {
    return null;
  }
  const normalizedTime = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime;
  const parsed = new Date(`${cleanDate}T${normalizedTime}+05:30`);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function istDateTimeToUtcIso(dateStr, timeStr) {
  const d = istDateTimeToUtcDate(dateStr, timeStr);
  return d ? d.toISOString() : null;
}

export function isFutureIstDateTime(dateStr, timeStr, nowMs = Date.now()) {
  const d = istDateTimeToUtcDate(dateStr, timeStr);
  if (!d) return false;
  return d.getTime() > nowMs;
}

export function formatIstDisplay(utcInput) {
  if (!utcInput) return '';
  const d = new Date(utcInput);
  if (isNaN(d.getTime())) return '';
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${formatted} IST`;
}

export function formatIstDateParts(utcInput) {
  if (!utcInput) return { dateLabel: '', timeLabel: '' };
  const d = new Date(utcInput);
  if (isNaN(d.getTime())) return { dateLabel: '', timeLabel: '' };

  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);

  const timeLabel = `${new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d)} IST`;

  return { dateLabel, timeLabel };
}
