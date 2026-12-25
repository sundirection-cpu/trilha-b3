// ===== РАСЧЁТЫ без интерфейса: графики тренажёра, сделки, деньги, проверка копий =====
// Проверка: node tests.js
const Engine = (() => {
  const r2 = x => Math.round(x * 100) / 100;
  const FEE = .0003, SLIP = .0005, LIMIT_GAP = .015, FIRST = 135, BARS = 420;

  // --- учебный график: одно и то же число seed всегда даёт один и тот же график ---
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function chart(seed) {
    const R = rng(seed), g = () => { let u = 0; while (!u) u = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R()); };
    const L = "ABCDEFGHIJKLMNOPRSTUVW", tk = Array.from({length: 4}, () => L[Math.floor(R() * L.length)]).join("") + (R() < .5 ? "3" : "4");
    let p = 12 + R() * 50, seg = 0, drift = 0, vol = .018; const base = 1e6 * (2 + R() * 6), bars = [];
    for (let i = 0; i < BARS; i++) {
      // рост и падение одинаково вероятны и одинаковы по силе
      if (seg <= 0) { seg = 15 + Math.floor(R() * 45); const k = R(), f = .001 + R() * .003; drift = k < .4 ? f : k < .8 ? -f : 0; vol = .011 + R() * .013; }
      seg--;
      const jump = R() < .012 ? g() * .045 : 0;
      const o = p * Math.exp(g() * vol * .25 + jump), c = o * Math.exp(drift - vol * vol / 2 + g() * vol);
      const h = Math.max(o, c) * (1 + Math.abs(g()) * vol * .45), l = Math.min(o, c) * (1 - Math.abs(g()) * vol * .45);
      bars.push({o: r2(o), h: r2(h), l: r2(l), c: r2(c), v: base * (.55 + Math.abs(c / p - 1) * 45 + R() * .5)});
      p = c;
    }
    return {seed, tk, bars, start: FIRST + Math.floor(R() * 40)};
  }
  function sma(b, i, n) { if (i < n - 1) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += b[k].c; return s / n; }
  function atr(b, i, n = 14) { let s = 0; for (let k = i - n + 1; k <= i; k++) { const x = b[k], pc = b[k - 1].c; s += Math.max(x.h - x.l, Math.abs(x.h - pc), Math.abs(x.l - pc)); } return s / n; }
  // недельный тренд только по закрытым неделям (по 5 дней)
  function weekDown(b, i) {
    const w = []; for (let k = 4; k <= i; k += 5) w.push(b[k].c);
    const m = e => w.slice(e - 10, e).reduce((a, x) => a + x, 0) / 10, n = w.length;
    return n >= 13 && w[n - 1] < m(n) && m(n) < m(n - 2);
  }
  function trigger(b, i) {
    const x = b[i], p = b[i - 1], body = Math.abs(x.c - x.o), rg = x.h - x.l || .01, low = Math.min(x.o, x.c) - x.l, top = x.h - Math.max(x.o, x.c);
    if (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c) return "бычье поглощение";
    if (x.c > p.h) return "закрытие выше максимума вчерашнего дня";
    if (low >= 2 * body && low >= rg * .55 && top <= rg * .2) return "молот";
    return "";
  }
  function plan(b, i, stopMode) {
    const a = atr(b, i), entry = r2(b[i].h + .01);
    let stop = stopMode === "atr" ? entry - 1.5 * a : Math.min(...b.slice(i - 4, i + 1).map(x => x.l)) - .1 * a;
    if (entry - stop < .3 * a) stop = entry - 1.5 * a;
    return {entry, stop: r2(stop), a};
  }
  // шесть условий входа из урока 44, которые можно проверить по графику
  function check(b, i, stopMode = "swing") {
    const x = b[i], m20 = sma(b, i, 20), m50 = sma(b, i, 50), m50p = sma(b, i - 10, 50), pl = plan(b, i, stopMode), a = pl.a;
    let hi = i - 1; for (let k = i - 1; k >= i - 40; k--) if (b[k].h > b[hi].h) hi = k;
    let h20 = i - 1; for (let k = i - 1; k >= i - 15; k--) if (b[k].h > b[h20].h) h20 = k;
    const room = (b[hi].h - pl.entry) / (pl.entry - pl.stop), tr = trigger(b, i);
    const rules = [
      {id: "trend", ok: x.c > m50 && m50 > m50p, yes: "Цена выше MM50, и MM50 растёт.", no: x.c < m50 ? "Цена ниже MM50." : "MM50 не растёт."},
      {id: "week", ok: !weekDown(b, i), yes: "Недельный график не падает.", no: "Недельный график в нисходящем тренде."},
      {id: "back", ok: x.l <= m20 + a && x.c >= m20 - a, yes: "Цена у MM20, в пределах 1 ATR.", no: x.c < m20 ? "Цена провалилась ниже MM20 больше чем на 1 ATR." : "Цена далеко над MM20, отката нет."},
      {id: "pause", ok: i - h20 >= 3, yes: "Откат или пауза длится от 3 дней.", no: "Откат короче 3 дней."},
      {id: "trig", ok: !!tr, yes: "Сигнальная свеча есть: " + tr + ".", no: "Сигнальной свечи нет."},
      {id: "room", ok: room >= 2, yes: "До прежнего максимума " + room.toFixed(1).replace(".", ",") + "R.", no: room <= 0 ? "Вход выше прежнего максимума: места до цели по этому правилу нет." : "До прежнего максимума только " + room.toFixed(1).replace(".", ",") + "R, а нужно 2R."}
    ];
    return {rules, ok: rules.every(r => r.ok), m20, m50, m50p, a, room, trig: tr, up: x.c > m50 && m50 > m50p, down: x.c < m50 && m50 < m50p};
  }

  // место для «охоты»: примерно в половине случаев сетап есть, в остальных не хватает одного или двух условий
  function hunt(rand = Math.random) {
    const want = rand() < .45;
    for (let k = 0; k < 600; k++) {
      const c = chart(1 + Math.floor(rand() * 2147483000)), from = c.start + Math.floor(rand() * 60);
      for (let i = from; i < 365; i++) {
        const q = check(c.bars, i), f = q.rules.filter(r => !r.ok).length;
        if (want ? q.ok : f >= 1 && f <= 2 && (q.trig || rand() < .15)) return {seed: c.seed, i};
      }
    }
    const c = chart(1 + Math.floor(rand() * 1e9)); return {seed: c.seed, i: c.start};
  }

  // --- ступени «Охоты»: один навык за раз. Спорные места не берём, чтобы ответ был виден глазами ---
  const STEP_KEYS = {1: ["grow", "fall", "lowwick", "highwick"], 2: ["up", "flat", "down"], 3: ["back", "far", "below"], 4: ["hammer", "engulf", "above", "none"], 5: ["room", "tight", "over"]};
  function stepTruth(n, b, i) {
    const x = b[i], c = check(b, i), a = c.a, sl = c.m50 - c.m50p, d = x.c - c.m50, ok = id => c.rules.find(r => r.id === id).ok;
    if (n === 1) { // последняя свеча: крупная и одного ясного вида
      const body = Math.abs(x.c - x.o), rg = x.h - x.l, low = Math.min(x.o, x.c) - x.l, top = x.h - Math.max(x.o, x.c);
      if (rg < .9 * a) return null;
      return body >= .72 * rg ? (x.c > x.o ? "grow" : "fall") : low >= .6 * rg && top <= .15 * rg ? "lowwick" : top >= .6 * rg && low <= .15 * rg ? "highwick" : null;
    }
    if (n === 2) {
      // линия MM50 должна вести себя одинаково все последние 40 дней, иначе глазами ответ не виден
      const ms = []; for (let k = i - 40; k <= i; k += 5) ms.push(sma(b, k, 50));
      const rise = ms.every((m, k) => !k || m > ms[k - 1]), fall = ms.every((m, k) => !k || m < ms[k - 1]), span = Math.max(...ms) - Math.min(...ms);
      let cross = 0; for (let k = i - 39; k <= i; k++) if ((b[k].c > sma(b, k, 50)) !== (b[k - 1].c > sma(b, k - 1, 50))) cross++;
      return rise && span > 3 * a && d > a ? "up" : fall && span > 3 * a && d < -a ? "down" : span < a && Math.abs(d) < a && Math.abs(c.m20 - c.m50) < .8 * a && Math.abs(sl) < .25 * a && cross >= 3 ? "flat" : null;
    }
    if (n === 3) { if (!c.up || !(sl > .5 * a)) return null; const gap = c.m20 - x.c, deep = gap >= 2.5 * a && gap >= .45 * (c.m20 - c.m50) && [1, 2].every(k => b[i - k].c < sma(b, i - k, 20));
      return ok("back") && ok("pause") && Math.abs(x.c - c.m20) <= .7 * a ? "back" : x.l > c.m20 + 2 * a ? "far" : deep ? "below" : null; }
    if (n === 4) { // сигнальная свеча на откате в тренде вверх; берём только свечи одного ясного вида
      if (!c.up || !ok("back")) return null;
      const p = b[i - 1], body = Math.abs(x.c - x.o), pb = Math.abs(p.c - p.o), rg = x.h - x.l, low = Math.min(x.o, x.c) - x.l, top = x.h - Math.max(x.o, x.c), red = p.c < p.o;
      if (rg < .6 * a) return null;
      if (x.c > x.o && red && pb >= .4 * a && x.o <= p.c && x.c >= p.o + .15 * a && x.c <= p.h && low < .6 * body && top <= .35 * body && body >= 1.15 * pb) return "engulf";
      if (rg >= 1.1 * a && low >= 2.5 * body && low >= .62 * rg && top <= .15 * rg && x.c <= p.h - .1 * a && !(red && x.c >= p.o)) return "hammer";
      if (x.c > x.o && !red && x.c >= p.h + .3 * a && body >= .55 * rg && low < body) return "above";
      if (!trigger(b, i) && x.c <= p.h - .3 * a && !(low >= 1.2 * body && low >= .4 * rg) && !(x.c > x.o && red && x.c >= p.o - .2 * a)) return "none";
      return null;
    }
    if (n === 5) { // сигнал уже есть; вход, стоп и цель нарисованы, надо сравнить расстояния
      if (!c.up || !c.trig) return null;
      const pl = plan(b, i, "swing"), risk = pl.entry - pl.stop;
      if (risk < .9 * a || risk > 3 * a) return null;
      return c.room >= 2.6 ? (c.room <= 6 ? "room" : null) : c.room <= -.4 ? (c.room >= -3 ? "over" : null) : c.room >= .5 && c.room <= 1.5 ? "tight" : null;
    }
    return null;
  }
  // цены плана для ступени 5: вход, стоп, цель (максимум за 40 дней) и место до цели в R
  function stepPlan(b, i) { const pl = plan(b, i, "swing"); let hi = i - 1; for (let k = i - 1; k >= i - 40; k--) if (b[k].h > b[hi].h) hi = k; return {entry: pl.entry, stop: pl.stop, target: b[hi].h, risk: r2(pl.entry - pl.stop), room: (b[hi].h - pl.entry) / (pl.entry - pl.stop)}; }
  function stepQ(n, rand = Math.random) {
    const keys = STEP_KEYS[n], want = keys[Math.floor(rand() * keys.length)]; let spare = null;
    for (let k = 0; k < 500; k++) {
      const c = chart(1 + Math.floor(rand() * 2147483000));
      for (let j = 0; j < 40; j++) { const i = c.start + Math.floor(rand() * 230), a = stepTruth(n, c.bars, i); if (a === want) return {seed: c.seed, i, a}; if (a && !spare) spare = {seed: c.seed, i, a}; }
    }
    return spare;
  }

  // --- сделка ---
  // opt: {stop: swing|atr, tgt: 2|3, mode: plain|half, ord: market|limit}
  function order(b, i, opt) {
    const p = plan(b, i, opt.stop);
    return {st: "wait", at: i, trig: p.entry, stop0: p.stop, stop: p.stop, opt: {...opt}, ok: check(b, i, opt.stop).ok, held: 0, left: 1, got: 0, best: 0, log: []};
  }
  function fill(t, price) { t.st = "open"; t.entry = r2(price * (1 + SLIP)); t.risk = t.entry - t.stop0; t.target = r2(t.entry + (t.opt.mode === "half" ? 2 : t.opt.tgt) * t.risk); }
  function sell(t, part, price, why) { t.got += part * price * (1 - FEE); t.left = Math.max(0, t.left - part); t.log.push(why); if (t.left < 1e-9) { t.left = 0; t.st = "done"; t.exit = r2(price); t.why = why; t.r = (t.got - t.entry * (1 + FEE)) / t.risk; } }
  // один новый день; меняет сделку t и возвращает её
  function day(b, i, t) {
    const x = b[i];
    if (t.st === "wait") {
      const rk = t.trig - t.stop0;
      if (x.o > t.trig + .5 * rk) { t.st = "none"; t.why = "Акция открылась намного выше входа. Риск стал другим, сделку пропускаем."; return t; }
      if (x.h < t.trig) { t.st = "none"; t.why = "Цена не дошла до максимума сигнальной свечи. Ордер не исполнился, денег не потеряли."; return t; }
      if (x.o <= t.stop0) { t.st = "none"; t.why = "Акция открылась ниже стопа. Сценарий отменён до входа."; return t; }
      fill(t, Math.max(x.o, t.trig)); t.from = i; t.held = 1;
      if (x.l <= t.stop) return stopHit(t, x, true, x.h >= t.target);
    } else {
      t.held++;
      if (t.sellOpen) { sell(t, t.left, r2(x.o * (1 - SLIP)), t.sellOpen); return t; }
      if (t.stuck) { if (x.h >= t.stuck) sell(t, t.left, Math.max(x.o, t.stuck), "Стоп-лимит исполнился позже, когда цена вернулась к лимиту."); return end(b, i, t); }
      if (x.o <= t.stop) return end(b, i, stopHit(t, x, false, false));
      if (x.o >= t.target && !t.half) return end(b, i, target(t, x.o, "Акция открылась выше цели, продали по открытию."));
      if (x.l <= t.stop) return end(b, i, stopHit(t, x, true, !t.half && x.h >= t.target));
    }
    if (!t.half && x.h >= t.target) target(t, t.target, "Цель достигнута.");
    if (t.st !== "open") return t;
    t.best = Math.max(t.best, (x.h - t.entry) / t.risk);
    if (t.opt.mode === "half") {
      if (t.best >= 1.5 && t.stop < t.entry) t.stop = t.entry;
      if (t.half && x.c < sma(b, i, 20)) t.sellOpen = "Остаток закрыт: цена закрылась ниже MM20.";
    }
    if (t.held >= 10 && t.best < 1) t.sellOpen = "Прошло 10 дней, а +1R не было. Выход по времени.";
    return end(b, i, t);
  }
  function target(t, price, why) {
    if (t.opt.mode === "half") { t.half = true; sell(t, .5, price, "Половина продана на 2R."); if (t.stop < t.entry) t.stop = t.entry; }
    else sell(t, t.left, price, why);
    return t;
  }
  function stopHit(t, x, inside, both) {
    const be = t.stop >= t.entry;
    if (inside) { sell(t, t.left, r2(t.stop * (1 - SLIP)), both ? "В один день задеты и стоп, и цель. Порядок не виден, поэтому считаем стоп." : be ? "Остаток закрыт по стопу на цене входа." : "Сработал стоп."); return t; }
    const lim = r2(t.stop * (1 - LIMIT_GAP));
    if (t.opt.ord === "limit" && x.o < lim) {
      if (x.h >= lim) sell(t, t.left, lim, "Гэп ниже лимита. Стоп-лимит исполнился только на отскоке.");
      else { t.stuck = lim; t.log.push("Гэп ниже лимита, стоп-лимит не исполнился."); }
      return t;
    }
    sell(t, t.left, r2(x.o * (1 - SLIP)), "Гэп ниже стопа, продали по открытию. Стоп от гэпа не спасает.");
    return t;
  }
  function end(b, i, t) { if (t.st === "open" && i >= b.length - 1) sell(t, t.left, b[i].c, "График закончился, закрыли по последней цене."); return t; }
  function quit(b, i, t) { sell(t, t.left, r2(b[i].c * (1 - SLIP)), "Закрыл руками, не по плану."); t.hand = true; return t; }

  // --- статистика ---
  function stats(list) { // list: [{r, m?}] по порядку; m = результат в R$
    const n = list.length; if (!n) return {n: 0};
    const sum = a => a.reduce((x, y) => x + y, 0), rs = list.map(e => e.r), pf = a => { const g = sum(a.filter(x => x > 0)), l = -sum(a.filter(x => x < 0)); return l ? g / l : null; };
    let eq = 0, top = 0, dd = 0, run = 0, worst = 0;
    rs.forEach(r => { eq += r; top = Math.max(top, eq); dd = Math.max(dd, top - eq); run = r < 0 ? run + 1 : 0; worst = Math.max(worst, run); });
    const mean = sum(rs) / n, sd = n > 1 ? Math.sqrt(sum(rs.map(r => (r - mean) ** 2)) / (n - 1)) : 0, m = list.filter(e => e.m != null).map(e => e.m);
    return {n, win: rs.filter(r => r > 0).length / n, mean, half: n > 1 ? 2 * sd / Math.sqrt(n) : null, pf: pf(rs), dd, worst, mn: m.length, money: m.length ? sum(m) : null, pfm: m.length ? pf(m) : null};
  }
  function result(e) { // сделка журнала: e.ent, e.st, e.ex, e.qty, e.fee
    if (e.ex == null) return {r: null, m: null};
    const per = e.ent - e.st, q = e.qty > 0 ? e.qty : null, fee = e.fee > 0 ? e.fee : 0;
    return {r: r2(((e.ex - e.ent) - (q ? fee / q : 0)) / per), m: q ? r2((e.ex - e.ent) * q - fee) : null};
  }

  // --- размер позиции и цель в деньгах ---
  function size({cap, risk, ent, stop, tgt, fee = .03, slip = .05, gap = 5}) {
    const bad = v => !(typeof v === "number" && isFinite(v));
    if ([cap, risk, ent, stop, fee, slip, gap].some(bad) || cap <= 0 || risk <= 0 || ent <= 0 || stop <= 0) return {err: "Заполни капитал, риск, вход и стоп числами больше нуля."};
    if (risk > 100) return {err: "Риск не бывает больше 100% капитала."};
    if (fee < 0 || slip < 0 || gap < 0 || gap >= 100) return {err: "Издержки и гэп не могут быть меньше нуля, а гэп должен быть меньше 100%."};
    if (stop >= ent) return {err: "Для лонга стоп должен быть ниже цены входа."};
    const per = ent - stop, cost = (ent + stop) * fee / 100 + stop * slip / 100, one = per + cost, budget = cap * risk / 100;
    let q = Math.floor(budget / one + 1e-9), capped = false;
    if (q * ent > cap * .5) { q = Math.floor(cap * .5 / ent); capped = true; }
    const gp = stop * (1 - gap / 100), rr = !bad(tgt) && tgt > ent ? (tgt - ent - (ent + tgt) * fee / 100) / one : null;
    return {q, lots: Math.floor(q / 100) * 100, frac: q % 100, pos: q * ent, share: q * ent / cap, loss: q * one, cost: q * cost, gapLoss: q * (ent - gp + (ent + gp) * fee / 100), rr, win: rr != null ? q * rr * one : null, capped, need: Math.max(one * 100 / risk, ent * 2), per: per / ent};
  }
  function goal({want, n, e, risk}) {
    if (![want, n, e, risk].every(v => typeof v === "number" && isFinite(v)) || want <= 0 || n <= 0 || risk <= 0 || risk > 100) return {err: "Заполни все поля числами. Цель, число сделок и риск должны быть больше нуля."};
    if (e <= 0) return {none: true};
    const month = n * e, cap = want / (month * risk / 100), unit = cap * risk / 100;
    return {cap, unit, month, bad: (month - 1.3 * Math.sqrt(n)) * unit};
  }

  // --- резервная копия: пропускаем только то, что понимаем ---
  const isObj = o => !!o && typeof o === "object" && !Array.isArray(o), num = v => typeof v === "number" && isFinite(v) ? v : null, str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
  const DATE = /^\d{4}-\d{2}-\d{2}$/, date = v => DATE.test(v) ? v : null;
  function map(o, f, key) { const out = {}; if (isObj(o)) for (const k of Object.keys(o)) { if (k === "__proto__" || (key && !key.test(k))) continue; const v = f(o[k]); if (v != null) out[k] = v; } return out; }
  const bit = v => v ? 1 : null;
  function cleanS(s, base) {
    if (!isObj(s)) return base;
    const o = base, L = /^l\d\d$/, W = /^\d{1,2}$/;
    o.start = date(s.start); o.done = map(s.done, date, L); o.quiz = map(s.quiz, num, L);
    o.tests = map(s.tests, t => isObj(t) && num(t.best) != null && date(t.d) ? {best: t.best, last: num(t.last) ?? t.best, d: t.d} : null, W);
    o.tasks = map(s.tasks, x => map(x, v => !!v, /^\w{1,12}$/)); o.act = map(s.act, bit, DATE);
    o.cards = map(s.cards, c => isObj(c) && date(c.due) ? {b: Math.min(6, Math.max(0, Math.round(num(c.b) ?? 0))), due: c.due, first: date(c.first) || c.due} : null);
    o.cardsDay = map(s.cardsDay, num, DATE); o.simDay = map(s.simDay, num, DATE); o.warm = map(s.warm, num, DATE);
    if (isObj(s.sim)) o.sim = {n: num(s.sim.n) || 0, w: num(s.sim.w) || 0, sumR: num(s.sim.sumR) || 0, hist: Array.isArray(s.sim.hist) ? s.sim.hist.map(num).filter(v => v != null) : []};
    if (isObj(s.sim2)) o.sim2 = {miss: num(s.sim2.miss) || 0, recs: (Array.isArray(s.sim2.recs) ? s.sim2.recs : []).filter(r => isObj(r) && num(r.r) != null).map(r => ({d: date(r.d) || "", seed: num(r.seed) || 0, i: num(r.i) || 0, r: r.r, ok: !!r.ok, hand: !!r.hand, held: num(r.held) || 0, mode: r.mode === "half" ? "half" : "plain", ord: r.ord === "limit" ? "limit" : "market", why: str(r.why, 200)}))};
    if (num(s.capital) > 0) o.capital = s.capital; if (num(s.risk) > 0 && s.risk <= 100) o.risk = s.risk;
    if (s.pace === "calendar") o.pace = "calendar"; if (["short", "hour", "full"].includes(s.size)) o.size = s.size;
    o.err = map(s.err, v => num(v), /^l\d\d:\d$/); o.proj = map(s.proj, bit, W); o.review = map(s.review, v => isObj(v) && Array.isArray(v.a) ? {a: v.a.slice(0, 4).map(x => ["yes", "no", "none"].includes(x) ? x : ""), note: str(v.note, 2000)} : null, DATE);
    if (isObj(s.sprint) && /^\w{1,12}$/.test(s.sprint.id)) o.sprint = {id: s.sprint.id, days: (Array.isArray(s.sprint.days) ? s.sprint.days : []).filter(d => DATE.test(d))};
    o.chat = (Array.isArray(s.chat) ? s.chat : []).filter(m => isObj(m) && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-40).map(m => ({role: m.role, content: m.content}));
    o.good = map(s.good, num, DATE); o.skipW = map(s.skipW, bit, W);
    for (const k of ["fixed", "sprints", "skipGood", "skipBad", "row", "rowBest"]) o[k] = Math.max(0, num(s[k]) || 0);
    o.steps = map(s.steps, v => isObj(v) ? (() => { const o = {seen: v.seen ? 1 : 0, log: str(v.log, 10).replace(/[^01]/g, ""), pass: date(v.pass)}; if (date(v.due)) o.due = v.due; if (num(v.rev)) o.rev = Math.min(3, Math.max(0, Math.round(v.rev))); const rv = str(v.rv, 5).replace(/[^01]/g, ""); if (rv) o.rv = rv; return o; })() : null, /^[1-9]$/);
    o.lq = map(s.lq, v => isObj(v) && date(v.due) ? {b: Math.min(3, Math.max(0, Math.round(num(v.b) ?? 0))), due: v.due} : null, L); o.huntFree = s.huntFree ? 1 : 0; o.boss = map(s.boss, date, /^[1-6]$/);
    o.updatedAt = num(s.updatedAt) || 0;
    return o;
  }
  function cleanJ(j) {
    const seen = new Set(), items = [];
    for (const e of isObj(j) && Array.isArray(j.items) ? j.items : []) {
      if (!isObj(e) || num(e.ts) == null || !date(e.date)) continue;
      let ts = Math.round(e.ts); while (seen.has(ts)) ts++; seen.add(ts);
      const o = {ts, date: e.date, type: e.type === "trade" ? "trade" : "note", text: str(e.text, 8000)};
      if (o.type === "trade") {
        Object.assign(o, {tk: str(e.tk, 12) || "—", kind: ["paper", "sim", "real"].includes(e.kind) ? e.kind : "paper", qty: num(e.qty), ent: num(e.ent), st: num(e.st), ex: num(e.ex), fee: num(e.fee), emo: str(e.emo, 200), sig: str(e.sig, 1000), rules: e.rules === "no" ? "no" : "yes", closed: date(e.closed), r: num(e.r), m: num(e.m)});
        if (o.ent == null || o.st == null) continue;
      }
      items.push(o);
    }
    return {items, updatedAt: isObj(j) && num(j.updatedAt) || 0};
  }
  function readBackup(text) {
    let d; try { d = JSON.parse(text); } catch (e) { return {err: "Файл не читается. Возможно, он повреждён или скачался не целиком."}; }
    if (!isObj(d) || d.app !== "trilha-b3" || !isObj(d.S)) return {err: "Это не файл резервной копии Trilha B3."};
    if (num(d.v) > 2) return {err: "Копия сделана в более новой версии приложения. Сначала обнови приложение."};
    return {S: d.S, J: cleanJ(d.J), lost: (isObj(d.J) && Array.isArray(d.J.items) ? d.J.items.length : 0) - cleanJ(d.J).items.length};
  }
  return {rng, chart, hunt, stepTruth, stepQ, stepPlan, STEP_KEYS, sma, atr, plan, check, order, day, quit, stats, result, size, goal, cleanS, cleanJ, readBackup, FIRST, FEE, SLIP, LIMIT_GAP};
})();
if (typeof module !== "undefined") module.exports = Engine;
