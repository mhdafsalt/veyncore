 /**
 * Dynamic Estimated Delivery Timeline Calculations (Asia/Kolkata)
 *
 * Schedule Rules (let D = current calendar date in Asia/Kolkata):
 *  - Stage 1 (Packed):    D (same-day packing on order date)
 *  - Stage 2 (Shipped):   D + 1 calendar day
 *  - Stage 3 (Delivered): D + 4 to D + 8 calendar days (3–7 days after shipping)
 */

const IST_TIME_ZONE = 'Asia/Kolkata';
const IST_UTC_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const IST_DATE_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const SHORT_DAY_MONTH_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});

const SHORT_DAY_MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/**
 * Extract the calendar { year, month, day, dateKey } in Asia/Kolkata for any Date.
 */
export function getIstCalendarDateParts(referenceDate = new Date()) {
  const validDate =
    referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
      ? referenceDate
      : new Date();

  const dateKey = IST_DATE_PARTS_FORMATTER.format(validDate); // YYYY-MM-DD
  const [yearStr, monthStr, dayStr] = dateKey.split('-');

  return {
    year: Number(yearStr),
    month: Number(monthStr),
    day: Number(dayStr),
    dateKey,
  };
}

/**
 * Add calendar days to an IST { year, month, day } using UTC Gregorian arithmetic
 * so month lengths, year rollovers, and leap years resolve cleanly.
 */
export function addIstCalendarDays(istParts, offsetDays) {
  const targetUtcDate = new Date(
    Date.UTC(istParts.year, istParts.month - 1, istParts.day + offsetDays)
  );
  return {
    utcDate: targetUtcDate,
    year: targetUtcDate.getUTCFullYear(),
    month: targetUtcDate.getUTCMonth() + 1,
    day: targetUtcDate.getUTCDate(),
  };
}

function formatDayMonthLabel(utcDate, { includeYear = false } = {}) {
  const raw = includeYear
    ? SHORT_DAY_MONTH_YEAR_FORMATTER.format(utcDate)
    : SHORT_DAY_MONTH_FORMATTER.format(utcDate);
  // Keep day & month bound together on narrow viewports (e.g. "27\u00A0Dec")
  return raw.replace(/\s+/g, '\u00A0');
}

export function formatDeliveryRangeLabel(earliestEntry, latestEntry) {
  const startLabel = formatDayMonthLabel(earliestEntry.utcDate);
  const endLabel = formatDayMonthLabel(latestEntry.utcDate);
  return `${startLabel} \u2013 ${endLabel}`;
}

/**
 * Computes the 3-stage estimated delivery timeline dynamically in Asia/Kolkata.
 */
export function getEstimatedDeliveryTimeline(referenceDate = new Date()) {
  const orderParts = getIstCalendarDateParts(referenceDate);

  const packedEntry = addIstCalendarDays(orderParts, 0);
  const shippedEntry = addIstCalendarDays(orderParts, 1);
  const earliestDeliveredEntry = addIstCalendarDays(orderParts, 4);
  const latestDeliveredEntry = addIstCalendarDays(orderParts, 8);

  const deliveryRange = formatDeliveryRangeLabel(
    earliestDeliveredEntry,
    latestDeliveredEntry
  );

  return {
    orderDateKey: orderParts.dateKey,
    deliveryRange,
    stages: [
      {
        id: 'packed',
        label: 'Packed',
        dateLabel: formatDayMonthLabel(packedEntry.utcDate),
        isCurrent: true,
      },
      {
        id: 'shipped',
        label: 'Shipped',
        dateLabel: formatDayMonthLabel(shippedEntry.utcDate),
        isCurrent: false,
      },
      {
        id: 'delivered',
        label: 'Delivered',
        dateLabel: deliveryRange,
        isCurrent: false,
      },
    ],
  };
}

/**
 * Milliseconds until the next calendar day boundary (00:00:00) in Asia/Kolkata (+05:30).
 */
export function getMsUntilNextIstMidnight(referenceDate = new Date()) {
  const validMs =
    referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
      ? referenceDate.getTime()
      : Date.now();
  const istShiftedMs = validMs + IST_UTC_OFFSET_MS;
  const elapsedTodayMs = ((istShiftedMs % DAY_MS) + DAY_MS) % DAY_MS;
  return DAY_MS - elapsedTodayMs + 250;
}
