import { describe, expect, it } from 'vitest';
import { addDays, describeNow, isDate, isTimeZone, localTime, toInstant, weekday } from './time-zone';

const iso = (at: number | null) => at && new Date(at).toISOString();

describe('toInstant', () => {
  it.each([
    ['2027-01-04', '15:00', 'Asia/Manila', '2027-01-04T07:00:00.000Z'],
    ['2027-01-04', '00:30', 'Asia/Manila', '2027-01-03T16:30:00.000Z'],
    ['2027-01-04', '15:00', 'America/New_York', '2027-01-04T20:00:00.000Z'],
    ['2027-07-05', '15:00', 'America/New_York', '2027-07-05T19:00:00.000Z'],
    ['2027-01-04', '09:00', 'Asia/Kathmandu', '2027-01-04T03:15:00.000Z'],
    // The morning after each clock change.
    ['2027-03-14', '09:00', 'America/New_York', '2027-03-14T13:00:00.000Z'],
    ['2027-11-07', '09:00', 'America/New_York', '2027-11-07T14:00:00.000Z'],
  ])('%s %s in %s', (date, time, zone, expected) => {
    expect(iso(toInstant(date, time, zone))).toBe(expected);
  });

  it('knows that a time skipped by daylight saving does not exist', () => {
    expect(toInstant('2027-03-14', '02:30', 'America/New_York')).toBeNull();
  });

  it('takes the first of a time that happens twice', () => {
    expect(iso(toInstant('2027-11-07', '01:30', 'America/New_York'))).toBe('2027-11-07T05:30:00.000Z');
  });

  it.each([['2027-02-30', '10:00'], ['2027-1-4', '10:00'], ['2027-01-04', '25:00'], ['tomorrow', '3pm']])('refuses %s %s', (date, time) => {
    expect(toInstant(date, time, 'Asia/Manila')).toBeNull();
  });
});

describe('dates', () => {
  it('reads the local date, time and weekday', () => {
    expect(localTime(Date.parse('2026-12-31T16:05:00Z'), 'Asia/Manila')).toEqual({ date: '2027-01-01', time: '00:05' });
    expect(weekday('2027-01-01')).toBe(5);
    expect(weekday('2027-01-03')).toBe(7);
  });

  it('counts days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(isDate('2028-02-29')).toBe(true);
    expect(isDate('2027-02-29')).toBe(false);
  });

  it('states the moment in words the model can work with', () => {
    expect(describeNow(Date.parse('2026-12-31T16:05:00Z'), 'Asia/Manila')).toBe('Friday 1 January 2027 (2027-01-01), 00:05, time zone Asia/Manila (UTC+08:00)');
    expect(describeNow(Date.parse('2027-01-01T12:00:00Z'), 'America/New_York')).toContain('07:00, time zone America/New_York (UTC-05:00)');
  });

  it('knows real time zones', () => {
    expect(isTimeZone('Asia/Manila')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
  });
});
