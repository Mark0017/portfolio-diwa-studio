/** Used by agents without a calendar of their own. */
export const DEFAULT_TIME_ZONE = 'Asia/Manila';

const DAY_MS = 24 * 60 * 60 * 1000;
const formats = new Map<string, Intl.DateTimeFormat>();

function format(timeZone: string): Intl.DateTimeFormat {
  let found = formats.get(timeZone);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    formats.set(timeZone, found);
  }
  return found;
}

export function isTimeZone(value: string): boolean {
  try {
    format(value);
    return true;
  } catch {
    return false;
  }
}

/** Whether this is a real day written as YYYY-MM-DD. */
export function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value;
}

/** What the clock on the wall shows. */
export function localTime(at: number, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(format(timeZone).formatToParts(at).map(({ type, value }) => [type, value]));
  return { date: `${parts['year'].padStart(4, '0')}-${parts['month']}-${parts['day']}`, time: `${parts['hour']}:${parts['minute']}` };
}

/** How far the zone is ahead of UTC at that moment. */
function offset(at: number, timeZone: string): number {
  const { date, time } = localTime(at, timeZone);
  return Date.parse(`${date}T${time}:00Z`) - Math.floor(at / 60_000) * 60_000;
}

/** The moment a local date and time stand for. Null when they are not valid or daylight saving skips them. */
export function toInstant(date: string, time: string, timeZone: string): number | null {
  if (!isDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  // The offset a day before and a day after covers both sides of a clock change.
  const candidates = [asUtc - DAY_MS, asUtc + DAY_MS].map((near) => asUtc - offset(near, timeZone));
  const real = candidates.filter((at) => {
    const local = localTime(at, timeZone);
    return local.date === date && local.time === time;
  });
  return real.length ? Math.min(...real) : null;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 1 for Monday to 7 for Sunday. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

/** "Friday 1 January 2027" */
export function longDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) => day.toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
  return `${part({ weekday: 'long' })} ${day.getUTCDate()} ${part({ month: 'long' })} ${day.getUTCFullYear()}`;
}

/** The current moment for the model, so that "tomorrow at 3" can be worked out. */
export function describeNow(at: number, timeZone: string): string {
  const { date, time } = localTime(at, timeZone);
  const minutes = offset(at, timeZone) / 60_000;
  const two = (value: number) => String(value).padStart(2, '0');
  const utc = `UTC${minutes < 0 ? '-' : '+'}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}`;
  return `${longDate(date)} (${date}), ${time}, time zone ${timeZone} (${utc})`;
}
