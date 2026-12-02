export const DEFAULT_GOAL = 465;
export const WEEKS = 16;
const DAY = 86_400_000;

export const LABELS = {
  steady: 'Steady row',
  recovery: 'Recovery row',
  threshold: 'Threshold',
  intervals: 'Intervals',
  test: '2K test',
};

export const EFFORTS = {
  easy: 'Easier than planned',
  matched: 'As planned',
  hard: 'Harder than planned',
};

export const STEADY_RANGE_LABELS = {
  'in-range': 'In range',
  'out-of-range': 'Out of range',
};

export const PHASES = [
  { name: 'Foundation', first: 1, last: 4 },
  { name: 'Build', first: 5, last: 8 },
  { name: 'Test & refine', first: 9, last: 12 },
  { name: 'Peak', first: 13, last: 16 },
];

export function dateKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

function day(key) {
  return Date.parse(key + 'T00:00:00Z') / DAY;
}

export function validDate(key) {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(day(key)) &&
    new Date(day(key) * DAY).toISOString().slice(0, 10) === key;
}

export function addDays(key, count) {
  return new Date((day(key) + count) * DAY).toISOString().slice(0, 10);
}

export function formatDate(key, options = {}) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', ...options, timeZone: 'UTC' })
    .format(day(key) * DAY);
}

export function currentWeek(start, today) {
  return Math.max(1, Math.min(WEEKS, Math.floor((day(today) - day(start)) / 7) + 1));
}

export function time(seconds, decimals = 0) {
  const precision = 10 ** decimals;
  const rounded = Math.round(seconds * precision) / precision;
  return Math.floor(rounded / 60) + ':' + (rounded % 60).toFixed(decimals)
    .padStart(decimals ? decimals + 3 : 2, '0');
}

export function splitRange([fast, slow]) {
  return time(fast, 1) + '–' + time(slow, 1);
}

export function parseTime(value) {
  const match = /^(\d{1,2}):([0-5]\d(?:\.\d{1,2})?)$/.exec(String(value).trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

export function valid2k(seconds) {
  return Number.isFinite(seconds) && seconds >= 240 && seconds <= 1500;
}

export function validateEntry(entry, today) {
  if (!Object.hasOwn(LABELS, entry.type)) return ['kind', 'Choose a workout type.'];
  if (!validDate(entry.date) || entry.date > today) return ['entry-date', 'Choose today or an earlier date.'];
  if (entry.type === 'test') {
    return valid2k(entry.seconds) ? null : ['result', 'Enter a 2K time from 4:00 to 25:00 in M:SS or M:SS.t format.'];
  }
  if (entry.type === 'steady' && (Object.hasOwn(entry, 'rangeStatus') || !Object.hasOwn(entry, 'seconds'))) {
    return Object.hasOwn(STEADY_RANGE_LABELS, entry.rangeStatus) ? null : ['in-range', 'Choose In range or Out of range.'];
  }
  if (!Number.isFinite(entry.seconds) || entry.seconds < 60 || entry.seconds > 300) {
    return ['split', 'Enter an average split from 1:00 to 5:00 per 500 m.'];
  }
  if (!Object.hasOwn(EFFORTS, entry.effort)) return ['effort', 'Choose how the session felt.'];
  return null;
}

export function newestFirst(entries) {
  return [...entries].sort((a, b) => b.date.localeCompare(a.date) || (b.updated || 0) - (a.updated || 0));
}

const steadyOffsets = [23, 25.5];
const zoneOffsets = {
  threshold: [8, 13],
  intervals: [-1, 3],
};
const effortAdjustments = { easy: -1.5, matched: 0, hard: 3.5 };
const recentWeights = [0.5, 0.23, 0.12];

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function shift([fast, slow], seconds) {
  return [fast + seconds, slow + seconds];
}

export function targets(goal, entries, today) {
  const history = newestFirst(entries.filter(entry => entry.date <= today));
  const latest2k = history.find(entry => entry.type === 'test');
  const best2k = history.filter(entry => entry.type === 'test')
    .reduce((best, entry) => !best || entry.seconds < best.seconds ? entry : best, null);
  const twoKSplit = (latest2k?.seconds ?? goal) / 4;
  const base = twoKSplit + (latest2k ? 0 : 3);
  const ranges = { steady: shift(steadyOffsets, twoKSplit) };
  const evidence = {};
  for (const [type, offset] of Object.entries(zoneOffsets)) {
    const starting = shift(offset, base);
    const center = (starting[0] + starting[1]) / 2;
    const rows = history.filter(entry => entry.type === type && (!latest2k || entry.date >= latest2k.date)).slice(0, 3);
    const adjustment = rows.reduce((sum, entry, index) => {
      const variant = clamp(Number(entry.variant) || 0, -3, 4);
      const adjustedSplit = entry.seconds - variant + effortAdjustments[entry.effort];
      return sum + clamp(adjustedSplit - center, -5, 8) * recentWeights[index];
    }, 0);
    evidence[type] = rows.length;
    ranges[type] = shift(starting, adjustment);
  }
  // Steady is a fixed 2K offset. Keep the adjustable zones ordered around it.
  ranges.threshold = shift(ranges.threshold, Math.min(0, ranges.steady[0] - 2 - ranges.threshold[1]));
  ranges.intervals = shift(ranges.intervals, Math.min(0, ranges.threshold[0] - 1 - ranges.intervals[1]));
  return { latest2k, best2k, base, evidence, ...ranges };
}

const steady = minutes => ({ type: 'steady', minutes });
const threshold = (reps, meters) => ({ type: 'threshold', reps, meters, rest: 360, rate: '24–28' });
const continuousThreshold = { type: 'threshold', minutes: 30, variant: 2, rate: '24–26' };
const intervals = (reps, meters, rest, variant = 0, rate = '28–32') =>
  ({ type: 'intervals', reps, meters, rest, variant, rate });
const test = label => ({ type: 'test', label });

// Threshold pieces follow British Rowing's erg matrix. Interval formats come
// from that matrix, the Concept2 2K guide, and Rowing Canada's erg handbook.
const plan = [
  [steady(60), threshold(3, 1500), steady(65), intervals(4, 500, 120, 2)],
  [steady(60), threshold(4, 1500), steady(70), intervals(6, 500, 120, 1)],
  [steady(65), threshold(3, 2000), steady(70), intervals(3, 1000, 180, 3, '28–30')],
  [steady(60), threshold(2, 2000), steady(60), intervals(4, 500, 120, 2)],
  [steady(65), threshold(4, 1500), steady(75), intervals(6, 500, 120)],
  [steady(70), threshold(3, 2000), steady(75), intervals(4, 1000, 180, 3, '28–30')],
  [steady(75), continuousThreshold, steady(80), intervals(8, 500, 120, 1, '30–34')],
  [steady(60), threshold(3, 1500), steady(65), intervals(4, 500, 120, 1)],
  [steady(60), threshold(2, 1500), steady(60), test('First benchmark')],
  [steady(65), threshold(4, 1500), steady(70), intervals(6, 500, 120)],
  [steady(70), threshold(3, 2000), steady(75), intervals(6, 500, 60, 1, '30–34')],
  [steady(60), threshold(2, 1500), steady(60), test('Second benchmark')],
  [steady(65), threshold(4, 1500), steady(70), intervals(6, 500, 60, 1, '30–34')],
  [steady(65), threshold(3, 2000), steady(70), intervals(4, 1000, 300, 1, '30–34')],
  [steady(60), threshold(3, 1500), steady(65), intervals(4, 500, 120, -1, '30–34')],
  [steady(60), intervals(4, 250, 120, -2, '30–34'), steady(60), test('Peak 2K')],
];

export const TEST_WEEKS = [9, 12, 16];

export function testDate(start, week) {
  return addDays(start, week * 7 - 1);
}

const liftNames = { 0: 'Lift A', 4: 'Lift B' };

export function weekPlan(start, week, paces) {
  const [firstSteady, quality, longerSteady, final] = plan[week - 1];
  const days = [firstSteady, steady(60), quality, steady(60), longerSteady, { type: 'rest' }, final];
  return days.map((workout, index) => {
    const date = addDays(start, (week - 1) * 7 + index);
    const baseRange = paces[workout.type];
    const range = baseRange ? shift(baseRange, workout.variant || 0) : null;
    const lift = liftNames[index] ?? null;
    return { ...workout, date, range, lift, key: date + '/' + workout.type };
  });
}

export function testOpener(goal, paces, peak = false) {
  const intervalChange = paces.intervals[0] - paces.base - zoneOffsets.intervals[0];
  const thresholdChange = paces.threshold[0] - paces.base - zoneOffsets.threshold[0];
  const adjustment = clamp(intervalChange * 0.25 + thresholdChange * 0.15, -2, 2);
  const opener = paces.base + 0.5 + adjustment;
  return peak && paces.latest2k ? Math.min(opener, Math.max(goal / 4, opener - 1)) : opener;
}
