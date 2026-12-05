import {
  DEFAULT_SETTINGS, normalizeSettings, createState, durationMs, remaining,
  start, pause, reset, switchMode, advance, tick, formatTime, dayKey, addRecord, recentDays,
} from './timer.js';

const KEYS = { settings: 'pomodoro.settings', state: 'pomodoro.state', history: 'pomodoro.history' };
const LABELS = { work: '作業', short: '休憩', long: '長い休憩' };
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const CIRC = 2 * Math.PI * 100;

// ---------- 保存と読み込み ----------
function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても動作は続ける */ }
}

let settings = normalizeSettings(load(KEYS.settings, DEFAULT_SETTINGS));
let history = load(KEYS.history, {});
let state = restoreState(load(KEYS.state, null));

function restoreState(saved) {
  const base = createState(settings);
  if (!saved || !['work', 'short', 'long'].includes(saved.mode)) return base;
  return {
    mode: saved.mode,
    running: Boolean(saved.running) && Number.isFinite(saved.endAt),
    endAt: Number.isFinite(saved.endAt) ? saved.endAt : null,
    remainingMs: Number.isFinite(saved.remainingMs) ? saved.remainingMs : durationMs(saved.mode, settings),
    completedInCycle: Number.isInteger(saved.completedInCycle) ? saved.completedInCycle : 0,
  };
}

function setState(next) {
  state = next;
  save(KEYS.state, state);
  render();
}

// ---------- 要素 ----------
const $ = (id) => document.getElementById(id);
const el = {
  time: $('time'), modeLabel: $('modeLabel'), cycle: $('cycle'), ringBar: $('ringBar'),
  startBtn: $('startBtn'), resetBtn: $('resetBtn'), skipBtn: $('skipBtn'),
  tabs: [...document.querySelectorAll('.modes button')],
  todayCount: $('todayCount'), todayMinutes: $('todayMinutes'), week: $('week'),
  dialog: $('settings'), form: $('settingsForm'), openSettings: $('openSettings'),
  cancelSettings: $('cancelSettings'), testSound: $('testSound'), clearHistory: $('clearHistory'),
  notifyNote: $('notifyNote'),
};
el.ringBar.style.strokeDasharray = String(CIRC);

// ---------- 音（WebAudio で鳴らすので音声ファイルは不要） ----------
let audioCtx = null;
function unlockAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx?.state === 'suspended') audioCtx.resume();
}
function chime(kind) {
  if (!audioCtx) return;
  // 作業終了は上がる3音、休憩終了は下がる3音
  const notes = kind === 'work' ? [660, 880, 1320] : [1320, 880, 660];
  const t0 = audioCtx.currentTime + 0.02;
  for (let round = 0; round < 2; round++) {
    notes.forEach((freq, i) => {
      const t = t0 + round * 1.0 + i * 0.18;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.55);
    });
  }
}

// ---------- 通知 ----------
const canNotify = 'Notification' in window;
function askNotifyPermission() {
  if (settings.notify && canNotify && Notification.permission === 'default') {
    Notification.requestPermission().then(updateNotifyNote).catch(() => {});
  }
}
function notify(finishedMode, nextMode) {
  if (!settings.notify || !canNotify || Notification.permission !== 'granted') return;
  const title = finishedMode === 'work' ? '作業おわり！' : '休憩おわり！';
  const body = `次は${LABELS[nextMode]}（${settings[nextMode]}分）です`;
  try {
    const n = new Notification(title, { body, tag: 'pomodoro', renotify: true });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* 一部の環境では new Notification が使えない */ }
}
function updateNotifyNote() {
  let msg = '';
  if (!canNotify) msg = 'このブラウザは通知に対応していません。';
  else if (Notification.permission === 'denied') msg = '通知がブロックされています。ブラウザのサイト設定で許可してください。';
  else if (Notification.permission === 'default') msg = '最初にスタートしたときに、通知の許可を求めます。';
  el.notifyNote.textContent = msg;
}

// ---------- 操作 ----------
function onFinished(result) {
  if (result.finishedWork) {
    history = addRecord(history, new Date(), settings.work);
    save(KEYS.history, history);
    renderStats();
  }
  if (settings.sound) chime(result.finishedMode);
  notify(result.finishedMode, result.state.mode);
}

function toggle() {
  unlockAudio();
  if (state.running) {
    setState(pause(state, Date.now()));
  } else {
    askNotifyPermission();
    setState(start(state, Date.now()));
  }
}
function doReset() { setState(reset(state, settings)); }
function doSkip() {
  unlockAudio();
  setState(advance(state, settings, Date.now(), { completed: false }).state);
}
function selectMode(mode) {
  if (mode === state.mode && !state.running) return;
  setState(switchMode(state, mode, settings));
}

el.startBtn.addEventListener('click', toggle);
el.resetBtn.addEventListener('click', doReset);
el.skipBtn.addEventListener('click', doSkip);
el.tabs.forEach((b) => b.addEventListener('click', () => selectMode(b.dataset.mode)));

document.addEventListener('keydown', (e) => {
  if (el.dialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    toggle();
  } else if (e.key === 'r' || e.key === 'R') {
    doReset();
  } else if (e.key === 's' || e.key === 'S') {
    doSkip();
  }
});

// ---------- 設定 ----------
function fillForm() {
  const f = el.form.elements;
  for (const k of ['work', 'short', 'long', 'longEvery']) f[k].value = settings[k];
  for (const k of ['autoStartBreaks', 'autoStartWork', 'sound', 'notify']) f[k].checked = settings[k];
  updateNotifyNote();
}
el.openSettings.addEventListener('click', () => {
  fillForm();
  el.dialog.showModal();
});
el.cancelSettings.addEventListener('click', () => el.dialog.close());
el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!el.form.reportValidity()) return;
  const f = el.form.elements;
  const next = normalizeSettings({
    work: f.work.value, short: f.short.value, long: f.long.value, longEvery: f.longEvery.value,
    autoStartBreaks: f.autoStartBreaks.checked, autoStartWork: f.autoStartWork.checked,
    sound: f.sound.checked, notify: f.notify.checked,
  });
  settings = next;
  save(KEYS.settings, settings);
  el.dialog.close();
  if (settings.notify) askNotifyPermission();
  // 動いていなければ新しい時間で今のモードを満タンにする。動いている回はそのまま続ける。
  if (!state.running) setState(reset(state, settings));
  else render();
});
el.testSound.addEventListener('click', () => { unlockAudio(); chime('work'); });
el.clearHistory.addEventListener('click', () => {
  if (!confirm('作業記録をすべて消します。元に戻せません。よろしいですか？')) return;
  history = {};
  save(KEYS.history, history);
  renderStats();
});

// ---------- 描画 ----------
function render() {
  const now = Date.now();
  const left = remaining(state, now);
  const total = durationMs(state.mode, settings);
  const text = formatTime(left);

  document.body.dataset.mode = state.mode;
  el.time.textContent = text;
  el.modeLabel.textContent = state.running ? LABELS[state.mode] : `${LABELS[state.mode]}（停止中）`;
  el.startBtn.textContent = state.running ? '一時停止' : (left < total ? '再開' : 'スタート');
  el.tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === state.mode)));
  const ratio = total > 0 ? Math.min(1, Math.max(0, left / total)) : 0;
  el.ringBar.style.strokeDashoffset = String(CIRC * (1 - ratio));
  document.title = `${text} ${LABELS[state.mode]} | ポモドーロ`;

  const dots = [];
  for (let i = 0; i < settings.longEvery; i++) {
    dots.push(`<span class="${i < state.completedInCycle ? 'done' : ''}"></span>`);
  }
  const html = dots.join('');
  if (el.cycle.innerHTML !== html) el.cycle.innerHTML = html;
  el.cycle.title = `長い休憩まで あと${Math.max(0, settings.longEvery - state.completedInCycle)}回`;
}

let statsDay = '';
function renderStats() {
  const today = new Date();
  statsDay = dayKey(today);
  const rec = history[statsDay] ?? { count: 0, minutes: 0 };
  el.todayCount.textContent = rec.count;
  el.todayMinutes.textContent = rec.minutes;

  const days = recentDays(history, today, 7);
  const max = Math.max(4, ...days.map((d) => d.count));
  el.week.innerHTML = days.map((d, i) => {
    const pct = Math.round((d.count / max) * 100);
    const cls = ['day', d.count ? 'has' : '', i === days.length - 1 ? 'today-col' : ''].join(' ');
    const label = `${d.date.getMonth() + 1}/${d.date.getDate()}（${WEEKDAYS[d.date.getDay()]}）${d.count}回 ${d.minutes}分`;
    return `<div class="${cls}" title="${label}" aria-label="${label}">`
      + `<span class="n">${d.count || ''}</span>`
      + `<span class="bar" style="height:${pct}%"></span>`
      + `<span class="d">${WEEKDAYS[d.date.getDay()]}</span></div>`;
  }).join('');
}

// ---------- ループ ----------
function loop() {
  const result = tick(state, settings, Date.now());
  if (result) {
    // 別タブが先に終了処理をしていたら、二重に記録せずその結果に合わせる
    const saved = load(KEYS.state, null);
    if (saved && (saved.mode !== state.mode || saved.endAt !== state.endAt)) {
      state = restoreState(saved);
      render();
      return;
    }
    onFinished(result);
    setState(result.state);
  } else {
    render();
  }
  if (dayKey(new Date()) !== statsDay) renderStats();
}

// 別タブで同じページを開いているときに状態を合わせる
window.addEventListener('storage', (e) => {
  if (e.key === KEYS.state) state = restoreState(load(KEYS.state, null));
  if (e.key === KEYS.settings) settings = normalizeSettings(load(KEYS.settings, DEFAULT_SETTINGS));
  if (e.key === KEYS.history) { history = load(KEYS.history, {}); renderStats(); }
  render();
});

renderStats();
loop();
setInterval(loop, 250);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });
