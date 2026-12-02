import {
  DEFAULT_GOAL, EFFORTS, LABELS, PHASES, STEADY_RANGE_LABELS, TEST_WEEKS, WEEKS, addDays, currentWeek, dateKey,
  formatDate, newestFirst, parseTime, splitRange, targets, testDate, testOpener, time, valid2k, validDate,
  validateEntry, weekPlan,
} from './rowing.mjs';
import {
  auth, createUserWithEmailAndPassword, deleteDoc, importMissingDocuments, onAuthStateChanged, onSnapshot, plannerDocuments,
  sendPasswordResetEmail, setDoc, signInWithEmailAndPassword, signOut,
} from './firebase.mjs';

const $ = id => document.getElementById(id);
const logDialog = $('log-dialog');
const settingsDialog = $('settings-dialog');
let today = dateKey();
let activeWorkout = null;
let selectedWorkoutKey = null;
let showAll = false;
let statusTimer;
let account;
let signingUp = false;
const saveControls = '#planner-actions button, #log-form button, #settings-form button, #setup-form button, #import-backup';

function emptyPlan() {
  return { goal: DEFAULT_GOAL, start: today, entries: [], completedLifts: [] };
}

function validWorkout(entry) {
  return entry && typeof entry.id === 'string' && /^[a-z0-9-]{1,200}$/.test(entry.id)
    && !validateEntry(entry, today);
}

let state = emptyPlan();
let viewWeek = currentWeek(state.start, today);

function report(message, persistent = false) {
  clearTimeout(statusTimer);
  $('status').textContent = message;
  $('status').classList.toggle('status-visible', Boolean(message));
  for (const [dialog, id] of [[logDialog, 'log-save-status'], [settingsDialog, 'settings-save-status']]) {
    $(id).textContent = dialog.open ? message : '';
    $(id).hidden = !dialog.open || !message;
  }
  if (message && !persistent) statusTimer = setTimeout(() => report(''), 4500);
}

function canWrite() {
  return account?.ready && !account.busy && auth.currentUser?.uid === account.uid;
}

async function save(operation, message, onSaved) {
  if (!canWrite()) return;
  const current = account;
  current.busy = true;
  const buttons = [...document.querySelectorAll(saveControls)];
  buttons.forEach(button => { button.disabled = true; });
  report('Saving to your account…', true);
  try {
    const result = await operation(current.documents);
    if (account !== current) return;
    onSaved?.();
    report(typeof message === 'function' ? message(result) : message);
  } catch {
    if (account === current) report('Save incomplete. Check your connection and try again.', true);
  } finally {
    if (account === current) {
      current.busy = false;
      buttons.forEach(button => { button.disabled = false; });
    }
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

function renderWorkoutSplit(session) {
  const [name] = workoutCopy(session);
  $('workout-split').dataset.type = session.type;
  $('workout-split-value').textContent = session.type === 'test' ? time(testOpener(state.goal), 2)
    : session.range ? splitRange(session.range) : '—';
  $('workout-split-note').textContent = name + ' · ' + formatDate(session.date);
}

function renderSplits(paces, workout) {
  renderWorkoutSplit(workout);
  $('steady-split-value').textContent = splitRange(paces.steady);
  $('opener-split-value').textContent = time(testOpener(state.goal), 2);
  const evidence = Object.values(paces.evidence).reduce((sum, count) => sum + count, 0);
  const benchmark = paces.latest2k ? 'Based on ' + finishTime(paces.latest2k.seconds) +
    ' 2K · ' + formatDate(paces.latest2k.date) : 'Provisional targets from your goal';
  $('basis').textContent = benchmark + (evidence ? ' · ' + evidence + (evidence === 1 ? ' workout used' : ' workouts used') : '');
}

function workoutCopy(session) {
  const { type, reps, minutes, meters, rest, label, range, rate } = session;
  if (type === 'rest') return ['Rest day', 'Full day off'];
  if (type === 'test') {
    return ['2,000 m test', label + ' · open at ' + time(testOpener(state.goal), 2) + ' /500 m'];
  }
  if (type === 'steady') {
    return [minutes + ' min steady state', splitRange(range) + ' /500 m · 18–22 spm'];
  }
  const target = splitRange(range) + ' /500 m · ' + rate + ' spm';
  if (minutes) return [minutes + ' min continuous threshold', target];
  const mainSet = reps + ' × ' + meters.toLocaleString('en-US') + ' m ' + type;
  return [mainSet, target + ' · ' + time(rest) + ' easy paddle'];
}

function activityRow(type, name, details, action, missed, workoutKey, selected) {
  const status = missed ? '<span class="missed-label">Missed</span>' : '';
  const info = workoutKey
    ? '<button type="button" class="workout-info workout-select" data-workout="' + workoutKey +
      '" aria-controls="workout-split" aria-pressed="' + String(selected) + '">' +
      '<span class="workout-name">' + name + '</span>' + status +
      '<span class="workout-detail">' + details + '</span></button>'
    : '<div class="workout-info"><h3>' + name + '</h3>' + status +
      (details ? '<p>' + details + '</p>' : '') + '</div>';
  return '<div class="session-row" data-activity="' + type + '"><span class="activity" data-type="' + type +
    '" aria-hidden="true"></span>' + info + action + '</div>';
}

function ergRow(session, history, selected) {
  const [name, details] = workoutCopy(session);
  const entry = history.find(row => row.date === session.date && row.type === session.type);
  const action = entry
    ? '<button class="row-button done" type="button" data-edit="' + entry.id + '" aria-label="Edit logged ' + name + '">Done</button>'
    : session.type !== 'rest' && session.date <= today
      ? '<button class="row-button" type="button" data-session="' + session.key +
        '" aria-label="Log ' + name + ' on ' + formatDate(session.date) + '">Log</button>' : '';
  const missed = session.type !== 'rest' && session.date < today && !entry;
  return activityRow(session.type, name, entry ? entrySummary(entry) : details, action, missed, session.key, selected);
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

function renderPlan(sessions, workout) {
  const phase = PHASES.find(item => item.first <= viewWeek && viewWeek <= item.last);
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
    ergRow(session, history, session === workout) + liftRow(session) + '</div></li>'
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
  const sessions = weekPlan(state.start, viewWeek, paces);
  const workout = sessions.find(session => session.key === selectedWorkoutKey)
    || sessions.find(session => session.date === today)
    || sessions.find(session => session.type !== 'steady' && session.type !== 'rest')
    || sessions[0];
  renderGoal(paces);
  renderSplits(paces, workout);
  renderPlan(sessions, workout);
  renderMilestones(paces);
  renderHistory();
}

function chooseWeek(week, focusWeek = false, workoutKey = null) {
  viewWeek = week;
  selectedWorkoutKey = workoutKey;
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
  if (!canWrite()) return;
  report('');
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

function closeLog() {
  logDialog.close();
  $('log-button').focus({ preventScroll: true });
}

$('week-select').innerHTML = Array.from({ length: WEEKS }, (_, index) =>
  '<option value="' + (index + 1) + '">Week ' + (index + 1) + '</option>').join('');
$('week-select').addEventListener('change', () => chooseWeek(Number($('week-select').value)));
$('current-week').addEventListener('click', () => chooseWeek(currentWeek(state.start, today), true));
for (const id of ['phases', 'tests']) {
  $(id).addEventListener('click', event => {
    const button = event.target.closest('[data-week]');
    if (!button) return;
    const week = Number(button.dataset.week);
    chooseWeek(week, true, id === 'tests' ? testDate(state.start, week) + '/test' : null);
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
  const workoutButton = event.target.closest('[data-workout]');
  if (workoutButton) {
    const paces = targets(state.goal, state.entries, today);
    const workout = weekPlan(state.start, viewWeek, paces)
      .find(session => session.key === workoutButton.dataset.workout);
    if (!workout) return;
    selectedWorkoutKey = workout.key;
    $('schedule').querySelector('[data-workout][aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    workoutButton.setAttribute('aria-pressed', 'true');
    renderWorkoutSplit(workout);
    return;
  }
  const button = event.target.closest('[data-lift]');
  if (!button || !canWrite()) return;
  const date = button.dataset.lift;
  const completed = state.completedLifts.includes(date);
  save(refs => completed ? deleteDoc(refs.lift(date)) : setDoc(refs.lift(date), { date }),
    completed ? 'Lift marked incomplete.' : 'Lift marked complete.',
    () => $('schedule').querySelector('[data-lift="' + date + '"]')?.focus({ preventScroll: true }));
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
for (const dialog of [logDialog, settingsDialog]) {
  dialog.addEventListener('cancel', event => {
    if (account?.busy) event.preventDefault();
  });
}

$('log-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!canWrite()) return;
  const type = $('kind').value;
  const previous = activeWorkout.entry;
  const planned = activeWorkout.session || previous;
  const entry = { type, date: $('entry-date').value };
  if (type === 'steady') {
    entry.rangeStatus = $('steady-fields').querySelector('input:checked')?.value || '';
  } else {
    entry.seconds = parseTime($(type === 'test' ? 'result' : 'split').value);
    if (type !== 'test') {
      entry.effort = $('effort').value;
      entry.variant = planned?.type === type ? planned.variant || 0 : 0;
    }
  }
  const error = validateEntry(entry, today);
  showError($('log-form'), $('log-error'), error);
  if (error) return;
  // Keep the ID if the user retries a save after an uncertain network outcome.
  activeWorkout.id ??= previous?.id || crypto.randomUUID();
  const { id } = activeWorkout;
  save(refs => setDoc(refs.workout(id), { ...entry, updated: Date.now() }),
    type === 'steady' ? 'Workout saved.' : 'Workout saved. Training splits updated.', closeLog);
});

$('delete-entry').addEventListener('click', () => {
  if (!canWrite() || !window.confirm('Delete this workout from the log?')) return;
  const { id, type } = activeWorkout.entry;
  save(refs => deleteDoc(refs.workout(id)),
    type === 'steady' ? 'Workout deleted.' : 'Workout deleted. Training splits updated.', closeLog);
});

$('settings-button').addEventListener('click', () => {
  if (!canWrite()) return;
  report('');
  $('goal').value = finishTime(state.goal);
  $('start').value = state.start;
  showError($('settings-form'), $('settings-error'), null);
  settingsDialog.showModal();
});

$('settings-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!canWrite()) return;
  const goal = parseTime($('goal').value);
  const start = $('start').value;
  const error = !valid2k(goal) ? ['goal', 'Enter a 2K goal from 4:00 to 25:00.'] :
    !validDate(start) ? ['start', 'Choose a valid start date.'] : null;
  showError($('settings-form'), $('settings-error'), error);
  if (error) return;
  save(refs => setDoc(refs.plan, { goal, start }), 'Goal and plan updated.', () => {
    viewWeek = currentWeek(start, today);
    settingsDialog.close();
    render();
  });
});

$('setup-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!canWrite() || account.hasPlan) return;
  const goal = parseTime($('setup-goal').value);
  const start = $('setup-start').value;
  const error = !valid2k(goal) ? ['setup-goal', 'Enter a 2K goal from 4:00 to 25:00.'] :
    !validDate(start) ? ['setup-start', 'Choose a valid start date.'] : null;
  showError($('setup-form'), $('setup-error'), error);
  if (error) return;
  const current = account;
  save(refs => importMissingDocuments([[refs.plan, { goal, start }]],
    () => account === current && auth.currentUser?.uid === current.uid),
  count => count ? 'Training plan created.' : 'Your training plan is already set up.');
});

document.addEventListener('visibilitychange', () => {
  const date = dateKey();
  if (document.hidden || date === today || logDialog.open || settingsDialog.open) return;
  if (viewWeek === currentWeek(state.start, today)) viewWeek = currentWeek(state.start, date);
  today = date;
  render();
});

function setPlannerVisible(visible) {
  $('planner').hidden = !visible;
  $('planner-actions').hidden = !visible;
}

function closePlannerDialogs() {
  logDialog.close();
  settingsDialog.close();
  $('log-form').reset();
  $('settings-form').reset();
  activeWorkout = null;
}

onAuthStateChanged(auth, user => {
  account?.unsubscribe.forEach(stop => stop());
  account = undefined;
  closePlannerDialogs();
  document.querySelectorAll(saveControls)
    .forEach(button => { button.disabled = false; });
  today = dateKey();
  state = emptyPlan();
  selectedWorkoutKey = null;
  viewWeek = currentWeek(state.start, today);
  showAll = false;
  render();
  report('');
  setSignUpMode(false);
  $('backup-file').value = '';
  $('setup-form').reset();
  showError($('setup-form'), $('setup-error'), null);
  $('plan-setup').hidden = true;
  $('account-actions').hidden = !user;
  $('account-loading').hidden = !user;
  $('sign-in-panel').hidden = Boolean(user);
  setPlannerVisible(false);
  if (!user) return;

  const documents = plannerDocuments(user.uid);
  const current = { uid: user.uid, documents, unsubscribe: [], ready: false, hasPlan: false, failed: false, busy: false };
  account = current;
  $('account-loading').textContent = 'Loading your training plan…';
  const loaded = new Set();
  const sources = [
    [documents.plan, snapshot => {
      const plan = snapshot.data();
      current.hasPlan = snapshot.exists();
      const start = validDate(plan?.start) ? plan.start : state.start;
      if (start !== state.start) viewWeek = currentWeek(start, today);
      state.start = start;
      state.goal = valid2k(plan?.goal) ? plan.goal : DEFAULT_GOAL;
    }],
    [documents.workouts, snapshot => {
      state.entries = snapshot.docs.map(row => ({ ...row.data(), id: row.id })).filter(validWorkout);
    }],
    [documents.lifts, snapshot => {
      state.completedLifts = snapshot.docs.map(row => row.id).filter(date => validDate(date) && date <= today);
    }],
  ];

  for (const [ref, apply] of sources) {
    const stop = onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
      if (account !== current || current.failed) return;
      if (!current.ready && snapshot.metadata.fromCache) {
        $('account-loading').textContent = 'Waiting for Firestore. Check your connection if this continues.';
        return;
      }
      if (ref === documents.plan && !current.hasPlan && snapshot.metadata.hasPendingWrites) return;
      apply(snapshot);
      loaded.add(ref);
      if (loaded.size !== sources.length) return;
      current.ready = true;
      $('account-loading').hidden = true;
      const setupWasVisible = !$('plan-setup').hidden;
      $('plan-setup').hidden = current.hasPlan;
      setPlannerVisible(current.hasPlan);
      render();
      if (!current.hasPlan && !setupWasVisible) {
        $('setup-start').value = today;
        $('setup-goal').focus();
      } else if (current.hasPlan && setupWasVisible) {
        $('goal-time').focus();
      }
    }, () => {
      if (account !== current) return;
      current.ready = false;
      current.failed = true;
      closePlannerDialogs();
      $('plan-setup').hidden = true;
      setPlannerVisible(false);
      $('account-loading').hidden = false;
      $('account-loading').textContent = 'Could not load your plan. Check Firestore access and reload to try again.';
    });
    current.unsubscribe.push(stop);
  }
}, () => {
  $('account-loading').textContent = 'Could not check your session. Reload to try again.';
});

async function authenticate(operation, error, success) {
  const controls = ['sign-in', 'reset-password', 'toggle-sign-up', 'sign-out'].map($);
  controls.forEach(button => { button.disabled = true; });
  try {
    await operation();
    if (success) report(success, true);
  } catch (failure) {
    if (success && failure.code === 'auth/user-not-found') report(success, true);
    else report(typeof error === 'function' ? error(failure) : error, true);
  } finally {
    controls.forEach(button => { button.disabled = false; });
  }
}

function setSignUpMode(enabled) {
  signingUp = enabled;
  const password = $('password');
  password.value = '';
  password.autocomplete = enabled ? 'new-password' : 'current-password';
  if (enabled) password.minLength = 6;
  else password.removeAttribute('minlength');
  $('sign-in-title').textContent = enabled ? 'Create your account' : 'Sign in to your training plan';
  $('sign-in').textContent = enabled ? 'Create account' : 'Sign in';
  $('reset-password').hidden = enabled;
  $('toggle-sign-up').textContent = enabled ? 'Back to sign in' : 'Create an account';
}

$('toggle-sign-up').addEventListener('click', () => {
  setSignUpMode(!signingUp);
  report('');
  ($('email').validity.valid ? $('password') : $('email')).focus();
});

$('sign-in-form').addEventListener('submit', event => {
  event.preventDefault();
  if ($('sign-in').disabled) return;
  const email = $('email').value.trim();
  const password = $('password').value;
  if (signingUp) {
    authenticate(() => createUserWithEmailAndPassword(auth, email, password), failure => {
      if (failure.code === 'auth/weak-password' || failure.code === 'auth/password-does-not-meet-requirements') {
        return 'This password does not meet the account requirements. Try a stronger password.';
      }
      if (failure.code === 'auth/email-already-in-use') {
        return 'Could not create an account. Try signing in or resetting your password.';
      }
      return 'Could not create an account. Check your connection and try again.';
    });
    return;
  }
  authenticate(() => signInWithEmailAndPassword(auth, email, password),
    'Could not sign in. Check your email, password, and connection.');
});
$('reset-password').addEventListener('click', () => {
  if (!$('email').reportValidity()) return;
  authenticate(() => sendPasswordResetEmail(auth, $('email').value.trim()),
    'Could not request a password reset. Try again shortly.',
    'If that email has an account, a reset link will be sent.');
});
$('sign-out').addEventListener('click', () => authenticate(() => signOut(auth), 'Could not sign out. Try again.'));

for (const id of ['import-backup', 'setup-import']) {
  $(id).addEventListener('click', () => $('backup-file').click());
}
$('backup-file').addEventListener('change', async () => {
  const file = $('backup-file').files[0];
  $('backup-file').value = '';
  if (!file || !canWrite()) return;
  const current = account;
  let backup;
  try {
    backup = JSON.parse(await file.text());
    if (!valid2k(backup?.goal) || !validDate(backup.start)
      || !Array.isArray(backup.entries) || !backup.entries.every(validWorkout)
      || !Array.isArray(backup.completedLifts)
      || !backup.completedLifts.every(date => validDate(date) && date <= today)) {
      throw new Error('Invalid planner backup');
    }
  } catch {
    if (account === current) report('Choose a valid backup from the original planner.', true);
    return;
  }
  if (account !== current) return;
  save(refs => {
    const documents = [[refs.plan, { goal: backup.goal, start: backup.start }]];
    for (const entry of new Map(backup.entries.map(row => [row.id, row])).values()) {
      const { id, type, date, rangeStatus, seconds, effort, variant } = entry;
      const updated = Number.isSafeInteger(entry.updated) && entry.updated >= 0 ? entry.updated : 0;
      const workout = { type, date, updated };
      if (type === 'steady' && Object.hasOwn(STEADY_RANGE_LABELS, rangeStatus)) workout.rangeStatus = rangeStatus;
      else if (type === 'test') workout.seconds = seconds;
      else Object.assign(workout, { seconds, effort, variant: Math.min(4, Math.max(-3, Number(variant) || 0)) });
      documents.push([refs.workout(id), workout]);
    }
    for (const date of new Set(backup.completedLifts)) documents.push([refs.lift(date), { date }]);
    return importMissingDocuments(documents, () => account === current && auth.currentUser?.uid === current.uid);
  }, count => count ? 'Imported ' + count + ' plan records.' : 'These records are already in your account.');
});
