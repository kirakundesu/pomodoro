import {
  DEFAULT_SETTINGS, normalizeSettings, createState, durationMs, remaining,
  start, pause, reset, switchMode, advance, tick, formatTime, dayKey, nextBreak,
} from './timer.js?v=202612051713';
import { examMessage } from './exam.js?v=202612051713';
import {
  makeRecord, migrateHistory, mergeRecords, isValidRecord, byDay, totals, lastNDays,
  formatDuration, monthGrid, level, makeManualRecord, makePastRecord, isManual, isPast,
  shortDuration, parseManualMinutes,
} from './records.js?v=202612051713';
import {
  generateCode, normalizeCode, isValidCode, formatCode, pushAndPull, clearRemote, deleteRemote,
} from './sync.js?v=202612051713';

const KEYS = {
  settings: 'pomodoro.settings',
  state: 'pomodoro.state',
  history: 'pomodoro.history', // 旧形式（読み込んで移したら消す）
  records: 'pomodoro.records',
  sync: 'pomodoro.sync',
};
const LABELS = { work: '作業', short: '休憩', long: '長い休憩' };
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const CIRC = 2 * Math.PI * 102; // index.html のリングの半径に合わせる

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
let state = restoreState(load(KEYS.state, null));
let records = loadRecords();
let syncConf = loadSync();

function restoreState(saved) {
  const base = createState(settings);
  if (!saved || !['work', 'short', 'long'].includes(saved.mode)) return base;
  const running = Boolean(saved.running) && Number.isFinite(saved.endAt);
  return {
    mode: saved.mode,
    running,
    endAt: running ? saved.endAt : null,
    remainingMs: Number.isFinite(saved.remainingMs) && saved.remainingMs >= 0
      ? saved.remainingMs : durationMs(saved.mode, settings),
    completedInCycle: Number.isInteger(saved.completedInCycle) && saved.completedInCycle >= 0
      ? saved.completedInCycle : 0,
  };
}

/** 記録は { ...record, synced?: true } の配列で持つ。旧形式があれば移す。 */
function loadRecords() {
  const raw = load(KEYS.records, null);
  let list = Array.isArray(raw) ? raw.filter(isValidRecord) : [];
  const legacy = load(KEYS.history, null);
  if (legacy) {
    list = mergeRecords(list, migrateHistory(legacy));
    save(KEYS.records, list);
    try { localStorage.removeItem(KEYS.history); } catch { /* 無視 */ }
  }
  return list;
}

function loadSync() {
  const raw = load(KEYS.sync, null) ?? {};
  const code = normalizeCode(raw.code);
  const conf = {
    enabled: raw.enabled !== false,
    code: isValidCode(code) ? code : generateCode(),
    lastSyncAt: Number.isFinite(raw.lastSyncAt) ? raw.lastSyncAt : null,
    // サーバー時刻で、どこまで受け取ったか（差分だけ取るため）
    since: Number.isInteger(raw.since) && raw.since > 0 && raw.code === code ? raw.since : 0,
  };
  save(KEYS.sync, conf);
  return conf;
}

function setState(next) {
  state = next;
  save(KEYS.state, state);
  render();
}

function setRecords(next) {
  records = next;
  save(KEYS.records, records);
  renderStats();
}

// ---------- 要素 ----------
const $ = (id) => document.getElementById(id);
const el = {
  time: $('time'), modeLabel: $('modeLabel'), nextLabel: $('nextLabel'),
  cycle: $('cycle'), cycleText: $('cycleText'), ringBar: $('ringBar'),
  startBtn: $('startBtn'), startText: $('startText'), resetBtn: $('resetBtn'), skipBtn: $('skipBtn'),
  iPlay: document.querySelector('#startBtn .i-play'), iPause: document.querySelector('#startBtn .i-pause'),
  exam: $('exam'), examLead: $('examLead'), examNum: $('examNum'), examUnit: $('examUnit'),
  tabs: [...document.querySelectorAll('.modes button')],
  todayTime: $('todayTime'), todayCount: $('todayCount'),
  weekTime: $('weekTime'), weekCount: $('weekCount'),
  totalTime: $('totalTime'), totalCount: $('totalCount'),
  prevMonth: $('prevMonth'), nextMonth: $('nextMonth'), monthTitle: $('monthTitle'),
  calGrid: $('calGrid'), calSum: $('calSum'), syncStatus: $('syncStatus'),
  recordMenuBtn: $('recordMenuBtn'), recordMenu: $('recordMenu'), openSync: $('openSync'),
  dialog: $('settings'), form: $('settingsForm'), openSettings: $('openSettings'),
  cancelSettings: $('cancelSettings'), testSound: $('testSound'), clearHistory: $('clearHistory'),
  notifyNote: $('notifyNote'),
  syncEnabled: $('syncEnabled'), syncCode: $('syncCode'), copyCode: $('copyCode'),
  joinCode: $('joinCode'), joinBtn: $('joinBtn'), syncNow: $('syncNow'), syncNote: $('syncNote'),
  addStudy: $('addStudy'), pastLine: $('pastLine'), dayManual: $('dayManual'),
  addDialog: $('addDialog'), addForm: $('addForm'), addCancel: $('addCancel'), addError: $('addError'),
  kindNote: $('kindNote'), dayField: $('dayField'), pastBox: $('pastBox'), pastList: $('pastList'),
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

// ---------- 同期 ----------
let syncing = null; // 実行中の同期（Promise）
let syncAgain = false;
let syncError = '';

function saveSync() { save(KEYS.sync, syncConf); }

async function runSync() {
  if (!syncConf.enabled) return;
  if (syncing) { syncAgain = true; return; }
  const code = syncConf.code;
  syncing = (async () => {
    renderSyncStatus('同期中…');
    try {
      const unsynced = records.filter((r) => !r.synced);
      let res = await pushAndPull(code, unsynced, syncConf.since);
      if (code !== syncConf.code) return; // 途中でコードが変わったら結果は捨てる
      const sent = new Set(unsynced.map((r) => r.id));
      const mark = (list) => list.filter(isValidRecord).map((r) => ({ ...r, synced: true }));
      // 送った分は届いたので送信済みにする
      let next = records.map((r) => (sent.has(r.id) ? { ...r, synced: true } : r));
      next = mergeRecords(mark(res.records), next);
      // 数が合わなければ（別の端末で全消去した、など）全件を取り直してそろえる
      const syncedCount = next.filter((r) => r.synced).length;
      if (!res.full && res.total !== null && syncedCount !== res.total) {
        res = await pushAndPull(code, [], 0);
        if (code !== syncConf.code) return;
        const pendingNow = records.filter((r) => !r.synced && !sent.has(r.id));
        next = mergeRecords(mark(res.records), pendingNow);
      } else if (res.full) {
        // 全件が返ってきたときは、サーバーにない送信済みの記録を消す
        const ids = new Set(res.records.map((r) => r.id));
        next = next.filter((r) => !r.synced || ids.has(r.id));
      }
      // 同期中に増えた記録（まだ送っていない）も残す
      next = mergeRecords(next, records.filter((r) => !r.synced && !sent.has(r.id)));
      setRecords(next);
      syncConf.lastSyncAt = Date.now();
      if (res.serverTime) syncConf.since = res.serverTime;
      saveSync();
      syncError = '';
    } catch (err) {
      syncError = err.message || '同期できませんでした';
    }
  })();
  await syncing;
  syncing = null;
  renderSyncStatus();
  if (syncAgain) { syncAgain = false; runSync(); }
}

function fmtDateTime(ms) {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function renderSyncStatus(busyText) {
  let text;
  let err = false;
  if (!syncConf.enabled) text = '同期オフ（この端末だけに保存）';
  else if (busyText) text = busyText;
  else if (syncError) { text = `同期できませんでした：${syncError}（あとで自動でやり直します）`; err = true; }
  else if (syncConf.lastSyncAt) text = `同期済み ${fmtDateTime(syncConf.lastSyncAt)}`;
  else text = 'まだ同期していません';
  const unsent = records.filter((r) => !r.synced).length;
  if (syncConf.enabled && unsent > 0 && !busyText) text += `・未送信 ${unsent} 件`;
  el.syncStatus.textContent = text;
  el.syncStatus.classList.toggle('err', err);
  // メニューを開かなくても、同期のトラブルや未送信は歯車の赤い点で分かるようにする
  el.recordMenuBtn.classList.toggle('alert', err || (syncConf.enabled && unsent > 0 && !busyText));
  el.syncNote.textContent = text;
}

function renderSyncForm() {
  el.syncEnabled.checked = syncConf.enabled;
  el.syncCode.value = formatCode(syncConf.code);
  el.syncNow.disabled = !syncConf.enabled;
  renderSyncStatus();
}

el.syncEnabled.addEventListener('change', () => {
  syncConf.enabled = el.syncEnabled.checked;
  saveSync();
  renderSyncForm();
  if (syncConf.enabled) runSync();
});
el.copyCode.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(formatCode(syncConf.code));
    el.copyCode.textContent = 'コピーしました';
  } catch {
    el.syncCode.select();
    el.copyCode.textContent = '選択しました';
  }
  setTimeout(() => { el.copyCode.textContent = 'コピー'; }, 1500);
});
el.joinBtn.addEventListener('click', () => {
  const code = normalizeCode(el.joinCode.value);
  if (!isValidCode(code)) {
    alert('同期コードの形式が正しくありません。もう一方の端末の設定画面に出ているコードを、そのまま貼り付けてください。');
    return;
  }
  if (code === syncConf.code) { el.joinCode.value = ''; return; }
  if (!confirm('この端末の同期コードを切り替えます。この端末の記録は、切り替え先にまとめて送られます。よろしいですか？')) return;
  syncConf = { enabled: true, code, lastSyncAt: null, since: 0 };
  saveSync();
  // 新しいコードには何も送っていないので、手元の記録はすべて送り直す
  setRecords(records.map(({ synced, ...r }) => r));
  el.joinCode.value = '';
  renderSyncForm();
  runSync();
});
el.syncNow.addEventListener('click', () => runSync());

// ---------- 操作 ----------
function onFinished(result) {
  if (result.finishedWork) {
    setRecords(mergeRecords(records, [makeRecord(new Date(), settings.work)]));
    runSync();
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
  if (el.dialog.open || el.addDialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, button, [role="grid"]')) {
    // ボタンやカレンダーにフォーカスがあるときの Space / Enter はそちらの操作に任せる
    if (e.code === 'Space' || e.key === 'Enter') return;
  }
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
  f.examName.value = settings.examName;
  f.examDate.value = settings.examDate;
  updateNotifyNote();
  renderSyncForm();
}
function openSettings(focusName) {
  fillForm();
  el.dialog.showModal();
  if (focusName) el.form.elements[focusName]?.focus();
}
el.openSettings.addEventListener('click', () => openSettings());
el.exam.addEventListener('click', () => openSettings('examDate'));
el.cancelSettings.addEventListener('click', () => el.dialog.close());
el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!el.form.reportValidity()) return;
  const f = el.form.elements;
  settings = normalizeSettings({
    work: f.work.value, short: f.short.value, long: f.long.value, longEvery: f.longEvery.value,
    autoStartBreaks: f.autoStartBreaks.checked, autoStartWork: f.autoStartWork.checked,
    sound: f.sound.checked, notify: f.notify.checked,
    examName: f.examName.value, examDate: f.examDate.value,
  });
  save(KEYS.settings, settings);
  el.dialog.close();
  renderExam();
  if (settings.notify) askNotifyPermission();
  // 動いていなければ新しい時間で今のモードを満タンにする。動いている回はそのまま続ける。
  if (!state.running) setState(reset(state, settings));
  else render();
});
el.testSound.addEventListener('click', () => { unlockAudio(); chime('work'); });
el.clearHistory.addEventListener('click', async () => {
  const where = syncConf.enabled ? 'この端末とサーバー（同じ同期コードのすべての端末）' : 'この端末';
  if (!confirm(`${where}の作業記録をすべて消します。元に戻せません。よろしいですか？`)) return;
  if (syncConf.enabled) {
    try {
      await clearRemote(syncConf.code);
      syncConf.since = 0;
      saveSync();
    } catch (err) {
      alert(`サーバーの記録を消せませんでした（${err.message}）。通信できる状態でもう一度試してください。`);
      return;
    }
  }
  setRecords([]);
  renderSyncStatus();
});

// ---------- 描画 ----------
function render() {
  const now = Date.now();
  const left = remaining(state, now);
  const total = durationMs(state.mode, settings);
  const text = formatTime(left);

  const paused = !state.running && left < total;
  document.body.dataset.mode = state.mode;
  el.time.textContent = text;
  el.modeLabel.textContent = state.running
    ? { work: '集中しています', short: '休憩中', long: '長い休憩中' }[state.mode]
    : (paused ? '一時停止中' : '準備OK');
  const next = state.mode === 'work' ? nextBreak(state.completedInCycle + 1, settings) : 'work';
  el.nextLabel.textContent = `次は ${LABELS[next]} ${settings[next]}分`;
  el.startText.textContent = state.running ? '一時停止' : (paused ? '再開' : 'スタート');
  // SVG 要素には hidden プロパティがないので、属性で切り替える
  el.iPlay.toggleAttribute('hidden', state.running);
  el.iPause.toggleAttribute('hidden', !state.running);
  el.tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === state.mode)));
  const ratio = total > 0 ? Math.min(1, Math.max(0, left / total)) : 0;
  el.ringBar.style.strokeDashoffset = String(CIRC * (1 - ratio));
  document.title = `${text} ${LABELS[state.mode]} | ポモドーロ`;

  if (el.cycle.childElementCount !== settings.longEvery) {
    el.cycle.replaceChildren(...Array.from({ length: settings.longEvery }, () => document.createElement('span')));
  }
  [...el.cycle.children].forEach((s, i) => s.classList.toggle('done', i < state.completedInCycle));
  el.cycleText.textContent = state.mode === 'long'
    ? `${settings.longEvery}回おつかれさまでした`
    : `長い休憩まで あと ${Math.max(1, settings.longEvery - state.completedInCycle)} 回`;
}

const pomo = (n) => `${n}ポモドーロ`;
const fmtDay = (d) => `${d.getMonth() + 1}月${d.getDate()}日（${WEEKDAYS[d.getDay()]}）`;

function renderExam() {
  const msg = examMessage(settings.examName, settings.examDate, new Date());
  el.exam.classList.toggle('unset', !msg);
  if (!msg) {
    el.examLead.textContent = '試験日を設定する';
    el.examNum.textContent = '';
    el.examUnit.textContent = '';
    el.exam.title = '試験日までのカウントダウンを出す';
    return;
  }
  el.examLead.textContent = msg.lead;
  el.examNum.textContent = msg.num;
  el.examUnit.textContent = msg.unit;
  el.exam.title = `試験日：${settings.examDate}（押すと変更）`;
}

let statsDay = '';
const today0 = new Date();
let viewYear = today0.getFullYear();
let viewMonth = today0.getMonth();
let selectedDay = null; // 選んでいないときは月の合計を出す

function renderStats() {
  const today = new Date();
  statsDay = dayKey(today);
  const daily = byDay(records);

  const t = daily[statsDay] ?? { count: 0, minutes: 0 };
  el.todayTime.textContent = formatDuration(t.minutes);
  el.todayCount.textContent = pomo(t.count);
  const w = lastNDays(daily, today, 7);
  el.weekTime.textContent = formatDuration(w.minutes);
  el.weekCount.textContent = pomo(w.count);
  const all = totals(records);
  el.totalTime.textContent = formatDuration(all.minutes);
  el.totalCount.textContent = pomo(all.count);

  const pastMin = records.filter(isPast).reduce((s, r) => s + r.minutes, 0);
  el.pastLine.hidden = pastMin === 0;
  const pv = document.createElement('span');
  pv.className = 'menu-val';
  pv.textContent = formatDuration(pastMin);
  el.pastLine.replaceChildren('これまでの分', pv);

  renderCalendar(daily, today);
  renderSyncStatus();
  renderExam();
}

function renderCalendar(daily, today) {
  el.monthTitle.textContent = `${viewYear}年${viewMonth + 1}月`;
  const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
  el.nextMonth.disabled = isCurrentMonth;

  const todayKey = dayKey(today);
  let mCount = 0;
  let mMinutes = 0;
  let mDays = 0;
  const cells = monthGrid(viewYear, viewMonth).map((d) => {
    if (!d) {
      const blank = document.createElement('div');
      blank.className = 'cal-blank';
      return blank;
    }
    const key = dayKey(d);
    const v = daily[key] ?? { count: 0, minutes: 0 };
    if (v.count > 0 || v.minutes > 0) { mCount += v.count; mMinutes += v.minutes; mDays++; }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cal-cell';
    if (key === todayKey) b.classList.add('today');
    if (key > todayKey) b.classList.add('future');
    b.dataset.level = String(level(v.minutes));
    b.dataset.day = key;
    b.setAttribute('role', 'gridcell');
    b.setAttribute('aria-selected', String(key === selectedDay));
    b.setAttribute('aria-label', `${fmtDay(d)} ${pomo(v.count)} ${formatDuration(v.minutes)}`);
    const num = document.createElement('span');
    num.textContent = String(d.getDate());
    const cnt = document.createElement('span');
    cnt.className = 'c';
    cnt.textContent = shortDuration(v.minutes);
    b.append(num, cnt);
    return b;
  });
  el.calGrid.replaceChildren(...cells);

  // 見出しの横に、選んだ日（なければ月の合計）を 1 行で出す
  const sum = (label, minutes, count) => {
    const s = document.createElement('strong');
    s.textContent = formatDuration(minutes);
    el.calSum.replaceChildren(`${label} `, s, count > 0 ? `・${count}ポモ` : '');
  };
  if (selectedDay) {
    const sel = daily[selectedDay] ?? { count: 0, minutes: 0 };
    // 「2日」だと日数に読めるので「12/2」と書く
    sum(`${Number(selectedDay.slice(5, 7))}/${Number(selectedDay.slice(8))}`, sel.minutes, sel.count);
  } else {
    sum('合計', mMinutes, mCount);
  }
  el.calSum.title = `${viewMonth + 1}月：${mDays}日勉強`;
  if (!selectedDay) {
    el.dayManual.replaceChildren();
    return;
  }
  el.dayManual.replaceChildren(...records
    .filter((r) => isManual(r) && !isPast(r) && r.day === selectedDay)
    .map((r) => manualItem(r, '手入力')));
}

/** 手入力の記録 1 件ぶんの行（削除ボタンつき） */
function manualItem(r, tag) {
  const li = document.createElement('li');
  const label = document.createElement('span');
  const t = document.createElement('span');
  t.className = 'tag';
  t.textContent = tag;
  label.append(t, formatDuration(r.minutes));
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'del';
  del.textContent = '削除';
  del.setAttribute('aria-label', `${tag} ${formatDuration(r.minutes)} を削除`);
  del.addEventListener('click', () => removeManual(r.id));
  li.append(label, del);
  return li;
}

async function removeManual(id) {
  const target = records.find((r) => r.id === id);
  if (!target || !isManual(target)) return;
  if (!confirm(`手入力した ${formatDuration(target.minutes)} を削除します。よろしいですか？`)) return;
  // 送信中の記録を消すと、同期の返事で戻ってきてしまうので、同期が終わるのを待つ
  if (syncing) await syncing;
  const now = records.find((r) => r.id === id);
  if (!now) return;
  if (now.synced && syncConf.enabled) {
    try {
      await deleteRemote(syncConf.code, [id]);
    } catch (err) {
      alert(`サーバーの記録を消せませんでした（${err.message}）。通信できる状態でもう一度試してください。`);
      return;
    }
  }
  setRecords(records.filter((r) => r.id !== id));
  if (el.addDialog.open) renderPastList();
  if (now.synced && syncConf.enabled) runSync();
}

// ---------- 勉強時間をあとから追加 ----------
const KIND_NOTES = {
  day: 'その日の勉強時間に足します。カレンダーにも出ます（1日24時間まで）。',
  past: 'このアプリを使う前に勉強した分を、日付なしで累計にだけ足します（1000時間まで）。',
};
function addKind() { return el.addForm.elements.kind.value; }
function renderAddKind() {
  const kind = addKind();
  el.kindNote.textContent = KIND_NOTES[kind];
  el.dayField.hidden = kind !== 'day';
  el.addForm.elements.hours.max = kind === 'past' ? '1000' : '24';
  el.addError.textContent = '';
  renderPastList();
}
function renderPastList() {
  const past = records.filter(isPast);
  el.pastBox.hidden = addKind() !== 'past' || past.length === 0;
  el.pastList.replaceChildren(...past.map((r) => manualItem(r, `${r.day.replaceAll('-', '/')} に追加`)));
}
function openAdd(kind = 'day') {
  const f = el.addForm.elements;
  el.addForm.reset();
  f.kind.value = kind;
  const today = dayKey(new Date());
  f.day.max = today;
  f.day.value = selectedDay && selectedDay <= today ? selectedDay : today;
  renderAddKind();
  el.addDialog.showModal();
  f.hours.focus();
}
// ---------- 記録のメニュー（歯車） ----------
function setMenu(open) {
  el.recordMenu.hidden = !open;
  el.recordMenuBtn.setAttribute('aria-expanded', String(open));
  if (open) el.recordMenu.querySelector('[role="menuitem"]:not([hidden])')?.focus();
}
el.recordMenuBtn.addEventListener('click', () => setMenu(el.recordMenu.hidden));
document.addEventListener('click', (e) => {
  if (!el.recordMenu.hidden && e.target instanceof Node && !el.recordMenu.parentElement.contains(e.target)) setMenu(false);
});
el.recordMenu.addEventListener('keydown', (e) => {
  const items = [...el.recordMenu.querySelectorAll('[role="menuitem"]:not([hidden])')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { setMenu(false); el.recordMenuBtn.focus(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
});
el.addStudy.addEventListener('click', () => { setMenu(false); openAdd('day'); });
el.pastLine.addEventListener('click', () => { setMenu(false); openAdd('past'); });
el.openSync.addEventListener('click', () => { setMenu(false); openSettings('syncEnabled'); });
el.addCancel.addEventListener('click', () => el.addDialog.close());
el.addForm.addEventListener('change', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.name === 'kind') renderAddKind();
});
el.addForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = el.addForm.elements;
  const kind = addKind();
  try {
    const minutes = parseManualMinutes(f.hours.value, f.mins.value, kind === 'past');
    let rec;
    if (kind === 'past') {
      rec = makePastRecord(new Date(), minutes);
    } else {
      const day = f.day.value;
      const today = dayKey(new Date());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('日付を選んでください');
      if (day > today) throw new Error('未来の日付には追加できません');
      const already = byDay(records)[day]?.minutes ?? 0;
      if (already + minutes > 1440) {
        throw new Error(`その日の合計が 24 時間を超えます（今は ${formatDuration(already)}）`);
      }
      rec = makeManualRecord(day, minutes);
      // 追加した日をカレンダーで見せる
      const [y, m] = day.split('-').map(Number);
      viewYear = y;
      viewMonth = m - 1;
      selectedDay = day;
    }
    setRecords(mergeRecords(records, [rec]));
    el.addDialog.close();
    runSync();
  } catch (err) {
    el.addError.textContent = err.message;
  }
});

el.calGrid.addEventListener('click', (e) => {
  const cell = e.target instanceof Element ? e.target.closest('.cal-cell') : null;
  if (!cell) return;
  // 同じ日をもう一度押すと選択を外して、月の合計に戻す
  selectedDay = cell.dataset.day === selectedDay ? null : cell.dataset.day;
  renderStats();
});
function moveMonth(delta) {
  const d = new Date(viewYear, viewMonth + delta, 1);
  viewYear = d.getFullYear();
  viewMonth = d.getMonth();
  selectedDay = null;
  renderStats();
}
el.prevMonth.addEventListener('click', () => moveMonth(-1));
el.nextMonth.addEventListener('click', () => moveMonth(1));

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
  if (e.key === KEYS.settings) { settings = normalizeSettings(load(KEYS.settings, DEFAULT_SETTINGS)); renderExam(); }
  if (e.key === KEYS.records) { records = loadRecords(); renderStats(); if (el.addDialog.open) renderPastList(); }
  if (e.key === KEYS.sync) { syncConf = loadSync(); renderSyncForm(); }
  render();
});

renderStats();
loop();
setInterval(loop, 250);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  loop();
  runSync();
});
window.addEventListener('online', () => runSync());
// 未送信があれば 5 分おきにやり直す
setInterval(() => { if (records.some((r) => !r.synced)) runSync(); }, 5 * 60 * 1000);
runSync();
