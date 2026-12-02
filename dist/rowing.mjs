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
  return fast === slow ? time(fast, 2) : time(fast, 1) + '–' + time(slow, 1);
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
const speedBands = {
  threshold: [95, 91],
  intervals: [100, 96],
};

function splitAtSpeed(twoKSplit, speedBand) {
  return speedBand.map(percent => twoKSplit * 100 / percent);
}

export function targets(goal, entries, today) {
  const history = newestFirst(entries.filter(entry => entry.date <= today));
  const latest2k = history.find(entry => entry.type === 'test');
  const best2k = history.filter(entry => entry.type === 'test')
    .reduce((best, entry) => !best || entry.seconds < best.seconds ? entry : best, null);
  const twoKSplit = (latest2k?.seconds ?? goal) / 4;
  return {
    latest2k, best2k, twoKSplit,
    steady: steadyOffsets.map(offset => twoKSplit + offset),
  };
}

const steady = minutes => ({ type: 'steady', minutes });
const threshold = (reps, meters) => ({ type: 'threshold', reps, meters, rest: 360, rate: '24–28' });
const continuousThreshold = { type: 'threshold', minutes: 30, speedBand: [92, 91], rate: '24–26' };
const intervals = (reps, meters, rest, speedBand, rate = '28–32') =>
  ({ type: 'intervals', reps, meters, rest, speedBand, rate });
const longIntervals = reps => intervals(reps, 1000, 180, [97, 96]);
const controlledIntervals = () => intervals(6, 500, 120, [98, 96]);
const racePaceIntervals = () => intervals(6, 500, 60, [100, 100], '30–34');
const test = label => ({ type: 'test', label });

// Use the GB Rowing Team matrix for threshold and oxygen transport sessions.
// The one-minute-rest 500s follow British Rowing's 2 km testing protocol.
const plan = [
  [steady(60), threshold(3, 1500), steady(65), controlledIntervals()],
  [steady(60), threshold(4, 1500), steady(70), intervals(7, 500, 120)],
  [steady(65), threshold(3, 2000), steady(70), longIntervals(4)],
  [steady(60), threshold(2, 2000), steady(60), controlledIntervals()],
  [steady(65), threshold(4, 1500), steady(75), intervals(8, 500, 120)],
  [steady(70), threshold(3, 2000), steady(75), longIntervals(5)],
  [steady(75), continuousThreshold, steady(80), intervals(9, 500, 120, speedBands.intervals, '30–34')],
  [steady(60), threshold(3, 1500), steady(65), controlledIntervals()],
  [steady(60), threshold(2, 1500), steady(60), test('First benchmark')],
  [steady(65), threshold(4, 1500), steady(70), longIntervals(4)],
  [steady(70), threshold(3, 2000), steady(75), racePaceIntervals()],
  [steady(60), threshold(2, 1500), steady(60), test('Second benchmark')],
  [steady(65), threshold(4, 1500), steady(70), intervals(8, 500, 120)],
  [steady(65), threshold(3, 2000), steady(70), longIntervals(5)],
  [steady(60), threshold(3, 1500), steady(65), racePaceIntervals()],
  [steady(60), intervals(4, 250, 120, [100, 100], '30–34'), steady(60), test('Peak 2K')],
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
    const band = workout.speedBand ?? speedBands[workout.type];
    const range = band ? splitAtSpeed(paces.twoKSplit, band) : paces[workout.type] ?? null;
    const lift = liftNames[index] ?? null;
    return { ...workout, date, range, lift, key: date + '/' + workout.type };
  });
}

export function testOpener(goal) {
  return goal / 4 + 1;
}
