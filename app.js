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

// ===== ХРАНИЛИЩЕ: облако (db) + копия на устройстве =====
const LS = "trilha-b3-v1", LSJ = "trilha-b3-j-v1";
const defaults = () => ({start: null, done: {}, quiz: {}, tests: {}, tasks: {}, cards: {}, cardsDay: {}, sim: {n: 0, w: 0, sumR: 0, hist: []}, simDay: {}, act: {}, capital: 10000, risk: 1, chat: [], updatedAt: 0});
function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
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
function weekNo(d = dayNo()) { return Math.min(26, Math.ceil(Math.min(d, TOTAL_DAYS) / 7)); }
function phaseOf(w) { return PHASES.find(p => w >= p.w[0] && w <= p.w[1]); }
function touch() { const t = today(); if (!S.act[t]) { S.act[t] = 1; } }
function streak() {
  let n = 0, d = today();
  if (!S.act[d]) d = addDays(d, -1);
  while (S.act[d]) { n++; d = addDays(d, -1); }
  return n;
}
function missedYesterday() { const y = addDays(today(), -1); return dayNo() > 1 && !S.act[y] && (S.start <= y); }
const doneCount = () => Object.keys(S.done).length;
function nextLesson() { return LESSONS.find(l => !S.done[l.id]); }
function expectedLessons() {
  const d = Math.min(dayNo(), TOTAL_DAYS), w = weekNo(d), dow = ((d - 1) % 7) + 1;
  let n = LESSONS.filter(l => l.w < w).length;
  const wl = LESSONS.filter(l => l.w === w).length;
  n += Math.min(wl, dow);
  return n;
}

// ===== ПЛАН ДНЯ =====
function dayPlan() {
  const d = Math.min(dayNo(), TOTAL_DAYS), w = weekNo(d), dow = ((d - 1) % 7) + 1, W = WEEKS[w];
  const items = [], t = today();
  const lessonsDue = LESSONS.filter(l => l.w <= w && (!S.done[l.id] || S.done[l.id] === t));
  items.push(w < 5
    ? {id: "mkt", t: "Рынок сегодня", d: "Посмотри, сколько сделали Ibovespa и доллар (USD/BRL) за день, и одну главную новость на InfoMoney. Запиши в журнал одной строкой.", m: 10}
    : {id: "mkt", t: "Утренний чек рынка", d: "Фьючерсы S&P 500, нефть Brent, железная руда, USD/BRL, 3 новости InfoMoney. Одна строка в журнал.", m: 10});
  if (dow <= 5) {
    const L = lessonsDue[0];
    if (L) {
      items.push({id: "les", t: (L.w < w ? "Догнать: " : "Урок ") + lessonNo(L.id) + ". " + L.t, d: "Прочитай, законспектируй главное в журнал, пройди тест (нужно 2 из 3).", m: L.min + 20, href: "#lesson-" + L.id, auto: S.done[L.id] === t});
      const extra = lessonsDue[1];
      if (extra && extra.w < w) items.push({id: "les2", t: "Догнать: урок " + lessonNo(extra.id) + ". " + extra.t, d: "Ты отстаёшь от плана. Пройди и этот урок сегодня.", m: extra.min + 15, href: "#lesson-" + extra.id, auto: S.done[extra.id] === t});
    }
    items.push({id: "prac", t: "Практика недели", d: W.practice[(dow - 1) % W.practice.length], m: 50});
  } else if (dow === 6) {
    items.push({id: "proj", t: "Практикум недели " + w, d: W.project, m: 90});
    if (lessonsDue[0]) items.push({id: "les", t: "Догнать: урок " + lessonNo(lessonsDue[0].id) + ". " + lessonsDue[0].t, d: "Неделя почти закончилась, а урок не пройден.", m: lessonsDue[0].min + 15, href: "#lesson-" + lessonsDue[0].id, auto: S.done[lessonsDue[0].id] === t});
  } else {
    items.push({id: "test", t: "Тест недели " + w, d: "10 вопросов по пройденному. Цель — 80% и выше. Ошибки разбери с наставником.", m: 30, href: "#test-" + w, auto: S.tests[w] && S.tests[w].d === t});
    items.push({id: "rev", t: "Разбор недели", d: "Перечитай журнал за неделю. Ответь: что понял, что осталось непонятным, где нарушил правила. Запиши.", m: 40});
  }
  const due = cardsDue().length;
  items.push({id: "cards", t: "Карточки терминов", d: due ? "К повторению сейчас: " + due + ". Пройди все." : "Новых карточек нет. Пройди урок — откроются новые термины.", m: 20, href: "#cards", auto: (S.cardsDay[t] || 0) > 0 && due === 0});
  const simN = w >= 15 ? 15 : w >= 9 ? 10 : 5;
  items.push({id: "sim", t: w >= 9 ? "Тренажёр: " + simN + " сделок" : "Тренажёр: чтение графика", d: w >= 9 ? "Только по правилам: тренд, место, стоп, цель от 2R. Пропуск — тоже решение." : "Листай свечи по одной и до каждой следующей говори вслух, кто сейчас контролирует цену. Сделай " + simN + " учебных сделок.", m: w >= 9 ? 45 : 20, href: "#sim", auto: (S.simDay[t] || 0) >= simN});
  items.push({id: "tutor", t: "Вопросы наставнику", d: "Задай 3 вопроса по теме дня: что непонятно, как это выглядит на реальной акции B3.", m: 20, href: "#tutor"});
  items.push({id: "jr", t: "Запись в журнал", d: "3–5 предложений: что узнал, что непонятно, что сделаю завтра.", m: 10, href: "#journal", auto: J.items.some(e => e.date === t)});
  return {d, w, dow, items};
}
function taskDone(it) { const k = "d" + dayNo(); return !!it.auto || !!(S.tasks[k] && S.tasks[k][it.id]); }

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
function render() {
  const r = route();
  document.querySelectorAll(".nav a").forEach(a => a.classList.toggle("on", r === a.dataset.tab || (a.dataset.tab === "course" && /^(lesson|test)-/.test(r))));
  header();
  const app = $("#app");
  if (r.startsWith("lesson-")) app.innerHTML = vLesson(r.slice(7));
  else if (r.startsWith("test-")) app.innerHTML = vTest(+r.slice(5));
  else if (r === "course") app.innerHTML = vCourse();
  else if (r === "cards") app.innerHTML = vCards();
  else if (r === "sim") app.innerHTML = vSim();
  else if (r === "journal") app.innerHTML = vJournal();
  else if (r === "tutor") app.innerHTML = vTutor();
  else if (r === "prefs") app.innerHTML = vPrefs();
  else app.innerHTML = vToday();
  after(r);
}
function header() {
  const d = Math.min(dayNo(), TOTAL_DAYS), st = streak();
  const c = {local: "на устройстве", connecting: "подключаюсь…", cloud: "в облаке", slow: "облако не отвечает"}[cloud];
  $("#tick").innerHTML = `ДЕНЬ <b>${d}</b>/${TOTAL_DAYS} · НЕД ${weekNo(d)} · <span class="${st ? "up" : "dn"}">серия ${st}</span> · ${c}`;
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

// ===== СЕГОДНЯ =====
function vToday() {
  const P = dayPlan(), ph = phaseOf(P.w), done = P.items.filter(taskDone).length;
  const totalMin = P.items.reduce((a, b) => a + b.m, 0);
  const behind = expectedLessons() - doneCount();
  const pct = Math.round(doneCount() / LESSONS.length * 100);
  let alert = "";
  if (dayNo() > TOTAL_DAYS) alert = `<div class="alert gold"><b>Полгода позади.</b> Пройди уроки, которые остались, и переходи к плану из урока 52. Дни сверх 182 считаются как продолжение 26-й недели.</div>`;
  else if (missedYesterday()) alert = `<div class="alert warn"><b>Вчера ты пропустил занятие.</b> Один пропуск — случайность, два — привычка. Сегодня сделай хотя бы урок и карточки.</div>`;
  if (behind >= 2) alert += `<div class="alert warn">Отставание от плана: <b>${behind}</b> ${behind < 5 ? "урока" : "уроков"}. Сегодня в плане есть уроки «Догнать».</div>`;
  const P1 = P.items.map(it => {
    const on = taskDone(it);
    return `<div class="task ${on ? "done" : ""}">
      <button class="chk ${on ? "on" : ""}" data-task="${it.id}" aria-label="Отметить" ${it.auto ? "disabled" : ""}>${on ? "✓" : ""}</button>
      <div class="grow"><div class="ttl">${esc(it.t)}</div><div class="desc">${esc(it.d)}</div>${it.href ? `<a class="go" href="${it.href}">Открыть →</a>` : ""}</div>
      <div class="mins">${it.m} мин</div></div>`;
  }).join("");
  const dows = ["", "Урок", "Урок", "Урок", "Урок", "Урок", "Практикум", "Тест и разбор"];
  return `
  <section class="hero">
    <canvas id="heroSpark" width="220" height="110" aria-hidden="true"></canvas>
    <div class="eyebrow">Этап ${ph.n} · ${esc(ph.t)} · неделя ${P.w}: ${esc(WEEKS[P.w].t)}</div>
    <h1>День ${P.d}</h1>
    <div class="meta"><span>${dows[P.dow]}</span><span>Сделано ${done} из ${P.items.length}</span><span>≈ ${Math.round(totalMin / 6) / 10} ч</span></div>
    <div style="margin-top:12px" class="bar"><i style="width:${pct}%"></i></div>
    <div class="small" style="margin-top:6px;opacity:.85">Курс: ${doneCount()} из ${LESSONS.length} уроков · ${pct}%</div>
  </section>
  ${alert}
  <section class="card"><div class="row" style="justify-content:space-between;margin-bottom:6px"><h2>План на сегодня</h2><span class="pill ${done === P.items.length ? "ok" : ""}">${done === P.items.length ? "Готово" : done + "/" + P.items.length}</span></div>
  ${P1}</section>
  <section class="card stack"><div class="eyebrow">Цель этапа</div><div>${esc(ph.goal)}</div>
   <div class="row"><a class="btn sm ghost" style="text-decoration:none" href="#course">Вся программа</a><a class="btn sm line" style="text-decoration:none" href="#prefs">Настройки</a></div></section>
  <section class="card stack"><div class="eyebrow">Ссылки на каждый день</div>
   <div class="chips">
    <a class="chip" target="_blank" rel="noopener" href="https://www.infomoney.com.br/mercados/">InfoMoney</a>
    <a class="chip" target="_blank" rel="noopener" href="https://br.tradingview.com/symbols/BMFBOVESPA-IBOV/">Ibovespa в TradingView</a>
    <a class="chip" target="_blank" rel="noopener" href="https://br.investing.com/economic-calendar/">Календарь событий</a>
    <a class="chip" target="_blank" rel="noopener" href="https://statusinvest.com.br/">Status Invest</a>
    <a class="chip" target="_blank" rel="noopener" href="https://www.bcb.gov.br/">Banco Central</a>
    <a class="chip" target="_blank" rel="noopener" href="https://www.b3.com.br/">B3</a>
   </div>
   <div class="small muted">Приложение учит, а не советует, что покупать. Решения о сделках и налогах — твои; налоговые вопросы сверяй с контадором.</div>
  </section>`;
}

// ===== КУРС =====
function vCourse() {
  const cw = weekNo();
  return `<div class="stack"><h1>Программа на 26 недель</h1>
  <p class="muted" style="margin:0">52 урока, 6 этапов. Каждую неделю: уроки в будни, практикум в субботу, тест в воскресенье. 3–4 часа в день.</p></div>` +
  PHASES.map(p => `<section class="phase">
    <div class="phase-h"><span class="phase-n">${p.n}</span><div><h2>${esc(p.t)}</h2><div class="small muted">Недели ${p.w[0]}–${p.w[1]} · ${esc(p.goal)}</div></div></div>
    ${Array.from({length: p.w[1] - p.w[0] + 1}, (_, i) => p.w[0] + i).map(w => {
      const ls = LESSONS.filter(l => l.w === w), dn = ls.filter(l => S.done[l.id]).length, tst = S.tests[w];
      return `<details class="week ${w === cw ? "cur" : ""}" ${w === cw ? "open" : ""}>
        <summary><span class="wn">НЕД ${w}</span><span class="grow"><b>${esc(WEEKS[w].t)}</b></span>
        ${tst ? `<span class="pill ${tst.best >= 80 ? "ok" : "gold"}">тест ${tst.best}%</span>` : ""}<span class="pill ${dn === ls.length ? "ok" : ""}">${dn}/${ls.length}</span></summary>
        ${ls.map(l => `<a class="lrow" href="#lesson-${l.id}"><span class="dot ${S.done[l.id] ? "on" : ""}"></span><span class="grow">${lessonNo(l.id)}. ${esc(l.t)}</span><span class="mins">${l.min} мин</span></a>`).join("")}
        <a class="lrow" href="#test-${w}"><span class="dot ${tst ? "on" : ""}"></span><span class="grow"><b>Тест недели ${w}</b></span><span class="mins">10 вопр.</span></a>
      </details>`;
    }).join("")}
  </section>`).join("");
}

// ===== УРОК =====
let quizState = {};
function vLesson(id) {
  const L = LBYID[id]; if (!L) return `<p>Урок не найден. <a href="#course">К программе</a></p>`;
  const i = LESSONS.indexOf(L), prev = LESSONS[i - 1], next = LESSONS[i + 1];
  quizState = {id, ans: {}};
  return `<div class="stack">
    <a href="#course" class="small" style="text-decoration:none">← Программа</a>
    <div class="eyebrow">Неделя ${L.w} · урок ${i + 1} из ${LESSONS.length} · ${L.min} мин ${S.done[id] ? '· <span class="pill ok">пройден</span>' : ""}</div>
    <h1>${esc(L.t)}</h1></div>
  <article class="card lesson">${md(L.body)}</article>
  <section class="card stack"><div class="eyebrow">Разобрать глубже с наставником</div>
    <div class="chips">
      <button class="chip" data-ask="simple">Объясни проще</button>
      <button class="chip" data-ask="example">Пример на реальной акции B3</button>
      <button class="chip" data-ask="drill">Задай мне 3 вопроса</button>
      <button class="chip" data-ask="pt">Термины на португальском</button>
    </div></section>
  <section class="card"><div class="row" style="justify-content:space-between"><h2>Тест урока</h2><span class="pill" id="qscore">${S.quiz[id] != null ? "лучший: " + S.quiz[id] + "/3" : "2 из 3 — зачёт"}</span></div>
    <div id="quiz">${L.q.map((q, qi) => `<div class="q"><div class="ttl">${qi + 1}. ${esc(q[0])}</div>
      ${q[1].map((o, oi) => `<button class="opt" data-q="${qi}" data-o="${oi}">${esc(o)}</button>`).join("")}<div class="expl" id="ex${qi}" hidden></div></div>`).join("")}</div>
    <div id="qres"></div>
  </section>
  <div class="row" style="justify-content:space-between">
    ${prev ? `<a class="btn sm ghost" style="text-decoration:none" href="#lesson-${prev.id}">← ${lessonNo(prev.id)}</a>` : "<span></span>"}
    ${!S.done[id] ? `<button class="btn sm line" id="markDone">Отметить пройденным без теста</button>` : ""}
    ${next ? `<a class="btn sm ghost" style="text-decoration:none" href="#lesson-${next.id}">${lessonNo(next.id)} →</a>` : "<span></span>"}
  </div>`;
}
function answerQuiz(qi, oi) {
  const L = LBYID[quizState.id], q = L.q[qi];
  if (quizState.ans[qi] != null) return;
  quizState.ans[qi] = oi;
  document.querySelectorAll(`.opt[data-q="${qi}"]`).forEach(b => {
    b.disabled = true; const o = +b.dataset.o;
    if (o === q[2]) b.classList.add("right"); else if (o === oi) b.classList.add("wrong");
  });
  const ex = $("#ex" + qi); ex.hidden = false; ex.textContent = (oi === q[2] ? "Верно. " : "Неверно. ") + q[3];
  if (Object.keys(quizState.ans).length === L.q.length) {
    const sc = L.q.reduce((a, q2, i) => a + (quizState.ans[i] === q2[2] ? 1 : 0), 0);
    S.quiz[L.id] = Math.max(S.quiz[L.id] || 0, sc);
    let msg;
    if (sc >= 2) { if (!S.done[L.id]) S.done[L.id] = today(); msg = `<div class="alert ok" style="margin-top:12px"><b>${sc} из 3 — урок пройден.</b> Новые термины добавлены в карточки.</div>`; }
    else msg = `<div class="alert warn" style="margin-top:12px"><b>${sc} из 3.</b> Перечитай урок или спроси наставника, потом попробуй снова. <button class="btn sm ghost" onclick="render()">Пройти заново</button></div>`;
    touch(); save();
    $("#qres").innerHTML = msg; $("#qscore").textContent = "лучший: " + S.quiz[L.id] + "/3";
  }
}

// ===== ТЕСТ НЕДЕЛИ =====
let testState = null;
function vTest(w) {
  if (!(w >= 1 && w <= 26)) return `<p>Нет такой недели.</p>`;
  const pool = [];
  LESSONS.filter(l => l.w <= w).forEach(l => l.q.forEach(q => pool.push({q, l, weight: l.w >= w - 1 ? 3 : 1})));
  const recent = shuffle(pool.filter(p => p.weight === 3)), old = shuffle(pool.filter(p => p.weight === 1));
  const pick = recent.slice(0, Math.min(6, recent.length));
  pick.push(...old.slice(0, 10 - pick.length));
  if (pick.length < 10) pick.push(...recent.slice(pick.length, 10));
  testState = {w, qs: shuffle(pick).slice(0, 10), ans: {}};
  const t = S.tests[w];
  return `<div class="stack"><a href="#course" class="small" style="text-decoration:none">← Программа</a>
  <div class="eyebrow">Неделя ${w} · ${esc(WEEKS[w].t)}</div><h1>Тест недели</h1>
  <p class="muted" style="margin:0">10 вопросов: в основном по последним двум неделям и немного из прошлого — чтобы не забывалось. ${t ? "Лучший результат: " + t.best + "%." : "Цель — 80%."}</p></div>
  <section class="card">${testState.qs.map((p, qi) => `<div class="q"><div class="eyebrow">урок ${lessonNo(p.l.id)}</div><div class="ttl">${qi + 1}. ${esc(p.q[0])}</div>
    ${p.q[1].map((o, oi) => `<button class="opt" data-tq="${qi}" data-o="${oi}">${esc(o)}</button>`).join("")}<div class="expl" id="tex${qi}" hidden></div></div>`).join("")}
  <div id="tres"></div></section>`;
}
function answerTest(qi, oi) {
  const p = testState.qs[qi]; if (testState.ans[qi] != null) return;
  testState.ans[qi] = oi;
  document.querySelectorAll(`.opt[data-tq="${qi}"]`).forEach(b => { b.disabled = true; const o = +b.dataset.o; if (o === p.q[2]) b.classList.add("right"); else if (o === oi) b.classList.add("wrong"); });
  const ex = $("#tex" + qi); ex.hidden = false; ex.textContent = (oi === p.q[2] ? "Верно. " : "Неверно. ") + p.q[3];
  if (Object.keys(testState.ans).length === testState.qs.length) {
    const ok = testState.qs.filter((p2, i) => testState.ans[i] === p2.q[2]).length, pct = ok * 10, w = testState.w;
    const prev = S.tests[w];
    S.tests[w] = {best: Math.max(prev ? prev.best : 0, pct), last: pct, d: today()};
    touch(); save();
    const wrong = [...new Set(testState.qs.filter((p2, i) => testState.ans[i] !== p2.q[2]).map(p2 => p2.l.id))];
    $("#tres").innerHTML = `<div class="alert ${pct >= 80 ? "ok" : "warn"}" style="margin-top:12px"><b>${pct}%</b> — ${pct >= 80 ? "отлично, неделя закрыта." : "ниже 80%. Повтори уроки:"}
      ${wrong.length ? `<div class="chips" style="margin-top:8px">${wrong.map(id => `<a class="chip" href="#lesson-${id}">${lessonNo(id)}. ${esc(LBYID[id].t)}</a>`).join("")}</div>` : ""}
      <div class="row" style="margin-top:10px"><button class="btn sm ghost" onclick="render()">Новый тест</button></div></div>`;
  }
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
const Sim = {bars: [], cur: 0, tk: "", trade: null, stop: "swing", tgt: 2, hint: false, last: null, tab: "sim", timer: null};
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function newChart() {
  const L = "ABCDEFGHIJKLMNOPRSTUVW"; Sim.tk = Array.from({length: 4}, () => L[Math.floor(Math.random() * L.length)]).join("") + (Math.random() < .5 ? "3" : "4");
  let p = 12 + Math.random() * 50, seg = 0, drift = 0, vol = .018; const base = 1e6 * (2 + Math.random() * 6), bars = [];
  for (let i = 0; i < 340; i++) {
    if (seg <= 0) { seg = 15 + Math.floor(Math.random() * 45); const r = Math.random(); drift = r < .45 ? .0015 + Math.random() * .003 : r < .72 ? -(.001 + Math.random() * .003) : (Math.random() - .5) * .001; vol = .011 + Math.random() * .013; }
    seg--;
    const o = p * (1 + gauss() * vol * .25), c = o * (1 + drift + gauss() * vol);
    const h = Math.max(o, c) * (1 + Math.abs(gauss()) * vol * .45), l = Math.min(o, c) * (1 - Math.abs(gauss()) * vol * .45);
    const r2 = x => Math.round(x * 100) / 100;
    bars.push({o: r2(o), h: r2(h), l: r2(l), c: r2(c), v: base * (.55 + Math.abs(c / o - 1) * 45 + Math.random() * .5)});
    p = c;
  }
  Sim.bars = bars; Sim.cur = 90 + Math.floor(Math.random() * 40); Sim.trade = null; Sim.last = null; Sim.hint = false;
}
function sma(i, n) { if (i < n - 1) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += Sim.bars[k].c; return s / n; }
function atr(i, n = 14) { let s = 0; for (let k = i - n + 1; k <= i; k++) { const b = Sim.bars[k], pc = Sim.bars[k - 1].c; s += Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)); } return s / n; }
function context(i) {
  const b = Sim.bars[i], m20 = sma(i, 20), m50 = sma(i, 50), m50p = sma(i - 10, 50), a = atr(i);
  const up = b.c > m50 && m50 > m50p, dn = b.c < m50 && m50 < m50p;
  const hi20 = Math.max(...Sim.bars.slice(i - 20, i + 1).map(x => x.h));
  const near20 = Math.abs(b.c - m20) <= a;
  const room = (hi20 - b.c) / a;
  let txt = up ? "Цена выше растущей MM50 — восходящий контекст, можно искать лонг." : dn ? "Цена ниже падающей MM50 — нисходящий контекст. По правилам курса лонг не ищем." : "MM50 почти плоская — боковик или переход. Сигналы ненадёжны.";
  if (up) txt += near20 ? " Цена у MM20 (в пределах 1 ATR) — это зона отката." : b.c > m20 + 2 * a ? " Цена далеко над MM20 — вход сейчас будет «в воздухе», лучше дождаться отката." : " Цена между уровнями, жди отката к MM20.";
  txt += " ATR(14) = " + fmt(a) + ". До максимума 20 дней — " + fmt(room, 1) + " ATR.";
  return {txt, up, near20, a, m20, m50};
}
function vSim() {
  if (!Sim.bars.length) newChart();
  const s = S.sim, wr = s.n ? Math.round(s.w / s.n * 100) : 0, avg = s.n ? s.sumR / s.n : 0;
  const tabs = `<div class="row" style="justify-content:space-between"><h1>${Sim.tab === "sim" ? "Тренажёр" : "Калькулятор позиции"}</h1>
    <div class="seg"><button data-stab="sim" class="${Sim.tab === "sim" ? "on" : ""}">График</button><button data-stab="calc" class="${Sim.tab === "calc" ? "on" : ""}">Калькулятор</button></div></div>`;
  if (Sim.tab === "calc") return tabs + vCalc();
  const tr = Sim.trade, ctx = context(Sim.cur);
  return tabs + `
  <p class="muted small" style="margin:0">Учебные дневные графики: данные сгенерированы, как у реальной акции. Торгуем лонг по правилам курса. Будущее скрыто.</p>
  <div class="chartbox"><canvas id="cv" aria-label="Свечной график"></canvas>
    <div class="legend"><span>${esc(Sim.tk)} · D1</span><span style="color:var(--ma20)">MM20</span><span style="color:var(--ma50)">MM50</span></div></div>
  <div class="row small mono" style="justify-content:space-between"><span>Закрытие ${fmt(Sim.bars[Sim.cur].c)}</span><span>ATR ${fmt(ctx.a)}</span><span>День ${Sim.cur}</span></div>
  ${Sim.hint ? `<div class="alert gold small">${esc(ctx.txt)}</div>` : ""}
  ${tr ? `<div class="card stack"><div class="row" style="justify-content:space-between"><b>Сделка открыта</b><span class="pill gold">${tr.held} дн.</span></div>
     <div class="out small"><span>Вход</span><b>${fmt(tr.entry)}</b><span>Стоп</span><b style="color:var(--down)">${fmt(tr.stop)}</b><span>Цель (${Sim.tgt}R)</span><b style="color:var(--up)">${fmt(tr.target)}</b></div></div>`
  : `<div class="card stack">
      <div class="row"><span class="small muted" style="width:52px">Стоп</span><div class="chips">
        <button class="chip ${Sim.stop === "swing" ? "on" : ""}" data-stop="swing">под минимум 5 дней</button>
        <button class="chip ${Sim.stop === "atr" ? "on" : ""}" data-stop="atr">1,5 ATR</button></div></div>
      <div class="row"><span class="small muted" style="width:52px">Цель</span><div class="chips">
        <button class="chip ${Sim.tgt === 2 ? "on" : ""}" data-tgt="2">2R</button><button class="chip ${Sim.tgt === 3 ? "on" : ""}" data-tgt="3">3R</button></div></div>
      <div class="grid3 acts"><button class="btn ghost" id="next1">Свеча →</button><button class="btn ghost" id="next5">+5 свечей</button><button class="btn up" id="buy">Купить</button></div>
      <div class="row"><button class="btn sm line" id="hintBtn">${Sim.hint ? "Скрыть подсказку" : "Подсказка контекста"}</button><button class="btn sm line" id="newChart">Новый график</button></div>
    </div>`}
  ${Sim.last ? `<div class="alert ${Sim.last.r >= 0 ? "ok" : "warn"}"><b>${Sim.last.r >= 0 ? "+" : ""}${fmt(Sim.last.r)}R</b> — ${esc(Sim.last.why)}
     <div class="small" style="margin-top:4px">${esc(Sim.last.ctx)}</div>
     <div class="row" style="margin-top:8px"><button class="btn sm ghost" id="askTrade">Разобрать сделку с наставником</button></div></div>` : ""}
  <div class="stats">
    <div class="stat"><b>${s.n}</b><span>сделок</span></div>
    <div class="stat"><b>${wr}%</b><span>прибыльных</span></div>
    <div class="stat"><b style="color:${avg >= 0 ? "var(--up)" : "var(--down)"}">${avg >= 0 ? "+" : ""}${fmt(avg)}</b><span>средний R</span></div>
    <div class="stat"><b>${S.simDay[today()] || 0}</b><span>сегодня</span></div>
  </div>
  ${s.hist.length ? `<div class="card stack"><div class="eyebrow">Последние сделки (R)</div><div class="rlist">${s.hist.slice(-30).map(r => `<span style="background:${r >= 0 ? "var(--accent-soft)" : "var(--down-soft)"}">${r >= 0 ? "+" : ""}${fmt(r, 1)}</span>`).join("")}</div>
   <div class="small muted">Ожидание считается по всем ${s.n} сделкам. Цель к 15-й неделе — средний R выше +0,2 на 50+ сделках.</div></div>` : ""}`;
}
function drawChart() {
  const cv = $("#cv"); if (!cv) return;
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const n = Math.max(30, Math.min(90, Math.floor(W / 6.5))), end = Sim.cur, start = Math.max(0, end - n + 1), bars = Sim.bars.slice(start, end + 1);
  const padR = 52, padT = 26, volH = H * .17, ph = H - padT - volH - 10;
  let hi = Math.max(...bars.map(b => b.h)), lo = Math.min(...bars.map(b => b.l));
  if (Sim.trade) { hi = Math.max(hi, Sim.trade.target); lo = Math.min(lo, Sim.trade.stop); }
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
    bars.forEach((_, i) => { const m = sma(start + i, p); if (m == null) return; if (!st) { g.moveTo(x(i), y(m)); st = true; } else g.lineTo(x(i), y(m)); });
    g.stroke();
  });
  if (Sim.trade) {
    const tr = Sim.trade, x0 = x(Math.max(0, tr.at - start));
    [[tr.entry, "--fg", "вход"], [tr.stop, "--down", "стоп"], [tr.target, "--up", "цель"]].forEach(([p, c, lab]) => {
      g.strokeStyle = col(c); g.setLineDash([4, 3]); g.lineWidth = 1.2; g.beginPath(); g.moveTo(x0, y(p)); g.lineTo(W - padR, y(p)); g.stroke(); g.setLineDash([]);
      g.fillStyle = col(c); g.fillRect(W - padR, y(p) - 8, padR, 16); g.fillStyle = col("--bg"); g.fillText(fmt(p), W - padR + 4, y(p));
      g.fillStyle = col(c); g.fillText(lab, x0 + 4, y(p) - 9);
    });
  }
  const last = bars[bars.length - 1]; g.fillStyle = col("--fg"); g.fillRect(W - padR, y(last.c) - 8, padR, 16); g.fillStyle = col("--bg"); g.fillText(fmt(last.c), W - padR + 4, y(last.c));
}
function simStep(k = 1) {
  if (Sim.cur + k >= Sim.bars.length - 1) { newChart(); render(); return; }
  Sim.cur += k; Sim.last = null; render();
}
function simBuy() {
  if (Sim.cur >= Sim.bars.length - 35) { newChart(); render(); return; }
  const i = Sim.cur, b = Sim.bars[i], a = atr(i), ctx = context(i);
  const entry = b.c;
  let stop = Sim.stop === "swing" ? Math.min(...Sim.bars.slice(i - 4, i + 1).map(x => x.l)) - .1 * a : entry - 1.5 * a;
  if (stop >= entry - .2 * a) stop = entry - 1.5 * a;
  stop = Math.round(stop * 100) / 100;
  const target = Math.round((entry + Sim.tgt * (entry - stop)) * 100) / 100;
  Sim.trade = {entry, stop, target, at: i, held: 0, ctx: ctx.txt, good: ctx.up && ctx.near20};
  render();
  Sim.timer = setInterval(simTick, 160);
}
function simTick() {
  const tr = Sim.trade; if (!tr) { clearInterval(Sim.timer); return; }
  Sim.cur++; tr.held++;
  const b = Sim.bars[Sim.cur]; let exit = null, why = "";
  if (b.o <= tr.stop) { exit = b.o; why = "гэп ниже стопа, выход по открытию — стоп не защищает от гэпа"; }
  else if (b.l <= tr.stop) { exit = tr.stop; why = "сработал стоп"; }
  else if (b.o >= tr.target) { exit = b.o; why = "гэп выше цели, фиксация по открытию"; }
  else if (b.h >= tr.target) { exit = tr.target; why = "цель достигнута"; }
  else if (tr.held >= 30) { exit = b.c; why = "временной стоп: 30 дней без результата"; }
  if (exit != null || Sim.cur >= Sim.bars.length - 2) {
    if (exit == null) { exit = b.c; why = "график закончился"; }
    clearInterval(Sim.timer);
    const r = (exit - tr.entry) / (tr.entry - tr.stop);
    const s = S.sim; s.n++; if (r > 0) s.w++; s.sumR += r; s.hist.push(Math.round(r * 100) / 100); if (s.hist.length > 200) s.hist = s.hist.slice(-200);
    const t = today(); S.simDay[t] = (S.simDay[t] || 0) + 1; touch(); save();
    const verdict = tr.good ? "Вход был по правилам (тренд + откат к MM20)." : "Вход НЕ соответствовал правилам курса: " + (tr.ctx.includes("нисходящий") ? "против тренда." : tr.ctx.includes("боковик") ? "в боковике." : "не у зоны отката.");
    Sim.last = {r, why, ctx: verdict + (r < 0 && tr.good ? " Убыток по правилам — нормальная часть системы." : r > 0 && !tr.good ? " Прибыль вне правил — опасная удача, не закрепляй её." : ""), trade: {...tr, exit}};
    Sim.trade = null;
  }
  render();
}
function vCalc() {
  return `<section class="card stack">
    <p class="muted small" style="margin:0">Сколько акций купить, чтобы при срабатывании стопа потерять ровно заданный % капитала (урок 37).</p>
    <div class="grid2">
      <label class="f">Капитал, R$<input id="cCap" type="number" inputmode="decimal" value="${S.capital}"></label>
      <label class="f">Риск на сделку, %<input id="cRisk" type="number" inputmode="decimal" step="0.25" value="${S.risk}"></label>
      <label class="f">Цена входа<input id="cEnt" type="number" inputmode="decimal" step="0.01" value="33.00"></label>
      <label class="f">Стоп<input id="cStop" type="number" inputmode="decimal" step="0.01" value="32.20"></label>
      <label class="f">Цель (необязательно)<input id="cTgt" type="number" inputmode="decimal" step="0.01" value="34.90"></label>
    </div>
    <div id="cOut"></div></section>
  <div class="small muted">Пример предзаполнен из урока 37. Капитал и риск запоминаются.</div>`;
}
function calc() {
  const v = id => parseFloat(String($(id).value).replace(",", "."));
  const cap = v("#cCap"), rk = v("#cRisk"), en = v("#cEnt"), st = v("#cStop"), tg = v("#cTgt");
  const out = $("#cOut");
  if (!(cap > 0 && rk > 0 && en > 0 && st > 0)) { out.innerHTML = `<div class="muted">Заполни капитал, риск, вход и стоп.</div>`; return; }
  if (st >= en) { out.innerHTML = `<div class="alert warn">Для лонга стоп должен быть ниже цены входа.</div>`; return; }
  const riskR = cap * rk / 100, per = en - st;
  let q = Math.floor(riskR / per);
  let capped = false; if (q * en > cap * .5) { q = Math.floor(cap * .5 / en); capped = true; }
  const lots = Math.floor(q / 100) * 100, frac = q - lots, pos = q * en, rr = tg > en ? (tg - en) / per : null;
  out.innerHTML = `<div class="row" style="align-items:baseline;gap:8px"><span class="big mono">${q}</span><span class="muted">акций</span></div>
  <div class="out"><span>Стандартный лот</span><b>${lots}</b><span>Дробный рынок (…F)</span><b>${frac}</b>
  <span>Сумма позиции</span><b>${brl(pos)}</b><span>Доля капитала</span><b>${fmt(pos / cap * 100, 1)}%</b>
  <span>Риск при стопе</span><b style="color:var(--down)">${brl(q * per)}</b><span>Стоп от входа</span><b>${fmt(per / en * 100, 1)}%</b>
  ${rr != null ? `<span>Потенциал / риск</span><b style="color:${rr >= 2 ? "var(--up)" : "var(--down)"}">${fmt(rr, 2)} : 1</b><span>Прибыль в цели</span><b>${brl(q * (tg - en))}</b>` : ""}</div>
  ${capped ? `<div class="alert gold small" style="margin-top:10px">Позиция ограничена 50% капитала (правило курса против гэп-риска).</div>` : ""}
  ${rr != null && rr < 2 ? `<div class="alert warn small" style="margin-top:10px">Потенциал меньше 2R — по правилам курса сделку пропускаем.</div>` : ""}`;
  if (cap !== S.capital || rk !== S.risk) { S.capital = cap; S.risk = rk; save(); }
}

// ===== ЖУРНАЛ =====
let jType = "note";
function vJournal() {
  const items = J.items.slice().sort((a, b) => b.ts - a.ts);
  return `<h1>Журнал</h1>
  <section class="card stack">
    <div class="seg"><button data-jt="note" class="${jType === "note" ? "on" : ""}">Заметка</button><button data-jt="trade" class="${jType === "trade" ? "on" : ""}">Сделка</button></div>
    ${jType === "trade" ? `<div class="grid3">
      <label class="f">Тикер<input id="jTk" placeholder="ITUB4"></label>
      <label class="f">Тип<select id="jKind"><option value="paper">Бумага</option><option value="sim">Тренажёр</option><option value="real">Реальная</option></select></label>
      <label class="f">Кол-во<input id="jQty" type="number" inputmode="numeric"></label>
      <label class="f">Вход<input id="jEnt" type="number" step="0.01" inputmode="decimal"></label>
      <label class="f">Стоп<input id="jSt" type="number" step="0.01" inputmode="decimal"></label>
      <label class="f">Выход<input id="jEx" type="number" step="0.01" inputmode="decimal" placeholder="пусто — открыта"></label>
    </div>
    <div class="grid2"><label class="f">Эмоция до/после<input id="jEmo" placeholder="спокоен / раздражён"></label>
      <label class="f">Правила соблюдены?<select id="jRules"><option value="yes">Да</option><option value="no">Нет</option></select></label></div>` : ""}
    <label class="f">${jType === "trade" ? "Сетап, контекст, урок" : "Что узнал, что непонятно, что завтра"}<textarea id="jText" maxlength="4000" placeholder="${jType === "trade" ? "Недельный тренд вверх, откат к MM20, молот у 32,00…" : "Сегодня разобрался со стаканом. Непонятно, почему…"}"></textarea></label>
    <button class="btn" id="jSave">Сохранить запись</button>
  </section>
  ${tradeStats()}
  <section class="card"><div class="eyebrow" style="margin-bottom:6px">Записи · ${items.length}</div>
   ${items.length ? items.slice(0, 120).map(e => `<div class="entry"><div class="row" style="justify-content:space-between"><span class="small mono muted">${e.date}</span>
     ${e.type === "trade" ? `<span class="pill ${e.r == null ? "gold" : e.r >= 0 ? "ok" : "dn"}">${esc(e.tk)} · ${e.r == null ? "открыта" : (e.r >= 0 ? "+" : "") + fmt(e.r) + "R"}</span>` : `<span class="pill">заметка</span>`}</div>
     ${e.type === "trade" ? `<div class="small muted mono">${{paper: "бумага", sim: "тренажёр", real: "реальная"}[e.kind] || ""} · вход ${fmt(e.ent)} · стоп ${fmt(e.st)}${e.ex ? " · выход " + fmt(e.ex) : ""}${e.qty ? " · " + e.qty + " шт." : ""}${e.rules === "no" ? " · правила нарушены" : ""}${e.emo ? " · " + esc(e.emo) : ""}</div>` : ""}
     <pre>${esc(e.text)}</pre><button class="btn sm line" data-del="${e.ts}" style="margin-top:6px">Удалить</button><span id="cf${e.ts}"></span></div>`).join("") : `<div class="muted">Пока нет записей. Первая запись — ответ на вопрос: «зачем мне трейдинг и что будет успехом через полгода?»</div>`}
  </section>`;
}
function tradeStats() {
  const t = J.items.filter(e => e.type === "trade" && e.r != null);
  if (!t.length) return "";
  const w = t.filter(e => e.r > 0), l = t.filter(e => e.r <= 0);
  const exp = t.reduce((a, e) => a + e.r, 0) / t.length, gp = w.reduce((a, e) => a + e.r, 0), gl = -l.reduce((a, e) => a + e.r, 0);
  const viol = t.filter(e => e.rules === "no").length;
  return `<section class="stats"><div class="stat"><b>${t.length}</b><span>закрыто</span></div><div class="stat"><b>${Math.round(w.length / t.length * 100)}%</b><span>прибыльных</span></div>
   <div class="stat"><b style="color:${exp >= 0 ? "var(--up)" : "var(--down)"}">${exp >= 0 ? "+" : ""}${fmt(exp)}</b><span>ожидание R</span></div><div class="stat"><b>${gl ? fmt(gp / gl) : "—"}</b><span>profit factor</span></div></section>
   ${viol ? `<div class="small muted">Нарушений правил: ${viol} из ${t.length} (${Math.round(viol / t.length * 100)}%). Цель — меньше 10%.</div>` : ""}`;
}
function saveEntry() {
  const text = $("#jText").value.trim(), e = {ts: Date.now(), date: today(), type: jType, text};
  if (jType === "trade") {
    const n = id => { const v = parseFloat(String($(id).value).replace(",", ".")); return isFinite(v) ? v : null; };
    e.tk = $("#jTk").value.trim().toUpperCase() || "—"; e.kind = $("#jKind").value; e.qty = n("#jQty"); e.ent = n("#jEnt"); e.st = n("#jSt"); e.ex = n("#jEx"); e.emo = $("#jEmo").value.trim(); e.rules = $("#jRules").value;
    if (e.ent == null || e.st == null || e.st >= e.ent) { $("#jText").placeholder = "Укажи вход и стоп (стоп ниже входа)"; $("#jEnt").focus(); return; }
    e.r = e.ex != null ? Math.round((e.ex - e.ent) / (e.ent - e.st) * 100) / 100 : null;
  } else if (!text) { $("#jText").focus(); return; }
  J.items.push(e); if (J.items.length > 600) J.items = J.items.slice(-600);
  touch(); save("j"); save(); render();
}

// ===== НАСТАВНИК (Claude) =====
let sampleFn = undefined, chatBusy = false, chatCtl = null;
function tutorRules() {
  const d = Math.min(dayNo(), TOTAL_DAYS), w = weekNo(d), nl = nextLesson();
  return `Ты — наставник по трейдингу в учебном приложении «Trilha B3». Ученик — русскоязычный взрослый, недавно переехал в Бразилию, торгует через брокера XP на бирже B3. В 2011 году немного изучал Форекс, сейчас начинает с нуля. Курс — 26 недель по 3–4 часа в день: свинг-трейдинг акциями B3, только лонг, без плеча, риск 1% на сделку, минимум 2R, стратегия «покупка отката к MM20 в восходящем тренде», бэктест, бумажная торговля, затем минимальные реальные сделки. Фьючерсы WIN/WDO и дейтрейд — только теория.
Сейчас день ${d} из 182, неделя ${w} («${WEEKS[w].t}»), пройдено уроков: ${doneCount()} из 52${nl ? `, следующий урок: «${nl.t}»` : ""}.
Правила ответа: отвечай по-русски, коротко и конкретно (обычно до 200 слов), простым языком, с примерами на реальных бразильских акциях, португальские термины давай в скобках. Если ученик ошибается — прямо скажи и объясни. Ты не видишь рынок в реальном времени: не называй текущие цены, Selic, курс — предложи, где проверить. Не давай персональных рекомендаций «купи эту акцию сейчас»; учи принимать решения по правилам. Налоговые правила Бразилии меняются: в спорных вопросах советуй сверяться с Receita Federal или контадором. Не используй Markdown-заголовки и таблицы — это мобильный чат; списки через дефис можно.`;
}
async function getSample() { if (sampleFn !== undefined) return sampleFn; try { sampleFn = window.claude && claude.use ? await claude.use("sample") : null; } catch (e) { sampleFn = null; } return sampleFn; }
function vTutor() {
  const msgs = S.chat;
  return `<div class="row" style="justify-content:space-between"><h1>Наставник</h1>${msgs.length ? `<button class="btn sm line" id="chatClear">Очистить</button>` : ""}</div>
  <p class="muted small" style="margin:0">Спрашивай что угодно по курсу: термины, примеры на B3, разбор плана или сделки. Наставник знает, на каком ты этапе.</p>
  <div class="chat" id="chat">${msgs.length ? msgs.map(m => `<div class="msg ${m.role === "user" ? "me" : "ai"}">${esc(m.content)}</div>`).join("") :
   `<div class="chips">${["Чем акция отличается от фьючерса?", "Объясни стакан на примере PETR4", "Проверь мой торговый план", "Почему ставка Selic двигает рынок?", "Как устроен налог, если я продал на R$ 25 000?"].map(s => `<button class="chip" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div>`}</div>
  <div id="tutorErr"></div>
  <div class="composer"><textarea class="t" id="chatIn" placeholder="Твой вопрос…" maxlength="6000"></textarea><button class="btn" id="chatSend">Отправить</button></div>`;
}
function addMsg(role, text) { const el = document.createElement("div"); el.className = "msg " + (role === "user" ? "me" : "ai"); el.textContent = text; $("#chat").appendChild(el); return el; }
async function sendChat(text) {
  text = (text || "").trim(); if (!text || chatBusy) return;
  if (location.hash !== "#tutor") { pendingAsk = text; location.hash = "#tutor"; return; }
  const sample = await getSample();
  const err = $("#tutorErr");
  if (!sample) { err.innerHTML = `<div class="alert gold small">Наставник (Claude) работает в версии приложения на claude.ai: <a href="https://claude.ai/artifact/Ekcygx2PPFbhP7nf6CqTfT" target="_blank" rel="noopener">открыть</a>. Здесь доступны все остальные разделы.</div>`; return; }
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
  const body = L.body.replace(/\s+/g, " ").slice(0, 3500);
  const p = {
    simple: `Объясни проще, как другу, главную идею урока «${L.t}». Текст урока: ${body}`,
    example: `Покажи пример по теме урока «${L.t}» на реальной бразильской акции из Ibovespa — пошагово, с цифрами (условными, если нужны цены). Текст урока: ${body}`,
    drill: `Проверь, как я понял урок «${L.t}»: задай мне 3 открытых вопроса по одному. Сначала задай только первый и жди ответа. Текст урока: ${body}`,
    pt: `Выпиши 8–10 португальских терминов по теме урока «${L.t}» в формате «термин — перевод — как употребляют на B3». Текст урока: ${body}`
  }[kind];
  sendChat(p);
}
function askTrade() {
  const t = Sim.last && Sim.last.trade; if (!t) return;
  const closes = Sim.bars.slice(t.at - 30, t.at + 1).map(b => b.c.toFixed(2)).join(", ");
  const c = context(t.at);
  sendChat(`Разбери мою учебную сделку в тренажёре (дневной график, лонг). Закрытия последних 31 дня до входа: ${closes}. На входе: MM20 ${fmt(c.m20)}, MM50 ${fmt(c.m50)}, ATR ${fmt(c.a)}. Вход ${fmt(t.entry)}, стоп ${fmt(t.stop)}, цель ${fmt(t.target)}, выход ${fmt(t.exit)} через ${t.held} дн., результат ${fmt(Sim.last.r)}R. Подсказка приложения: ${t.ctx} Оцени по правилам курса: контекст, место входа, стоп, цель. Что было хорошо, что исправить? Коротко.`);
}

// ===== НАСТРОЙКИ =====
function vPrefs() {
  return `<h1>Настройки</h1>
  <section class="card stack">
    <label class="f">Дата начала курса (день 1)<input id="pStart" type="date" value="${S.start}"></label>
    <div class="small muted">Сдвинь дату, если начал раньше или хочешь перезапустить расписание. Пройденные уроки сохраняются.</div>
    <button class="btn sm" id="pStartSave">Сохранить дату</button>
  </section>
  <section class="card stack"><div class="eyebrow">Сохранение</div>
    <div>${cloud === "cloud" ? "Прогресс сохраняется в облаке Claude и доступен с любого устройства, где ты открываешь эту страницу под своим аккаунтом." : cloud === "local" ? "Прогресс хранится в браузере этого устройства. Делай резервную копию в файл раз в неделю." : "Подключение к облаку…"}</div></section>
  <section class="card stack"><div class="eyebrow">Резервная копия</div>
    <div class="small muted">Сохрани прогресс и журнал в файл, чтобы перенести на другое устройство или не потерять при очистке браузера.</div>
    <div class="row"><button class="btn sm ghost" id="bkSave">Сохранить в файл</button><label class="btn sm line" style="cursor:pointer">Загрузить из файла<input type="file" id="bkLoad" accept="application/json,.json" hidden></label></div>
    <div id="bkMsg" class="small"></div></section>
  <section class="card stack"><div class="eyebrow">Сброс</div>
    <div class="small muted">Удалит весь прогресс: уроки, тесты, карточки, статистику тренажёра. Журнал останется.</div>
    <div id="resetBox"><button class="btn sm dn" id="pReset">Сбросить прогресс</button></div></section>
  <section class="card small muted">Trilha B3 — учебное приложение. Это не инвестиционная рекомендация. Правила B3, XP и налогов меняются — сверяйся с первоисточниками.</section>`;
}

// ===== ОБРАБОТЧИКИ =====
function after(r) {
  if (r === "today" || !r) drawHero();
  if (r === "sim" && Sim.tab === "sim") drawChart();
  if (r === "sim" && Sim.tab === "calc") { ["#cCap", "#cRisk", "#cEnt", "#cStop", "#cTgt"].forEach(id => $(id).addEventListener("input", calc)); calc(); }
  if (r === "cards" && cardTab === "list") $("#gq").addEventListener("input", e => { $("#glist").innerHTML = glRows(unlockedTerms(), e.target.value); });
  if (r === "tutor") {
    const inp = $("#chatIn");
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const v = inp.value; inp.value = ""; sendChat(v); } });
    if (pendingAsk) { const p = pendingAsk; pendingAsk = null; sendChat(p); }
  }
}
document.addEventListener("click", e => {
  const t = e.target.closest("button, [data-sug]"); if (!t) { if (e.target.closest("#flash") && !cardFlip) { cardFlip = true; render(); } return; }
  const d = t.dataset;
  if (d.task) { const k = "d" + dayNo(); S.tasks[k] = S.tasks[k] || {}; S.tasks[k][d.task] = !S.tasks[k][d.task]; touch(); save(); render(); }
  else if (d.q != null && d.o != null && !d.tq) answerQuiz(+d.q, +d.o);
  else if (d.tq != null) answerTest(+d.tq, +d.o);
  else if (t.id === "markDone") { S.done[route().slice(7)] = today(); touch(); save(); render(); }
  else if (d.ask) lessonAsk(d.ask);
  else if (t.id === "flipBtn") { cardFlip = true; render(); }
  else if (d.grade != null) gradeCard(+d.grade);
  else if (d.ctab) { cardTab = d.ctab; render(); }
  else if (d.stab) { Sim.tab = d.stab; render(); }
  else if (d.stop) { Sim.stop = d.stop; render(); }
  else if (d.tgt) { Sim.tgt = +d.tgt; render(); }
  else if (t.id === "next1") simStep(1);
  else if (t.id === "next5") simStep(5);
  else if (t.id === "buy") simBuy();
  else if (t.id === "hintBtn") { Sim.hint = !Sim.hint; render(); }
  else if (t.id === "newChart") { newChart(); render(); }
  else if (t.id === "askTrade") askTrade();
  else if (d.jt) { jType = d.jt; render(); }
  else if (t.id === "jSave") saveEntry();
  else if (d.del) { const box = $("#cf" + d.del); box.innerHTML = ` <button class="btn sm dn" data-delok="${d.del}">Точно удалить</button>`; }
  else if (d.delok) { J.items = J.items.filter(x => String(x.ts) !== d.delok); save("j"); render(); }
  else if (d.sug) sendChat(d.sug);
  else if (t.id === "chatSend") { if (chatBusy) { chatCtl && chatCtl.abort(); } else { const v = $("#chatIn").value; $("#chatIn").value = ""; sendChat(v); } }
  else if (t.id === "chatClear") { S.chat = []; save(); render(); }
  else if (t.id === "pStartSave") { const v = $("#pStart").value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today()) { S.start = v; save(); location.hash = "#today"; } }
  else if (t.id === "pReset") { $("#resetBox").innerHTML = `<div class="row"><button class="btn sm dn" id="pResetOk">Да, удалить прогресс</button><button class="btn sm ghost" onclick="render()">Отмена</button></div>`; }
  else if (t.id === "pResetOk") { const keep = {capital: S.capital, risk: S.risk}; S = Object.assign(defaults(), keep, {start: today()}); save(); location.hash = "#today"; render(); }
});
document.addEventListener("keydown", e => { if (e.target.id === "flash" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); cardFlip = true; render(); } });
let rT; window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => { if (route() === "sim") drawChart(); }, 150); });

function drawHero() {
  const cv = $("#heroSpark"); if (!cv) return;
  const g = cv.getContext("2d"), col = getComputedStyle(document.documentElement).getPropertyValue("--on-accent").trim();
  let p = 60; const pts = []; for (let i = 0; i < 22; i++) { const o = p, c = p + (Math.sin(i * 1.3) * 4 + 2.2 + (i % 4 === 0 ? -6 : 0)); pts.push([o, c]); p = c; }
  const lo = Math.min(...pts.flat()) - 4, hi = Math.max(...pts.flat()) + 4, y = v => 104 - (v - lo) / (hi - lo) * 100;
  g.clearRect(0, 0, 220, 110); g.fillStyle = col; g.strokeStyle = col;
  pts.forEach(([o, c], i) => { const x = 6 + i * 10; g.beginPath(); g.moveTo(x + 3, y(Math.max(o, c) + 2)); g.lineTo(x + 3, y(Math.min(o, c) - 2)); g.stroke(); if (c >= o) g.fillRect(x, y(c), 6, Math.max(1, y(o) - y(c))); else g.strokeRect(x + .5, y(o) + .5, 5, Math.max(1, y(c) - y(o))); });
}

// ===== РЕЗЕРВНАЯ КОПИЯ И ОФЛАЙН =====
document.addEventListener("click", e => {
  if (e.target.id !== "bkSave") return;
  const json = JSON.stringify({app: "trilha-b3", v: 1, S, J}), name = "trilha-b3-" + today() + ".json";
  if (window.AndroidBridge) { const where = AndroidBridge.save(name, json); $("#bkMsg").textContent = where ? "Сохранено: " + where : "Не получилось сохранить файл."; return; }
  const blob = new Blob([json], {type: "application/json"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
document.addEventListener("change", e => {
  if (e.target.id !== "bkLoad" || !e.target.files[0]) return;
  const r = new FileReader();
  r.onload = () => { try { const d = JSON.parse(r.result); if (d.app !== "trilha-b3") throw 0; S = Object.assign(defaults(), d.S); J = Object.assign({items: []}, d.J); save(); save("j"); location.hash = "#today"; render(); }
    catch (x) { $("#bkMsg").textContent = "Это не файл резервной копии Trilha B3."; } };
  r.readAsText(e.target.files[0]);
});
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

// ===== СТАРТ =====
ensureStart();
render();
initCloud();
