import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutboundRequest } from '../outbound-http';
import { IntegrationError } from '../outbound-http';
import { GoogleAccessError, MissingDetailError, RefusedError } from '../provider-kit';
import { fakeGoogle } from '../../testing/fake-google';
import { googleCalendar } from './google-calendar';

const SETTINGS = { calendar: 'primary', timeZone: 'Asia/Manila', days: '1,2,3,4,5', from: '09:00', to: '12:00', length: '30', buffer: '15' };
const ANA = { name: 'Ana Reyes', reason: 'A new website' };
/** Monday 4 January 2027, 08:00 in Manila. */
const MONDAY_8AM = Date.parse('2027-01-04T00:00:00Z');
const manila = (date: string, time: string) => `${date}T${time}:00+08:00`;

/** A calendar that remembers what is booked. `busy` holds [start, end] pairs. */
function calendar(busy: Array<[string, string]> = [], over: (request: OutboundRequest) => { status?: number; json?: unknown } | null = () => null) {
  const events: Array<Record<string, unknown>> = [];
  const google = fakeGoogle(async (request) => {
    const special = over(request);
    if (special) return special;
    await new Promise((done) => setTimeout(done, 1));
    if (request.url.includes('/freeBusy')) {
      const taken = [...busy, ...events.map((e) => [(e['start'] as { dateTime: string }).dateTime, (e['end'] as { dateTime: string }).dateTime])];
      return { json: { calendars: { primary: { busy: taken.map(([start, end]) => ({ start, end })) } } } };
    }
    events.push(request.json as Record<string, unknown>);
    return { json: { id: 'e1', htmlLink: 'https://calendar.google.com/secret-link', hangoutLink: 'https://meet.google.com/abc-defg-hij' } };
  });
  const act = (name: string, args: Record<string, unknown>, settings = {}) =>
    googleCalendar.actions.find((a) => a.name === name)?.run({ ...SETTINGS, ...settings }, args, google.context);
  return { ...google, events, find: (args = {}, settings = {}) => act('find_times', args, settings), book: (args = {}, settings = {}) => act('book', { ...ANA, ...args }, settings) };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: MONDAY_8AM }));
afterEach(() => vi.useRealTimers());

describe('finding free times', () => {
  it('offers times within the working hours', async () => {
    const text = await calendar().find({ date: '2027-01-04', days: 1 });
    expect(text).toContain('Monday 4 January 2027 (2027-01-04): 09:00, 09:30, 10:00, 10:30, 11:00, 11:30');
    expect(text).toContain('Asia/Manila');
    expect(text).toContain('30 minutes');
  });

  it('says that looking is not booking, so the agent does not announce a meeting that was never made', async () => {
    expect(await calendar().find({ date: '2027-01-05', days: 1 })).toContain('nothing is booked yet');
  });

  it('leaves out busy times, with the buffer on both sides', async () => {
    const text = await calendar([[manila('2027-01-04', '10:00'), manila('2027-01-04', '10:30')]]).find({ date: '2027-01-04', days: 1 });
    // 09:30 would end when the meeting starts, and 10:30 would start when it ends.
    expect(text).toContain('(2027-01-04): 09:00, 11:00, 11:30');
  });

  it('leaves out days off, and times that have passed', async () => {
    vi.setSystemTime(Date.parse(manila('2027-01-08', '10:10')));
    const text = await calendar().find({ days: 7 });
    expect(text).toContain('(2027-01-08): 10:30, 11:00, 11:30');
    expect(text).not.toMatch(/2027-01-09|2027-01-10/);
    expect(text).toContain('Monday 11 January 2027');
  });

  it('says when nothing is free', async () => {
    expect(await calendar([[manila('2027-01-04', '00:00'), manila('2027-01-05', '00:00')]]).find({ date: '2027-01-04', days: 1 })).toContain('no free times');
  });

  it('works in another time zone across a clock change', async () => {
    vi.setSystemTime(Date.parse('2027-03-12T12:00:00Z'));
    const { sent, find } = calendar();
    expect(await find({ date: '2027-03-15', days: 1 }, { timeZone: 'America/New_York' })).toContain('(2027-03-15): 09:00');
    expect((sent[0].json as { timeMin: string }).timeMin <= '2027-03-15T13:00:00.000Z').toBe(true);
  });

  it('only asks Google when the owner is busy, never what the events are', async () => {
    const { sent, find } = calendar([[manila('2027-01-04', '10:00'), manila('2027-01-04', '10:30')]]);
    await find();
    expect(sent.map(({ url, access }) => [url, access])).toEqual([['https://www.googleapis.com/calendar/v3/freeBusy', 'calendar']]);
  });

  it.each([[{ date: 'tomorrow' }], [{ date: '2027-02-30' }], [{ date: '2030-01-01' }]])('explains what is wrong with %j', async (args) => {
    await expect(calendar().find(args)).rejects.toThrow(RefusedError);
  });
});

describe('booking', () => {
  it('adds the event with the visitor’s details, and lets Google email nobody', async () => {
    const { sent, events, book } = calendar();
    const text = await book({ date: '2027-01-05', time: '10:00' });
    expect(text).toContain('Tuesday 5 January 2027');
    expect(text).toContain('10:00 to 10:30');
    expect(text).not.toContain('secret-link');
    expect(events[0]).toMatchObject({
      summary: 'Meeting with Ana Reyes',
      start: { dateTime: '2027-01-05T02:00:00.000Z', timeZone: 'Asia/Manila' },
      end: { dateTime: '2027-01-05T02:30:00.000Z', timeZone: 'Asia/Manila' },
    });
    for (const detail of [...Object.values(ANA), 'Angela']) expect(events[0]['description']).toContain(detail);
    expect(events[0]).not.toHaveProperty('attendees');
    expect(sent.at(-1)?.url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none&conferenceDataVersion=1');
  });

  it('makes a Google Meet for every booking and hands its link to the agent', async () => {
    const { events, book } = calendar();
    expect(await book({ date: '2027-01-05', time: '10:00' })).toContain('https://meet.google.com/abc-defg-hij');
    await book({ date: '2027-01-06', time: '10:00' });
    const requests = events.map((event) => (event['conferenceData'] as { createRequest: { requestId: string; conferenceSolutionKey: object } }).createRequest);
    expect(requests[0].conferenceSolutionKey).toEqual({ type: 'hangoutsMeet' });
    expect(requests[0].requestId).not.toBe(requests[1].requestId);
  });

  it.each([undefined, 'https://evil.example/abc'])('still books when Google returns %s as the Meet link', async (hangoutLink) => {
    const { book } = calendar([], ({ url }) => (url.includes('/events') ? { json: { id: 'e1', hangoutLink } } : null));
    const text = await book({ date: '2027-01-05', time: '10:00' });
    expect(text).toContain('Booked');
    expect(text).not.toContain('http');
  });

  it('does not have the agent ask for contact details or promise an invitation', () => {
    const book = googleCalendar.actions.find(({ name }) => name === 'book');
    expect(book?.action).toContain('Do not ask for an email address');
    expect(book?.action).toContain('never promise an invitation');
    expect(book?.parameters).toMatchObject({ required: ['date', 'time', 'name', 'reason'] });
  });

  it('notes contact details only when the visitor offered them', async () => {
    const { events, book } = calendar();
    await book({ date: '2027-01-05', time: '10:00' });
    await book({ date: '2027-01-06', time: '10:00', contact: 'ana@example.com' });
    expect(events[0]['description']).not.toContain('Contact');
    expect(events[1]['description']).toContain('Contact: ana@example.com');
    expect(events[1]).not.toHaveProperty('attendees');
  });

  it('checks again right before booking, and offers other times when it is taken', async () => {
    const { events, sent, book } = calendar([[manila('2027-01-05', '10:00'), manila('2027-01-05', '10:30')]]);
    const error = await book({ date: '2027-01-05', time: '10:00' })?.catch((e: Error) => e);
    expect(error).toBeInstanceOf(RefusedError);
    expect(String(error)).toContain('not free');
    expect(String(error)).toMatch(/09:00.*11:00/);
    expect(sent).toHaveLength(1);
    expect(events).toHaveLength(0);
  });

  it('only offers other times it knows are free', async () => {
    // Busy from Monday through Saturday, and again the Monday after.
    const busy: Array<[string, string]> = [[manila('2027-01-04', '00:00'), manila('2027-01-10', '00:00')], [manila('2027-01-11', '00:00'), manila('2027-01-12', '00:00')]];
    const reach = calendar(busy);
    const error = await reach.book({ date: '2027-01-05', time: '10:00' })?.catch((e: Error) => e);
    expect(String(error)).toContain('Nothing else is free');
    const asked = reach.sent[0].json as { timeMin: string; timeMax: string };
    expect(Date.parse(asked.timeMax)).toBeGreaterThanOrEqual(Date.parse(manila('2027-01-11', '12:15')));
  });

  it('gives a time to one of two visitors who book at the same moment', async () => {
    const { events, book } = calendar();
    const results = await Promise.allSettled([
      book({ date: '2027-01-05', time: '10:00' }),
      book({ date: '2027-01-05', time: '10:00', name: 'Ben' }),
      // Overlaps the first one, though it starts at another time.
      book({ date: '2027-01-05', time: '10:15', name: 'Cy' }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'rejected']);
    expect(events).toHaveLength(1);
  });

  it('is not blocked by a booking that failed', async () => {
    let broken = true;
    const { events, book } = calendar([], ({ url }) => (broken && url.includes('/events') ? { status: 500 } : null));
    await expect(book({ date: '2027-01-05', time: '10:00' })).rejects.toThrow(IntegrationError);
    broken = false;
    await book({ date: '2027-01-05', time: '10:00' });
    expect(events).toHaveLength(1);
  });

  it.each([
    [{ date: '2027-01-04', time: '07:00' }, 'past'],
    [{ date: '2027-01-05', time: '08:00' }, 'between 09:00 and 12:00'],
    [{ date: '2027-01-05', time: '11:45' }, 'between 09:00 and 12:00'],
    [{ date: '2027-01-09', time: '10:00' }, 'Saturday'],
    [{ date: '2027-02-30', time: '10:00' }, 'does not exist'],
    [{ date: '2029-01-08', time: '10:00' }, 'days ahead'],
  ])('refuses %j', async (args, reason) => {
    const { events, book } = calendar();
    await expect(book(args)).rejects.toThrow(reason);
    await expect(book(args)).rejects.toThrow(RefusedError);
    expect(events).toHaveLength(0);
  });

  it.each(['date', 'time', 'name', 'reason'])('asks for the %s when it is missing', async (key) => {
    await expect(calendar().book({ date: '2027-01-05', time: '10:00', [key]: '' })).rejects.toThrow(MissingDetailError);
  });

  it('does not let a visitor put links or layout in the owner’s event', async () => {
    const { events, book } = calendar();
    await book({ date: '2027-01-05', time: '10:00', reason: '<a href="https://evil.example">Pay here</a>', name: 'Ana\nReason: free' });
    expect(events[0]['description']).toContain('&lt;a href=');
    expect(events[0]['description']).toContain('Name: Ana Reason: free');
  });
});

describe('problems with Google', () => {
  it('names a calendar that is gone', async () => {
    const gone = calendar([], () => ({ json: { calendars: { primary: { errors: [{ reason: 'notFound' }] } } } }));
    await expect(gone.find()).rejects.toThrow('calendar');
  });

  it('says when the API is not turned on, or access was limited', async () => {
    const off = calendar([], () => ({ status: 403, json: { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } } }));
    await expect(off.find()).rejects.toThrow('Turn on the Google Calendar API');
    const limited = calendar([], () => ({ status: 403, json: { error: { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } } }));
    await expect(limited.find()).rejects.toThrow(GoogleAccessError);
  });

  it('tells the owner the next free time when they test the connection', async () => {
    expect(await googleCalendar.test(SETTINGS, calendar().context)).toContain('Monday 4 January 2027, 09:00');
  });
});
