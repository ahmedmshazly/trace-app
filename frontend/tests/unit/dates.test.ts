import { test } from 'node:test';
import assert from 'node:assert/strict';
import { midnight, addDays } from '../../src/memory/dates.ts';
test('local calendar ranges include 23-hour and 25-hour daylight saving days', () => {
  assert.equal(
    (Date.parse(midnight('2026-03-09', 'America/New_York')) -
      Date.parse(midnight('2026-03-08', 'America/New_York'))) /
      3600000,
    23,
  );
  assert.equal(
    (Date.parse(midnight('2026-11-02', 'America/New_York')) -
      Date.parse(midnight('2026-11-01', 'America/New_York'))) /
      3600000,
    25,
  );
});
test('Cairo dates remain inside the selected date when midnight is skipped', () => {
  const start = midnight('2026-04-24', 'Africa/Cairo');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    day: '2-digit',
  }).format(new Date(start));
  assert.equal(parts, '24');
  assert.equal(midnight('2026-12-09', 'Africa/Cairo'), '2026-12-08T22:00:00.000Z');
});
test('calendar arithmetic handles year and leap-day boundaries', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.throws(() => midnight('2026-02-30', 'UTC'));
});
