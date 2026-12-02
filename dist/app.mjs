import {
  DEFAULT_GOAL, EFFORTS, LABELS, PHASES, STEADY_RANGE_LABELS, TEST_WEEKS, WEEKS, addDays, currentWeek, dateKey,
  formatDate, newestFirst, parseTime, splitRange, targets, testDate, testOpener, time, valid2k, validDate,
  validateEntry, weekPlan,
} from './rowing.mjs';

const $ = id => document.getElementById(id);
const storageKey = 'erg-2k-planner-v1';
const logDialog = $('log-dialog');
const settingsDialog = $('settings-dialog');
let today = dateKey();
let activeWorkout = null;
let storageWarning = '';
let showAll = false;
let statusTimer;

function load() {
  const fallback = { goal: DEFAULT_GOAL, start: today, entries: [], completedLifts: [] };
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const saved = JSON.parse(raw);
    return {
      goal: valid2k(saved.goal) ? saved.goal : DEFAULT_GOAL,
      start: validDate(saved.start) ? saved.start : today,
      entries: Array.isArray(saved.entries) ? saved.entries.filter(entry =>
        entry && typeof entry.id === 'string' && /^[a-z0-9-]+$/.test(entry.id) && !validateEntry(entry, today)
      ) : [],
      completedLifts: Array.isArray(saved.completedLifts) ? saved.completedLifts.filter(date =>
        typeof date === 'string' && validDate(date) && date <= today
      ) : [],
    };
  } catch {
    storageWarning = 'Saved data could not be loaded in this browser.';
    return fallback;
  }
}

let state = load();
let viewWeek = currentWeek(state.start, today);

function report(message, persistent = false) {
  clearTimeout(statusTimer);
  $('status').textContent = message;
  $('status').classList.toggle('status-visible', Boolean(message));
  if (message && !persistent) statusTimer = setTimeout(() => report(''), 4500);
}

function save(message = '') {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    report(message);
  } catch {
    report('Browser storage is unavailable. Changes will last until this page closes.', true);
  }
}

function finishTime(seconds) {
  return time(seconds, Number.isInteger(seconds) ? 0 : Number.isInteger(seconds * 10) ? 1 : 2);
}

function renderGoal(paces) {
  $('goal-time').textContent = finishTime(state.goal);
  $('goal-split').textContent = time(state.goal / 4, 2) + ' /500 m';
  const result = paces.latest2k;
  $('mark-label').textContent = result ? 'Latest 2K' : 'First benchmark';
  $('hero-mark').textContent = result ? finishTime(result.seconds) : 'Week ' + TEST_WEEKS[0];
  if (!result) {
    $('mark-context').textContent = formatDate(testDate(state.start, TEST_WEEKS[0])) + ' · 2,000 m test';
    return;
  }
  const gap = Math.round((result.seconds - state.goal) * 100) / 100;
  $('mark-context').textContent = gap === 0 ? 'Goal matched' :
    Math.abs(gap) + (gap > 0 ? ' sec to goal' : ' sec under goal');
}

function renderSplits(paces) {
  const cards = [
    ['steady', 'Steady state', splitRange(paces.steady), '2K +23–25.5 sec · 18–22 spm'],
    ['threshold', 'Threshold', splitRange(paces.threshold), 'Hard and controlled · 24–28 spm'],
    ['intervals', 'Intervals', splitRange(paces.intervals), 'Adjusted for each session'],
    ['test', '2K opener', time(testOpener(state.goal, paces, viewWeek === WEEKS), 1), 'Suggested first 500 m'],
  ];
  $('split-grid').innerHTML = cards.map(([type, name, value, note]) =>
    '<article class="split-card" data-type="' + type + '"><h3>' + name +
    '</h3><p class="split-value">' + value + '</p><p class="split-note">' + note + '</p></article>'
  ).join('');
  const evidence = Object.values(paces.evidence).reduce((sum, count) => sum + count, 0);
  const benchmark = paces.latest2k ? 'Based on ' + finishTime(paces.latest2k.seconds) +
    ' 2K · ' + formatDate(paces.latest2k.date) : 'Provisional targets from your goal';
  $('basis').textContent = benchmark + (evidence ? ' · ' + evidence + (evidence === 1 ? ' workout used' : ' workouts used') : '');
}

function workoutCopy(session, paces) {
  const { type, reps, minutes, meters, rest, label, range, rate } = session;
  if (type === 'rest') return ['Rest day', 'Full day off'];
  if (type === 'test') {
    return ['2,000 m test', label + ' · open near ' + time(testOpener(state.goal, paces, viewWeek === WEEKS), 1) + ' /500 m'];
  }
  if (type === 'steady') {
    return [minutes + ' min steady state', splitRange(range) + ' /500 m · 18–22 spm'];
  }
  const target = splitRange(range) + ' /500 m · ' + rate + ' spm';
  if (minutes) return [minutes + ' min continuous threshold', target];
  const mainSet = reps + ' × ' + meters.toLocaleString('en-US') + ' m ' + type;
  return [mainSet, target + ' · ' + time(rest) + ' easy paddle'];
}

function activityRow(type, name, details, action, missed) {
  const status = missed ? '<span class="missed-label">Missed</span>' : '';
  return '<div class="session-row" data-activity="' + type + '"><span class="activity" data-type="' + type +
    '" aria-hidden="true"></span><div class="workout-info"><h3>' + name + '</h3>' + status +
    (details ? '<p>' + details + '</p>' : '') + '</div>' + action + '</div>';
}

function ergRow(session, paces, history) {
  const [name, details] = workoutCopy(session, paces);
  const entry = history.find(row => row.date === session.date && row.type === session.type);
  const action = entry
    ? '<button class="row-button done" type="button" data-edit="' + entry.id + '" aria-label="Edit logged ' + name + '">Done</button>'
    : session.type !== 'rest' && session.date <= today
      ? '<button class="row-button" type="button" data-session="' + session.key +
        '" aria-label="Log ' + name + ' on ' + formatDate(session.date) + '">Log</button>' : '';
  const missed = session.type !== 'rest' && session.date < today && !entry;
  return activityRow(session.type, name, entry ? entrySummary(entry) : details, action, missed);
}

function liftRow({ date, lift }) {
  if (!lift) return '';
  const completed = state.completedLifts.includes(date);
  const action = date <= today
    ? '<button class="row-button' + (completed ? ' done' : '') + '" type="button" data-lift="' + date +
      '" aria-label="' + (completed ? 'Undo completion of ' : 'Mark complete ') + lift + ' on ' +
      formatDate(date) + '">' + (completed ? 'Done' : 'Mark done') + '</button>' : '';
  return activityRow('lift', lift, '', action, date < today && !completed);
}

function renderPlan(paces) {
  const phase = PHASES.find(item => item.first <= viewWeek && viewWeek <= item.last);
  const sessions = weekPlan(state.start, viewWeek, paces);
  $('week-select').value = String(viewWeek);
  $('current-week').hidden = viewWeek === currentWeek(state.start, today);
  $('week-phase').textContent = phase.name + ' · Week ' + viewWeek;
  $('week-dates').textContent = formatDate(sessions[0].date) + '–' + formatDate(sessions.at(-1).date);
  $('phases').innerHTML = PHASES.map(item => '<li><button type="button" class="phase-button" data-week="' +
    item.first + '" aria-pressed="' + String(item === phase) + '"><span></span>' + item.name + '</button></li>'
  ).join('');

  const history = newestFirst(state.entries);
  $('schedule').innerHTML = sessions.map(session =>
    '<li' + (session.date === today ? ' class="is-today"' : '') + '><time datetime="' + session.date +
    '"><strong>' + (session.date === today ? 'Today' : formatDate(session.date, { weekday: 'short', month: undefined, day: undefined })) +
    '</strong><span>' + formatDate(session.date) + '</span></time><div class="day-sessions">' +
    ergRow(session, paces, history) + liftRow(session) + '</div></li>'
  ).join('');

  const finished = today > addDays(state.start, WEEKS * 7 - 1) && viewWeek === WEEKS;
  $('plan-note').textContent = finished ? 'The 16-week block has ended. You can still log your peak test or set a new start date.' :
    'Warm up before hard pieces and cool down afterward.';
}

function entrySummary(entry) {
  if (entry.type === 'steady' && Object.hasOwn(STEADY_RANGE_LABELS, entry.rangeStatus)) {
    return STEADY_RANGE_LABELS[entry.rangeStatus];
  }
  return entry.type === 'test'
    ? finishTime(entry.seconds) + ' · ' + time(entry.seconds / 4, 1) + ' /500 m'
    : time(entry.seconds, 1) + ' /500 m · ' + EFFORTS[entry.effort];
}

function renderMilestones(paces) {
  const titles = ['First benchmark', 'Second benchmark', 'Peak 2K'];
  $('tests').innerHTML = TEST_WEEKS.map((week, index) => {
    const date = testDate(state.start, week);
    const result = state.entries.find(row => row.type === 'test' && row.date === date);
    return '<li><button type="button" class="test-button" data-week="' + week + '"><span class="test-date">' +
      formatDate(date) + '</span><span class="test-text"><strong>' + titles[index] + '</strong><span>Week ' + week +
      (result ? ' · ' + finishTime(result.seconds) : '') + '</span></span></button></li>';
  }).join('');
  $('tests').setAttribute('aria-label', paces.best2k ? '2K test dates. Best logged 2K ' + finishTime(paces.best2k.seconds) : '2K test dates');
}

function renderHistory() {
  const history = newestFirst(state.entries);
  $('empty-history').hidden = Boolean(history.length);
  $('history-toggle').hidden = history.length <= 5;
  $('history-toggle').setAttribute('aria-expanded', String(showAll));
  $('history-toggle').textContent = showAll ? 'Show less' : 'Show all';
  $('history').innerHTML = (showAll ? history : history.slice(0, 5)).map(entry =>
    '<li><span class="activity" data-type="' + entry.type + '" aria-hidden="true"></span><div class="workout-info"><h3>' +
      LABELS[entry.type] + '</h3><p>' + formatDate(entry.date) + ' · ' + entrySummary(entry) +
      '</p></div><button class="row-button" type="button" data-edit="' + entry.id +
      '" aria-label="Edit ' + LABELS[entry.type] + ' from ' + formatDate(entry.date) + '">Edit</button></li>'
  ).join('');
}

function render() {
  const paces = targets(state.goal, state.entries, today);
  renderGoal(paces);
  renderSplits(paces);
  renderPlan(paces);
  renderMilestones(paces);
  renderHistory();
}

function chooseWeek(week, focusWeek = false) {
  viewWeek = week;
  render();
  if (focusWeek) $('week-select').focus({ preventScroll: true });
}

function showError(form, output, error) {
  form.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
  output.hidden = !error;
  if (!error) return;
  const [field, message] = error;
  output.textContent = message;
  $(field).setAttribute('aria-invalid', 'true');
  $(field).focus();
}

function updateLogForm() {
  const type = $('kind').value;
  $('steady-fields').hidden = type !== 'steady';
  $('training-fields').hidden = type === 'test' || type === 'steady';
  $('test-fields').hidden = type !== 'test';
  $('log-hint').textContent = type === 'steady'
    ? 'Target split ' + splitRange(targets(state.goal, state.entries, today).steady) + ' /500 m'
    : {
      recovery: 'Enter the average split for the easy recovery row.',
      threshold: 'Enter the average split for the work pieces, excluding recovery.',
      intervals: 'Enter the average split for the work pieces, excluding recovery.',
      test: 'Enter the total time for a continuous 2,000 m effort.',
    }[type];
  showError($('log-form'), $('log-error'), null);
}

function openWorkout(entry = null, session = null) {
  activeWorkout = { entry, session };
  const type = entry?.type || session?.type || 'steady';
  today = dateKey();
  $('log-form').reset();
  $('kind').value = type;
  $('entry-date').value = entry?.date || session?.date || today;
  $('entry-date').max = today;
  $('delete-entry').hidden = !entry;
  $('log-title').textContent = entry ? 'Edit workout' : 'Log a workout';
  if (entry?.type === 'test') $('result').value = finishTime(entry.seconds);
  if (entry?.type === 'steady' && Object.hasOwn(STEADY_RANGE_LABELS, entry.rangeStatus)) {
    $(entry.rangeStatus).checked = true;
  }
  if (entry && entry.type !== 'test' && entry.type !== 'steady') {
    $('split').value = finishTime(entry.seconds);
    $('effort').value = entry.effort;
  }
  updateLogForm();
  logDialog.showModal();
}

function closeLog(message) {
  logDialog.close();
  render();
  save(message);
  $('log-button').focus({ preventScroll: true });
}

$('week-select').innerHTML = Array.from({ length: WEEKS }, (_, index) =>
  '<option value="' + (index + 1) + '">Week ' + (index + 1) + '</option>').join('');
$('week-select').addEventListener('change', () => chooseWeek(Number($('week-select').value)));
$('current-week').addEventListener('click', () => chooseWeek(currentWeek(state.start, today), true));
for (const id of ['phases', 'tests']) {
  $(id).addEventListener('click', event => {
    const button = event.target.closest('[data-week]');
    if (button) chooseWeek(Number(button.dataset.week), true);
  });
}
for (const id of ['schedule', 'history']) {
  $(id).addEventListener('click', event => {
    const edit = event.target.closest('[data-edit]');
    if (edit) {
      openWorkout(state.entries.find(row => row.id === edit.dataset.edit));
      return;
    }
    const button = event.target.closest('[data-session]');
    if (!button) return;
    const paces = targets(state.goal, state.entries, today);
    openWorkout(null, weekPlan(state.start, viewWeek, paces).find(item => item.key === button.dataset.session));
  });
}
$('schedule').addEventListener('click', event => {
  const button = event.target.closest('[data-lift]');
  if (!button) return;
  const date = button.dataset.lift;
  const completed = state.completedLifts.includes(date);
  state.completedLifts = completed ? state.completedLifts.filter(day => day !== date) : [...state.completedLifts, date];
  renderPlan(targets(state.goal, state.entries, today));
  save(completed ? 'Lift marked incomplete.' : 'Lift marked complete.');
  $('schedule').querySelector('[data-lift="' + date + '"]')?.focus({ preventScroll: true });
});
$('history-toggle').addEventListener('click', () => {
  showAll = !showAll;
  renderHistory();
});
$('log-button').addEventListener('click', () => openWorkout());
$('kind').addEventListener('change', updateLogForm);
$('steady-fields').addEventListener('change', () => {
  if ($('in-range').hasAttribute('aria-invalid')) showError($('log-form'), $('log-error'), null);
});
document.querySelectorAll('[data-close]').forEach(button =>
  button.addEventListener('click', () => button.closest('dialog').close()));

$('log-form').addEventListener('submit', event => {
  event.preventDefault();
  const type = $('kind').value;
  const previous = activeWorkout.entry;
  const planned = activeWorkout.session || previous;
  const entry = { type, date: $('entry-date').value };
  if (type === 'steady') {
    entry.rangeStatus = $('steady-fields').querySelector('input:checked')?.value || '';
  } else {
    entry.seconds = parseTime($(type === 'test' ? 'result' : 'split').value);
    entry.effort = $('effort').value;
    entry.variant = planned?.type === type ? planned.variant || 0 : 0;
  }
  const error = validateEntry(entry, today);
  showError($('log-form'), $('log-error'), error);
  if (error) return;
  const updated = { ...entry, id: previous?.id || crypto.randomUUID(), updated: Date.now() };
  state.entries = previous ? state.entries.map(row => row.id === previous.id ? updated : row) : [...state.entries, updated];
  closeLog(type === 'steady' ? 'Workout saved.' : 'Workout saved. Training splits updated.');
});

$('delete-entry').addEventListener('click', () => {
  if (!window.confirm('Delete this workout from the log?')) return;
  state.entries = state.entries.filter(row => row.id !== activeWorkout.entry.id);
  closeLog(activeWorkout.entry.type === 'steady' ? 'Workout deleted.' : 'Workout deleted. Training splits updated.');
});

$('settings-button').addEventListener('click', () => {
  $('goal').value = finishTime(state.goal);
  $('start').value = state.start;
  showError($('settings-form'), $('settings-error'), null);
  settingsDialog.showModal();
});

$('settings-form').addEventListener('submit', event => {
  event.preventDefault();
  const goal = parseTime($('goal').value);
  const start = $('start').value;
  const error = !valid2k(goal) ? ['goal', 'Enter a 2K goal from 4:00 to 25:00.'] :
    !validDate(start) ? ['start', 'Choose a valid start date.'] : null;
  showError($('settings-form'), $('settings-error'), error);
  if (error) return;
  state.goal = goal;
  state.start = start;
  viewWeek = currentWeek(start, today);
  settingsDialog.close();
  render();
  save('Goal and plan updated.');
});

document.addEventListener('visibilitychange', () => {
  const date = dateKey();
  if (document.hidden || date === today || logDialog.open || settingsDialog.open) return;
  if (viewWeek === currentWeek(state.start, today)) viewWeek = currentWeek(state.start, date);
  today = date;
  render();
});

window.addEventListener('storage', event => {
  if (event.key !== storageKey) return;
  state = load();
  render();
});

render();
if (storageWarning) report(storageWarning, true);
else if (!state.entries.length) save();
