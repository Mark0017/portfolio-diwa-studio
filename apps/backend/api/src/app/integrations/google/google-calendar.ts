import { randomUUID } from 'node:crypto';
import { IntegrationError } from '../outbound-http';
import { arg, need, oneLine, record, RefusedError, text, type ActionContext, type Provider } from '../provider-kit';
import type { IntegrationSettings } from '../settings-cipher';
import { expectGoogle } from './google-api';
import { addDays, DEFAULT_TIME_ZONE, isDate, isTimeZone, localTime, longDate, toInstant, weekday } from './time-zone';

const API = 'https://www.googleapis.com/calendar/v3';
const APP = 'Google Calendar';
const MEET = 'https://meet.google.com/';
const MINUTE_MS = 60_000;
/** How far ahead times are offered and booked. */
const MAX_AHEAD_DAYS = 90;
const MAX_SPAN_DAYS = 14;
const DEFAULT_SPAN_DAYS = 7;
/** Where to look for another time when the one asked for is taken. */
const NEARBY_DAYS = 7;

interface Busy {
  start: number;
  end: number;
}

interface Rules {
  calendar: string;
  timeZone: string;
  days: Set<number>;
  /** Minutes after midnight. */
  from: number;
  to: number;
  length: number;
  buffer: number;
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function rulesFrom(settings: IntegrationSettings): Rules {
  return {
    calendar: settings['calendar'],
    timeZone: settings['timeZone'],
    days: new Set(settings['days'].split(',').map(Number)),
    from: toMinutes(settings['from']),
    to: toMinutes(settings['to']),
    length: Number(settings['length']),
    buffer: Number(settings['buffer']),
  };
}

/** When the owner is busy. Google is never asked what the events are. */
async function busyTimes({ calendar }: Rules, from: number, to: number, { google }: ActionContext): Promise<Busy[]> {
  const response = await google.request(
    {
      method: 'POST',
      url: `${API}/freeBusy`,
      json: { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: [{ id: calendar }] },
    },
    'calendar',
  );
  const [found] = Object.values(record(record(expectGoogle(APP, response).json)['calendars'])).map(record);
  const busy = found?.['busy'];
  // Without this list every time would look free.
  if (!Array.isArray(busy) || found['errors']) throw new IntegrationError('The calendar was not found. Choose it again in the settings.');
  return busy.map(record).map(({ start, end }) => ({ start: Date.parse(String(start)), end: Date.parse(String(end)) }));
}

const clashes = (start: number, { length, buffer }: Rules, busy: Busy[]) =>
  busy.some((b) => start - buffer * MINUTE_MS < b.end && b.start < start + (length + buffer) * MINUTE_MS);

/** The free start times on one day, by the owner's rules. */
function freeOn(date: string, rules: Rules, busy: Busy[]): Array<{ time: string; at: number }> {
  if (!rules.days.has(weekday(date))) return [];
  const free: Array<{ time: string; at: number }> = [];
  for (let minutes = rules.from; minutes + rules.length <= rules.to; minutes += Math.min(rules.length, 30)) {
    const time = toTime(minutes);
    const at = toInstant(date, time, rules.timeZone);
    if (at !== null && at > Date.now() && !clashes(at, rules, busy)) free.push({ time, at });
  }
  return free;
}

/** Free times by day. The range is a day wider on both sides, which covers any time zone and buffer. */
async function freeTimes(from: string, days: number, rules: Rules, context: ActionContext) {
  const edge = (date: string) => Date.parse(`${date}T00:00:00Z`);
  const busy = await busyTimes(rules, edge(addDays(from, -1)), edge(addDays(from, days + 1)), context);
  return Array.from({ length: days }, (_, i) => addDays(from, i))
    .map((date) => ({ date, times: freeOn(date, rules, busy) }))
    .filter(({ times }) => times.length);
}

const today = (rules: Rules) => localTime(Date.now(), rules.timeZone).date;

function checkDay(date: string, rules: Rules): void {
  if (!isDate(date)) throw new RefusedError(`"${date}" does not exist as a date. Give it as YYYY-MM-DD.`);
  if (date > addDays(today(rules), MAX_AHEAD_DAYS)) throw new RefusedError(`Meetings can be booked up to ${MAX_AHEAD_DAYS} days ahead.`);
}

const inWords = (date: string, times: Array<{ time: string }>) => `${longDate(date)} (${date}): ${times.map((t) => t.time).join(', ')}`;

async function findTimes(settings: IntegrationSettings, args: Record<string, unknown>, context: ActionContext): Promise<string> {
  const rules = rulesFrom(settings);
  const asked = arg(args, 'date') || today(rules);
  checkDay(asked, rules);
  const from = asked < today(rules) ? today(rules) : asked;
  const days = Math.min(Math.max(Math.trunc(Number(args['days'])) || DEFAULT_SPAN_DAYS, 1), MAX_SPAN_DAYS);
  const found = await freeTimes(from, days, rules, context);
  if (!found.length) return `There are no free times from ${from} to ${addDays(from, days - 1)}. Other days may have some.`;
  return [
    `Free start times, in the time zone ${rules.timeZone}. A meeting takes ${rules.length} minutes.`,
    ...found.map(({ date, times }) => inWords(date, times)),
    // Without this, a visitor who answers quickly was sometimes told that the meeting is confirmed.
    'This was only a look at the calendar: nothing is booked yet. A meeting exists only after the booking tool has answered "Booked".',
  ].join('\n');
}

/** Bookings in one calendar happen one after another, so two visitors cannot get the same time. */
const queues = new Map<string, Promise<unknown>>();

async function inTurn<T>(calendar: string, task: () => Promise<T>): Promise<T> {
  const turn = (queues.get(calendar) ?? Promise.resolve()).then(task, task);
  queues.set(calendar, turn);
  try {
    return await turn;
  } finally {
    if (queues.get(calendar) === turn) queues.delete(calendar);
  }
}

/** Google shows HTML in descriptions, and visitors decide what these say. */
const plain = (value: string) => oneLine(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function book(settings: IntegrationSettings, args: Record<string, unknown>, context: ActionContext): Promise<string> {
  const rules = rulesFrom(settings);
  const date = need(args, 'date');
  const time = need(args, 'time').padStart(5, '0');
  const name = oneLine(need(args, 'name', 100));
  const contact = arg(args, 'contact', 320);
  const reason = need(args, 'reason', 1000);

  checkDay(date, rules);
  const start = toInstant(date, time, rules.timeZone);
  if (start === null) throw new RefusedError(`${time} on ${date} does not exist as a time. Give it as HH:MM, 24 hours.`);
  if (start <= Date.now()) throw new RefusedError('This time is in the past.');
  if (!rules.days.has(weekday(date))) throw new RefusedError(`There are no meetings on this day: ${longDate(date)}.`);
  const minutes = toMinutes(time);
  if (minutes < rules.from || minutes + rules.length > rules.to) {
    throw new RefusedError(`A meeting takes ${rules.length} minutes and has to fit between ${toTime(rules.from)} and ${toTime(rules.to)}.`);
  }
  const end = start + rules.length * MINUTE_MS;

  const meet = await inTurn(rules.calendar, async () => {
    // Looks at the days around it as well, to have something else to offer.
    const from = [addDays(date, -2), today(rules)].sort()[1];
    const edge = (day: string) => Date.parse(`${day}T00:00:00Z`);
    const busy = await busyTimes(rules, edge(addDays(from, -1)), edge(addDays(from, NEARBY_DAYS + 1)), context);
    if (clashes(start, rules, busy)) throw new RefusedError(`This time is not free any more. ${nearest(start, from, rules, busy)}`);
    const response = await context.google.request(
      {
        method: 'POST',
        // Confirmation is given in the conversation, and nobody else is invited.
        url: `${API}/calendars/${encodeURIComponent(rules.calendar)}/events?sendUpdates=none&conferenceDataVersion=1`,
        json: {
          summary: `Meeting with ${name}`,
          description: [
            `Name: ${plain(name)}`,
            `Reason: ${plain(reason)}`,
            ...(contact ? [`Contact: ${plain(contact)}`] : []),
            ...(context.agent ? [`Booked by: ${plain(context.agent.name)} (AI agent)`] : []),
          ].join('\n'),
          start: { dateTime: new Date(start).toISOString(), timeZone: rules.timeZone },
          end: { dateTime: new Date(end).toISOString(), timeZone: rules.timeZone },
          conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
        },
      },
      'calendar',
    );
    const link = record(expectGoogle(APP, response, 'The calendar was not found. Choose it again in the settings.').json)['hangoutLink'];
    return typeof link === 'string' && link.startsWith(MEET) ? link : null;
  });

  const until = localTime(end, rules.timeZone).time;
  return [
    `Booked: ${longDate(date)}, ${time} to ${until}, time zone ${rules.timeZone}. Tell the visitor these details. No email is sent, so suggest that they note them down.`,
    ...(meet
      ? [`The meeting is on Google Meet: ${meet} Give the visitor this link, which they need to join. When you are speaking, say "meet dot google dot com" and then spell the code ${meet.slice(MEET.length)} letter by letter.`]
      : []),
  ].join('\n');
}

function nearest(start: number, from: string, rules: Rules, busy: Busy[]): string {
  const closest = Array.from({ length: NEARBY_DAYS }, (_, i) => addDays(from, i))
    .flatMap((date) => freeOn(date, rules, busy).map((slot) => ({ ...slot, date })))
    .sort((a, b) => Math.abs(a.at - start) - Math.abs(b.at - start))
    .slice(0, 5)
    .sort((a, b) => a.at - b.at);
  if (!closest.length) return 'Nothing else is free around that day.';
  const days = [...new Set(closest.map((slot) => slot.date))];
  return `Free times nearby: ${days.map((date) => inWords(date, closest.filter((slot) => slot.date === date))).join('; ')}`;
}

const minutesOf = (value: string, allowed: number[], label: string) => {
  if (!allowed.includes(Number(value))) throw new IntegrationError(`The ${label} is not valid.`);
  return value;
};
const LENGTHS = [15, 20, 30, 45, 60, 90, 120];
const BUFFERS = [0, 5, 10, 15, 30, 45, 60];
const choices = (values: number[], none?: string) => values.map((value) => ({ value: String(value), label: value ? `${value} minutes` : (none ?? '') }));

const clock = (value: string) => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new IntegrationError('Enter the working hours as HH:MM.');
  return value;
};

export const googleCalendar: Provider = {
  id: 'googlecalendar',
  name: APP,
  category: 'Google',
  icon: 'bi-calendar-check',
  summary: 'Offer your free times and book meetings.',
  setup: 'Visitors can book through your public agent. They only see free times, never what is in your calendar. Every booking gets a Google Meet link.',
  google: 'calendar',
  fields: [
    { key: 'calendar', label: 'Calendar', hint: 'Busy times are read from this calendar, and meetings are added to it.', type: 'calendar', default: 'primary' },
    {
      key: 'timeZone',
      label: 'Time zone',
      hint: 'Your working hours and the times the agent offers are in this time zone.',
      type: 'timezone',
      default: DEFAULT_TIME_ZONE,
      clean: (value) => {
        if (!isTimeZone(value)) throw new IntegrationError('Choose a time zone from the list.');
        return value;
      },
    },
    {
      key: 'days',
      label: 'Working days',
      hint: 'Meetings can only be booked on these days.',
      type: 'days',
      default: '1,2,3,4,5',
      clean: (value) => {
        const days = [...new Set(value.split(',').map((day) => day.trim()))].sort();
        if (days.some((day) => !/^[1-7]$/.test(day))) throw new IntegrationError('Choose at least one working day.');
        return days.join(',');
      },
    },
    { key: 'from', label: 'Start of the day', hint: 'The earliest a meeting can start.', type: 'time', default: '09:00', clean: clock },
    { key: 'to', label: 'End of the day', hint: 'Meetings end by this time.', type: 'time', default: '17:00', clean: clock },
    {
      key: 'length',
      label: 'Meeting length',
      hint: 'Every meeting takes this long.',
      type: 'select',
      options: choices(LENGTHS),
      default: '30',
      clean: (value) => minutesOf(value, LENGTHS, 'meeting length'),
    },
    {
      key: 'buffer',
      label: 'Buffer between meetings',
      hint: 'Kept free before and after everything in your calendar.',
      type: 'select',
      options: choices(BUFFERS, 'No buffer'),
      default: '15',
      clean: (value) => minutesOf(value, BUFFERS, 'buffer'),
    },
  ],
  whenToUse: 'The visitor wants to book a meeting or a call, or asks when we are free.',
  actions: [
    {
      name: 'find_times',
      action: "Lists the owner's free times for a meeting. Use it before you offer or promise a time.",
      readOnly: true,
      parameters: {
        type: 'object',
        properties: {
          date: text('The first day to look at, as YYYY-MM-DD. Leave it out to start today.'),
          days: { type: 'integer', description: `How many days to look at, 1 to ${MAX_SPAN_DAYS}. Use 1 when the visitor asked for one day.` },
        },
        required: [],
      },
      run: findTimes,
    },
    {
      name: 'book',
      action:
        "Books one meeting in the owner's calendar, held on Google Meet. The visitor must have chosen the time and given their name and reason. " +
        'Do not ask for an email address or phone number. Nothing is sent to the visitor: never promise an invitation or a confirmation email. ' +
        'If the time is refused, offer the free times it returns.',
      parameters: {
        type: 'object',
        properties: {
          date: text("The day as YYYY-MM-DD, in the owner's time zone."),
          time: text("The start time as HH:MM, 24 hours, in the owner's time zone."),
          name: text("The visitor's full name."),
          reason: text('What the meeting is about, in one or two sentences.'),
          contact: text('An email address or phone number, only if the visitor offered it without being asked. Otherwise leave it out.'),
        },
        required: ['date', 'time', 'name', 'reason'],
      },
      run: book,
    },
  ],
  validate(settings) {
    const { from, to, length } = rulesFrom(settings);
    if (to <= from) throw new IntegrationError('The end of the day must be after its start.');
    if (from + length > to) throw new IntegrationError('A meeting does not fit in the working hours.');
  },
  async test(settings, context) {
    const rules = rulesFrom(settings);
    const [next] = await freeTimes(today(rules), MAX_SPAN_DAYS, rules, context);
    return next
      ? `The calendar was found. Your next free time is ${longDate(next.date)}, ${next.times[0].time}.`
      : `The calendar was found, but nothing is free in the next ${MAX_SPAN_DAYS} days.`;
  },
};
