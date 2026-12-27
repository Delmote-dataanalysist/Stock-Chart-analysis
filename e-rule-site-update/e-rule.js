// 후보 E 규칙 계산 (screen_e.py와 같은 방식). 브라우저와 node에서 같이 쓴다.
(function (g) {
  // 파이썬 round와 같게: .5는 짝수 쪽으로
  function pyRound(v) {
    const f = Math.floor(v), d = v - f;
    if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
    return Math.round(v);
  }

  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const lines = text.split(/\r?\n/).filter(l => l.trim() !== "");
    const split = l => {
      if (l.indexOf('"') < 0) return l.split(",");
      const out = []; let cur = "", q = false;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
        else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
      }
      out.push(cur); return out;
    };
    const head = split(lines[0]).map(h => h.trim());
    const need = ["티커", "시가", "고가", "저가", "종가", "거래량", "거래대금", "등락률", "시가총액", "날짜"];
    const miss = need.filter(n => head.indexOf(n) < 0);
    if (miss.length) throw new Error("필요한 열이 없습니다: " + miss.join(", "));
    const ix = {}; head.forEach((h, i) => ix[h] = i);
    const nameCol = ["종목명", "이름", "name"].find(n => n in ix);
    const mktCol = ["시장", "market"].find(n => n in ix);
    const rows = [], names = {}, markets = {};
    for (let k = 1; k < lines.length; k++) {
      const c = split(lines[k]);
      let tk = (c[ix["티커"]] || "").trim();
      if (!tk) continue;
      if (tk.length < 6) tk = tk.padStart(6, "0");
      const num = n => parseFloat(c[ix[n]]);
      let d = (c[ix["날짜"]] || "").trim().slice(0, 10);
      if (/^\d{8}$/.test(d)) d = d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6);
      rows.push({ tk, d, o: num("시가"), h: num("고가"), l: num("저가"), c: num("종가"), v: num("거래량"),
        amt: num("거래대금"), r: num("등락률"), cap: num("시가총액") });
      if (nameCol && c[ix[nameCol]]) names[tk] = c[ix[nameCol]].trim();
      if (mktCol && c[ix[mktCol]]) markets[tk] = c[ix[mktCol]].trim();
    }
    return { rows, names, markets, hasNames: !!nameCol };
  }

  // opt: { topN: 5, recentExit: 3 }
  function screen(rows, opt) {
    opt = Object.assign({ topN: 5, recentExit: 999, level: 0.5 }, opt || {});
    const lv = opt.level;
    const by = new Map();
    for (const r of rows) {
      if (!(r.v > 0 && r.o > 0)) continue;
      if (!by.has(r.tk)) by.set(r.tk, []);
      by.get(r.tk).push(Object.assign({}, r));
    }
    const dateSet = new Set();
    for (const [, x] of by) {
      x.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
      // 액면분할·병합 보정
      const inv = x.map((r, i) => {
        if (i === 0) return 1;
        let k = x[i - 1].c * (1 + r.r / 100) / r.c;
        if (Math.abs(k - 1) <= 0.03) k = 1;
        return 1 / k;
      });
      let fac = 1;
      for (let i = x.length - 1; i >= 0; i--) {
        const r = x[i];
        r.o *= fac; r.h *= fac; r.l *= fac; r.c *= fac;
        fac *= inv[i];
      }
      x.forEach(r => dateSet.add(r.d));
    }
    const dates = [...dateSet].sort();
    const last = dates[dates.length - 1];
    const recent = new Set(dates.slice(-16));
    // 날짜별 급등·상한가 개수, 급등 종목 시총 순위
    const surgeBy = new Map(), nLim = new Map();
    for (const [tk, x] of by) x.forEach((r, i) => {
      if (r.r >= 15) { if (!surgeBy.has(r.d)) surgeBy.set(r.d, []); surgeBy.get(r.d).push({ tk, i, r }); }
      if (r.r >= 29.5) nLim.set(r.d, (nLim.get(r.d) || 0) + 1);
    });
    for (const [, arr] of surgeBy) {
      arr.sort((a, b) => (a.tk < b.tk ? -1 : 1));
      const byCap = arr.map((s, k) => [s, k]).sort((a, b) => b[0].r.cap - a[0].r.cap || a[1] - b[1]);
      byCap.forEach(([s], k) => s.rank = k + 1);
    }
    const out = [], seen = new Set(), skip = {};
    const eok = v => Math.round(v / 1e8).toLocaleString("ko-KR");
    for (const d of dates.filter(d => recent.has(d))) {
      const arr = surgeBy.get(d) || [];
      for (const s of arr) {
        if (seen.has(s.tk)) continue;
        if (arr.length < 2 || !(nLim.get(d) >= 1)) {
          if (!skip[s.tk]) skip[s.tk] = `${d.slice(5).replace("-", "/")}에 ${s.r.r.toFixed(1)}% 올랐지만, 그날 15% 넘게 오른 종목이 ${arr.length}개, 상한가가 ${nLim.get(d) || 0}개라 '2개 이상 급등·상한가 1개 이상' 조건에 맞지 않습니다.`;
          continue;
        }
        if (!(s.r.cap >= 8e10 && s.r.cap < 2e12)) {
          if (!skip[s.tk]) skip[s.tk] = `${d.slice(5).replace("-", "/")}에 ${s.r.r.toFixed(1)}% 올랐지만, 그날 시가총액이 ${eok(s.r.cap)}억이라 800억~2조 범위 밖입니다.`;
          continue;
        }
        seen.add(s.tk);
        const x = by.get(s.tk), i = s.i;
        if (i < 1) continue;
        let L = Infinity;
        for (let j = Math.max(0, i - 10); j <= i; j++) L = Math.min(L, x[j].l);
        const leader = s.rank <= opt.topN;
        let cond = false, entry = null, t0 = null, condDay = null;
        const hiMax = (a, b) => { let m = -Infinity; for (let j = a; j <= b; j++) m = Math.max(m, x[j].h); return m; };
        for (let t = i + 1; t < x.length; t++) {
          if (t - i > 15) break;
          const p = x[t - 1];
          if (t >= 2 && p.c > x[t - 2].c && p.amt >= 8e10 && !cond) { cond = true; condDay = t - 1; }
          const H = hiMax(i, t - 1), l5 = H - lv * (H - L);
          if (cond && x[t].l <= l5) { entry = Math.min(x[t].o, l5); t0 = t; break; }
        }
        const n = x.length - 1, close = x[n].c;
        const base = { tk: s.tk, i, surgeDate: d, surgeRate: s.r.r, cap: s.r.cap, rank: s.rank, leader, L, bars: x, last };
        if (entry === null) {
          if (n - i >= 15) {
            // 진입 기간(15거래일)이 끝남
            const endIdx = i + 15;
            if (n - endIdx < opt.recentExit) {
              const H = hiMax(i, Math.min(n, endIdx)), l5 = H - lv * (H - L);
              out.push(Object.assign(base, { status: "exit", exitReason: cond ? "진입 기간 만료" : "조건 미충족 만료", exitDate: x[Math.min(n, endIdx)].d,
                H, l5, buy: l5, close, cond, condDay, ...levels(l5, leader, false) }));
            }
            continue;
          }
          const p = x[n], pp = x[n - 1];
          if (pp && p.c > pp.c && p.amt >= 8e10 && !cond) { cond = true; condDay = n; }
          const H = hiMax(i, n), l5 = H - lv * (H - L);
          out.push(Object.assign(base, { status: cond ? "wait" : "watch", H, l5, buy: l5, close, cond, condDay,
            daysLeft: i + 15 - n, ...levels(l5, leader, false) }));
          continue;
        }
        const H = hiMax(i, t0 - 1), l5 = H - lv * (H - L);
        let avg = entry, added = false, addIdx = null, state = null, endIdx = null, exitPx = null;
        for (let t = t0; t <= n; t++) {
          const r = x[t];
          if (t > t0 && r.h >= avg * 1.05) { state = "익절"; endIdx = t; exitPx = Math.max(r.o, avg * 1.05); break; }
          if (leader && !added && r.l <= entry * 0.9) { added = true; addIdx = t; avg = (entry + entry * 0.9) / 2; }
          const stop = avg * 0.9;
          if (r.l <= stop && (added || !leader)) { state = "손절"; endIdx = t; exitPx = Math.min(r.o, stop); break; }
          if (t - t0 >= 5) { state = "5일 만기"; endIdx = t; exitPx = r.c; break; }
        }
        const lvl = { add: leader ? entry * 0.9 : null, addDone: added, addIdx,
          stop: (added || !leader) ? avg * 0.9 : entry * 0.95 * 0.9, tp: avg * 1.05, avg };
        const common = { H, l5, buy: entry, close, cond, condDay, entryIdx: t0, entryDate: x[t0].d, held: n - t0 };
        if (state) {
          if (n - endIdx < opt.recentExit)
            out.push(Object.assign(base, common, lvl, { status: "exit", exitReason: state, exitDate: x[endIdx].d, exitIdx: endIdx,
              exitPx, ret: exitPx / avg - 1 }));
          continue;
        }
        out.push(Object.assign(base, common, lvl, { status: t0 === n ? "new" : "hold" }));
      }
    }
    for (const o of out) {
      const fib = r => o.H - r * (o.H - o.L);
      o.f382 = fib(0.382); o.f5 = fib(0.5); o.f618 = fib(0.618); o.f786 = fib(0.786);
      o.dist = o.close / o.buy - 1;
    }
    return { last, dates, list: out, level: lv, skip, recent: dates.slice(-16) };
  }

  function levels(l5, leader) {
    return { add: leader ? l5 * 0.9 : null, addDone: false, stop: leader ? l5 * 0.95 * 0.9 : l5 * 0.9, tp: l5 * 1.05, avg: l5 };
  }

  g.ERule = { parseCSV, screen, pyRound };
})(typeof window !== "undefined" ? window : globalThis);
