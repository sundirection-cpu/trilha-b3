// ===== УТИЛИТЫ =====
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const z2 = n => String(n).padStart(2, "0");
const ymd = (d = new Date()) => d.getFullYear() + "-" + z2(d.getMonth() + 1) + "-" + z2(d.getDate());
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((Date.UTC(...b.split("-").map((v, i) => i === 1 ? v - 1 : +v)) - Date.UTC(...a.split("-").map((v, i) => i === 1 ? v - 1 : +v))) / 864e5);
const clone = o => JSON.parse(JSON.stringify(o));
const fmt = (n, d = 2) => Number(n).toLocaleString("pt-BR", {minimumFractionDigits: d, maximumFractionDigits: d});
const brl = n => "R$ " + fmt(n, 2);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const TOTAL_DAYS = 182;
const LBYID = Object.fromEntries(LESSONS.map(l => [l.id, l]));
const lessonNo = id => LESSONS.findIndex(l => l.id === id) + 1;
// чтение в спокойном темпе (около 90 слов в минуту с заметками) и тест
// урок шагами: строка "?? N" в тексте ставит вопрос N из l.q, строка "?? [вопрос, [ответы], верный, почему]" ставит свой вопрос
const QMARK = /^\?\? (.+)$/;
const plain = l => l.body.split("\n").filter(x => !QMARK.test(x.trim())).join("\n");
function parts(l) {
  const out = []; let buf = [];
  for (const raw of l.body.split("\n")) { const m = raw.trim().match(QMARK); if (!m) { buf.push(raw); continue; } const base = /^\d+$/.test(m[1]) ? +m[1] : null; out.push({text: buf.join("\n"), qi: base, q: base == null ? JSON.parse(m[1]) : l.q[base]}); buf = []; }
  if (out.length && buf.join("").trim()) out[out.length - 1].tail = buf.join("\n");
  return out;
}
const lmin = l => Math.max(8, Math.round(plain(l).split(/\s+/).length / 90) + 4);
const sign = (n, d = 2) => (n > 0 ? "+" : "") + fmt(n, d);
const numOf = v => { const s = String(v ?? "").trim().replace(/\s/g, "").replace(",", "."); return s === "" ? NaN : Number(s); };
const word = (n, a, b, c) => { const x = Math.abs(n) % 100, y = x % 10; return x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c; };

// ===== ХРАНИЛИЩЕ: облако (db) + копия на устройстве =====
const LS = "trilha-b3-v1", LSJ = "trilha-b3-j-v1", LSU = "trilha-b3-undo";
const defaults = () => ({boss: {}, start: null, done: {}, quiz: {}, tests: {}, tasks: {}, cards: {}, cardsDay: {}, sim: {n: 0, w: 0, sumR: 0, hist: []}, simDay: {}, act: {}, capital: 10000, risk: 1, chat: [], updatedAt: 0,
  // с версии 2.0
  pace: "self", size: "hour", sim2: {miss: 0, recs: []}, simNow: null, good: {}, skipGood: 0, skipBad: 0, row: 0, rowBest: 0, warm: {}, err: {}, fixed: 0, proj: {}, skipW: {}, review: {}, sprint: null, sprints: 0, plan: null,
  // с версии 2.2
  steps: {}, huntFree: 0, lq: {}});
let storeBad = false;
function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); if (storeBad) { storeBad = false; header(); } return true; } catch (e) { if (!storeBad) { storeBad = true; header(); } return false; } }
let S = Object.assign(defaults(), lsGet(LS) || {});
let J = Object.assign({items: [], updatedAt: 0}, lsGet(LSJ) || {});
let cloud = "local"; // local | connecting | cloud | slow
const refs = {p: null, j: null}, timers = {}, busy = {}, again = {};

function save(kind = "p") {
  const o = kind === "j" ? J : S;
  o.updatedAt = Date.now();
  lsSet(kind === "j" ? LSJ : LS, o);
  clearTimeout(timers[kind]);
  timers[kind] = setTimeout(() => flush(kind), 1200);
  cheer();
}
async function flush(kind) {
  const ref = refs[kind]; if (!ref) return;
  if (busy[kind]) { again[kind] = true; return; }
  busy[kind] = true;
  try { await ref.set(clone(kind === "j" ? J : S)); }
  catch (e) { if (e && (e.code === "invalid_argument" || e.code === "revoked" || e.code === "not_granted")) { cloud = "local"; header(); } }
  busy[kind] = false;
  if (again[kind]) { again[kind] = false; flush(kind); }
}
function typing() { const a = document.activeElement; return a && (a.tagName === "TEXTAREA" || a.tagName === "INPUT"); }
async function initCloud() {
  try {
    if (!window.claude || !window.claude.use) return;
    const [db, user] = await Promise.all([claude.use("db"), claude.use("user")]);
    if (!db || !user) return;
    const id = await user.id(); if (!id) return;
    refs.p = db.doc("data/users/" + id + "/progress");
    refs.j = db.doc("data/users/" + id + "/journal");
    cloud = "connecting"; header();
    const t = setTimeout(() => { if (cloud === "connecting") { cloud = "slow"; header(); } }, 10000);
    const hook = (kind) => (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.metadata.fromCache) { clearTimeout(t); if (cloud !== "cloud") { cloud = "cloud"; header(); } }
      const local = kind === "j" ? J : S;
      if (snap.exists) {
        const r = snap.data(), ru = r.updatedAt || 0;
        if (ru > (local.updatedAt || 0)) {
          if (kind === "j") { J = Object.assign({items: []}, clone(r)); lsSet(LSJ, J); }
          else { S = Object.assign(defaults(), clone(r)); lsSet(LS, S); }
          if (!typing()) render();
        } else if (ru < (local.updatedAt || 0)) flush(kind);
      } else if (!snap.metadata.fromCache && local.updatedAt) flush(kind);
    };
    const onErr = () => { clearTimeout(t); cloud = "local"; header(); };
    refs.p.onSnapshot(hook("p"), onErr);
    refs.j.onSnapshot(hook("j"), onErr);
  } catch (e) { cloud = "local"; header(); }
}

// ===== ДЕНЬ, НЕДЕЛЯ, СЕРИЯ =====
const today = () => ymd();
function ensureStart() { if (!S.start) { S.start = today(); lsSet(LS, S); } }
function dayNo() { const d = diffDays(S.start || today(), today()) + 1; return Math.max(1, d); }
const calWeek = () => Math.min(26, Math.ceil(Math.min(dayNo(), TOTAL_DAYS) / 7));
function phaseOf(w) { return PHASES.find(p => w >= p.w[0] && w <= p.w[1]); }
function touch() { const t = today(); if (!S.act[t]) { S.act[t] = 1; } }
// один пропущенный день в неделю серию не рвёт
function streakFrom(d) {
  let n = 0, rest = 7;
  for (;;) {
    if (S.act[d]) { n++; rest++; }
    else if (rest >= 6 && n && S.act[addDays(d, -1)]) rest = 0;
    else break;
    d = addDays(d, -1);
  }
  return n;
}
function streak() { const t = today(), y = addDays(t, -1); return streakFrom(S.act[t] ? t : S.act[y] ? y : addDays(t, -2)); }
const bestStreak = () => Object.keys(S.act).reduce((m, d) => Math.max(m, streakFrom(d)), 0);
const doneCount = () => LESSONS.filter(l => S.done[l.id]).length;
function nextLesson() { return LESSONS.find(l => !S.done[l.id]); }
const monday = (d = today()) => addDays(d, -((parse(d).getDay() + 6) % 7));

// Где ученик сейчас: по пройденным урокам (свой темп) или по календарю
function position() {
  if (S.pace === "calendar") {
    const d = Math.min(dayNo(), TOTAL_DAYS), w = calWeek(), dow = ((d - 1) % 7) + 1, L = LESSONS.find(l => l.w <= w && !S.done[l.id]);
    return {w, kind: dow <= 5 ? "les" : "close", les: L ? L.id : null};
  }
  const L = nextLesson(), w = L ? L.w : 26, prev = L ? w - 1 : 26;
  const fresh = !L || !LESSONS.some(l => l.w === w && S.done[l.id]);
  if (prev >= 1 && fresh && !S.tests[prev] && !S.skipW[prev]) return {w: prev, kind: "close", les: null};
  return {w, kind: L ? "les" : "free", les: L ? L.id : null};
}
// план дня считается один раз утром, чтобы пункты не прыгали после отметки
function dayBase() { const t = today(); if (!S.plan || S.plan.d !== t) { S.plan = {d: t, ...position()}; lsSet(LS, S); } return S.plan; }
function weekNo() { return dayBase().w; }

// ===== ПЛАН ДНЯ =====
const SIZES = {short: "20 минут", hour: "1 час", full: "Полный день"};
function dayPlan() {
  const P = dayBase(), w = P.w, W = WEEKS[w], t = today(), size = S.size, items = [], full = size === "full", short = size === "short";
  const L = P.les && LBYID[P.les], study = Object.keys(S.act).length;
  if (full) items.push({id: "mkt", t: "Рынок сегодня", d: w < 5 ? "Посмотри, сколько сделали Ibovespa и доллар за день, и одну главную новость на InfoMoney." : "Фьючерсы S&P 500, нефть Brent, железная руда, USD/BRL и 3 новости InfoMoney.", m: 10});
  const bp = bossNow();
  if (bp) items.push({id: "boss", t: "Босс этапа " + bp.n + ". " + bp.t, d: BOSS_N + " вопросов по урокам этапа. Три ошибки, и бой проигран.", m: 6, href: "#boss-" + bp.n});
  if (P.kind === "close") {
    items.push({id: "test", t: "Тест недели " + w, d: "До 10 вопросов по пройденному. Цель — от 80%.", m: 10, href: "#test-" + w, auto: !!S.tests[w] && S.tests[w].d === t});
    if (!short) items.push({id: "proj", t: "Практикум недели " + w, d: W.project, m: full ? 90 : 40});
  }
  if (L) items.push({id: "les", t: "Урок " + lessonNo(L.id) + ". " + L.t, d: "Читай по шагам и отвечай на вопросы. Для зачёта нужно 2 главных ответа из 3.", m: lmin(L), href: "#lesson-" + L.id, auto: !!S.done[L.id]});
  const sp = S.sprint && SPRINTS.find(x => x.id === S.sprint.id);
  if (sp) { const did = S.sprint.days.includes(t); items.push({id: "sprint", t: "Спринт «" + sp.t + "»: день " + Math.min(5, S.sprint.days.length + (did ? 0 : 1)) + " из 5", d: "10 вопросов только по этой теме.", m: 8, href: "#sprint", auto: did}); }
  if (full && P.kind !== "close") items.push({id: "prac", t: "Практика недели", d: W.practice[study % W.practice.length], m: 50});
  const due = cardsDue().length;
  if (due || S.cardsDay[t]) items.push({id: "cards", t: "Карточки терминов", d: due ? "Сейчас к повторению: " + due + "." : "На сегодня все повторены.", m: short ? 5 : 10, href: "#cards", auto: (S.cardsDay[t] || 0) > 0 && due === 0});
  const sn = stepNow();
  if (!huntOpen() && sn) items.push({id: "step", t: "Ступень " + sn.n + ". " + sn.t + ": 5 графиков", d: "Один навык за раз. Перед первым разом идёт мини-урок на 3 минуты.", m: 5, href: "#sim-step", auto: (S.simDay[t] || 0) >= 5});
  const sd = stepsDue()[0];
  if (sd) items.push({id: "srev", t: "Повтор ступени " + sd.n + ". " + sd.t, d: "5 графиков без подсказки. 4 верных, и ступень уходит на более долгий срок.", m: 3, href: "#sim-step"});
  if (warmPool().length || lqDue().length) items.push({id: "warm", t: "Разминка", d: "5 быстрых задач по тому, что ты уже прошёл. Числа каждый раз новые.", m: 5, href: "#sim-warm", auto: !!S.warm[t]});
  const ne = Object.keys(S.err).length;
  if (!short && ne >= 3) items.push({id: "err", t: "Работа над ошибками", d: "Вопросов, где ты ошибся: " + ne + ". Два верных ответа подряд убирают вопрос.", m: 8, href: "#errors"});
  if (!short && huntOpen()) { const n = full ? 10 : 5; items.push({id: "sim", t: "Охота: " + n + " " + word(n, "решение", "решения", "решений"), d: "Поставить ордер или пропустить. Верный пропуск ценится так же, как верный вход.", m: full ? 30 : 15, href: "#sim", auto: (S.simDay[t] || 0) >= n}); }
  if (full) items.push({id: "tutor", t: "Вопросы наставнику", d: "Задай 1–3 вопроса о том, что осталось непонятным.", m: 15, href: "#tutor"});
  if (P.kind === "close" || parse(t).getDay() === 0) items.push({id: "rev", t: "Контроль недели", d: "4 вопроса себе: про правила, а не про деньги.", m: 5, href: "#journal", auto: !!S.review[monday()]});
  if (!short) items.push({id: "jr", t: "Запись в журнал", d: "2–3 предложения: что понял, что непонятно, что дальше.", m: 5, href: "#journal", auto: J.items.some(e => e.date === t)});
  return {w, kind: P.kind, items};
}
// заход: считается от первого нажатия, перерыв больше 20 минут начинает новый
const Sess = {t0: 0, last: 0}, SESS_ENOUGH = 8;
function sessTick() { const n = Date.now(); if (!Sess.t0 || n - Sess.last > 20 * 60000) Sess.t0 = n; Sess.last = n; }
const sessMin = () => Sess.t0 ? Math.floor((Date.now() - Sess.t0) / 60000) : 0;
function taskDone(it) { const k = today(); return !!it.auto || !!(S.tasks[k] && S.tasks[k][it.id]); }

// ===== ОПЫТ, УРОВНИ, ЗНАЧКИ =====
// Опыт считается из самих данных. Награда идёт за учёбу и решения по правилам. За прибыль и число сделок опыта нет.
const RANKS = ["Новичок", "Наблюдатель", "Ученик", "Аналитик", "Охотник", "Тактик", "Риск-менеджер", "Системный трейдер", "Мастер процесса", "Мастер дисциплины"];
const perDay = (o, cap, x) => Object.values(o).reduce((a, n) => a + Math.min(cap, n) * x, 0);
const reviewsDone = () => Object.values(S.review).filter(r => r.a.filter(Boolean).length === 4).length;
function xp() {
  const jd = {}; J.items.forEach(e => { jd[e.date] = (jd[e.date] || 0) + 1; });
  return doneCount() * 50 + Object.keys(S.boss).length * 80 + Object.values(S.tests).reduce((a, t) => a + (t.best >= 80 ? 40 : 15), 0) + Object.keys(S.proj).length * 30 + reviewsDone() * 30 + S.sprints * 60 + S.fixed * 3
    + perDay(S.cardsDay, 20, 1) + perDay(S.warm, 3, 10) + perDay(S.good, 10, 5) + perDay(jd, 2, 5);
}
function level(x = xp()) { let n = 1; while (n < RANKS.length && x >= 75 * n * (n + 1)) n++; const from = 75 * (n - 1) * n, to = n < RANKS.length ? 75 * n * (n + 1) : null; return {n, name: RANKS[n - 1], from, to, pct: to ? Math.round((x - from) / (to - from) * 100) : 100}; }
function badges() {
  const recs = S.sim2.recs, B = (t, d, have, need) => ({t, d, have: Math.min(have, need), need, on: have >= need});
  return [
    B("Первый шаг", "Пройти первый урок.", doneCount(), 1),
    B("Неделя в ритме", "Серия в 7 дней. Один выходной в неделю её не рвёт.", bestStreak(), 7),
    B("Терпение", "10 раз верно пропустить график без сетапа.", S.skipGood, 10),
    B("Холодная голова", "15 решений по правилам подряд.", S.rowBest, 15),
    B("Стоп есть стоп", "10 убыточных сделок довести по плану, не закрывая руками.", recs.filter(r => r.r < 0 && !r.hand).length, 10),
    B("Налоговый щит", "Ответить на 3 из 3 в уроках 8, 9 и 10.", ["l08", "l09", "l10"].filter(k => S.quiz[k] === 3).length, 3),
    B("Быстрый счёт", "Пройти 10 разминок.", Object.values(S.warm).reduce((a, n) => a + n, 0), 10),
    B("Чистый лист", "Исправить 20 ошибок из тестов.", S.fixed, 20),
    B("Честный журнал", "4 раза пройти контроль недели.", reviewsDone(), 4),
    B("Глубина", "Закончить 2 спринта по одной теме.", S.sprints, 2),
    B("Половина пути", "Пройти 26 уроков.", doneCount(), 26),
    B("Вся тропа", "Пройти все 52 урока.", doneCount(), 52)
  ];
}
let seen = null;
function cheer() {
  const x = xp(), l = level(x).n, b = badges().filter(k => k.on).map(k => k.t), old = seen; seen = {x, l, b};
  if (!old || x <= old.x && b.length <= old.b.length) return;
  const nb = b.find(k => !old.b.includes(k));
  toast(l > old.l ? "Новый уровень: " + RANKS[l - 1] : nb ? "Значок: " + nb : "+" + (x - old.x) + " опыта", l > old.l || !!nb);
}
let toastT;
function toast(text, big) { let el = $("#toast"); if (!el) { el = document.createElement("div"); el.id = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); } el.textContent = text; el.className = "show" + (big ? " big" : ""); clearTimeout(toastT); toastT = setTimeout(() => { el.className = ""; }, big ? 3200 : 1600); }

// ===== РАЗМЕТКА УРОКОВ =====
function inline(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*(.+?)\*/g, "<i>$1</i>"); }
function md(src) {
  const out = []; let list = null;
  const flushList = () => { if (list) { out.push("<ul>" + list.join("") + "</ul>"); list = null; } };
  for (const raw of src.trim().split("\n")) {
    const line = raw.trim();
    if (!line) { flushList(); continue; }
    if (line.startsWith("- ")) { (list = list || []).push("<li>" + inline(line.slice(2)) + "</li>"); continue; }
    flushList();
    if (line.startsWith("## ")) out.push("<h3>" + inline(line.slice(3)) + "</h3>");
    else if (line.startsWith("> ")) out.push('<div class="box tip"><span class="lab">Совет</span>' + inline(line.slice(2)) + "</div>");
    else if (line.startsWith("! ")) out.push('<div class="box warn"><span class="lab">Осторожно</span>' + inline(line.slice(2)) + "</div>");
    else if (line.startsWith("§ ")) out.push('<div class="box ex"><span class="lab">Пример</span>' + inline(line.slice(2).replace(/^Пример:\s*/, "")) + "</div>");
    else out.push("<p>" + inline(line) + "</p>");
  }
  flushList();
  return out.join("");
}

// ===== РОУТЕР =====
function route() { return (location.hash || "#today").slice(1); }
const TAB = r => /^(lesson|test|boss)-|^errors|^sprint/.test(r) ? "course" : /^sim/.test(r) ? "sim" : r === "path" || r === "prefs" ? "today" : r;
function render() {
  const r = route(), app = $("#app");
  document.documentElement.classList.add("v3");
  const look = /[?&]look=([abc])/.exec(location.search); if (look) document.documentElement.dataset.look = look[1];
  if (r.startsWith("sim-")) Sim.tab = r.slice(4); else if (r === "sim") Sim.tab = "sim";
  document.querySelectorAll(".nav a").forEach(a => { const on = TAB(r) === a.dataset.tab; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  header();
  if (r.startsWith("lesson-")) app.innerHTML = vLesson(r.slice(7));
  else if (r.startsWith("boss-")) app.innerHTML = vBoss(+r.slice(5));
  else if (r.startsWith("test-")) app.innerHTML = vTest(+r.slice(5));
  else if (r === "errors") app.innerHTML = vErrors();
  else if (r === "sprint") app.innerHTML = vSprint();
  else if (r === "path") app.innerHTML = vPath();
  else if (r === "course") app.innerHTML = vCourse();
  else if (r === "cards") app.innerHTML = vCards();
  else if (/^sim/.test(r)) app.innerHTML = vSim();
  else if (r === "journal") app.innerHTML = vJournal();
  else if (r === "tutor") app.innerHTML = vTutor();
  else if (r === "prefs") app.innerHTML = vPrefs();
  else if (r === "today-old") app.innerHTML = vTodayOld();
  else app.innerHTML = vToday();
  after(r);
}
function header() {
  const st = streak(), c = storeBad ? '<span class="dn">память полна, прогресс не сохраняется</span>' : {local: "", connecting: " · подключаюсь…", cloud: " · в облаке", slow: " · облако не отвечает"}[cloud];
  $("#tick").innerHTML = storeBad ? c : `УР <b>${level().n}</b> · <span class="${st ? "up" : ""}">серия ${st}</span>${c}`;
}
window.addEventListener("hashchange", () => { if (Sim.play) simPause(); render(); window.scrollTo(0, 0); });

// ===== СЕГОДНЯ =====
function todayAlerts(P) {
  let alert = "";
  if (storeBad) alert += `<div class="alert warn"><b>Прогресс не сохраняется.</b> На устройстве кончилась память для приложения. Сохрани копию в файл: <a href="#prefs">Настройки</a>.</div>`;
  if (lsGet(LS + "-hello") !== 3 && doneCount() > 0) alert += `<div class="alert ok"><b>Вышла версия 2.2.</b> Твой прогресс на месте. Уроки теперь идут короткими шагами с вопросами. В тренажёре появились ступени на графиках, а пройденное возвращается на повтор через 2, 7 и 21 день. В конце каждого этапа тебя ждёт босс. <button class="btn sm ghost" id="helloOk" style="margin-top:8px">Понятно</button></div>`;
  if (S.pace === "calendar" && P.w > (nextLesson() || {w: 27}).w) alert += `<div class="alert gold">По календарю сейчас неделя ${P.w}, а уроки пройдены до недели ${nextLesson().w}. Догонять всё сразу не нужно. <button class="btn sm ghost" data-pace="self" style="margin-top:8px">Перейти на свой темп</button></div>`;
  return alert;
}
function todayRows(P) {
  const rows = P.items.map(it => {
    const on = taskDone(it);
    return `<div class="task ${on ? "done" : ""}">
      <button class="chk ${on ? "on" : ""}" data-task="${it.id}" aria-label="Отметить: ${esc(it.t)}" aria-pressed="${on}" ${it.auto ? "disabled" : ""}>${on ? "✓" : ""}</button>
      <div class="grow"><div class="ttl">${esc(it.t)}</div><div class="desc">${esc(it.d)}</div>${it.href ? `<a class="go" href="${it.href}">Открыть →</a>` : ""}</div>
      <div class="mins">${it.m} мин</div></div>`;
  }).join("");
  return rows;
}
// ===== СЕГОДНЯ, новый вид: дела дня стоят свечами на растущем графике, следующее дело жёлтое =====
const SHORT = {les: "Урок", cards: "Карточки", step: "Ступень", srev: "Повтор", warm: "Разминка", boss: "Босс", test: "Тест", err: "Ошибки", sim: "Охота", jr: "Журнал", rev: "Контроль", sprint: "Спринт", mkt: "Рынок", proj: "Практикум", prac: "Практика", tutor: "Наставник"};
function vToday() {
  const P = dayPlan(), ph = phaseOf(P.w), its = P.items, done = its.filter(taskDone).length, all = done === its.length;
  const rest = its.filter(i => !taskDone(i)), left = rest.reduce((a, b) => a + b.m, 0), nx = rest.find(i => i.href), mins = sessMin(), enough = !all && mins >= SESS_ENOUGH && done > 0;
  const x = xp(), lv = level(x), tot = its.reduce((a, b) => a + Math.max(b.m, 6), 0);
  let acc = 0;
  const candles = its.map(it => { const h = Math.max(it.m, 6) / tot * 78, b = 8 + acc; acc += h; const on = taskDone(it), cls = on ? "done" : it === nx ? "next" : "", tag = it.href ? "a" : "div";
    return `<${tag} class="cnd ${cls}" ${it.href ? `href="${it.href}"` : ""} aria-label="${esc(it.t)}, ${it.m} мин${on ? ", сделано" : ""}"><span class="cndbox"><i style="bottom:${b.toFixed(1)}%;height:${h.toFixed(1)}%"></i></span><b>${SHORT[it.id] || esc(it.t)}</b><small>${on ? "сделано" : it.m + " мин"}</small></${tag}>`; }).join("");
  const title = all ? "На сегодня всё сделано" : enough ? `Заход сделан: ${mins} ${word(mins, "минута", "минуты", "минут")}` : done ? `${word(rest.length, "Осталось", "Осталось", "Осталось")} ${rest.length} ${word(rest.length, "дело", "дела", "дел")}, около ${left} минут` : `Сегодня ${its.length} ${word(its.length, "дело", "дела", "дел")}, около ${left} минут`;
  const sub = all ? "Можно закрывать приложение. Завтра будет новый план." : enough ? "Можно закрывать приложение. Остальное подождёт." : `Этап ${ph.n}, неделя ${P.w}. ${esc(WEEKS[P.w].t)}`;
  const btn = all ? (nextLesson() ? `<button class="go2 quiet" id="moreLesson">Взять ещё один урок</button>` : "") : !nx ? "" : enough ? `<a class="go2 quiet" href="${nx.href}">Ещё один шаг: ${esc(nx.t)}</a>` : `<a class="go2" href="${nx.href}"><span>Дальше</span><small>${esc(nx.t)}, ${nx.m} мин</small></a>`;
  return `<div class="t2">
  <div class="t2head"><h1>${title}</h1><p>${sub}</p>${btn}</div>
  <div class="t2chart" style="--n:${its.length}">${candles}</div>
  </div>
  ${todayAlerts(P)}
  <a class="t2lvl" href="#path"><span><b>${lv.name}</b>, уровень ${lv.n}</span><span class="bar"><i style="width:${lv.pct}%"></i></span><span>${x}${lv.to ? " из " + lv.to : ""} опыта</span></a>
  <details class="card plan"><summary><h2>План списком</h2><span class="pill">${done} из ${its.length}</span></summary><div class="row" style="justify-content:flex-end;margin:10px 0">
    <div class="seg">${Object.keys(SIZES).map(k => `<button data-size="${k}" class="${S.size === k ? "on" : ""}" aria-pressed="${S.size === k}">${SIZES[k]}</button>`).join("")}</div></div>
  ${todayRows(P)}
  ${P.kind === "close" && !S.tests[P.w] && S.pace === "self" ? `<button class="btn sm line" id="skipWeek" style="margin-top:10px">Без теста, сразу к новым урокам</button>` : ""}</details>
  <details class="card plan"><summary><h2>Цель этапа и ссылки</h2><span class="pill">курс ${doneCount()} из ${LESSONS.length}</span></summary>
   <div class="stack" style="margin-top:10px"><div>${esc(ph.goal)}</div>
   <div class="row"><a class="btn sm ghost" href="#course">Вся программа</a><a class="btn sm line" href="#prefs">Настройки</a></div>
   <div class="chips">
    <a class="chip" target="_blank" rel="noopener" href="https://www.infomoney.com.br/mercados/">InfoMoney</a>
    <a class="chip" target="_blank" rel="noopener" href="https://br.tradingview.com/symbols/BMFBOVESPA-IBOV/">Ibovespa в TradingView</a>
    <a class="chip" target="_blank" rel="noopener" href="https://br.investing.com/economic-calendar/">Календарь событий</a>
    <a class="chip" target="_blank" rel="noopener" href="https://statusinvest.com.br/">Status Invest</a>
    <a class="chip" target="_blank" rel="noopener" href="https://www.bcb.gov.br/">Banco Central</a>
    <a class="chip" target="_blank" rel="noopener" href="https://www.b3.com.br/">B3</a>
   </div>
   <div class="small muted">Приложение учит, а не советует, что покупать. Решения о сделках и налогах — твои; налоговые вопросы сверяй с контадором.</div></div></details>`;
}
function vTodayOld() {
  const P = dayPlan(), ph = phaseOf(P.w), done = P.items.filter(taskDone).length, all = done === P.items.length;
  const left = P.items.filter(i => !taskDone(i)).reduce((a, b) => a + b.m, 0), pct = Math.round(doneCount() / LESSONS.length * 100), x = xp(), lv = level(x);
  const alert = todayAlerts(P), rows = todayRows(P);
  const kind = {les: "Новая тема", close: "Закрываем неделю", free: "Уроки пройдены, держим навык"}[P.kind], nb = badges().filter(b => !b.on).sort((a, b) => b.have / b.need - a.have / a.need)[0];
  const nx = P.items.find(i => !taskDone(i) && i.href), mins = sessMin(), enough = mins >= SESS_ENOUGH && done > 0;
  const go = all || !nx ? "" : enough
    ? `<div class="gonext"><div class="enough"><b>Ты занимаешься уже ${mins} ${word(mins, "минуту", "минуты", "минут")}.</b> Заход сделан, можно закрывать приложение. Остальное подождёт.</div><a class="btn sm gobtn2" href="${nx.href}">Ещё один шаг: ${esc(nx.t)}</a></div>`
    : `<div class="gonext"><a class="btn gobtn" href="${nx.href}"><span>Дальше</span><small>${esc(nx.t)} · ${nx.m} мин</small></a></div>`;
  const more = all ? `<div class="alert ok" style="margin-top:12px"><b>План дня выполнен.</b> Можно остановиться. ${nextLesson() ? `<div class="row" style="margin-top:8px"><button class="btn sm ghost" id="moreLesson">Взять ещё один урок</button></div>` : ""}</div>` : "";
  return `
  <section class="hero">
    <canvas id="heroSpark" width="220" height="110" aria-hidden="true"></canvas>
    <div class="eyebrow">Этап ${ph.n} · ${esc(ph.t)} · неделя ${P.w}: ${esc(WEEKS[P.w].t)}</div>
    <h1>${kind}</h1>
    <div class="meta"><span>Сделано ${done} из ${P.items.length}</span><span>${all ? "на сегодня всё" : "осталось около " + left + " мин"}</span></div>
    ${go}
    <div style="margin-top:12px" class="bar"><i style="width:${pct}%"></i></div>
    <div class="small" style="margin-top:6px;opacity:.85">Курс: ${doneCount()} из ${LESSONS.length} уроков · ${pct}%</div>
  </section>
  ${alert}
  <div class="cols"><div class="stack">
  <details class="card plan" ${all || !nx ? "open" : ""}><summary><h2>Весь план на сегодня</h2><span class="pill">${done} из ${P.items.length}</span></summary><div class="row" style="justify-content:flex-end;margin:10px 0">
    <div class="seg">${Object.keys(SIZES).map(k => `<button data-size="${k}" class="${S.size === k ? "on" : ""}" aria-pressed="${S.size === k}">${SIZES[k]}</button>`).join("")}</div></div>
  ${rows}${more}
  ${P.kind === "close" && !S.tests[P.w] && S.pace === "self" ? `<button class="btn sm line" id="skipWeek" style="margin-top:10px">Без теста, сразу к новым урокам</button>` : ""}</details>
  </div><div class="stack">
  <a class="card stack lvl" href="#path"><div class="row" style="justify-content:space-between"><div><div class="eyebrow">Уровень ${lv.n}</div><h2>${lv.name}</h2></div><span class="mono">${x}${lv.to ? " / " + lv.to : ""}</span></div>
    <div class="bar"><i style="width:${lv.pct}%"></i></div>
    <div class="small muted">Опыт дают за учёбу и решения по правилам, а не за прибыль.${nb ? ` Ближайший значок: <b>${esc(nb.t)}</b>, ${nb.have} из ${nb.need}.` : ""}</div></a>
  <section class="card stack"><div class="eyebrow">Цель этапа</div><div>${esc(ph.goal)}</div>
   <div class="row"><a class="btn sm ghost" href="#course">Вся программа</a><a class="btn sm line" href="#prefs">Настройки</a></div></section>
  <section class="card stack"><div class="eyebrow">Полезные ссылки</div>
   <div class="chips">
    <a class="chip" target="_blank" rel="noopener" href="https://www.infomoney.com.br/mercados/">InfoMoney</a>
    <a class="chip" target="_blank" rel="noopener" href="https://br.tradingview.com/symbols/BMFBOVESPA-IBOV/">Ibovespa в TradingView</a>
    <a class="chip" target="_blank" rel="noopener" href="https://br.investing.com/economic-calendar/">Календарь событий</a>
    <a class="chip" target="_blank" rel="noopener" href="https://statusinvest.com.br/">Status Invest</a>
    <a class="chip" target="_blank" rel="noopener" href="https://www.bcb.gov.br/">Banco Central</a>
    <a class="chip" target="_blank" rel="noopener" href="https://www.b3.com.br/">B3</a>
   </div>
   <div class="small muted">Приложение учит, а не советует, что покупать. Решения о сделках и налогах — твои; налоговые вопросы сверяй с контадором.</div>
  </section></div></div>`;
}

// ===== ПУТЬ: уровень и значки =====
function vPath() {
  const x = xp(), lv = level(x), bs = badges(), st = streak();
  return `<div class="stack"><a href="#today" class="small back">← Сегодня</a><h1>Твой путь</h1></div>
  <section class="card stack"><div class="row" style="justify-content:space-between"><div><div class="eyebrow">Уровень ${lv.n} из ${RANKS.length}</div><h2>${lv.name}</h2></div><span class="big">${x}</span></div>
    <div class="bar"><i style="width:${lv.pct}%"></i></div><div class="small muted">${lv.to ? `До уровня «${RANKS[lv.n]}» осталось ${lv.to - x} опыта.` : "Это последний уровень."}</div></section>
  <div class="stats"><div class="stat"><b>${st}</b><span>серия, дней</span></div><div class="stat"><b>${bestStreak()}</b><span>лучшая серия</span></div><div class="stat"><b>${S.row}</b><span>по правилам подряд</span></div><div class="stat"><b>${bs.filter(b => b.on).length}/${bs.length}</b><span>значки</span></div></div>
  <section class="card"><h2 style="margin-bottom:8px">Значки</h2><div class="badges">${bs.map(b => `<div class="badge ${b.on ? "on" : ""}"><span class="mark" aria-hidden="true">${b.on ? "✓" : b.have + "/" + b.need}</span><div><b>${esc(b.t)}</b><div class="small muted">${esc(b.d)}</div></div></div>`).join("")}</div></section>
  <section class="card stack small"><div class="eyebrow">За что дают опыт</div>
    <div class="out"><span>Урок с тестом</span><b>50</b><span>Тест недели от 80%</span><b>40</b><span>Практикум или контроль недели</span><b>30</b><span>Спринт из 5 дней</span><b>60</b><span>Разминка, до 3 в день</span><b>10</b><span>Решение по правилам в «Охоте», до 10 в день</span><b>5</b><span>Запись в журнале, до 2 в день</span><b>5</b><span>Исправленная ошибка</span><b>3</b><span>Карточка, до 20 в день</span><b>1</b></div>
    <div class="muted">За прибыль и за число сделок опыта нет. Дневной предел стоит специально: после него лучше отдохнуть.</div></section>`;
}

// ===== КУРС =====
const SPRINTS = [
  {id: "order", t: "Ордера и расчёты", l: ["l05", "l06", "l07", "l08", "l14"]},
  {id: "tax", t: "Налоги и выплаты", l: ["l08", "l09", "l10", "l24"]},
  {id: "fund", t: "Отчёты и мультипликаторы", l: ["l18", "l19", "l20", "l21", "l22"]},
  {id: "chart", t: "Тренд, уровни, объём", l: ["l25", "l26", "l27", "l28", "l29", "l34"]},
  {id: "pattern", t: "Свечи и фигуры", l: ["l30", "l31", "l32", "l33", "l35"]},
  {id: "risk", t: "Риск и размер позиции", l: ["l36", "l37", "l38", "l39", "l40"]},
  {id: "system", t: "Система и проверка", l: ["l43", "l44", "l45", "l46", "l47", "l49"]}
];
function vCourse() {
  const cw = weekNo(), ne = Object.keys(S.err).length;
  return `<div class="stack"><h1>Программа</h1>
  <p class="muted" style="margin:0">52 урока, 6 этапов, 26 учебных недель. ${S.pace === "self" ? "Ты идёшь в своём темпе: следующая неделя начнётся, когда закончишь эту." : "Ты идёшь по календарю от даты начала."}</p></div>
  <section class="card stack"><div class="row" style="justify-content:space-between"><h2>Работа над ошибками</h2><span class="pill ${ne ? "gold" : "ok"}">${ne}</span></div>
    <div class="small muted">${ne ? "Здесь лежат вопросы, где ты ошибся. Два верных ответа подряд убирают вопрос." : "Ошибок в запасе нет. Они появятся, если ошибёшься в тесте."}</div>
    ${ne ? `<a class="btn sm" href="#errors">Разобрать</a>` : ""}</section>
  <section class="card stack"><h2>Спринт по одной теме</h2><div class="small muted">Выбери тему и 5 дней отвечай на вопросы только по ней. Дни не обязаны идти подряд.</div>
    <div class="chips">${SPRINTS.map(s => `<button class="chip ${S.sprint && S.sprint.id === s.id ? "on" : ""}" data-sprint="${s.id}">${esc(s.t)}${S.sprint && S.sprint.id === s.id ? " · " + S.sprint.days.length + "/5" : ""}</button>`).join("")}</div>
    <div id="sprintMsg"></div>
    ${S.sprint ? `<div class="row"><a class="btn sm" href="#sprint">Продолжить спринт</a><button class="btn sm line" id="sprintStop">Закончить раньше</button></div>` : ""}</section>` +
  PHASES.map(p => `<section class="phase">
    <div class="phase-h"><span class="phase-n">${p.n}</span><div><h2>${esc(p.t)}</h2><div class="small muted">Недели ${p.w[0]}–${p.w[1]} · ${esc(p.goal)}</div></div>${S.boss[p.n] ? `<span class="pill ok">босс побеждён</span>` : bossReady(p) ? `<a class="btn sm" href="#boss-${p.n}">Босс этапа</a>` : ""}</div>
    ${Array.from({length: p.w[1] - p.w[0] + 1}, (_, i) => p.w[0] + i).map(w => {
      const ls = LESSONS.filter(l => l.w === w), dn = ls.filter(l => S.done[l.id]).length, tst = S.tests[w];
      return `<details class="week ${w === cw ? "cur" : ""}" ${w === cw ? "open" : ""}>
        <summary><span class="wn">НЕД ${w}</span><span class="grow"><b>${esc(WEEKS[w].t)}</b></span>
        ${tst ? `<span class="pill ${tst.best >= 80 ? "ok" : "gold"}">тест ${tst.best}%</span>` : ""}<span class="pill ${dn === ls.length ? "ok" : ""}">${dn}/${ls.length}</span></summary>
        ${ls.map(l => `<a class="lrow" href="#lesson-${l.id}"><span class="dot ${S.done[l.id] ? "on" : ""}"></span><span class="grow">${lessonNo(l.id)}. ${esc(l.t)}</span><span class="mins">${lmin(l)} мин</span></a>`).join("")}
        <a class="lrow" href="#test-${w}"><span class="dot ${tst ? "on" : ""}"></span><span class="grow"><b>Тест недели ${w}</b></span><span class="mins">до 10 вопр.</span></a>
      </details>`;
    }).join("")}
  </section>`).join("");
}

// ===== ВОПРОСЫ: общий механизм для урока, теста недели, ошибок и спринта =====
let run = null; // {kind, w, qs: [{l, qi, q, ord}], ans: {}}
const mkQ = (l, qi) => ({l, qi, q: l.q[qi], ord: shuffle(l.q[qi][1].map((_, i) => i))});
function qHtml(showLesson) {
  return run.qs.map((p, i) => `<div class="q">${showLesson ? `<div class="eyebrow">урок ${lessonNo(p.l.id)}</div>` : ""}<div class="ttl">${i + 1}. ${esc(p.q[0])}</div>
    ${p.ord.map(o => `<button class="opt" data-q="${i}" data-o="${o}">${esc(p.q[1][o])}</button>`).join("")}<div class="expl" id="ex${i}" role="status" hidden></div></div>`).join("");
}
function note(p, ok) { const k = p.l.id + ":" + p.qi; if (!ok) S.err[k] = 0; else if (k in S.err) { if (++S.err[k] >= 2) { delete S.err[k]; S.fixed++; } } }
function answer(i, o) {
  const p = run.qs[i]; if (!p || run.ans[i] != null) return;
  run.ans[i] = o; const ok = o === p.q[2]; note(p, ok); touch(); save();
  document.querySelectorAll(`.opt[data-q="${i}"]`).forEach(b => { b.disabled = true; const x = +b.dataset.o; if (x === p.q[2]) b.classList.add("right"); else if (x === o) b.classList.add("wrong"); });
  const ex = $("#ex" + i); ex.hidden = false; ex.textContent = (ok ? "Верно. " : "Неверно. ") + p.q[3];
  if (Object.keys(run.ans).length === run.qs.length) finish();
}
function finish() {
  const ok = run.qs.filter((p, i) => run.ans[i] === p.q[2]).length, n = run.qs.length, pct = Math.round(ok / n * 100);
  const wrong = [...new Set(run.qs.filter((p, i) => run.ans[i] !== p.q[2]).map(p => p.l.id))];
  const links = wrong.length ? `<div class="chips" style="margin-top:8px">${wrong.map(id => `<a class="chip" href="#lesson-${id}">${lessonNo(id)}. ${esc(LBYID[id].t)}</a>`).join("")}</div>` : "";
  let html;
  if (run.kind === "lesson") {
    const L = run.qs[0].l; S.quiz[L.id] = Math.max(S.quiz[L.id] || 0, ok);
    if (ok >= 2) { const was = S.done[L.id]; if (!was) S.done[L.id] = today(); const nl = nextLesson(); html = `<div class="alert ok"><b>${ok} из 3, урок пройден.</b> ${was ? "" : "Новые термины добавлены в карточки."}<div class="row" style="margin-top:8px"><a class="btn sm ghost" href="#today">К плану дня</a>${nl ? `<a class="btn sm line" href="#lesson-${nl.id}">Следующий урок</a>` : ""}</div></div>`; }
    else html = `<div class="alert warn"><b>${ok} из 3.</b> Перечитай урок и попробуй снова. <button class="btn sm ghost" data-again="1">Пройти заново</button></div>`;
    $("#qscore").textContent = "лучший: " + S.quiz[L.id] + "/3";
  } else if (run.kind === "test") {
    const prev = S.tests[run.w]; S.tests[run.w] = {best: Math.max(prev ? prev.best : 0, pct), last: pct, d: today()};
    html = `<div class="alert ${pct >= 80 ? "ok" : "warn"}"><b>${pct}%.</b> ${pct >= 80 ? "Неделя закрыта." : "Это ниже 80%. Дальше идти можно, а эти уроки стоит повторить:"}${links}<div class="row" style="margin-top:10px"><a class="btn sm ghost" href="#today">К плану дня</a><button class="btn sm line" data-again="1">Новый тест</button></div></div>`;
  } else if (run.kind === "sprint") {
    if (S.sprint && !S.sprint.days.includes(today())) S.sprint.days.push(today());
    const fin = S.sprint && S.sprint.days.length >= 5; if (fin) { S.sprints++; S.sprint = null; }
    html = `<div class="alert ${pct >= 80 ? "ok" : "gold"}"><b>${ok} из ${n}.</b> ${fin ? "Спринт закончен. Можно выбрать новую тему." : "День спринта засчитан."}${links}<div class="row" style="margin-top:10px"><a class="btn sm ghost" href="${fin ? "#course" : "#today"}">Дальше</a></div></div>`;
  } else html = `<div class="alert ${pct >= 80 ? "ok" : "gold"}"><b>${ok} из ${n}.</b> В запасе осталось ошибок: ${Object.keys(S.err).length}.${links}<div class="row" style="margin-top:10px"><button class="btn sm ghost" data-again="1">Ещё раз</button></div></div>`;
  save(); header(); $("#qres").innerHTML = `<div style="margin-top:12px">${html}</div>`;
}
const quizPage = (title, text, body) => `<div class="stack"><a href="#course" class="small back">← Программа</a><h1>${title}</h1><p class="muted" style="margin:0">${text}</p></div><section class="card">${body}<div id="qres"></div></section>`;

// ===== БОСС ЭТАПА: 12 вопросов по урокам этапа, три ошибки заканчивают бой =====
const BOSS_N = 12, BOSS_LIVES = 3;
let Boss = {n: 0};
const phaseLessons = p => LESSONS.filter(l => l.w >= p.w[0] && l.w <= p.w[1]);
const bossReady = p => phaseLessons(p).every(l => S.done[l.id]);
const bossNow = () => PHASES.find(p => !S.boss[p.n] && bossReady(p));
function bossStart(p) { Boss = {n: p.n, i: 0, ans: null, miss: 0, qs: shuffle(phaseLessons(p).flatMap(l => l.q.map((_, k) => mkQ(l, k)))).slice(0, BOSS_N)}; }
function bossAns(o) {
  const q = Boss.qs[Boss.i]; if (!q || Boss.ans != null) return;
  Boss.ans = o; const ok = o === q.q[2]; note(q, ok); if (!ok) Boss.miss++;
  if (Boss.miss < BOSS_LIVES && Boss.i === Boss.qs.length - 1 && !S.boss[Boss.n]) { S.boss[Boss.n] = today(); toast("Босс этапа " + Boss.n + " побеждён", true); }
  touch(); save(); render();
}
function vBoss(n) {
  const p = PHASES.find(x => x.n === n); if (!p) return `<p>Нет такого этапа. <a href="#course">К программе</a></p>`;
  const head = `<div class="stack"><a href="#course" class="small back">← Программа</a><div class="eyebrow">Этап ${p.n} · ${esc(p.t)}</div><h1>Босс этапа</h1></div>`;
  if (!bossReady(p)) { const left = phaseLessons(p).filter(l => !S.done[l.id]).length; return head + `<section class="card stack"><p style="margin:0">Босс выйдет, когда пройдёшь все уроки этапа. Осталось уроков: ${left}.</p><a class="btn" href="#today">К плану дня</a></section>`; }
  if (Boss.n !== n) bossStart(p);
  const N = Boss.qs.length, dead = Boss.miss >= BOSS_LIVES, won = !dead && Boss.i >= N, hp = N - Math.min(N, Boss.i + (Boss.ans != null && !dead ? 1 : 0));
  const bar = `<section class="card stack bossbar"><div class="row" style="justify-content:space-between"><div class="eyebrow">Силы босса: ${Math.max(0, hp)} из ${N}</div><div class="lives" aria-label="Осталось ошибок: ${BOSS_LIVES - Boss.miss}">${Array.from({length: BOSS_LIVES}, (_, i) => `<i class="${i < BOSS_LIVES - Boss.miss ? "on" : ""}"></i>`).join("")}</div></div><div class="bar"><i style="width:${Math.max(0, hp) / N * 100}%"></i></div></section>`;
  if (won) return head + `<section class="card stack"><div class="alert ok"><b>Босс побеждён.</b> Этап ${p.n} закрыт, ошибок: ${Boss.miss} из ${BOSS_LIVES} допустимых.</div><div class="row"><a class="btn" href="#today">К плану дня</a><button class="btn ghost" id="bossAgain">Сразиться ещё раз</button></div></section>`;
  const q = Boss.qs[Boss.i], a = Boss.ans;
  return `${head}${bar}<section class="card"><div class="q"><div class="eyebrow">Вопрос ${Boss.i + 1} из ${N} · урок ${lessonNo(q.l.id)}</div><div class="ttl">${esc(q.q[0])}</div>
    ${q.ord.map(o => `<button class="opt ${a == null ? "" : o === q.q[2] ? "right" : o === a ? "wrong" : ""}" data-boss="${o}" ${a == null ? "" : "disabled"}>${esc(q.q[1][o])}</button>`).join("")}
    ${a == null ? "" : `<div class="expl" role="status">${a === q.q[2] ? "Верно. " : "Неверно. "}${esc(q.q[3])}</div>`}</div>
    ${a == null ? "" : dead ? `<div class="alert warn" style="margin-top:12px"><b>Три ошибки, босс устоял.</b> Вопросы с ошибками ушли в работу над ошибками. Бой можно повторить сразу или завтра.</div><div class="row" style="margin-top:10px"><button class="btn" id="bossAgain">Ещё бой</button><a class="btn ghost" href="#today">К плану дня</a></div>` : `<button class="btn wide" id="bossNext" style="margin-top:12px">${Boss.i + 1 < N ? "Дальше" : "Итог боя"}</button>`}</section>`;
}
let Les = {id: null};
function lesStart(L, full) { Les = {id: L.id, full: !!full, i: 0, ans: null, res: [], ps: parts(L).map(p => ({...p, ord: shuffle(p.q[1].map((_, k) => k))}))}; }
function lesAns(o) {
  const p = Les.ps[Les.i]; if (!p || Les.ans != null) return;
  Les.ans = o; const ok = o === p.q[2]; Les.res[Les.i] = ok;
  if (p.qi != null) note({l: LBYID[Les.id], qi: p.qi}, ok);
  touch(); save(); render();
}
function lesEnd(L) {
  const base = Les.ps.map((p, k) => p.qi != null ? Les.res[k] : null).filter(x => x != null), ok = base.filter(Boolean).length, all = Les.res.filter(Boolean).length, n = Les.ps.length;
  if (!Les.saved) { Les.saved = 1; S.quiz[L.id] = Math.max(S.quiz[L.id] || 0, ok); Les.was = !!S.done[L.id]; if (ok >= 2 && !Les.was) S.done[L.id] = today(); save(); }
  const nl = nextLesson(), miss = Les.ps.filter((p, k) => !Les.res[k]);
  return `<section class="card stack"><div class="eyebrow">Урок ${lessonNo(L.id)} · итог</div><h2>Верно ${all} из ${n}</h2>
    ${ok >= 2 ? `<div class="alert ok"><b>Урок пройден.</b> ${Les.was ? "" : "Новые термины добавлены в карточки."}</div>` : `<div class="alert warn"><b>Пока не зачёт.</b> Из трёх главных вопросов верно ${ok}, нужно 2. Пройди шаги ещё раз.</div>`}
    ${miss.length ? `<div class="small muted">Где ошибся:</div>${miss.map(p => `<div class="expl"><b>${esc(p.q[0])}</b> ${esc(p.q[3])}</div>`).join("")}` : ""}
    <div class="row">${ok >= 2 ? `<a class="btn" href="#today">К плану дня</a>${nl ? `<a class="btn line" href="#lesson-${nl.id}">Следующий урок</a>` : ""}` : `<button class="btn" id="lesAgain">Пройти заново</button>`}<button class="btn ghost" id="lesFull">Весь урок текстом</button></div></section>`;
}
function vLesSteps(L) {
  const n = Les.ps.length, head = `<div class="stack"><a href="#course" class="small back">← Программа</a><h1>${esc(L.t)}</h1></div>`;
  if (Les.i >= n) return head + lesEnd(L);
  const p = Les.ps[Les.i], a = Les.ans;
  return `${head}<div class="lesbar"><div class="eyebrow">Шаг ${Les.i + 1} из ${n}</div><div class="bar"><i style="width:${Math.round(Les.i / n * 100)}%"></i></div></div>
  <article class="card lesson">${md(p.text)}</article>
  <section class="card"><div class="q"><div class="ttl">${esc(p.q[0])}</div>
    ${p.ord.map(o => `<button class="opt ${a == null ? "" : o === p.q[2] ? "right" : o === a ? "wrong" : ""}" data-les="${o}" ${a == null ? "" : "disabled"}>${esc(p.q[1][o])}</button>`).join("")}
    ${a == null ? "" : `<div class="expl" role="status">${a === p.q[2] ? "Верно. " : "Неверно. "}${esc(p.q[3])}</div>`}</div>
    ${a == null ? "" : `${p.tail ? `<div class="lesson" style="margin-top:12px">${md(p.tail)}</div>` : ""}<button class="btn wide" id="lesNext" style="margin-top:12px">${Les.i + 1 < n ? "Дальше" : "Итог урока"}</button>`}</section>
  <div class="row" style="justify-content:center"><button class="btn sm ghost" id="lesFull">Весь урок текстом</button></div>`;
}
function vLesson(id) {
  const L = LBYID[id]; if (!L) return `<p>Урок не найден. <a href="#course">К программе</a></p>`;
  if (Les.id !== id) lesStart(L);
  if (Les.ps.length && !Les.full) return vLesSteps(L);
  const i = LESSONS.indexOf(L), prev = LESSONS[i - 1], next = LESSONS[i + 1];
  run = {kind: "lesson", qs: L.q.map((_, k) => mkQ(L, k)), ans: {}};
  return `<div class="stack">
    <a href="#course" class="small back">← Программа</a>
    <div class="eyebrow">Неделя ${L.w} · урок ${i + 1} из ${LESSONS.length} · ${lmin(L)} мин ${S.done[id] ? '· <span class="pill ok">пройден</span>' : ""}</div>
    <h1>${esc(L.t)}</h1></div>
  ${Les.ps.length ? `<div class="row"><button class="btn sm line" id="lesSteps">Пройти шагами</button></div>` : ""}<article class="card lesson">${md(plain(L))}</article>
  <section class="card"><div class="row" style="justify-content:space-between"><h2>Тест урока</h2><span class="pill" id="qscore">${S.quiz[id] != null ? "лучший: " + S.quiz[id] + "/3" : "2 из 3 — зачёт"}</span></div>
    ${qHtml(false)}<div id="qres"></div></section>
  <section class="card stack"><div class="eyebrow">Разобрать глубже с наставником</div>
    <div class="chips">
      <button class="chip" data-ask="simple">Объясни проще</button>
      <button class="chip" data-ask="example">Пример на реальной акции B3</button>
      <button class="chip" data-ask="drill">Задай мне 3 вопроса</button>
      <button class="chip" data-ask="pt">Термины на португальском</button>
    </div></section>
  <div class="row" style="justify-content:space-between">
    ${prev ? `<a class="btn sm ghost" href="#lesson-${prev.id}" aria-label="Предыдущий урок">← ${lessonNo(prev.id)}</a>` : "<span></span>"}
    ${!S.done[id] ? `<button class="btn sm line" id="markDone">Отметить без теста</button>` : ""}
    ${next ? `<a class="btn sm ghost" href="#lesson-${next.id}" aria-label="Следующий урок">${lessonNo(next.id)} →</a>` : "<span></span>"}
  </div>`;
}
function vTest(w) {
  if (!(w >= 1 && w <= 26)) return `<p>Нет такой недели.</p>`;
  const from = LESSONS.filter(l => l.w === w || (l.w < w && S.done[l.id])), all = k => shuffle(from.filter(k).flatMap(l => l.q.map((_, i) => mkQ(l, i))));
  const recent = all(l => l.w >= w - 1), old = all(l => l.w < w - 1), pick = recent.slice(0, 6); pick.push(...old.slice(0, 10 - pick.length)); if (pick.length < 10) pick.push(...recent.slice(6, 16 - pick.length));
  run = {kind: "test", w, qs: shuffle(pick).slice(0, 10), ans: {}};
  const t = S.tests[w];
  return quizPage("Тест недели " + w, `${esc(WEEKS[w].t)}. Вопросов: ${run.qs.length}. ${t ? "Лучший результат: " + t.best + "%." : "Цель — от 80%."}`, qHtml(true));
}
function vErrors() {
  const qs = shuffle(Object.keys(S.err)).map(k => { const [id, i] = k.split(":"); return LBYID[id] && LBYID[id].q[i] ? mkQ(LBYID[id], +i) : null; }).filter(Boolean).slice(0, 10);
  if (!qs.length) return quizPage("Работа над ошибками", "Ошибок в запасе нет.", `<a class="btn" href="#today">К плану дня</a>`);
  run = {kind: "errors", qs, ans: {}};
  return quizPage("Работа над ошибками", "Два верных ответа подряд убирают вопрос из запаса.", qHtml(true));
}
function vSprint() {
  const s = S.sprint && SPRINTS.find(x => x.id === S.sprint.id);
  if (!s) return quizPage("Спринт", "Сейчас спринта нет.", `<a class="btn" href="#course">Выбрать тему</a>`);
  run = {kind: "sprint", qs: shuffle(s.l.flatMap(id => LBYID[id].q.map((_, i) => mkQ(LBYID[id], i)))).slice(0, 10), ans: {}};
  return quizPage("Спринт: " + s.t, `Сделано дней: ${S.sprint.days.length} из 5. ${S.sprint.days.includes(today()) ? "Сегодняшний день уже засчитан, можно повторить для себя." : ""}`, qHtml(true));
}

// ===== КАРТОЧКИ =====
const INT = [0, 1, 3, 7, 14, 30, 60];
const NEW_PER_DAY = 15;
function unlockedTerms() { return GLOSSARY.filter(g => S.done[g[2]]); }
function cardsDue() {
  const t = today(), u = unlockedTerms();
  const reviews = u.filter(g => S.cards[g[0]] && S.cards[g[0]].due <= t);
  const introduced = Object.values(S.cards).filter(c => c.first === t).length;
  const fresh = u.filter(g => !S.cards[g[0]]).slice(0, Math.max(0, NEW_PER_DAY - introduced));
  return [...reviews, ...fresh];
}
let cardQ = null, cardFlip = false, cardTab = "learn";
function vCards() {
  const u = unlockedTerms();
  if (cardTab === "list") {
    return cardsHead(u) + `<section class="card"><input class="t" id="gq" placeholder="Поиск термина"><div class="gl" id="glist" style="margin-top:8px">${glRows(u, "")}</div></section>`;
  }
  if (!cardQ || !cardQ.length) cardQ = cardsDue();
  if (!u.length) return cardsHead(u) + `<section class="card stack"><h2>Пока пусто</h2><p class="muted" style="margin:0">Карточки открываются после прохождения урока. Пройди первый урок и тест — появятся первые термины.</p><a class="btn" style="text-decoration:none;text-align:center" href="#lesson-l01">Открыть урок 1</a></section>`;
  if (!cardQ.length) return cardsHead(u) + `<section class="card stack"><h2>На сегодня всё</h2><p class="muted" style="margin:0">Все карточки повторены. Следующие появятся по расписанию повторений (1, 3, 7, 14, 30 дней) или после новых уроков.</p></section>`;
  const g = cardQ[0], c = S.cards[g[0]];
  return cardsHead(u) + `
  <div class="flash" id="flash" role="button" tabindex="0" aria-label="Перевернуть карточку">
    <div class="eyebrow">${c ? "повторение · уровень " + c.b : "новый термин"} · урок ${lessonNo(g[2])}</div>
    <div class="term">${esc(g[0])}</div>
    ${cardFlip ? `<div class="def">${esc(g[1])}</div>` : `<div class="muted small">Вспомни значение и нажми, чтобы проверить</div>`}
  </div>
  ${cardFlip ? `<div class="grid3"><button class="btn dn" data-grade="0">Не помню</button><button class="btn ghost" data-grade="1">Помню</button><button class="btn up" data-grade="2">Легко</button></div>` : `<button class="btn" id="flipBtn">Показать ответ</button>`}
  <div class="small muted" style="text-align:center">Осталось: ${cardQ.length}</div>`;
}
function cardsHead(u) {
  return `<div class="stack"><h1>Карточки</h1><div class="row" style="justify-content:space-between">
  <div class="seg"><button data-ctab="learn" class="${cardTab === "learn" ? "on" : ""}">Повторение</button><button data-ctab="list" class="${cardTab === "list" ? "on" : ""}">Словарь</button></div>
  <span class="small muted">${u.length} из ${GLOSSARY.length} терминов открыто</span></div></div>`;
}
function glRows(u, q) {
  q = q.toLowerCase();
  const r = u.filter(g => !q || (g[0] + " " + g[1]).toLowerCase().includes(q));
  return r.length ? r.map(g => `<div><b>${esc(g[0])}</b><div class="small muted">${esc(g[1])}</div></div>`).join("") : `<div class="muted">Ничего не найдено.</div>`;
}
function gradeCard(gr) {
  const g = cardQ.shift(), t = today();
  const c = S.cards[g[0]] || {b: 0, first: t};
  if (gr === 0) { c.b = 0; c.due = t; cardQ.push(g); }
  else { c.b = Math.min(6, c.b + gr); c.due = addDays(t, INT[c.b]); }
  S.cards[g[0]] = c; S.cardsDay[t] = (S.cardsDay[t] || 0) + 1; touch(); save();
  cardFlip = false; render();
}

// ===== ТРЕНАЖЁР =====
// Расчёты сделки лежат в engine.js. Состояние хранится в S.simNow, чтобы открытая сделка не терялась.
const Sim = {tab: "sim", ch: null, play: null};
function simNow() {
  if (!S.simNow || !S.simNow.opt) S.simNow = {...E0(), opt: {stop: "swing", tgt: 2, mode: "plain", ord: "market"}};
  if (!Sim.ch || Sim.ch.seed !== S.simNow.seed) Sim.ch = Engine.chart(S.simNow.seed);
  return S.simNow;
}
const E0 = () => { const h = Engine.hunt(); return {seed: h.seed, cur: h.i, trade: null, ask: null, last: null, judged: -99, hint: false}; };
function newHunt() { simPause(); S.simNow = {...E0(), opt: S.simNow ? S.simNow.opt : {stop: "swing", tgt: 2, mode: "plain", ord: "market"}}; save(); render(); }
function decided(good) { const t = today(); S.simDay[t] = (S.simDay[t] || 0) + 1; if (good) { S.good[t] = (S.good[t] || 0) + 1; S.row++; S.rowBest = Math.max(S.rowBest, S.row); } else S.row = 0; touch(); save(); }
function simStep(k) { const s = simNow(); if (s.cur + k >= Sim.ch.bars.length - 40) return newHunt(); s.cur += k; s.last = null; s.ask = null; save(); render(); }
function simSkip() {
  const s = simNow(), c = Engine.check(Sim.ch.bars, s.cur, s.opt.stop); if (s.cur - s.judged < 10) return;
  s.judged = s.cur; s.ask = null; if (c.ok) S.skipBad++; else S.skipGood++;
  s.last = {kind: "skip", good: !c.ok, rules: c.rules}; decided(!c.ok); render();
}
const ASK = [["trend", "Тренд вверх на дневном и недельном графике?"], ["back", "Есть откат к MM20 от 3 дней и сигнальная свеча?"], ["room", "До прежнего максимума не меньше 2R?"]];
function askTruth(c) { const ok = id => c.rules.find(r => r.id === id).ok; return {trend: ok("trend") && ok("week"), back: ok("back") && ok("pause") && ok("trig"), room: ok("room")}; }
function simOrder() {
  const s = simNow(); if (!s.ask || ASK.some(([k]) => s.ask[k] == null) || s.trade) return;
  const c = Engine.check(Sim.ch.bars, s.cur, s.opt.stop);
  s.trade = Engine.order(Sim.ch.bars, s.cur, s.opt); s.trade.rules = c.rules; s.trade.ask = s.ask; s.trade.truth = askTruth(c); s.ask = null; s.last = null; s.judged = s.cur;
  save(); simPlay();
}
function simPlay() { if (Sim.play) return; Sim.play = setInterval(simTick, 320); render(); }
function simPause() { clearInterval(Sim.play); Sim.play = null; }
function simTick() {
  const s = simNow(), t = s.trade; if (!t) return simPause();
  if (s.cur >= Sim.ch.bars.length - 1) { simPause(); return; }
  s.cur++; Engine.day(Sim.ch.bars, s.cur, t);
  if (t.st === "done" || t.st === "none") simEnd(); else { lsSet(LS, S); render(); }
}
function simEnd() {
  simPause(); const s = simNow(), t = s.trade, good = t.ok && !t.hand;
  if (t.st === "none") S.sim2.miss++;
  else S.sim2.recs.push({d: today(), seed: s.seed, i: t.at, r: Math.round(t.r * 100) / 100, ok: t.ok, hand: !!t.hand, held: t.held, mode: t.opt.mode, ord: t.opt.ord, why: t.why});
  s.last = {kind: t.st === "none" ? "none" : "trade", good, rules: t.rules, ask: t.ask, truth: t.truth, r: t.r, why: t.why, log: t.log, t}; s.trade = null; s.judged = s.cur;
  decided(good); render();
}
function rulesHtml(rules) { return `<ul class="rules">${rules.map(r => `<li class="${r.ok ? "y" : "n"}"><span aria-hidden="true">${r.ok ? "✓" : "✕"}</span>${esc(r.ok ? r.yes : r.no)}</li>`).join("")}</ul>`; }
function simLast(l) {
  let head, cls = l.good ? "ok" : "warn", text = "";
  if (l.kind === "skip") { head = l.good ? "Верный пропуск" : "Сетап был, ты его пропустил"; text = l.good ? "Условия сошлись не все, поэтому сделки нет." : "Пропуск денег не стоит. Посмотри, какие условия сошлись."; if (!l.good) cls = "gold"; }
  else if (l.kind === "none") { head = "Сделки не было"; text = l.why + (l.good ? " Ордер был по правилам." : " Но ордер стоял не по правилам."); cls = l.good ? "ok" : "gold"; }
  else {
    head = sign(l.r) + "R"; text = (l.log && l.log.length > 1 ? l.log.join(" ") : l.why) + " ";
    text += l.t.hand ? "Ты вышел не по плану, поэтому решение не засчитано." : l.good ? (l.r < 0 ? "Вход был по правилам. Убыток по плану — обычная часть работы." : "Вход был по правилам.") : l.r > 0 ? "Вход был мимо правил. Прибыль здесь — удача, не закрепляй её." : "Вход был мимо правил.";
    if (!l.good && l.r > 0) cls = "gold";
  }
  const cmp = l.ask ? `<div class="small muted">Твои ответы перед входом: ${ASK.map(([k], i) => `${i + 1} — ${(l.ask[k] === "yes") === l.truth[k] ? "верно" : "ошибка"}`).join(", ")}.</div>` : "";
  return `<div class="alert ${cls} stack" role="status"><div><b>${head}.</b> ${esc(text)}</div>${rulesHtml(l.rules)}${cmp}
    <div class="row"><button class="btn sm" id="newChart">Следующая охота</button><button class="btn sm line" id="next1">Листать дальше</button>${l.kind === "trade" ? `<button class="btn sm line" id="askTrade">Спросить наставника</button>` : ""}</div></div>`;
}
const TABS = [["step", "Ступени"], ["sim", "Охота"], ["warm", "Разминка"], ["calc", "Размер"], ["goal", "Цель"]];
function vSim() {
  if (!TABS.some(t => t[0] === Sim.tab)) Sim.tab = "sim";
  const head = `<div class="stack"><h1>${{step: "Ступени охоты", sim: "Охота за сетапом", warm: "Разминка", calc: "Размер позиции", goal: "Цель в деньгах"}[Sim.tab]}</h1>
    <div class="seg wide">${TABS.map(([k, t]) => `<button data-stab="${k}" class="${Sim.tab === k ? "on" : ""}" aria-pressed="${Sim.tab === k}">${t}</button>`).join("")}</div></div>`;
  if (Sim.tab === "step") return head + vStep();
  if (Sim.tab === "warm") return head + vWarm();
  if (Sim.tab === "sim" && !huntOpen()) return head + `<section class="card stack"><h2>Охота откроется после ступеней</h2><div>В «Охоте» надо проверить сразу шесть условий. Ступени учат их по одному, с мини-уроком перед каждой. Так ты не гадаешь, а знаешь, куда смотреть.</div><div class="row"><a class="btn sm" href="#sim-step">К ступеням</a><button class="btn sm line" id="huntFree">Открыть охоту сейчас</button></div></section>`;
  if (Sim.tab === "calc") return head + vCalc();
  if (Sim.tab === "goal") return head + vGoal();
  const s = simNow(), b = Sim.ch.bars, tr = s.trade, a = Engine.atr(b, s.cur), o = s.opt, pl = Engine.plan(b, s.cur, o.stop);
  const chip = (k, v, t) => `<button class="chip ${o[k] === v ? "on" : ""}" data-opt="${k}" data-v="${v}" aria-pressed="${o[k] === v}">${t}</button>`;
  let panel;
  if (tr) {
    const wait = tr.st === "wait", now = wait ? null : (tr.got + tr.left * b[s.cur].c - tr.entry) / tr.risk;
    panel = `<div class="card stack"><div class="row" style="justify-content:space-between"><b>${wait ? "Ордер ждёт следующего дня" : tr.stuck ? "Стоп-лимит не исполнился" : "Сделка открыта"}</b><span class="pill gold">${wait ? "стоп-покупка" : tr.held + " " + word(tr.held, "день", "дня", "дней")}</span></div>
      <div class="out small"><span>Вход</span><b>${fmt(wait ? tr.trig : tr.entry)}</b><span>Стоп</span><b style="color:var(--down)">${fmt(tr.stop)}</b>${wait ? "" : `<span>${o.mode === "half" ? (tr.half ? "Половина продана на 2R" : "Половина на 2R") : "Цель " + tr.opt.tgt + "R"}</span><b style="color:var(--up)">${fmt(tr.target)}</b><span>Сейчас</span><b>${sign(now)}R</b>`}</div>
      <div class="row"><button class="btn sm ghost" id="${Sim.play ? "pause" : "play"}">${Sim.play ? "Пауза" : "Продолжить"}</button>${wait ? "" : `<button class="btn sm line" id="quit">Закрыть руками</button>`}</div></div>`;
  } else if (s.last) panel = simLast(s.last);
  else if (s.ask) {
    const full = ASK.every(([k]) => s.ask[k] != null), no = ASK.some(([k]) => s.ask[k] === "no");
    panel = `<div class="card stack"><b>Проверка перед входом</b>${ASK.map(([k, t], i) => `<div class="askrow"><span>${i + 1}. ${t}</span><div class="seg"><button data-ans="${k}" data-v="yes" class="${s.ask[k] === "yes" ? "on" : ""}">Да</button><button data-ans="${k}" data-v="no" class="${s.ask[k] === "no" ? "on" : ""}">Нет</button></div></div>`).join("")}
      ${no ? `<div class="alert gold small">Есть ответ «нет». По правилам курса сделки нет, лучше пропустить.</div>` : ""}
      <div class="row"><button class="btn up" id="send" ${full ? "" : "disabled"}>Поставить ордер</button><button class="btn ghost" id="skip">Пропустить</button></div></div>`;
  } else panel = `<div class="card stack">
      <div class="grid2"><button class="btn up" id="buy">Хочу войти</button><button class="btn ghost" id="skip" ${s.cur - s.judged < 10 ? "disabled" : ""}>Пропустить</button></div>
      <div class="row"><button class="btn sm line" id="next1">Свеча →</button><button class="btn sm line" id="next5">+5 свечей</button><button class="btn sm line" id="newChart">Другой график</button><button class="btn sm line" id="hintBtn">${s.hint ? "Скрыть подсказку" : "Подсказка"}</button></div>
      <div class="small muted">Если войти сейчас: стоп-покупка по ${fmt(pl.entry)}, стоп ${fmt(pl.stop)}, риск ${fmt((pl.entry - pl.stop) / pl.entry * 100, 1)}% цены.</div>
      <details><summary class="small">Как ставить стоп и выходить</summary><div class="stack" style="margin-top:10px">
        <div class="optrow"><span>Стоп</span><div class="chips">${chip("stop", "swing", "под минимум 5 дней")}${chip("stop", "atr", "1,5 ATR")}</div></div>
        <div class="optrow"><span>Выход</span><div class="chips">${chip("mode", "plain", "Стоп и цель")}${chip("mode", "half", "Половина на 2R")}</div></div>
        ${o.mode === "plain" ? `<div class="optrow"><span>Цель</span><div class="chips">${chip("tgt", 2, "2R")}${chip("tgt", 3, "3R")}</div></div>` : ""}
        <div class="optrow"><span>Тип стопа</span><div class="chips">${chip("ord", "market", "рыночный")}${chip("ord", "limit", "стоп-лимит, запас 1,5%")}</div></div>
        <div class="small muted">«Половина на 2R»: стоп идёт в ноль после +1,5R, остаток продаём, когда цена закрылась ниже MM20. Любую сделку закрываем через 10 дней, если не было +1R.</div></div></details></div>`;
  const recs = S.sim2.recs, A = Engine.stats(recs.filter(r => r.ok && !r.hand)), B = Engine.stats(recs.filter(r => !r.ok || r.hand)), dec = S.skipGood + S.skipBad;
  const line = (t, x) => `<tr><th>${t}</th><td>${x.n}</td><td>${x.n ? Math.round(x.win * 100) + "%" : "—"}</td><td>${x.n ? sign(x.mean) + (x.half ? " ± " + fmt(x.half) : "") : "—"}</td></tr>`;
  return head + `<p class="muted small" style="margin:0">Реши: войти по правилам урока 44 или пропустить. Графики придуманы компьютером, поэтому результат здесь тренирует навык и ничего не говорит о настоящем рынке.</p>
  <div class="cols simcols"><div class="stack">
  <div class="chartbox"><canvas id="cv" role="img" aria-label="Свечной график ${esc(Sim.ch.tk)}, закрытие ${fmt(b[s.cur].c)}"></canvas>
    <div class="legend"><span>${esc(Sim.ch.tk)} · D1 · синтетика</span><span style="color:var(--ma20)">MM20</span><span style="color:var(--ma50)">MM50</span></div></div>
  <div class="row small mono" style="justify-content:space-between"><span>Закрытие ${fmt(b[s.cur].c)}</span><span>ATR ${fmt(a)}</span><span>№ ${s.seed}</span></div>
  ${s.hint && !tr && !s.last ? `<div class="alert gold small">${esc(hintText(b, s.cur))}</div>` : ""}</div>
  <div class="stack">${panel}
  ${recs.length || dec ? `<div class="card stack"><div class="eyebrow">Твои решения</div>
    <div class="out small"><span>Верных пропусков</span><b>${S.skipGood}</b><span>Пропущенных сетапов</span><b>${S.skipBad}</b><span>Ордеров без исполнения</span><b>${S.sim2.miss}</b><span>Решений по правилам подряд</span><b>${S.row}</b></div>
    ${recs.length ? `<table class="tbl"><thead><tr><th>Сделки</th><td>всего</td><td>в плюс</td><td>средний R</td></tr></thead><tbody>${line("По правилам", A)}${line("Мимо правил", B)}</tbody></table>
    <div class="rlist">${recs.slice(-24).map(r => `<span class="${r.r >= 0 ? "g" : "l"}">${sign(r.r, 1)}</span>`).join("")}</div>
    <div class="small muted">Знак ± показывает, насколько среднее ещё может гулять. Пока он больше самого среднего, вывод делать рано.</div>` : ""}</div>` : ""}
  ${S.sim.n ? `<div class="small muted">Старый тренажёр 1.0: ${S.sim.n} ${word(S.sim.n, "сделка", "сделки", "сделок")}, средний R ${sign(S.sim.sumR / S.sim.n)}. Там были другие правила расчёта, поэтому с новыми не складываем.</div>` : ""}
  </div></div>`;
}
function hintText(b, i) {
  const c = Engine.check(b, i), x = b[i];
  return (c.up ? "Цена выше растущей MM50." : c.down ? "Цена ниже падающей MM50." : "Цена и MM50 не согласны: это переход или боковик.") + " До MM20 " + fmt(Math.abs(x.c - c.m20) / c.a, 1) + " ATR. " + (c.trig ? "Последняя свеча: " + c.trig + "." : "Сигнальной свечи нет.") + " Недельный тренд и место до максимума проверь глазами.";
}
function drawAnat(cv) {
  if (!cv) return;
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const y = p => 34 + (22 - p) / 3 * (H - 86), hw = W / 2;
  [[20, 21.5, "--up", "День вырос"], [21.5, 20, "--down", "День упал"]].forEach(([o, c, cl, cap], k) => {
    const cx = k * hw + 50, top = Math.max(o, c), bot = Math.min(o, c);
    g.strokeStyle = g.fillStyle = col(cl); g.lineWidth = 2; g.beginPath(); g.moveTo(cx, y(22)); g.lineTo(cx, y(19)); g.stroke(); g.fillRect(cx - 13, y(top), 26, y(bot) - y(top));
    g.font = "11px " + col("--f-mono"); g.textBaseline = "middle"; g.fillStyle = col("--muted");
    g.textAlign = "right"; g.fillText("фитиль", cx - 8, y(21.78)); g.fillText("тело", cx - 18, y(20.75)); g.fillText("фитиль", cx - 8, y(19.5));
    g.textAlign = "left"; g.fillStyle = col("--fg"); g.font = "10.5px " + col("--f-mono");
    [[22, "максимум 22,00"], [top, (c > o ? "закрытие " : "открытие ") + "21,50"], [bot, (c > o ? "открытие " : "закрытие ") + "20,00"], [19, "минимум 19,00"]].forEach(([p, t]) => { g.strokeStyle = col("--grid"); g.lineWidth = 1; g.beginPath(); g.moveTo(cx + 14, y(p)); g.lineTo(cx + 22, y(p)); g.stroke(); g.fillText(t, cx + 25, y(p)); });
    g.font = "600 13px " + col("--f-mono"); g.fillStyle = col(cl); g.fillText(cap, cx - 40, H - 20);
  });
}
function drawChart(cv, all, cur, trade, zoom, mark) {
  if (!cv) return;
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const n = zoom || Math.max(30, Math.min(90, Math.floor(W / 6.5))), end = cur, start = Math.max(0, end - n + 1), bars = all.slice(start, end + 1);
  const padR = 52, padT = 26, volH = H * .17, ph = H - padT - volH - 10;
  let hi = Math.max(...bars.map(b => b.h)), lo = Math.min(...bars.map(b => b.l));
  const tr = trade, lines = !tr ? [] : tr.st === "plan" ? [[tr.target, "--up", "цель"], [tr.trig, "--fg", "вход"], [tr.stop, "--down", "стоп"]] : tr.st === "wait" ? [[tr.trig, "--fg", "вход"], [tr.stop, "--down", "стоп"]] : [[tr.entry, "--fg", "вход"], [tr.stop, "--down", "стоп"], [tr.target, "--up", tr.half ? "2R взято" : "цель"]];
  lines.forEach(l => { hi = Math.max(hi, l[0]); lo = Math.min(lo, l[0]); });
  if (mark && mark.n === 5 && tr && tr.target > tr.trig) hi = Math.max(hi, tr.trig + 2 * (tr.trig - tr.stop));
  const pad = (hi - lo) * .06; hi += pad; lo -= pad;
  const y = p => padT + (hi - p) / (hi - lo) * ph, cw = (W - padR) / n, x = i => (i + .5) * cw;
  g.font = "11px " + col("--f-mono"); g.textBaseline = "middle";
  const steps = 5;
  for (let k = 0; k <= steps; k++) { const p = lo + (hi - lo) * k / steps, yy = y(p); g.strokeStyle = col("--grid"); g.lineWidth = 1; g.beginPath(); g.moveTo(0, yy); g.lineTo(W - padR, yy); g.stroke(); g.fillStyle = col("--muted"); g.fillText(fmt(p), W - padR + 6, yy); }
  const vmax = Math.max(...bars.map(b => b.v));
  bars.forEach((b, i) => { const up = b.c >= b.o; g.fillStyle = up ? col("--up") : col("--down"); g.globalAlpha = .28; const vh = b.v / vmax * volH; g.fillRect(x(i) - cw * .35, H - 4 - vh, cw * .7, vh); g.globalAlpha = 1; });
  bars.forEach((b, i) => {
    const up = b.c >= b.o, c = up ? col("--up") : col("--down");
    g.strokeStyle = c; g.lineWidth = 1; g.beginPath(); g.moveTo(x(i), y(b.h)); g.lineTo(x(i), y(b.l)); g.stroke();
    g.fillStyle = c; const top = y(Math.max(b.o, b.c)), bh = Math.max(1, Math.abs(y(b.o) - y(b.c)));
    g.fillRect(x(i) - cw * .35, top, Math.max(1, cw * .7), bh);
  });
  [[20, "--ma20"], [50, "--ma50"]].forEach(([p, c]) => {
    g.strokeStyle = col(c); g.lineWidth = 1.6; g.beginPath(); let st = false;
    bars.forEach((_, i) => { const m = Engine.sma(all, start + i, p); if (m == null) return; if (!st) { g.moveTo(x(i), y(m)); st = true; } else g.lineTo(x(i), y(m)); });
    g.stroke();
  });
  if (tr) {
    const x0 = tr.st === "plan" ? 0 : Math.min(x(Math.max(0, tr.at - start)), W - padR - 46);
    lines.forEach(([p, c, lab]) => {
      g.strokeStyle = col(c); g.setLineDash([4, 3]); g.lineWidth = 1.2; g.beginPath(); g.moveTo(x0, y(p)); g.lineTo(W - padR, y(p)); g.stroke(); g.setLineDash([]);
      g.fillStyle = col(c); g.fillRect(W - padR, y(p) - 8, padR, 16); g.fillStyle = col("--bg"); g.fillText(fmt(p), W - padR + 4, y(p));
      g.fillStyle = col(c); g.fillText(lab, x0 + 4, y(p) - 9);
    });
  }
  const last = bars[bars.length - 1];
  if (mark && bars.length > 2) {
    // подсказка на графике: показывает, куда смотреть в этой ступени
    const li = bars.length - 1, b0 = bars[li], p0 = bars[li - 1], fg = col("--fg"), R = W - padR;
    const tag = (t, xx, yy, right) => { g.font = "600 11px " + col("--f-mono"); const w = g.measureText(t).width + 8, x0 = Math.max(0, right ? xx - w : xx); g.globalAlpha = .92; g.fillStyle = col("--surface"); g.fillRect(x0, yy - 8, w, 16); g.globalAlpha = 1; g.fillStyle = fg; g.textAlign = "left"; g.fillText(t, x0 + 4, yy); };
    const dash = (x1, y1, x2, y2, c) => { g.strokeStyle = c || fg; g.lineWidth = 1.4; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]); };
    if (mark.n === 1) {
      const ts = [["макс. ", b0.h], [b0.c >= b0.o ? "закр. " : "откр. ", Math.max(b0.o, b0.c)], [b0.c >= b0.o ? "откр. " : "закр. ", Math.min(b0.o, b0.c)], ["мин. ", b0.l]].map(([t, p]) => ({t: t + fmt(p), py: y(p), ty: y(p)}));
      ts.forEach((k, j) => { if (j && k.ty < ts[j - 1].ty + 18) k.ty = ts[j - 1].ty + 18; });
      const lx = x(li) - cw * .5 - 12;
      ts.forEach(k => { g.strokeStyle = fg; g.lineWidth = 1; g.beginPath(); g.moveTo(lx, k.ty); g.lineTo(x(li) - cw * .36, k.py); g.stroke(); tag(k.t, lx, k.ty, true); });
    }
    if (mark.n === 2) { const f = Math.max(0, li - 40); if (Engine.sma(all, start + f, 50) != null) { dash(x(f), y(Engine.sma(all, start + f, 50)), x(li), y(Engine.sma(all, start + li, 50))); tag("MM50 за 40 дней", x(f) + 4, y(Engine.sma(all, start + f, 50)) - 12); } }
    if (mark.n === 3) { const m = Engine.sma(all, start + li, 20), bx = x(li) + cw * .5 + 5; g.strokeStyle = fg; g.lineWidth = 2; g.beginPath(); g.moveTo(bx - 4, y(b0.c)); g.lineTo(bx, y(b0.c)); g.lineTo(bx, y(m)); g.lineTo(bx - 4, y(m)); g.stroke(); tag("до MM20 " + fmt(Math.abs(b0.c - m)), x(li) - cw * .6, (y(b0.c) + y(m)) / 2, true); }
    if (mark.n === 4) {
      const x1 = x(li - 1) - cw * .5, x2 = x(li) + cw * .5, y1 = y(Math.max(b0.h, p0.h)) - 5, y2 = y(Math.min(b0.l, p0.l)) + 5;
      g.strokeStyle = fg; g.lineWidth = 1.4; g.setLineDash([5, 4]); g.strokeRect(x1, y1, x2 - x1, y2 - y1); g.setLineDash([]);
      if (mark.a === "engulf") { dash(x1 - 26, y(p0.o), x2, y(p0.o)); dash(x1 - 26, y(p0.c), x2, y(p0.c)); tag("вчерашнее тело", x1 - 28, (y(p0.o) + y(p0.c)) / 2, true); }
      else if (mark.a !== "hammer") { dash(x1 - 26, y(p0.h), x2, y(p0.h)); tag("вчерашний максимум", x1 - 28, y(p0.h), true); }
    }
    if (mark.n === 5 && tr) {
      const r = tr.trig - tr.stop, y2r = y(tr.trig + 2 * r);
      g.globalAlpha = .13; g.fillStyle = col("--down"); g.fillRect(0, y(tr.trig), R, y(tr.stop) - y(tr.trig)); g.globalAlpha = 1; tag("риск 1R", 58, (y(tr.trig) + y(tr.stop)) / 2);
      if (tr.target > tr.trig) { g.globalAlpha = .13; g.fillStyle = col("--up"); g.fillRect(0, y2r, R, y(tr.trig) - y2r); g.globalAlpha = 1; dash(0, y2r, R, y2r, col("--up")); tag("2R от входа", 58, y2r + 11); }
    }
    g.textAlign = "left"; g.font = "11px " + col("--f-mono");
  }
  if (zoom) { const ax = x(bars.length - 1), ay = y(last.h) - 8; g.fillStyle = col("--fg"); g.beginPath(); g.moveTo(ax - 6, ay - 9); g.lineTo(ax + 6, ay - 9); g.lineTo(ax, ay); g.closePath(); g.fill(); }
  if (!tr || tr.st !== "plan") { g.fillStyle = col("--fg"); g.fillRect(W - padR, y(last.c) - 8, padR, 16); g.fillStyle = col("--bg"); g.fillText(fmt(last.c), W - padR + 4, y(last.c)); }
}


// ===== СТУПЕНИ ОХОТЫ: один навык за раз, перед графиками мини-урок =====
const STEPS = [
  {n: 1, t: "Как читать свечу", q: "Что случилось в последний день? Он отмечен стрелкой.", zoom: 16, anat: 1,
   o: {grow: "Цена весь день росла", fall: "Цена весь день падала", lowwick: "Днём цену продавили вниз, но она вернулась", highwick: "Днём цену подняли, но она вернулась"},
   why: {grow: "Тело длинное и зелёное: день открылся внизу свечи и закрылся почти на самом верху.", fall: "Тело длинное и красное: день открылся вверху свечи и закрылся почти в самом низу.", lowwick: "Нижний фитиль длинный, а тело маленькое и наверху. Цена днём уходила вниз, но к закрытию вернулась.", highwick: "Верхний фитиль длинный, а тело маленькое и внизу. Цена днём уходила вверх, но к закрытию вернулась."},
   body: `
Свеча показывает, что случилось с ценой за один день. В ней только настоящие сделки. Заявок, которые стояли и не исполнились, на свече нет.

У каждого дня четыре цены:
- **Открытие** — цена первой сделки дня.
- **Закрытие** — цена последней сделки дня.
- **Максимум** — самая высокая цена сделки за день.
- **Минимум** — самая низкая цена сделки за день.

**Тело** — толстая часть свечи. Оно идёт от открытия до закрытия. Зелёное тело значит, что день закрылся выше, чем открылся. Красное значит, что ниже.

**Фитили** — тонкие линии сверху и снизу. Они показывают, куда цена ходила днём, но не удержалась.

§ Пример: акция открылась по 20,00. Днём она падала до 19,00 и поднималась до 22,00. Закрылась по 21,50. Тело зелёное, от 20,00 до 21,50. Нижний фитиль тянется до 19,00, верхний до 22,00. Эта свеча нарисована ниже слева.

## Как читать
- Длинное зелёное тело: покупатели весь день толкали цену вверх.
- Длинное красное тело: весь день давили продавцы.
- Длинный нижний фитиль: цену продавили вниз, но к концу дня её выкупили обратно.
- Длинный верхний фитиль: цену подняли, но к концу дня её продали обратно.

> Одна свеча почти ничего не решает. Важно, где она появилась. Это будет в следующих ступенях.
`, ex: [[1087813971, 372, "grow"], [538244403, 184, "fall"], [1666797772, 217, "lowwick"], [839125645, 275, "highwick"]]},
  {n: 2, t: "Куда идёт тренд", q: "Куда идёт тренд на этом графике?", o: {up: "Вверх", flat: "Боковик", down: "Вниз"},
   why: {up: "Синяя линия MM50 растёт, и цена держится над ней. Это тренд вверх.", flat: "Синяя линия MM50 почти плоская, и цена ходит рядом с ней. Это боковик.", down: "Синяя линия MM50 падает, и цена держится под ней. Это тренд вниз."},
   body: `
**Тренд** — это направление, в котором цена идёт уже несколько недель.

На графике каждая свеча показывает один день. Зелёная свеча значит, что цена за день выросла. Красная значит, что упала.

Синяя линия называется **MM50**. Это средняя цена за последние 50 дней. Она убирает шум отдельных дней и показывает, куда цена идёт на самом деле.

- Синяя линия идёт вверх, и цена держится над ней. Это **тренд вверх**.
- Синяя линия идёт вниз, и цена держится под ней. Это **тренд вниз**.
- Синяя линия почти плоская, и цена ходит вокруг неё. Это **боковик**: рынок не решил, куда идти.

Проверь себя глазами. В тренде вверх каждый новый верх и каждый новый низ выше прошлого. В тренде вниз они ниже.

> Зачем это тебе. Курс покупает только в тренде вверх. В боковике и в тренде вниз мы ждём и денег не тратим.
`, ex: [[730590806, 291, "up"], [1567024918, 269, "flat"], [536098404, 177, "down"]]},
  {n: 3, t: "Откат или погоня", q: "Тренд вверх. Где сейчас цена?", o: {back: "Откатилась к оранжевой линии", far: "Убежала далеко вверх", below: "Провалилась под оранжевую линию"},
   why: {back: "Цена несколько дней снижалась и подошла к оранжевой MM20. Это откат, здесь готовятся к покупке.", far: "Цена ушла далеко вверх от оранжевой MM20. Покупка здесь будет погоней.", below: "Цена закрылась глубоко под оранжевой MM20. Это уже не отдых, ждём."},
   body: `
В тренде вверх цена не растёт по прямой. Она делает рывок, потом отдыхает и немного снижается. Такое снижение называется **откат**.

Оранжевая линия называется **MM20**. Это средняя цена за последние 20 дней. В сильном тренде откаты часто заканчиваются рядом с ней. Это наблюдение трейдеров, а не закон.

- Цена несколько дней снижалась и подошла к оранжевой линии. Это **откат**. Здесь готовятся к покупке.
- Цена убежала далеко вверх от оранжевой линии. Покупать сейчас значит гнаться за ценой. Это **погоня**.
- Цена провалилась глубоко под оранжевую линию. Это уже не отдых: тренд может ломаться. Мы ждём.

> Зачем это тебе. Стратегия курса покупает откат, а не погоню. Чем ближе цена к оранжевой линии, тем ближе можно поставить стоп и тем меньше ты рискуешь. Стоп — это цена, на которой ты выходишь, если ошибся.
`, ex: [[191076606, 177, "back"], [1031578677, 339, "far"], [1492372407, 375, "below"]]},
  {n: 4, t: "Сигнальная свеча", q: "Какой сигнал дала свеча под стрелкой?", zoom: 16,
   o: {hammer: "Молот", engulf: "Бычье поглощение", above: "Закрытие выше вчерашнего максимума", none: "Сигнала нет"},
   why: {hammer: "Тело маленькое и наверху, нижний фитиль длиннее тела минимум вдвое. Цену продавили вниз, но покупатели её выкупили.", engulf: "Вчера свеча была красная. Сегодня зелёное тело целиком накрыло вчерашнее: покупатели за день отыграли всё падение.", above: "Свеча закрылась выше самой высокой цены вчерашнего дня. Верх её тела стоит над вчерашним верхним фитилём.", none: "Это не молот и не поглощение, и день закрылся ниже вчерашнего максимума. Сигнала нет, ждём следующий день."},
   body: `
Ты нашёл тренд вверх и дождался отката. Покупать сразу рано: цена может падать дальше. Нужен знак, что покупатели вернулись. Такой знак называется **сигнальная свеча**. В уроках её ещё называют триггером.

Курс принимает три вида сигнала:
- **Молот** — тело маленькое и наверху, а нижний фитиль длиннее тела минимум вдвое. Днём цену продавили вниз, но покупатели всё выкупили.
- **Бычье поглощение** — вчера свеча была красная, сегодня зелёная, и её тело целиком накрыло вчерашнее. Покупатели за один день отыграли всё вчерашнее падение.
- **Закрытие выше вчерашнего максимума** — день закрылся выше самой высокой цены вчерашнего дня. Смотри на верхний фитиль вчерашней свечи: верх сегодняшнего тела должен стоять над ним.

Ни одного из трёх нет, значит сигнала нет. Мы ждём следующий день.

## Куда смотреть
Тебе нужны только две свечи: та, что под стрелкой, и соседняя слева. Сначала посмотри на форму свечи под стрелкой, потом сравни её со вчерашней.

> Бывает, что свеча подходит сразу под два вида. Это не важно: сигнал есть. В вопросах этой ступени таких свечей не будет.

! Сигнал работает только на откате в тренде вверх. Тот же молот посреди боковика мы пропускаем. И сигнал ещё не покупка: как входить, расскажет следующая ступень.
`, ex: [[251720741, 305, "hammer"], [495785935, 286, "engulf"], [617996457, 198, "above"], [1187967890, 226, "none"]]},
  {n: 5, t: "Стоп и место до цели", q: "Вход, стоп и цель нарисованы пунктиром. Хватает ли места до цели?", plan: 1, zoom: 46,
   o: {room: "Да, до цели 2R или больше", tight: "Нет, до цели меньше 2R", over: "Нет, вход уже выше цели"},
   why: {room: "От входа до цели минимум вдвое дальше, чем от входа до стопа. Места хватает.", tight: "От входа до цели ближе, чем два расстояния до стопа. Прибыль не окупает риск, пропускаем.", over: "Линия входа стоит выше прошлого максимума. Цели по этому правилу нет, пропускаем."},
   note: (b, i) => { const p = Engine.stepPlan(b, i); if (p.target <= p.entry) return `Вход ${fmt(p.entry)}, а прошлый максимум ${fmt(p.target)}.`; return `Риск: ${fmt(p.entry)} − ${fmt(p.stop)} = ${fmt(p.risk)}. До цели: ${fmt(p.target)} − ${fmt(p.entry)} = ${fmt(p.target - p.entry)}. Это ${fmt(p.room, 1)}R.`; },
   body: `
Сигнальная свеча есть. Перед покупкой ты считаешь три цены. На графиках этой ступени они уже нарисованы пунктиром.

- **Вход** — на 1 цент выше максимума сигнальной свечи. Завтра цена поднялась до этой отметки, значит покупатели продолжают, и ты покупаешь. Не поднялась, значит сделки нет.
- **Стоп** — чуть ниже самого низкого минимума за последние 5 дней. Это цена, на которой ты продаёшь, если ошибся. Цена упала туда, значит откат не закончился.
- **Цель** — самый высокий максимум за последние 40 дней. Туда цена уже доходила, поэтому это честная первая цель.

Расстояние от входа до стопа называется **риск**, или **1R**. Столько ты теряешь на одной акции, если сделка не удалась.

Правило курса: от входа до цели должно быть минимум **2R**. Это вдвое дальше, чем от входа до стопа. Если места меньше, сделку пропускаем, даже когда картинка красивая.

§ Пример: вход 32,61, стоп 31,75. Риск: 32,61 − 31,75 = 0,86. Цель 34,20, до неё 34,20 − 32,61 = 1,59. Делим 1,59 на 0,86 и получаем 1,85R. Это меньше 2R, сделку пропускаем.

## Как прикинуть глазами
Отложи расстояние от линии «вход» до линии «стоп» два раза вверх от входа. Линия «цель» выше этой отметки или на ней, значит места хватает.

> Почему именно 2R. Прибыльная сделка даёт +2R, убыточная −1R. Тогда ты остаёшься при своих уже при одной верной сделке из трёх.
`, ex: [[1752877006, 211, "room"], [2090614884, 185, "tight"], [735406494, 231, "over"]]}
];
const Step = {n: 0, view: "list", q: null, ans: null, just: false};
const stepSt = n => S.steps[n] || {seen: 0, log: "", pass: null};
const stepOpen = n => n === 1 || !!stepSt(n - 1).pass || !!stepSt(n).seen;
const stepNow = () => STEPS.find(s => !s.soon && !stepSt(s.n).pass) || null;
const huntOpen = () => !!(S.huntFree || S.done.l44 || S.sim2.recs.length || S.skipGood + S.skipBad || STEPS.every(s => stepSt(s.n).pass));
const stepTrade = (n, b, i) => { if (!(STEPS[n - 1] || {}).plan) return null; const p = Engine.stepPlan(b, i); return {st: "plan", at: i, trig: p.entry, stop: p.stop, target: p.target}; };
const stepMark = (n, a) => ({n, a: a || null});
const stepWhy = (st, k, b, i) => st.why[k] + (st.note ? " " + st.note(b, i) : "");
// Повтор по интервалам: пройденная ступень возвращается через 2, 7 и 21 день на 5 графиков
const REV = [2, 7, 21];
const stepDue = n => { const st = stepSt(n); return !!(st.pass && st.due && st.due <= today()); };
const stepsDue = () => STEPS.filter(s => stepDue(s.n));
function stepNew() { const q = Engine.stepQ(Step.n); Step.q = {...q, ch: Engine.chart(q.seed)}; Step.ans = null; Step.just = false; Step.rev = stepDue(Step.n); Step.revEnd = null; Step.hint = !Step.rev && !stepSt(Step.n).pass && stepSt(Step.n).log.length < 3; }
function stepGo(n, lesson) { Step.n = n; const st = stepSt(n); Step.view = lesson || !st.seen ? "lesson" : "run"; if (Step.view === "run") stepNew(); render(); window.scrollTo(0, 0); }
const cells = (log, n) => `<div class="cells" role="img" aria-label="Верных ${(log.match(/1/g) || []).length} из ${log.length}, всего нужно ${n}">${Array.from({length: n}, (_, i) => `<i class="${log[i] === "1" ? "ok" : log[i] === "0" ? "no" : ""}"></i>`).join("")}</div>`;
const runOf = log => (log.match(/1*$/) || [""])[0].length;
function stepAns(key) {
  if (Step.ans != null || !Step.q) return; Step.ans = key;
  const good = key === Step.q.a, st = S.steps[Step.n] = {...stepSt(Step.n)};
  if (Step.rev) {
    st.rv = (st.rv || "") + (good ? 1 : 0);
    if (st.rv.length >= 5) {
      const ok = (st.rv.match(/1/g) || []).length; delete st.rv;
      if (ok >= 4) { st.rev = (st.rev || 0) + 1; if (st.rev < REV.length) st.due = addDays(today(), REV[st.rev]); else delete st.due; Step.revEnd = {ok, good: true, next: st.due}; }
      else { st.pass = null; st.log = ""; delete st.due; Step.revEnd = {ok, good: false}; }
      Step.rev = false;
    }
  } else {
    st.log = (st.log + (good ? 1 : 0)).slice(-10); const r = runOf(st.log); if (good && [3, 5, 10].includes(r)) toast(r + " подряд", true);
    if (!st.pass && st.log.length >= 10 && (st.log.match(/1/g) || []).length >= 8) { st.pass = today(); st.rev = 0; st.due = addDays(today(), REV[0]); Step.just = true; if (STEPS.every(s => s.n === Step.n || stepSt(s.n).pass)) S.huntFree = 1; }
  }
  decided(good); render();
}
function vStep() {
  const cur = STEPS.find(s => s.n === Step.n && !s.soon && stepOpen(s.n));
  if (!cur || Step.view === "list") return `<p class="muted small" style="margin:0">Один навык за раз. Перед графиками идёт мини-урок на 3 минуты. Ступень засчитана, когда из последних 10 ответов верных 8.</p>
  <div class="stack">${STEPS.map(s => { const st = stepSt(s.n), open = !s.soon && stepOpen(s.n), ok = (st.log.match(/1/g) || []).length;
    return `<section class="card stack"><div class="row" style="justify-content:space-between"><div><div class="eyebrow">Ступень ${s.n}</div><h2>${esc(s.t)}</h2></div><span class="pill ${st.pass ? "ok" : ""}">${stepDue(s.n) ? "повтор сегодня" : st.pass ? "пройдена" : s.soon ? "скоро" : !open ? "закрыта" : st.log ? "верных " + ok + " из " + st.log.length : "новая"}</span></div>
      ${open ? `<div class="row"><button class="btn sm" data-step="${s.n}">${stepDue(s.n) ? "Повтор: 5 графиков" : st.seen ? "К графикам" : "Начать"}</button>${st.seen ? `<button class="btn sm ghost" data-steples="${s.n}">Мини-урок</button>` : ""}</div>` : `<div class="small muted">${s.soon ? "Эта ступень ещё в работе." : "Откроется после ступени " + (s.n - 1) + "."}</div>`}</section>`; }).join("")}
  <section class="card stack"><div class="eyebrow">Ступень 6</div><h2>Охота на полный сетап</h2><div class="small muted">Все условия сразу: войти или пропустить. ${huntOpen() ? `<a href="#sim">Открыть охоту</a>` : "Откроется после ступеней."}</div></section></div>`;
  if (Step.view === "lesson") return `<div class="eyebrow">Ступень ${cur.n} · мини-урок на 3 минуты</div>
  <article class="card lesson"><h2>${esc(cur.t)}</h2>${md(cur.body)}</article>
  ${cur.anat ? `<section class="card stack"><div class="eyebrow">Из чего состоит свеча</div><div class="chartbox"><canvas class="anat" role="img" aria-label="Две свечи с подписями: открытие, закрытие, максимум, минимум, тело и фитиль"></canvas></div></section>` : ""}
  ${cur.ex.map(([seed, i, k], n) => `<section class="card stack"><div class="eyebrow">Пример ${n + 1} из ${cur.ex.length}</div><div class="chartbox"><canvas class="ex" data-seed="${seed}" data-i="${i}" data-zoom="${cur.zoom || ""}" data-n="${cur.n}" data-k="${k}" role="img" aria-label="Пример графика"></canvas><div class="legend"><span>учебный график</span><span style="color:var(--ma20)">MM20</span><span style="color:var(--ma50)">MM50</span></div></div><div><b>${esc(cur.o[k])}.</b> ${esc(stepWhy(cur, k, Engine.chart(seed).bars, i))}</div></section>`).join("")}
  <div class="row"><button class="btn" id="stepRun">Понял, к графикам</button><button class="btn ghost" id="stepList">Назад</button></div>`;
  if (!Step.q) stepNew();
  const q = Step.q, a = Step.ans, st = stepSt(cur.n), ok = (st.log.match(/1/g) || []).length;
  return `<div class="cols simcols"><div class="stack"><div class="chartbox"><canvas id="cv" role="img" aria-label="График для вопроса"></canvas><div class="legend"><span>${esc(q.ch.tk)} · D1 · синтетика</span><span style="color:var(--ma20)">MM20</span><span style="color:var(--ma50)">MM50</span></div></div></div>
  <section class="card stack"><div class="eyebrow">${Step.rev || Step.revEnd ? `Ступень ${cur.n} · повтор · график ${Step.revEnd ? 5 : (st.rv || "").length + (a == null ? 1 : 0)} из 5 · нужно 4 верных` : `Ступень ${cur.n} · верных ${ok} из 10 · нужно 8${runOf(st.log) >= 2 ? ` · <span class="run">серия ${runOf(st.log)}</span>` : ""}`}</div>
    ${Step.revEnd ? "" : Step.rev ? cells(st.rv || "", 5) : cells(st.log, 10)}<div class="ttl">${esc(cur.q)}</div>
    ${Engine.STEP_KEYS[cur.n].map(k => `<button class="opt ${a == null ? "" : k === q.a ? "right" : k === a ? "wrong" : ""}" data-sa="${k}" ${a == null ? "" : "disabled"}>${esc(cur.o[k])}</button>`).join("")}
    ${a == null ? `${Step.hint ? `<div class="small muted">Первые 3 графика идут с подсказкой: она нарисована на графике. Дальше подсказка появляется после ответа.</div>` : ""}<button class="btn sm ghost" data-steples="${cur.n}">Подсмотреть мини-урок</button>` : `<div class="expl" role="status">${a === q.a ? "Верно. " : "Неверно. "}${esc(stepWhy(cur, q.a, q.ch.bars, q.i))}</div>
      ${Step.revEnd ? `<div class="alert ${Step.revEnd.good ? "ok" : "warn"}"><b>Повтор: ${Step.revEnd.ok} из 5.</b> ${Step.revEnd.good ? (Step.revEnd.next ? "Навык держится. Ступень вернётся " + Step.revEnd.next.split("-").reverse().join(".") + "." : "Три повтора пройдены, ступень закреплена.") : "Навык подзабылся, это нормально. Ступень открыта заново: набери 8 из 10."}</div><div class="row"><button class="btn" id="stepList">К ступеням</button></div>` : Step.just ? `<div class="alert ok"><b>Ступень ${cur.n} пройдена.</b> Она вернётся через 2 дня на короткий повтор. ${STEPS[cur.n] ? "Открыта следующая." : "Открыта охота на полный сетап."}</div><div class="row"><button class="btn" id="stepList">К ступеням</button><button class="btn ghost" id="stepNext">Ещё график</button></div>` : `<div class="row"><button class="btn" id="stepNext">Дальше</button><button class="btn ghost" id="stepList">К ступеням</button></div>`}`}</section></div>`;
}

// ===== РАЗМИНКА =====
let Warm = null;
const pick = a => a[Math.floor(Math.random() * a.length)];
function opts(right, wrong) { const u = [...new Set(wrong.filter(x => x !== right))].slice(0, 3); return shuffle([right, ...u]); }
const GEN = {
  kind() { const [tk, a] = pick([["PETR3", "Обыкновенная акция (ON)"], ["VALE3", "Обыкновенная акция (ON)"], ["PETR4", "Привилегированная акция (PN)"], ["ITUB4", "Привилегированная акция (PN)"], ["TAEE11", "Юнит, ETF или фонд"], ["BOVA11", "Юнит, ETF или фонд"]]);
    return {t: `Что за бумага прячется под тикером ${tk}?`, a, o: ["Обыкновенная акция (ON)", "Привилегированная акция (PN)", "Юнит, ETF или фонд"], why: "Цифра в конце тикера: 3 значит ON, 4 значит PN, 11 значит юнит, ETF или фонд.", l: "l02"}; },
  lot() { const q = pick([130, 150, 230, 270, 340, 410]), tk = pick(["PETR4", "VALE3", "ITUB4"]), a = `${q - q % 100} в ${tk} и ${q % 100} в ${tk}F`;
    return {t: `Ты хочешь купить ${q} акций ${tk}. Как биржа это исполнит?`, a, o: opts(a, [`${q} в ${tk}`, `${q} в ${tk}F`, `${q - q % 100 + 100} в ${tk}`]), why: "На основном рынке покупают по 100 штук. Остаток меньше 100 идёт на дробный рынок, у него в тикере буква F.", l: "l05"}; },
  spread() { const b = pick([21.4, 33.15, 37.1, 12.86]), d = pick([.01, .02, .03, .05]), a = "R$ " + fmt(d);
    return {t: `Лучшая цена покупателей ${fmt(b)}, лучшая цена продавцов ${fmt(b + d)}. Какой спред?`, a, o: opts(a, [.01, .02, .03, .05, .1].map(x => "R$ " + fmt(x))), why: `Спред — это разница между лучшей ценой продавцов и лучшей ценой покупателей: ${fmt(b + d)} − ${fmt(b)} = ${fmt(d)}.`, l: "l06"}; },
  lever() { const k = pick([2, 3, 5]), d = pick([4, 5, 10]), a = k * d + "%";
    return {t: `Ты торгуешь с плечом ${k}:1. Акция упала на ${d}%. Сколько ты потерял от своих денег?`, a, o: opts(a, [d + "%", k * d * 2 + "%", Math.round(d / k) + "%", k + d + "%"]), why: `Плечо умножает и прибыль, и убыток: ${k} × ${d}% = ${a}. Поэтому курс торгует без плеча.`, l: "l13"}; },
  size() { const cap = pick([5000, 10000, 20000, 40000]), rk = pick([.5, 1]), per = pick([.4, .5, .8, 1.25]), en = pick([18, 24, 32, 40]), b = cap * rk / 100, q = Math.floor(b / per + 1e-9);
    return {t: `Капитал ${brl(cap)}, риск ${fmt(rk, 1)}%. Вход ${fmt(en)}, стоп ${fmt(en - per)}. Сколько акций купить без учёта комиссий?`, a: String(q), o: opts(String(q), [q * 2, Math.floor(b / en), Math.floor(q / 2), Math.floor(cap / en)].map(String)), why: `Можно потерять ${brl(b)}. На одной акции теряем ${fmt(per)}. ${fmt(b, 0)} / ${fmt(per)} = ${q}.`, l: "l37"}; },
  rr() { const r = pick([.5, .8, 1.2]), k = pick([1, 1.5, 2, 2.5, 3]), en = pick([20, 28, 35]), a = k >= 2 ? "Да, " + fmt(k, 1) + ":1" : "Нет, только " + fmt(k, 1) + ":1", z = k >= 2 ? "Нет, только " : "Да, ";
    return {t: `Вход ${fmt(en)}, стоп ${fmt(en - r)}, цель ${fmt(en + r * k)}. Подходит ли сделка под правило 2:1?`, a, o: opts(a, [z + fmt(k, 1) + ":1", (k + 1 >= 2 ? "Да, " : "Нет, только ") + fmt(k + 1, 1) + ":1"]), why: `Потенциал ${fmt(r * k)}, риск ${fmt(r)}. Делим одно на другое: ${fmt(k, 1)}.`, l: "l36"}; },
  tax() { const s = pick([14000, 19000, 20000, 24000, 32000]), p = pick([600, 900, 1500, 2000]), a = s <= 20000 ? 0 : p * .15;
    return {t: `За месяц ты продал акций на ${brl(s)}, прибыль ${brl(p)}. Всё свинг, прошлых убытков нет. Какой налог?`, a: brl(a), o: opts(brl(a), [brl(p * .15), brl(p * .2), brl(0), brl(s * .15)]), why: s <= 20000 ? "Продажи не больше R$ 20 000, действует льгота." : "Продажи больше R$ 20 000, поэтому 15% со всей прибыли. Аванс 0,005% потом вычтут.", l: "l09"}; },
  day() { const p = pick([200, 350, 500, 800]); return {t: `Ты купил и продал одну акцию в один день и заработал ${brl(p)}. Других сделок в месяце нет. Какой налог?`, a: brl(p * .2), o: opts(brl(p * .2), [brl(0), brl(p * .15), brl(p * .01)]), why: "Это дейтрейд: 20%, и льготы R$ 20 000 для него нет.", l: "l09"}; },
  win() { const k = pick([1, 2, 3, 4]), a = Math.round(100 / (1 + k)) + "%"; return {t: `Каждая прибыльная сделка даёт +${k}R, убыточная −1R. Сколько прибыльных нужно, чтобы выйти в ноль без учёта комиссий?`, a, o: opts(a, [50, 33, 25, 20, 67].map(x => x + "%")), why: `1 / (1 + ${k}) = ${a}.`, l: "l38"}; },
  exp() { const w = pick([30, 35, 40, 45, 50]), g = pick([1.5, 2, 2.5]), e = w / 100 * g - (1 - w / 100), a = sign(e) + "R"; return {t: `В плюс закрывается ${w}% сделок, в среднем +${fmt(g, 1)}R. Остальные −1R. Какое ожидание на сделку?`, a, o: opts(a, [sign(e + .3) + "R", sign(e - .25) + "R", sign(w / 100 * g) + "R"]), why: `${fmt(w / 100)} × ${fmt(g, 1)} − ${fmt(1 - w / 100)} × 1 = ${sign(e)}.`, l: "l38"}; },
  gap() { const en = pick([31, 42, 27]), r = pick([1, 2]), k = pick([1.5, 2, 2.5]), a = "−" + fmt(k, 1) + "R"; return {t: `Вход ${fmt(en)}, рыночный стоп ${fmt(en - r)}. Утром акция открылась по ${fmt(en - r * k)}. Какой примерно будет результат?`, a, o: opts(a, ["−1,0R", "−" + fmt(k + 1, 1) + "R", "0R"]), why: `Стоп продаст по открытию. Потеря ${fmt(r * k)} при плановом риске ${fmt(r)}.`, l: "l20"}; },
  back() { const d = pick([10, 20, 25, 50]), a = "+" + Math.round(d / (100 - d) * 100) + "%"; return {t: `Счёт просел на ${d}%. Сколько надо заработать, чтобы вернуться к началу?`, a, o: opts(a, ["+" + d + "%", "+" + d * 2 + "%", "+" + Math.round(d * 1.6) + "%", "+" + Math.round(d * .8) + "%"]), why: `Осталось ${100 - d}%. ${d} / ${100 - d} = ${a.slice(1)}.`, l: "l40"}; }
};
function chartQ(kind) {
  if (kind === "setup") { const h = Engine.hunt(), ch = Engine.chart(h.seed), c = Engine.check(ch.bars, h.i), bad = c.rules.filter(r => !r.ok); return {ch, i: h.i, t: "Есть ли здесь полный сетап урока 44?", a: c.ok ? "Да, условия сошлись" : "Нет, пропуск", o: ["Да, условия сошлись", "Нет, пропуск"], why: c.ok ? "Сошлись все 6 условий." : bad.map(r => r.no).join(" "), l: "l44"}; }
  const want = pick(["up", "down"]);
  for (;;) {
    const ch = Engine.chart(1 + Math.floor(Math.random() * 2e9)), i = ch.start + Math.floor(Math.random() * 200), c = Engine.check(ch.bars, i);
    if (!c[want] || Math.abs(ch.bars[i].c - c.m50) < c.a || Math.abs(c.m50 - c.m50p) < .5 * c.a) continue;
    const o = ["Лонг можно искать: цена выше растущей MM50", "Лонг не ищем: цена ниже падающей MM50"]; return {ch, i, t: "Какой контекст на дневном графике?", a: o[want === "up" ? 0 : 1], o, why: want === "up" ? "Цена выше MM50, и сама MM50 растёт." : "Цена ниже MM50, и сама MM50 падает.", l: "l29"};
  }
}
// Задача попадает в разминку только после своего урока или ступени.
const GL = {kind: "l02", lot: "l05", spread: "l06", lever: "l13", tax: "l09", day: "l09", gap: "l20", rr: "l36", size: "l37", win: "l38", exp: "l38", back: "l40"};
function warmPool() {
  const p = Object.keys(GEN).filter(k => S.done[GL[k]]).map(k => () => GEN[k]());
  if (S.done.l29 && !stepSt(2).pass) p.push(() => chartQ("trend"));
  if (S.done.l44) p.push(() => chartQ("setup"));
  STEPS.forEach(s => { if (stepSt(s.n).pass) p.push(() => stepWarm(s.n)); });
  return p;
}
// Вопросы пройденных уроков возвращаются в разминку через 2, 7 и 21 день
const lqSt = id => S.lq[id] || (S.done[id] ? {b: 0, due: addDays(S.done[id], REV[0])} : null);
const lqDue = () => LESSONS.filter(l => { const q = lqSt(l.id); return q && q.due <= today(); }).sort((a, b) => lqSt(a.id).due < lqSt(b.id).due ? -1 : 1);
function lessonWarm(L) { const qi = Math.floor(Math.random() * L.q.length), q = L.q[qi]; return {t: q[0], a: q[1][q[2]], o: shuffle(q[1].slice()), why: q[3], l: L.id, lq: L.id, qi}; }
function lqNote(q, good) { const c = {...lqSt(q.lq)}; if (good) { c.b = Math.min(3, c.b + 1); c.due = addDays(today(), c.b < 3 ? REV[c.b] : 60); } else { c.b = 0; c.due = addDays(today(), 1); S.err[q.lq + ":" + q.qi] = 0; } S.lq[q.lq] = c; }
function stepWarm(n) { const st = STEPS[n - 1], q = Engine.stepQ(n), ch = Engine.chart(q.seed); return {ch, i: q.i, t: st.q, a: st.o[q.a], o: Engine.STEP_KEYS[n].map(k => st.o[k]), why: stepWhy(st, q.a, ch.bars, q.i), l: null, step: n, key: q.a, zoom: st.zoom, trade: stepTrade(n, ch.bars, q.i)}; }
function newWarm() { const p = warmPool(), old = lqDue().slice(0, 2).map(lessonWarm); if (!p.length && !old.length) { Warm = null; return; } let f = []; while (p.length && f.length < 5) f = f.concat(shuffle(p)); Warm = {i: 0, ok: 0, ans: null, qs: shuffle([...old, ...f.slice(0, 5 - old.length).map(g => g())])}; }
function vWarm() {
  if (!Warm) newWarm();
  if (!Warm) return `<section class="card stack"><h2>Разминка пока закрыта</h2><div>Она спрашивает только то, что ты уже прошёл. Пройди первую ступень или урок 2, и здесь появятся задачи.</div><div class="row"><a class="btn sm" href="#sim-step">К ступеням</a><a class="btn sm ghost" href="#course">К урокам</a></div></section>`;
  if (Warm.i >= Warm.qs.length) return `<section class="card stack"><h2>${Warm.ok} из ${Warm.qs.length}</h2><p style="margin:0">${Warm.ok >= 4 ? "Хорошо, рука помнит." : "Загляни в уроки, где ошибся, и попробуй ещё раз."}</p><div class="row"><button class="btn sm" id="warmNew">Ещё раз</button><a class="btn sm ghost" href="#today">К плану дня</a></div></section>`;
  const q = Warm.qs[Warm.i], a = Warm.ans;
  return `<div class="cols simcols"><div class="stack">${q.ch ? `<div class="chartbox"><canvas id="cv" role="img" aria-label="График для вопроса"></canvas><div class="legend"><span>${esc(q.ch.tk)} · D1 · синтетика</span><span style="color:var(--ma20)">MM20</span><span style="color:var(--ma50)">MM50</span></div></div>` : `<section class="card bigq">${esc(q.t)}</section>`}</div>
  <section class="card stack"><div class="eyebrow">Задача ${Warm.i + 1} из ${Warm.qs.length}</div>${q.ch ? `<div class="ttl">${esc(q.t)}</div>` : ""}
    ${q.o.map((o, k) => `<button class="opt ${a == null ? "" : o === q.a ? "right" : k === a ? "wrong" : ""}" data-w="${k}" ${a == null ? "" : "disabled"}>${esc(o)}</button>`).join("")}
    ${a == null ? "" : `<div class="expl" role="status">${q.o[a] === q.a ? "Верно. " : "Неверно. "}${esc(q.why)} ${q.l ? `<a href="#lesson-${q.l}">Урок ${lessonNo(q.l)}</a>` : `<a href="#sim-step">Ступень ${q.step}</a>`}</div><button class="btn" id="warmNext">Дальше</button>`}</section></div>`;
}
function warmAns(k) { if (Warm.ans != null) return; Warm.ans = k; const q = Warm.qs[Warm.i]; if (q.o[k] === q.a) Warm.ok++; if (q.lq) { lqNote(q, q.o[k] === q.a); save(); } if (Warm.i === Warm.qs.length - 1) { const t = today(); S.warm[t] = (S.warm[t] || 0) + 1; touch(); save(); } render(); }

// ===== КАЛЬКУЛЯТОРЫ =====
const fld = (id, t, v) => `<label class="f">${t}<input id="${id}" type="text" inputmode="decimal" autocomplete="off" value="${esc(String(v).replace(".", ","))}"></label>`;
const CALC = {ent: "33,00", stop: "32,20", tgt: "34,90", fee: "0,03", slip: "0,05", gap: "5"}, GOAL = {want: "1000", n: "8", e: "0,1", risk: "0,5"};
function vCalc() {
  return `<p class="muted small" style="margin:0">Сколько акций купить, чтобы убыток по стопу не вышел за твой риск (урок 37).</p>
  <div class="cols"><section class="card stack"><div class="grid2">${fld("cCap", "Капитал, R$", S.capital)}${fld("cRisk", "Риск на сделку, %", S.risk)}${fld("cEnt", "Цена входа", CALC.ent)}${fld("cStop", "Стоп", CALC.stop)}${fld("cTgt", "Цель, если есть", CALC.tgt)}${fld("cGap", "Гэп ниже стопа, %", CALC.gap)}${fld("cFee", "Сборы за сторону, %", CALC.fee)}${fld("cSlip", "Проскальзывание, %", CALC.slip)}</div></section>
  <section class="card" id="cOut" aria-live="polite"></section></div>
  <div class="small muted">Сейчас подставлен пример из урока 37. Капитал и риск запоминаются. Сбор 0,03% примерный, точный смотри в своей ноте.</div>`;
}
function calc() {
  const v = id => numOf($(id).value), out = $("#cOut"), rk = v("#cRisk"), cap = v("#cCap"), tg = $("#cTgt").value.trim();
  ["ent", "stop", "tgt", "gap", "fee", "slip"].forEach(k => { CALC[k] = $("#c" + k[0].toUpperCase() + k.slice(1)).value; });
  const x = Engine.size({cap, risk: rk, ent: v("#cEnt"), stop: v("#cStop"), tgt: v("#cTgt"), gap: v("#cGap"), fee: v("#cFee"), slip: v("#cSlip")});
  if (x.err) { out.innerHTML = `<div class="alert warn">${x.err}</div>`; return; }
  if (cap !== S.capital || rk !== S.risk) { S.capital = cap; S.risk = rk; save(); }
  if (!x.q) { out.innerHTML = `<div class="alert warn"><b>0 акций.</b> На таком счёте даже одна акция выходит за твои лимиты. Нужен капитал примерно от ${brl(Math.ceil(x.need))} или другая бумага. Поднимать риск ради сделки не стоит.</div>`; return; }
  out.innerHTML = `<div class="row" style="align-items:baseline;gap:8px;margin-bottom:8px"><span class="big">${x.q}</span><span class="muted">${word(x.q, "акция", "акции", "акций")}</span></div>
  <div class="out"><span>Стандартный лот</span><b>${x.lots}</b><span>Дробный рынок (…F)</span><b>${x.frac}</b>
  <span>Сумма позиции</span><b>${brl(x.pos)}</b><span>Доля капитала</span><b>${fmt(x.share * 100, 1)}%</b>
  <span>Убыток по стопу с издержками</span><b style="color:var(--down)">${brl(x.loss)}</b>
  <span>Убыток при гэпе на ${esc($("#cGap").value)}% ниже стопа</span><b style="color:var(--down)">${brl(x.gapLoss)} · ${fmt(x.gapLoss / cap * 100, 1)}%</b>
  ${x.rr != null ? `<span>Потенциал к риску с издержками</span><b style="color:${x.rr >= 2 ? "var(--up)" : "var(--down)"}">${fmt(x.rr)} : 1</b><span>Прибыль в цели до налога</span><b>${brl(x.win)}</b>` : ""}</div>
  <div class="stack" style="margin-top:12px">${rk > 1 ? `<div class="alert warn small">Риск больше 1%. Правило курса — не больше 1%, а на старте реальной торговли 0,25–0,5%.</div>` : ""}
  ${x.capped ? `<div class="alert gold small">Позиция урезана до 50% капитала. Это правило курса на случай гэпа.</div>` : ""}
  ${x.rr != null && x.rr < 2 ? `<div class="alert warn small">Потенциал меньше 2R. По правилам курса сделку пропускаем.</div>` : ""}
  ${tg && x.rr == null ? `<div class="alert gold small">Цель должна быть выше входа, поэтому потенциал не посчитан.</div>` : ""}</div>`;
}
function vGoal() {
  const p = Engine.stats(J.items.filter(e => e.type === "trade" && e.r != null && e.kind !== "sim").sort((a, b) => a.ts - b.ts));
  return `<p class="muted small" style="margin:0">Сколько денег нужно на счёте, чтобы система в среднем приносила нужную сумму в месяц. Считаем до налога.</p>
  <div class="cols"><section class="card stack"><div class="grid2">${fld("gWant", "Хочу в месяц, R$", GOAL.want)}${fld("gN", "Сделок в месяц", GOAL.n)}${fld("gE", "Ожидание на сделку, R", GOAL.e)}${fld("gRisk", "Риск на сделку, %", GOAL.risk)}</div>
  <div class="small muted">${p.n >= 1 ? `По твоему журналу сейчас ${sign(p.mean)}R на ${p.n} ${word(p.n, "сделке", "сделках", "сделках")}.${p.n < 50 ? " Этого мало, чтобы на число опираться." : ""}` : "Своего ожидания у тебя пока нет. Возьми его из бэктеста и журнала, а не из надежды. 0,1R здесь просто для примера."}</div></section>
  <section class="card" id="gOut" aria-live="polite"></section></div>`;
}
function goalCalc() {
  const v = id => numOf($(id).value), q = {want: v("#gWant"), n: v("#gN"), e: v("#gE"), risk: v("#gRisk")}, x = Engine.goal(q), out = $("#gOut");
  Object.assign(GOAL, {want: $("#gWant").value, n: $("#gN").value, e: $("#gE").value, risk: $("#gRisk").value});
  if (x.err) { out.innerHTML = `<div class="alert warn">${x.err}</div>`; return; }
  if (x.none) { out.innerHTML = `<div class="alert warn"><b>Такой суммы нет.</b> Если ожидание ноль или меньше, никакой капитал не поможет: чем больше сделок, тем больше потери.</div>`; return; }
  const half = Engine.goal({...q, e: q.e / 2});
  out.innerHTML = `<div class="eyebrow">Нужен капитал около</div><div class="big">${brl(Math.round(x.cap / 100) * 100).replace(",00", "")}</div>
  <div class="out" style="margin-top:8px"><span>Риск на одну сделку</span><b>${brl(x.unit)}</b><span>В среднем за месяц</span><b>${sign(x.month, 1)}R</b><span>Один месяц из шести будет хуже, чем</span><b style="color:var(--down)">${brl(x.bad)}</b><span>Если ожидание вдвое ниже, нужно</span><b>${brl(Math.round(half.cap / 100) * 100).replace(",00", "")}</b></div>
  <div class="stack" style="margin-top:12px">${q.risk > 1 ? `<div class="alert warn small">Риск больше 1%. Капитал на бумаге меньше, зато обычная серия из 8 убытков съест около ${fmt((1 - Math.pow(1 - q.risk / 100, 8)) * 100, 0)}% счёта.</div>` : ""}
  <div class="small muted">Это среднее, а не зарплата: будут месяцы в минус. Налог 15% появится, если продажи за месяц больше R$ 20 000. Разброс посчитан грубо, по 1,3R на сделку.</div></div>`;
}

// ===== ЖУРНАЛ =====
let jType = "note", jEdit = null, jLimit = 60, jDraft = {}, jStat = null;
const KIND = {paper: "Бумага", sim: "Тренажёр", real: "Реальная"};
const JF = ["jDate", "jTk", "jKind", "jQty", "jEnt", "jSt", "jEx", "jFee", "jEmo", "jRules", "jSig", "jText"];
function keepDraft() { JF.forEach(id => { const el = $("#" + id); if (el) jDraft[id] = el.value; }); }
const inNum = v => v == null ? "" : String(v).replace(".", ",");
function vJournal() {
  const items = J.items.slice().sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts), D = jDraft, tr = jType === "trade";
  const inp = (id, t, ph = "", num) => `<label class="f">${t}<input id="${id}" value="${esc(D[id] || "")}" placeholder="${ph}" ${num ? 'inputmode="decimal"' : ""} autocomplete="off"></label>`;
  const sel = (id, t, o, def) => `<label class="f">${t}<select id="${id}">${o.map(([v, n]) => `<option value="${v}" ${(D[id] || def) === v ? "selected" : ""}>${n}</option>`).join("")}</select></label>`;
  return `<h1>Журнал</h1><div class="cols"><div class="stack">
  <section class="card stack" id="jForm">
    ${jEdit ? `<div class="row" style="justify-content:space-between"><b>Правка записи</b><button class="btn sm line" id="jCancel">Отменить</button></div>` : `<div class="seg"><button data-jt="note" class="${tr ? "" : "on"}">Заметка</button><button data-jt="trade" class="${tr ? "on" : ""}">Сделка</button></div>`}
    ${tr ? `<div class="grid3">
      <label class="f">Дата входа<input id="jDate" type="date" value="${esc(D.jDate || today())}"></label>${inp("jTk", "Тикер", "ITUB4")}${sel("jKind", "Тип", Object.entries(KIND), "paper")}
      ${inp("jQty", "Кол-во", "", 1)}${inp("jEnt", "Вход", "", 1)}${inp("jSt", "Первый стоп", "", 1)}${inp("jEx", "Выход", "пусто — открыта", 1)}${inp("jFee", "Все сборы, R$", "0", 1)}</div>
    <label class="f">Почему система дала сигнал<textarea id="jSig" maxlength="1000" placeholder="Недельный тренд вверх, откат к MM20, молот у 32,00">${esc(D.jSig || "")}</textarea></label>
    <div class="grid2">${inp("jEmo", "Настроение до и после", "спокоен")}${sel("jRules", "Всё по правилам?", [["yes", "Да"], ["no", "Нет"]], "yes")}</div>` : ""}
    <label class="f">${tr ? "Что понял из сделки" : "Что узнал, что непонятно, что дальше"}<textarea id="jText" maxlength="8000" placeholder="${tr ? "Можно дописать после выхода" : "Сегодня разобрался со стаканом. Непонятно, почему…"}">${esc(D.jText || "")}</textarea></label>
    <div id="jErr"></div><button class="btn" id="jSave">${jEdit ? "Сохранить правку" : "Сохранить запись"}</button>
  </section>${reviewHtml()}</div><div class="stack">
  ${tradeStats()}
  <section class="card"><div class="eyebrow" style="margin-bottom:6px">Записи · ${items.length}</div>
   ${items.length ? items.slice(0, jLimit).map(e => { const t = e.type === "trade"; return `<div class="entry"><div class="row" style="justify-content:space-between"><span class="small mono muted">${esc(e.date)}</span>
     ${t ? `<span class="pill ${e.r == null ? "gold" : e.r >= 0 ? "ok" : "dn"}">${esc(e.tk)} · ${e.r == null ? "открыта" : sign(e.r) + "R"}</span>` : `<span class="pill">заметка</span>`}</div>
     ${t ? `<div class="small muted mono">${KIND[e.kind] || ""} · вход ${fmt(e.ent)} · стоп ${fmt(e.st)}${e.ex != null ? " · выход " + fmt(e.ex) : ""}${e.qty ? " · " + fmt(e.qty, 0) + " шт." : ""}${e.m != null ? " · " + brl(e.m) : ""}${e.rules === "no" ? " · мимо правил" : ""}${e.emo ? " · " + esc(e.emo) : ""}</div>${e.sig ? `<div class="small"><b>Сигнал:</b> ${esc(e.sig)}</div>` : ""}` : ""}
     ${e.text ? `<pre>${esc(e.text)}</pre>` : ""}<div class="row" style="margin-top:6px"><button class="btn sm ${t && e.r == null ? "ghost" : "line"}" data-edit="${+e.ts}">${t && e.r == null ? "Закрыть или изменить" : "Изменить"}</button><button class="btn sm line" data-del="${+e.ts}">Удалить</button><span id="cf${+e.ts}"></span></div></div>`; }).join("") + (items.length > jLimit ? `<button class="btn sm ghost" id="jMore">Показать ещё</button>` : "") : `<div class="muted">Пока нет записей. Начни с вопроса: зачем мне трейдинг и что я сочту успехом?</div>`}
  </section></div></div>`;
}
const RQ = ["Все входы были по правилам?", "Риск ни разу не вышел за план?", "Стоп вниз не двигал, убыточное не докупал?", "Каждую сделку записал с причиной?"], RA = [["yes", "Да"], ["no", "Нет"], ["none", "Не торговал"]];
function reviewHtml() {
  const k = monday(), r = S.review[k] || {a: [], note: ""}, past = Object.keys(S.review).filter(d => d !== k).sort().reverse().slice(0, 8);
  return `<section class="card stack" id="review"><h2>Контроль недели</h2><div class="small muted">Неделя с ${k.split("-").reverse().slice(0, 2).join(".")}. Здесь про правила, а не про деньги.</div>
    ${RQ.map((q, i) => `<div class="askrow"><span>${i + 1}. ${q}</span><div class="seg">${RA.map(([v, t]) => `<button data-rv="${i}" data-v="${v}" class="${r.a[i] === v ? "on" : ""}">${t}</button>`).join("")}</div></div>`).join("")}
    <label class="f">Одно изменение на следующую неделю<input id="rNote" maxlength="500" value="${esc(r.note)}"></label>
    ${past.length ? `<table class="tbl"><thead><tr><th>Неделя с</th>${RQ.map((_, i) => `<td>${i + 1}</td>`).join("")}</tr></thead><tbody>${past.map(d => `<tr><th>${d.split("-").reverse().slice(0, 2).join(".")}</th>${RQ.map((_, i) => `<td>${{yes: "да", no: "нет", none: "—"}[S.review[d].a[i]] || ""}</td>`).join("")}</tr>`).join("")}</tbody></table>` : ""}</section>`;
}
function setReview(i, v) { const k = monday(), r = S.review[k] = S.review[k] || {a: ["", "", "", ""], note: ""}; if (i != null) r.a[i] = v; else r.note = v; touch(); save(); }
function tradeStats() {
  const all = J.items.filter(e => e.type === "trade" && e.r != null).sort((a, b) => (a.closed || a.date).localeCompare(b.closed || b.date) || a.ts - b.ts); if (!all.length) return "";
  const kinds = Object.keys(KIND).filter(k => all.some(e => e.kind === k)), k = kinds.includes(jStat) ? jStat : kinds.includes("real") ? "real" : kinds[0], t = all.filter(e => e.kind === k), x = Engine.stats(t), v = t.filter(e => e.rules === "no").length, pf = p => p == null ? "—" : fmt(p);
  return `<section class="card stack"><div class="row" style="justify-content:space-between"><h2>Статистика</h2><div class="seg">${kinds.map(q => `<button data-jstat="${q}" class="${q === k ? "on" : ""}">${KIND[q]}</button>`).join("")}</div></div>
   <div class="stats"><div class="stat"><b>${x.n}</b><span>закрыто</span></div><div class="stat"><b>${Math.round(x.win * 100)}%</b><span>прибыльных</span></div><div class="stat"><b style="color:var(--${x.mean >= 0 ? "up" : "down"})">${sign(x.mean)}</b><span>ожидание R</span></div><div class="stat"><b>${fmt(x.dd, 1)}</b><span>просадка R</span></div></div>
   <div class="out small"><span>Сделок мимо правил</span><b>${v} из ${x.n}</b><span>Убытков подряд, максимум</span><b>${x.worst}</b><span>Profit factor в R</span><b>${pf(x.pf)}</b>${x.mn ? `<span>Profit factor в деньгах</span><b>${pf(x.pfm)}</b><span>Результат${x.mn < x.n ? ` по ${x.mn} сделкам с количеством` : ""}</span><b>${brl(x.money)}</b>` : ""}</div>
   <div class="small muted">${x.n < 50 ? `Сделок ${x.n}, а для первого грубого вывода нужно от 50.` : "50 сделок показывают грубую картину, но ещё не доказывают систему."}${x.half ? ` Настоящее ожидание может отличаться примерно на ${fmt(x.half)}R в обе стороны.` : ""}</div></section>`;
}
function saveEntry() {
  keepDraft(); const D = jDraft, old = jEdit && J.items.find(x => x.ts === jEdit), text = (D.jText || "").trim(), bad = m => { $("#jErr").innerHTML = `<div class="alert warn small">${m}</div>`; };
  let e = {ts: old ? old.ts : Date.now(), date: old ? old.date : today(), type: jType, text};
  while (!old && J.items.some(x => x.ts === e.ts)) e.ts++;
  if (jType === "trade") {
    const n = {}; for (const [k, id, name] of [["qty", "jQty", "Кол-во"], ["ent", "jEnt", "Вход"], ["st", "jSt", "Стоп"], ["ex", "jEx", "Выход"], ["fee", "jFee", "Сборы"]]) { const raw = (D[id] || "").trim(), v = numOf(raw); if (raw && !(isFinite(v) && v >= 0)) return bad(`Поле «${name}»: нужно число.`); n[k] = raw ? v : null; }
    if (!(n.ent > 0) || !(n.st > 0)) return bad("Укажи вход и первый стоп."); if (n.st >= n.ent) return bad("Для лонга стоп должен быть ниже входа. Впиши первый стоп, а не тот, что двигал потом."); if (n.qty === 0) return bad("Количество должно быть больше нуля."); if (n.ex === 0) return bad("Цена выхода должна быть больше нуля.");
    const dt = D.jDate || today(); if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || dt > today()) return bad("Дата входа не может быть в будущем.");
    e = {...e, ...n, date: dt, tk: (D.jTk || "").trim().toUpperCase().slice(0, 12) || "—", kind: D.jKind || "paper", sig: (D.jSig || "").trim(), emo: (D.jEmo || "").trim(), rules: D.jRules || "yes"};
    Object.assign(e, Engine.result(e)); e.closed = e.ex == null ? null : old && old.closed || (old && old.ex != null ? old.date : today());
    if (!e.sig) return bad("Напиши, почему система дала сигнал. Хватит одной фразы.");
  } else if (!text) return $("#jText").focus();
  if (old) J.items[J.items.indexOf(old)] = e; else J.items.push(e);
  jEdit = null; jDraft = {}; touch(); save("j"); save(); render();
}
function editEntry(ts) {
  const e = J.items.find(x => x.ts === ts); if (!e) return;
  jEdit = ts; jType = e.type; jDraft = {jText: e.text, jDate: e.date, jTk: e.tk, jKind: e.kind, jQty: inNum(e.qty), jEnt: inNum(e.ent), jSt: inNum(e.st), jEx: inNum(e.ex), jFee: inNum(e.fee), jEmo: e.emo, jRules: e.rules, jSig: e.sig};
  render(); $("#jForm").scrollIntoView({block: "center"});
}

// ===== НАСТАВНИК =====
let sampleFn = undefined, chatBusy = false, chatCtl = null, tutorText = "";
const hasClaude = () => sampleFn !== null && !!(window.claude && window.claude.use);
function tutorRules() {
  const w = weekNo(), nl = nextLesson();
  return `Ты — наставник по трейдингу в учебном приложении «Trilha B3». Ученик — русскоязычный взрослый, живёт в Бразилии, начинает с нуля. Курс: свинг-трейдинг акциями B3, только лонг, без плеча, плановый риск до 1% на сделку, цель от 2R, учебная стратегия «покупка отката к MM20 в восходящем тренде». Её прибыльность не доказана: ученик сам проверяет её на истории и на бумаге. Фьючерсы, плечо и дейтрейд — только теория.
Сейчас неделя ${w} («${WEEKS[w].t}»), пройдено уроков: ${doneCount()} из 52${nl ? `, следующий урок: «${nl.t}»` : ""}.
Правила ответа: по-русски, простыми словами, до 200 слов, португальские термины давай в скобках. Если ученик ошибается, прямо скажи и объясни. Ты не видишь рынок: не называй текущие цены, Selic и курс, подскажи, где проверить. Не советуй «купи эту акцию», не обещай доход и не предлагай поднимать риск или переходить на реальные деньги по сроку. Стоп не гарантирует цену: при гэпе убыток больше. Налоги: свинг 15%, дейтрейд 20%, льгота при продажах до R$ 20 000 в месяц только для акций в свинге, JCP 17,5% с 2026 года; в спорных случаях отправляй к Receita Federal или контадору. Если не уверен, так и скажи. Без заголовков и таблиц.`;
}
async function getSample() { if (sampleFn !== undefined) return sampleFn; try { sampleFn = window.claude && claude.use ? await claude.use("sample") : null; } catch (e) { sampleFn = null; } return sampleFn; }
const SUG = ["Чем акция отличается от фьючерса?", "Объясни стакан на примере PETR4", "Найди в моём торговом плане правила, которые нельзя проверить", "Почему ставка Selic двигает рынок?", "Как устроен налог, если я продал на R$ 25 000?"];
function vTutor() {
  const msgs = S.chat, chips = `<div class="chips">${SUG.map(s => `<button class="chip" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div>`;
  if (!hasClaude()) return `<h1>Наставник</h1>
  <p class="muted" style="margin:0">Приложение работает без интернета, поэтому нейросети внутри нет. Напиши вопрос, скопируй его и вставь в любую нейросеть, например в Consortes или Claude. Вместе с вопросом скопируются правила курса и место, где ты сейчас.</p>
  <section class="card stack">${chips}<label class="f">Твой вопрос<textarea id="chatIn" maxlength="9000" style="min-height:160px">${esc(tutorText)}</textarea></label>
  <button class="btn" id="copyAsk">Скопировать вопрос</button><div id="copyMsg" role="status" class="small"></div></section>
  <div class="small muted">Нейросеть тоже ошибается, особенно в цифрах и налогах. Важное сверяй с уроком и первоисточником.</div>`;
  return `<div class="row" style="justify-content:space-between"><h1>Наставник</h1>${msgs.length ? `<button class="btn sm line" id="chatClear">Очистить</button>` : ""}</div>
  <p class="muted small" style="margin:0">Спрашивай о курсе: термины, примеры на B3, разбор плана или сделки. Наставник знает, где ты сейчас.</p>
  <div class="chat" id="chat">${msgs.length ? msgs.map(m => `<div class="msg ${m.role === "user" ? "me" : "ai"}">${esc(m.content)}</div>`).join("") : chips}</div>
  <div id="tutorErr"></div>
  <div class="composer"><textarea class="t" id="chatIn" aria-label="Твой вопрос" placeholder="Твой вопрос…" maxlength="6000"></textarea><button class="btn" id="chatSend">Отправить</button></div>`;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  const a = document.createElement("textarea"); a.value = text; a.style.cssText = "position:fixed;top:0;left:0;opacity:0"; document.body.appendChild(a); a.focus(); a.select(); a.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand("copy"); } catch (e) {} a.remove(); return ok;
}
async function copyAsk() {
  const q = $("#chatIn").value.trim(), m = $("#copyMsg"); if (!q) { $("#chatIn").focus(); return; }
  const ok = await copyText(tutorRules() + "\n\nВопрос ученика:\n" + q); touch(); save();
  m.textContent = ok ? "Скопировано. Открой нейросеть и вставь." : "Не получилось скопировать. Выдели текст вопроса и скопируй вручную.";
}
function addMsg(role, text) { const el = document.createElement("div"); el.className = "msg " + (role === "user" ? "me" : "ai"); el.textContent = text; $("#chat").appendChild(el); return el; }
async function sendChat(text) {
  text = (text || "").trim(); if (!text || chatBusy) return;
  if (!hasClaude()) { tutorText = text; if (route() === "tutor") render(); else location.hash = "#tutor"; return; }
  if (location.hash !== "#tutor") { pendingAsk = text; location.hash = "#tutor"; return; }
  const sample = await getSample();
  const err = $("#tutorErr");
  if (!sample) { tutorText = text; render(); return; }
  const sug = $("#chat .chips"); if (sug) sug.remove();
  S.chat.push({role: "user", content: text}); addMsg("user", text);
  const bubble = addMsg("ai", "Думаю…");
  chatBusy = true; $("#chatSend").textContent = "Стоп";
  chatCtl = new AbortController();
  const hist = S.chat.slice(-16);
  while (hist.length && hist[0].role !== "user") hist.shift();
  try {
    const {text: ans, truncated} = await sample([{role: "user", content: tutorRules()}, ...hist], {cache: false, signal: chatCtl.signal, onText: ({text}) => { bubble.textContent = text; }});
    S.chat.push({role: "assistant", content: ans + (truncated ? "\n\n(ответ обрезан — попроси продолжить)" : "")});
    bubble.textContent = S.chat[S.chat.length - 1].content;
  } catch (e) {
    const code = e && e.code;
    if (e && e.text) { bubble.textContent = e.text + " …"; S.chat.push({role: "assistant", content: e.text + " …"}); }
    else bubble.remove();
    if (code !== "cancelled") err.innerHTML = `<div class="alert warn small">${code === "not_granted" || code === "sampling_disabled" ? "Доступ к Claude для этой страницы не разрешён." : code === "rate_limited" ? "Слишком много запросов. Подожди немного и спроси снова." : "Не получилось получить ответ. Попробуй ещё раз."}</div>`;
    if (code === "not_granted" || code === "sampling_disabled") sampleFn = null;
  }
  if (S.chat.length > 40) S.chat = S.chat.slice(-40);
  chatBusy = false; chatCtl = null; const sb = $("#chatSend"); if (sb) sb.textContent = "Отправить";
  touch(); save();
  window.scrollTo(0, document.body.scrollHeight);
}
let pendingAsk = null;
function lessonAsk(kind) {
  const L = LBYID[route().slice(7)]; if (!L) return;
  const body = plain(L).replace(/\s+/g, " ").slice(0, 3500);
  const p = {
    simple: `Объясни проще, как другу, главную идею урока «${L.t}». Текст урока: ${body}`,
    example: `Покажи пример по теме урока «${L.t}» на реальной бразильской акции из Ibovespa — пошагово, с цифрами (условными, если нужны цены). Текст урока: ${body}`,
    drill: `Проверь, как я понял урок «${L.t}»: задай мне 3 открытых вопроса по одному. Сначала задай только первый и жди ответа. Текст урока: ${body}`,
    pt: `Выпиши 8–10 португальских терминов по теме урока «${L.t}» в формате «термин — перевод — как употребляют на B3». Текст урока: ${body}`
  }[kind];
  sendChat(p);
}
function askTrade() {
  const s = simNow(), l = s.last; if (!l || !l.t) return;
  const t = l.t, b = Sim.ch.bars, c = Engine.check(b, t.at, t.opt.stop), closes = b.slice(t.at - 30, t.at + 1).map(x => x.c.toFixed(2)).join(", ");
  sendChat(`Разбери мою учебную сделку в тренажёре (придуманный дневной график, лонг). Закрытия последних 31 дня до сигнала: ${closes}. В день сигнала: MM20 ${fmt(c.m20)}, MM50 ${fmt(c.m50)}, ATR ${fmt(c.a)}. Вход ${fmt(t.entry)}, первый стоп ${fmt(t.stop0)}, цель ${fmt(t.target)}, выход ${fmt(t.exit)} через ${t.held} дн., результат ${sign(l.r)}R. ${l.why} Проверка условий: ${l.rules.map(r => r.ok ? r.yes : r.no).join(" ")} Оцени контекст, место входа, стоп и цель. Что было хорошо, что исправить? Коротко.`);
}

// ===== НАСТРОЙКИ =====
function vPrefs() {
  const u = lsGet(LSU);
  return `<div class="stack"><a href="#today" class="small back">← Сегодня</a><h1>Настройки</h1></div><div class="cols"><div class="stack">
  <section class="card stack"><h2>Темп</h2>
    <div class="seg"><button data-pace="self" class="${S.pace === "self" ? "on" : ""}">Свой темп</button><button data-pace="calendar" class="${S.pace === "calendar" ? "on" : ""}">По календарю</button></div>
    <div class="small muted">${S.pace === "self" ? "План идёт по пройденным урокам. Пропуск ничего не сдвигает, и долгов нет." : "План идёт по датам: 26 недель от дня начала."}</div>
    ${S.pace === "calendar" ? `<label class="f">Дата начала курса<input id="pStart" type="date" value="${esc(S.start)}"></label><button class="btn sm" id="pStartSave">Сохранить дату</button><div id="pMsg" class="small"></div>` : ""}</section>
  <section class="card stack"><h2>Сброс</h2>
    <div class="small muted">Сотрёт уроки, тесты, карточки, опыт и статистику тренажёра. Журнал останется. Перед сбросом приложение само сделает копию на устройстве.</div>
    <div id="resetBox"><button class="btn sm dn" id="pReset">Сбросить прогресс</button></div></section></div>
  <div class="stack"><section class="card stack"><h2>Резервная копия</h2>
    <div class="small muted">${cloud === "cloud" ? "Прогресс лежит в облаке Claude." : "Прогресс и журнал лежат только на этом устройстве."} Сохраняй копию в файл раз в неделю.</div>
    <div class="row"><button class="btn sm ghost" id="bkSave">Сохранить в файл</button><label class="btn sm line" style="cursor:pointer">Загрузить из файла<input type="file" id="bkLoad" accept="application/json,.json" class="vh"></label></div>
    <div id="bkMsg" class="small" role="status"></div>
    ${u && u.S ? `<div class="alert gold small">Есть копия от ${esc(u.at)}, сделанная перед ${esc(u.why)}. <button class="btn sm ghost" id="bkUndo" style="margin-top:6px">Вернуть её</button></div>` : ""}</section>
  <section class="card small muted">Trilha B3, версия 2.2. Учебное приложение, не инвестиционная рекомендация. Правила B3, XP и налогов меняются, сверяйся с первоисточниками. Налоги и биржевые правила в уроках проверены в декабре 2026 года.</section></div></div>`;
}

// ===== РЕЗЕРВНАЯ КОПИЯ =====
let pendingBk = null;
const countsOf = (s, j) => { const d = LESSONS.filter(l => s.done[l.id]).length; return `уроков ${d}, карточек ${Object.keys(s.cards).length}, сделок в тренажёре ${s.sim2.recs.length + s.sim.n}, записей в журнале ${j.items.length}`; };
function keepUndo(why) { return lsSet(LSU, {S, J, why, at: today().split("-").reverse().join(".")}); }
function applyState(s, j) { S = s; J = j; ensureStart(); seen = null; S.plan = null; Warm = null; Sim.ch = null; save(); save("j"); location.hash = "#today"; render(); }
function saveBackup() {
  const json = JSON.stringify({app: "trilha-b3", v: 2, S, J}), name = "trilha-b3-" + today() + ".json";
  if (window.AndroidBridge) { const where = AndroidBridge.save(name, json); $("#bkMsg").textContent = where ? "Сохранено: " + where : "Не получилось сохранить файл."; return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json], {type: "application/json"})); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000); $("#bkMsg").textContent = "Файл " + name + " отправлен в загрузки.";
}
document.addEventListener("change", e => {
  if (e.target.id === "rNote") { setReview(null, e.target.value.trim()); return; }
  if (e.target.id !== "bkLoad" || !e.target.files[0]) return;
  const r = new FileReader(), m = $("#bkMsg");
  r.onerror = () => { m.textContent = "Файл не открылся."; };
  r.onload = () => {
    const d = Engine.readBackup(r.result); if (d.err) { m.innerHTML = `<div class="alert warn">${esc(d.err)}</div>`; return; }
    pendingBk = {S: Engine.cleanS(d.S, defaults()), J: d.J};
    m.innerHTML = `<div class="alert gold stack"><div><b>В файле:</b> ${countsOf(pendingBk.S, pendingBk.J)}.</div><div><b>Сейчас:</b> ${countsOf(S, J)}.</div>${d.lost ? `<div>Записей журнала с ошибками: ${d.lost}. Они не загрузятся.</div>` : ""}<div>Файл заменит всё, что есть сейчас.</div><div class="row"><button class="btn sm" id="bkOk">Загрузить</button><button class="btn sm line" id="bkNo">Отмена</button></div></div>`;
  };
  r.readAsText(e.target.files[0]); e.target.value = "";
});

// ===== ОБРАБОТЧИКИ =====
function after(r) {
  if ($("#heroSpark")) drawHero();
  if (/^sim/.test(r)) {
    if (Sim.tab === "sim" && $("#cv")) { const s = simNow(); drawChart($("#cv"), Sim.ch.bars, s.cur, s.trade); }
    if (Sim.tab === "step") { if ($("#cv") && Step.q) drawChart($("#cv"), Step.q.ch.bars, Step.q.i, stepTrade(Step.n, Step.q.ch.bars, Step.q.i), (STEPS[Step.n - 1] || {}).zoom, Step.ans != null ? stepMark(Step.n, Step.q.a) : Step.hint ? stepMark(Step.n) : null); document.querySelectorAll("canvas.ex").forEach(c => { const b = Engine.chart(+c.dataset.seed).bars; drawChart(c, b, +c.dataset.i, stepTrade(+c.dataset.n, b, +c.dataset.i), +c.dataset.zoom || 0, stepMark(+c.dataset.n, c.dataset.k)); }); drawAnat($("canvas.anat")); }
    if (Sim.tab === "warm" && Warm && Warm.i < Warm.qs.length && Warm.qs[Warm.i].ch) drawChart($("#cv"), Warm.qs[Warm.i].ch.bars, Warm.qs[Warm.i].i, Warm.qs[Warm.i].trade || null, Warm.qs[Warm.i].zoom, Warm.ans != null && Warm.qs[Warm.i].step ? stepMark(Warm.qs[Warm.i].step, Warm.qs[Warm.i].key) : null);
    if (Sim.tab === "calc") { document.querySelectorAll("main input").forEach(i => i.addEventListener("input", calc)); calc(); }
    if (Sim.tab === "goal") { document.querySelectorAll("main input").forEach(i => i.addEventListener("input", goalCalc)); goalCalc(); }
  }
  if (r === "cards" && cardTab === "list") $("#gq").addEventListener("input", e => { $("#glist").innerHTML = glRows(unlockedTerms(), e.target.value); });
  if (r === "tutor") {
    const inp = $("#chatIn");
    if (!hasClaude()) inp.addEventListener("input", () => { tutorText = inp.value; });
    else inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const v = inp.value; inp.value = ""; sendChat(v); } });
    if (pendingAsk) { const p = pendingAsk; pendingAsk = null; sendChat(p); }
  }
}
const CLICK = {
  helloOk() { lsSet(LS + "-hello", 3); render(); },
  moreLesson() { const L = nextLesson(); if (L) { S.plan = {d: today(), w: L.w, kind: "les", les: L.id}; save(); location.hash = "#lesson-" + L.id; } },
  skipWeek() { S.skipW[dayBase().w] = 1; S.plan = null; save(); render(); },
  bossNext() { Boss.i++; Boss.ans = null; render(); window.scrollTo(0, 0); }, bossAgain() { bossStart(PHASES.find(p => p.n === Boss.n)); render(); window.scrollTo(0, 0); },
  lesNext() { Les.i++; Les.ans = null; render(); window.scrollTo(0, 0); }, lesAgain() { lesStart(LBYID[Les.id]); render(); window.scrollTo(0, 0); },
  lesFull() { const L = LBYID[Les.id]; lesStart(L, true); render(); window.scrollTo(0, 0); }, lesSteps() { lesStart(LBYID[Les.id]); render(); window.scrollTo(0, 0); },
  markDone() { S.done[route().slice(7)] = today(); touch(); save(); render(); },
  sprintStop() { S.sprint = null; save(); render(); },
  flipBtn() { cardFlip = true; render(); },
  next1() { simStep(1); }, next5() { simStep(5); }, newChart: () => newHunt(), skip: () => simSkip(), send: () => simOrder(),
  buy() { const s = simNow(); s.ask = {}; save(); render(); },
  pause() { simPause(); render(); }, play: () => simPlay(),
  quit() { const s = simNow(); if (s.trade && s.trade.st === "open") { Engine.quit(Sim.ch.bars, s.cur, s.trade); simEnd(); } },
  hintBtn() { const s = simNow(); s.hint = !s.hint; save(); render(); },
  huntFree() { S.huntFree = 1; save(); render(); },
  stepRun() { S.steps[Step.n] = {...stepSt(Step.n), seen: 1}; save(); Step.view = "run"; stepNew(); render(); window.scrollTo(0, 0); },
  stepNext() { stepNew(); render(); }, stepList() { Step.view = "list"; Step.q = null; render(); },
  askTrade: () => askTrade(), warmNew() { newWarm(); render(); }, warmNext() { Warm.i++; Warm.ans = null; render(); },
  jSave: () => saveEntry(), jCancel() { jEdit = null; jDraft = {}; render(); }, jMore() { keepDraft(); jLimit += 60; render(); },
  copyAsk: () => copyAsk(), chatClear() { S.chat = []; save(); render(); },
  chatSend() { if (chatBusy) { if (chatCtl) chatCtl.abort(); } else { const v = $("#chatIn").value; $("#chatIn").value = ""; sendChat(v); } },
  pStartSave() { const v = $("#pStart").value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today()) { S.start = v; S.plan = null; save(); location.hash = "#today"; } else $("#pMsg").textContent = "Дата не может быть в будущем."; },
  pReset() { $("#resetBox").innerHTML = `<div class="row"><button class="btn sm dn" id="pResetOk">Да, сбросить</button><button class="btn sm ghost" data-again="1">Отмена</button></div>`; },
  pResetOk() { if (!keepUndo("сбросом")) { $("#resetBox").innerHTML = `<div class="alert warn small">Не хватило памяти на копию, поэтому сброс не сделан. Сначала сохрани прогресс в файл.</div>`; return; } applyState(Object.assign(defaults(), {capital: S.capital, risk: S.risk, pace: S.pace, size: S.size, start: today()}), J); },
  bkSave: () => saveBackup(), bkNo() { pendingBk = null; $("#bkMsg").textContent = ""; },
  bkOk() { if (!pendingBk) return; if (!keepUndo("загрузкой файла")) { $("#bkMsg").innerHTML = `<div class="alert warn">Не хватило памяти на копию, поэтому файл не загружен. Твои данные не изменились.</div>`; return; } const p = pendingBk; pendingBk = null; applyState(p.S, p.J); },
  bkUndo() { const u = lsGet(LSU); if (!u) return; const s = Engine.cleanS(u.S, defaults()), j = Engine.cleanJ(u.J); keepUndo("возвратом копии"); applyState(s, j); }
};
document.addEventListener("click", e => {
  sessTick(); const t = e.target.closest("button"); if (!t) { if (e.target.closest("#flash") && !cardFlip) { cardFlip = true; render(); } return; }
  const d = t.dataset;
  if (t.id && Object.prototype.hasOwnProperty.call(CLICK, t.id)) return CLICK[t.id]();
  if (d.task) { const k = today(); S.tasks[k] = S.tasks[k] || {}; const v = S.tasks[k][d.task] = !S.tasks[k][d.task]; if (d.task === "proj") { if (v) S.proj[dayBase().w] = 1; else delete S.proj[dayBase().w]; } touch(); save(); render(); }
  else if (d.q != null) answer(+d.q, +d.o);
  else if (d.les != null) lesAns(+d.les);
  else if (d.boss != null) bossAns(+d.boss);
  else if (d.w != null) warmAns(+d.w);
  else if (d.sa) stepAns(d.sa);
  else if (d.step) stepGo(+d.step, false);
  else if (d.steples) stepGo(+d.steples, true);
  else if (d.again) render();
  else if (d.size) { S.size = d.size; save(); render(); }
  else if (d.pace) { S.pace = d.pace; S.plan = null; save(); render(); }
  else if (d.sprint) { if (S.sprint && S.sprint.id !== d.sprint && S.sprint.days.length) { $("#sprintMsg").innerHTML = `<div class="alert gold small">Сначала закончи текущий спринт или нажми «Закончить раньше».</div>`; return; } if (!S.sprint || S.sprint.id !== d.sprint) S.sprint = {id: d.sprint, days: []}; save(); location.hash = "#sprint"; }
  else if (d.ask) lessonAsk(d.ask);
  else if (d.grade != null) gradeCard(+d.grade);
  else if (d.ctab) { cardTab = d.ctab; render(); }
  else if (d.stab) { if (Sim.play) simPause(); const h = d.stab === "sim" ? "#sim" : "#sim-" + d.stab; if (location.hash === h) render(); else location.hash = h; }
  else if (d.opt) { const s = simNow(); if (!s.trade) { s.opt[d.opt] = d.opt === "tgt" ? +d.v : d.v; save(); render(); const x = $("main details"); if (x) x.open = true; } }
  else if (d.ans) { const s = simNow(); if (s.ask) { s.ask[d.ans] = d.v; save(); render(); } }
  else if (d.jt) { keepDraft(); jType = d.jt; render(); }
  else if (d.jstat) { keepDraft(); jStat = d.jstat; render(); }
  else if (d.rv != null) { keepDraft(); setReview(+d.rv, d.v); render(); }
  else if (d.edit) editEntry(+d.edit);
  else if (d.del) $("#cf" + d.del).innerHTML = `<button class="btn sm dn" data-delok="${+d.del}">Точно удалить</button>`;
  else if (d.delok) { keepDraft(); J.items = J.items.filter(x => x.ts !== +d.delok); if (jEdit === +d.delok) { jEdit = null; jDraft = {}; } save("j"); render(); }
  else if (d.sug) sendChat(d.sug);
});
document.addEventListener("keydown", e => { if (e.target.id === "flash" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); cardFlip = true; render(); } });
let rT; window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => { if ($("#cv") || $("canvas.ex")) after(route()); }, 150); });
document.addEventListener("visibilitychange", () => { if (document.hidden && Sim.play) { simPause(); } else if (!document.hidden && S.plan && S.plan.d !== today() && !typing()) render(); });

function drawHero() {
  const cv = $("#heroSpark"); if (!cv) return;
  const g = cv.getContext("2d"), col = getComputedStyle(document.documentElement).getPropertyValue("--on-accent").trim();
  let p = 60; const pts = []; for (let i = 0; i < 22; i++) { const o = p, c = p + (Math.sin(i * 1.3) * 4 + 2.2 + (i % 4 === 0 ? -6 : 0)); pts.push([o, c]); p = c; }
  const lo = Math.min(...pts.flat()) - 4, hi = Math.max(...pts.flat()) + 4, y = v => 104 - (v - lo) / (hi - lo) * 100;
  g.clearRect(0, 0, 220, 110); g.fillStyle = col; g.strokeStyle = col;
  pts.forEach(([o, c], i) => { const x = 6 + i * 10; g.beginPath(); g.moveTo(x + 3, y(Math.max(o, c) + 2)); g.lineTo(x + 3, y(Math.min(o, c) - 2)); g.stroke(); if (c >= o) g.fillRect(x, y(c), 6, Math.max(1, y(o) - y(c))); else g.strokeRect(x + .5, y(o) + .5, 5, Math.max(1, y(c) - y(o))); });
}
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

// ===== СТАРТ =====
ensureStart();
if (!doneCount()) lsSet(LS + "-hello", 3);
cheer();
render();
initCloud();
