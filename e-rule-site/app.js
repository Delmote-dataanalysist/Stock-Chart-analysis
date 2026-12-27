{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const R = v => ERule.pyRound(v);
const won = v => v == null ? "–" : R(v).toLocaleString("ko-KR");
const pct = v => (v >= 0 ? "+" : "") + (v * 100).toFixed(2) + "%";
const md = d => d.slice(5).replace("-", "/");
const LEVEL = 0.5, KEEP = 40;
// 앞으로의 거래일 날짜 (주말과 알려진 휴장일만 뺀 어림값)
const HOL = new Set(["2026-12-25", "2026-12-31", "2027-01-01"]);
const lb = o => o.bars[o.bars.length - 1].d;
function addTD(d, k) {
  const t = new Date(d + "T00:00:00Z");
  while (k > 0) { t.setUTCDate(t.getUTCDate() + 1); const w = t.getUTCDay(), s = t.toISOString().slice(0, 10); if (w && w < 6 && !HOL.has(s)) k--; }
  return t.toISOString().slice(0, 10);
}

const ST = { new: "오늘 매수", hold: "보유 중", wait: "매수 대기", watch: "관찰", exit: "종료" };
const TABS = [["new", "오늘 매수"], ["hold", "보유 중"], ["wait", "매수 대기"], ["exit", "종료"], ["watch", "관찰"]];
const AV = ["#4e7cf6", "#12a37f", "#e3803a", "#8b6cf2", "#e0517a", "#2a9fc0", "#6b7684", "#c79a12"];
let F = { tab: "wait", leader: false, near: false, fib: false };
try { Object.assign(F, JSON.parse(localStorage.getItem("eChart3") || "{}")); } catch (e) {}
const save = () => { try { localStorage.setItem("eChart3", JSON.stringify(F)); } catch (e) {} };
let markets = {}, allTk = [], res = null, names = {}, sel = null, cur = null, db = null, stored = [], counts = {}, firstPick = true;

const mk = tk => markets[tk] ? markets[tk] + " · " : "";
// ---------- 저장된 데이터 ----------
function rowsFromDocs(docs) {
  const rows = []; names = {}; markets = {};
  for (const x of docs) {
    for (const line of String(x.csv || "").split("\n")) {
      const c = line.split(",");
      if (c.length < 8) continue;
      rows.push({ tk: c[0], d: x.d, o: +c[1], h: +c[2], l: +c[3], c: +c[4], v: 1, amt: +c[5], r: +c[6], cap: +c[7] });
      if (c[8]) names[c[0]] = c[8];
      if (c[9]) markets[c[0]] = c[9];
    }
  }
  return rows;
}
function compute(docs) {
  docs = docs.slice().sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-33);
  if (!docs.length) { $("state").hidden = false; $("state").textContent = "아직 저장된 데이터가 없습니다. 오른쪽 위 ‘하루치 추가’로 CSV를 넣어 주세요."; return; }
  const rws = rowsFromDocs(docs); allTk = [...new Set(rws.map(r => r.tk))];
  res = ERule.screen(rws, { level: LEVEL });
  $("state").hidden = true; $("side").hidden = false;
  counts = {}; res.list.forEach(o => counts[o.status] = (counts[o.status] || 0) + 1);
  $("sub").textContent = `${md(res.last)} 장 마감 기준, ${docs.length}거래일 데이터입니다.`; $("asof").textContent = md(res.last) + " 기준";
  if (firstPick) { firstPick = false; if (!counts[F.tab] || F.tab === "other") F.tab = ["new", "hold", "wait"].find(k => counts[k]) || "wait"; }
  render();
}

// 같은 폴더의 data/latest.csv를 읽는다 (매일 이 파일만 바꿔 올리면 된다)
function useCSV(text) {
  const p = ERule.parseCSV(text);
  names = p.names; markets = p.markets || {};
  const byDate = new Map();
  for (const r of p.rows) { if (!byDate.has(r.d)) byDate.set(r.d, []); byDate.get(r.d).push(r); }
  const keepDates = [...byDate.keys()].sort().slice(-33);
  const rows = keepDates.flatMap(d => byDate.get(d));
  const nm = names; compute2(rows, keepDates.length); names = nm;
}
function compute2(rows, nDays) {
  allTk = [...new Set(rows.map(r => r.tk))];
  res = ERule.screen(rows, { level: LEVEL });
  $("state").hidden = true; $("side").hidden = false;
  counts = {}; res.list.forEach(o => counts[o.status] = (counts[o.status] || 0) + 1);
  $("sub").textContent = `${md(res.last)} 장 마감 기준, ${nDays}거래일 데이터입니다.`; $("asof").textContent = md(res.last) + " 기준";
  if (firstPick) { firstPick = false; if (!counts[F.tab] || F.tab === "other") F.tab = ["new", "hold", "wait"].find(k => counts[k]) || "wait"; }
  render();
}
(async () => {
  try {
    const r = await fetch("data/latest.csv", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    const reader = r.body && r.body.getReader ? r.body.getReader() : null;
    let text;
    if (reader) {
      const chunks = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; $("state").textContent = `데이터를 불러오는 중… ${(got / 1048576).toFixed(1)}MB`; }
      const all = new Uint8Array(got); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
      text = new TextDecoder("utf-8").decode(all);
    } else text = await r.text();
    setTimeout(() => useCSV(text), 10);
  } catch (e) {
    $("state").textContent = "data/latest.csv를 찾지 못했습니다. 저장소의 data 폴더에 latest.csv를 올려 주세요.";
  }
})();

// 내 컴퓨터의 CSV로 미리 보기 (어디에도 올라가지 않음)
$("file").addEventListener("change", e => {
  const file = e.target.files[0]; e.target.value = "";
  if (!file) return;
  $("msg").textContent = file.name + " 미리 보는 중 (이 화면에서만 보입니다)";
  const fr = new FileReader();
  fr.onload = () => { try { firstPick = true; useCSV(fr.result); } catch (err) { $("msg").textContent = err.message; } };
  fr.readAsText(file, "utf-8");
});

// ---------- 목록 ----------
$("tabs").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) { F.tab = b.dataset.tab; save(); render(true); } });
$("q").addEventListener("input", () => render(true));
$("leader").onclick = () => { F.leader = !F.leader; save(); render(true); };
$("near").onclick = () => { F.near = !F.near; save(); render(true); };

function av(o) {
  const n = names[o.tk], t = n ? n[0] : o.tk.slice(0, 2);
  let h = 0; for (const ch of o.tk) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return `<span class="av" style="background:${AV[h % AV.length]}">${esc(t)}</span>`;
}
function item(o) {
  const n = names[o.tk];
  let v;
  if (o.status === "wait" || o.status === "watch") v = `<b>${pct(o.dist)}</b><small>${md(addTD(lb(o), o.daysLeft))}까지 진입</small>`;
  else if (o.status === "exit") v = o.ret != null ? `<b class="${o.ret >= 0 ? "pos" : "neg"}">${esc(o.exitReason)} ${pct(o.ret)}</b><small>${md(o.exitDate)} 종료</small>` : `<b style="color:var(--faint)">${esc(o.exitReason)}</b><small>${md(o.exitDate)} 종료</small>`;
  else { const g = o.close / o.avg - 1; v = `<b class="${g >= 0 ? "pos" : "neg"}">${pct(g)}</b><small>${md(o.entryDate)} 매수 · ${o.held}/5일</small>`; }
  return `<button class="item${o.tk === sel ? " sel" : ""}" data-tk="${esc(o.tk)}">${av(o)}<span class="nm"><b>${esc(n || o.tk)}${o.leader ? '<span class="ld">대장</span>' : ""}</b><small>${esc(mk(o.tk))}${n ? esc(o.tk) + " · " : ""}종가 ${won(o.close)}</small></span><span class="val">${v}</span></button>`;
}
function render(userPick) {
  if (!res) return;
  $("tabs").innerHTML = TABS.map(([k, t]) =>
    `<button role="tab" data-tab="${k}" aria-selected="${F.tab === k}">${t}<i>${counts[k] || 0}</i></button>`).join("");
  $("leader").setAttribute("aria-pressed", F.leader); $("near").setAttribute("aria-pressed", F.near);
  const q = $("q").value.trim().toLowerCase();
  const hit = tk => tk.toLowerCase().includes(q) || (names[tk] || "").toLowerCase().includes(q);
  const inTab = o => o.status === F.tab;
  const order = { new: 0, hold: 1, wait: 2, watch: 3, exit: 4 };
  let arr;
  if (q) arr = res.list.filter(o => hit(o.tk)).sort((a, b) => order[a.status] - order[b.status] || Math.abs(a.dist) - Math.abs(b.dist));
  else arr = res.list.filter(o => inTab(o) && (!F.leader || o.leader) && (!F.near || Math.abs(o.dist) <= 0.05))
    .sort((a, b) => a.status === "exit" && b.status === "exit" ? (a.exitDate < b.exitDate ? 1 : -1) : Math.abs(a.dist) - Math.abs(b.dist));
  $("tabs").style.opacity = q ? ".45" : "";
  let html = arr.map(o => q ? item(o).replace('<span class="val">', `<span class="val"><span class="chip c-${o.status}" style="font-size:11px">${ST[o.status]}</span>`) : item(o)).join("");
  if (q) {
    const cand = new Set(res.list.map(o => o.tk));
    const others = allTk.filter(tk => !cand.has(tk) && hit(tk)).slice(0, 8);
    html = `<div class="found">E규칙 종목 ${arr.length}개${others.length ? ` · 규칙 대상이 아닌 종목 ${others.length}개` : ""}</div>` + html +
      others.map(tk => `<div class="item" style="cursor:default;opacity:.6"><span class="av" style="background:var(--faint)">${esc((names[tk] || tk).slice(0, names[tk] ? 1 : 2))}</span><span class="nm"><b>${esc(names[tk] || tk)}</b><small style="white-space:normal;display:block">${names[tk] ? esc(tk) + " · " : ""}${esc(res.skip[tk] || `${md(res.recent[0])} 이후 15% 넘게 오른 날이 없어 E규칙 대상이 아닙니다.`)}</small></span><span class="val"></span></div>`).join("");
    if (!arr.length && !others.length) html = '<div class="none">찾는 종목이 이 데이터에 없습니다</div>';
  }
  $("list").innerHTML = html || '<div class="none">해당하는 종목이 없습니다</div>';
  const keep = !userPick && res.list.find(o => o.tk === sel);
  show(keep ? sel : (arr[0] || res.list[0] || {}).tk, false);
}
$("list").addEventListener("click", e => { const b = e.target.closest(".item"); if (b) show(b.dataset.tk, true); });
$("fibmore").onclick = () => { F.fib = !F.fib; save(); fibLabel(); draw(); };
const fibLabel = () => $("fibmore").textContent = F.fib ? "피보나치 선 줄이기" : "피보나치 선 더 보기 (0.382 · 0.618 · 0.786)";

// ---------- 선택 종목 ----------
function show(tk, scroll) {
  cur = res && res.list.find(o => o.tk === tk);
  if (!cur) { $("view").hidden = true; return; }
  sel = tk; $("view").hidden = false;
  document.querySelectorAll(".item").forEach(b => b.classList.toggle("sel", b.dataset.tk === tk));
  const o = cur, x = o.bars, n = x.length - 1, chg = n ? x[n].c / x[n - 1].c - 1 : 0;
  $("vt").textContent = names[o.tk] || o.tk;
  $("vc").textContent = names[o.tk] ? o.tk : "";
  $("vs").className = "chip c-" + o.status; $("vs").textContent = ST[o.status]; $("vs2").textContent = o.leader ? "대장주 차트" : "종목 차트";
  $("vp").textContent = won(o.close) + "원";
  $("vchg").className = chg > 0 ? "pos" : chg < 0 ? "neg" : "";
  $("vchg").textContent = chg ? `${chg > 0 ? "▲" : "▼"} ${won(Math.abs(x[n].c - x[n - 1].c))} (${pct(chg)})` : "보합 (0.00%)";
  $("vm").textContent = `${mk(o.tk)}${o.leader ? "대장주" : "일반"} · 시가총액 ${Math.round(o.cap / 1e8).toLocaleString("ko-KR")}억 · ${md(o.surgeDate)} ${pct(o.surgeRate / 100)} 급등`;
  $("say").textContent = explain(o);
  const rows = [["매수가 (0.5)", won(o.buy) + "원", "var(--buy)"], ["익절가 +5%", won(o.tp) + "원", "var(--tp)"]];
  if (o.leader) rows.push(["추매가 −10%", o.addDone ? "완료" : won(o.add) + "원", "var(--add)"]);
  rows.push(["손절가", won(o.stop) + "원", "var(--stop)"], ["고점 H", won(o.H) + "원", "var(--fib)"], ["저점 L", won(o.L) + "원", "var(--fib)"]);
  rows.push(["급등일", `${md(o.surgeDate)} (${pct(o.surgeRate / 100)})`, "var(--ink)"]);
  rows.push(["매수 조건 열린 날", o.condDay != null ? md(x[o.condDay].d) : "아직 없음", "var(--buy)"]);
  if (o.status === "wait" || o.status === "watch") rows.push(["진입 마감", `${md(addTD(lb(o), o.daysLeft))} (${o.daysLeft}거래일 남음)`, "var(--faint)"]);
  if (o.entryDate) rows.push(["매수일", md(o.entryDate), "var(--buy)"]);
  if (o.status === "hold" || o.status === "new") rows.push(["정리 기한", `${md(addTD(lb(o), 5 - o.held))} 종가 (${o.held}/5거래일)`, "var(--faint)"]);
  if (o.status === "exit") rows.push(["종료일", `${md(o.exitDate)} ${o.exitReason}`, "var(--stop)"]);
  if (o.status === "exit" && o.ret != null) rows.push(["결과", `${won(o.exitPx)}원 정리 (${pct(o.ret)})`, o.ret >= 0 ? "var(--up)" : "var(--dn)"]);
  $("info").innerHTML = rows.map(([t, v, c]) => `<div style="--c:${c}"><span>${t}</span><b>${v}</b></div>`).join("");
  fibLabel(); draw();
  if (scroll && innerWidth <= 960) $("view").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function explain(o) {
  const rest = o.leader
    ? (o.addDone ? `이미 한 번 더 샀고, ${won(o.stop)}원이면 손절합니다.` : `${won(o.add)}원(−10%)이면 같은 금액을 더 사고 ${won(o.stop)}원에서 손절합니다.`)
    : `${won(o.stop)}원(−10%)이면 손절합니다.`;
  if (o.status === "new") return `${md(o.entryDate)}에 0.5 가격 ${won(o.buy)}원에 매수됐습니다. ${md(addTD(lb(o), 5))}까지 ${won(o.tp)}원(+5%)이면 익절하고, ${rest} 그때까지 둘 다 없으면 ${md(addTD(lb(o), 5))} 종가에 정리합니다.`;
  if (o.status === "hold") return `${md(o.entryDate)}에 ${won(o.buy)}원에 사서 ${o.held}거래일째입니다. ${md(addTD(lb(o), 5 - o.held))}까지 ${won(o.tp)}원이면 익절하고, ${rest} 둘 다 없으면 ${md(addTD(lb(o), 5 - o.held))} 종가에 정리합니다.`;
  if (o.status === "wait") {
    const drop = 1 - 1 / (1 + o.dist);
    return (drop > 0 ? `매수가 ${won(o.buy)}원까지 ${(drop * 100).toFixed(1)}% 더 내려와야 합니다. ` : `종가가 이미 매수가 ${won(o.buy)}원 아래라 다음 거래일에 사게 됩니다. `) +
      `${md(addTD(lb(o), 1))}부터 ${md(addTD(lb(o), o.daysLeft))}까지 저가가 이 가격에 닿는 날 삽니다. 그 전에 고점을 새로 쓰면 매수가도 올라갑니다.`;
  }
  if (o.status === "watch") return `급등 뒤 거래대금 800억 이상으로 오른 날이 아직 없어 매수 조건이 열리지 않았습니다. 그런 날이 나오면 그다음 날부터 ${md(addTD(lb(o), o.daysLeft))}까지 ${won(o.buy)}원 근처에서 삽니다.`;
  const once = " 규칙은 종목마다 첫 급등만 보기 때문에, 이 급등으로는 다시 사지 않습니다.";
  if (o.exitReason === "진입 기간 만료") return `거래대금 조건은 ${md(o.bars[o.condDay].d)}에 열렸지만, 급등 뒤 15거래일(${md(o.exitDate)}까지) 동안 저가가 0.5 가격 ${won(o.buy)}원까지 내려오지 않아 사지 못하고 끝났습니다.` + once;
  if (o.exitReason === "조건 미충족 만료") return `급등 뒤 15거래일(${md(o.exitDate)}까지) 동안 거래대금 800억 이상으로 오른 날이 없어 매수 조건이 열리지 않은 채 끝났습니다.` + once;
  const add = o.addDone ? ` ${md(o.bars[o.addIdx].d)}에 추매가 ${won(o.add)}원에서 같은 금액을 더 사서 평단이 ${won(o.avg)}원이 됐고,` : "";
  if (o.exitReason === "익절") return `${md(o.entryDate)}에 ${won(o.buy)}원에 샀고,${add} ${md(o.exitDate)}에 고가가 익절가 ${won(o.tp)}원(평단 +5%)에 닿아 익절로 끝났습니다.` + once;
  if (o.exitReason === "손절") return `${md(o.entryDate)}에 ${won(o.buy)}원에 샀고,${add} ${md(o.exitDate)}에 저가가 손절가 ${won(o.stop)}원에 닿아 손절로 끝났습니다 (${pct(o.ret)}).` + once;
  return `${md(o.entryDate)}에 ${won(o.buy)}원에 샀고,${add} 5거래일 동안 익절가와 손절가 어디에도 닿지 않아 ${md(o.exitDate)} 종가 ${won(o.exitPx)}원에 정리했습니다 (${pct(o.ret)}).` + once;
}


// ---------- 복사 ----------
let toastT;
function toast(t) { const el = $("toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), 1600); }
function copy(text, done) {
  const ok = () => toast(done), fallback = () => {
    const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let r = false; try { r = document.execCommand("copy"); } catch (e) {}
    ta.remove(); r ? ok() : toast("복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.");
  };
  try { navigator.clipboard.writeText(text).then(ok, fallback); } catch (e) { fallback(); }
}
$("cpName").onclick = () => cur && copy(names[cur.tk] || cur.tk, names[cur.tk] ? "종목명을 복사했어요" : "종목 코드를 복사했어요");
$("cpCode").onclick = () => cur && copy(cur.tk, "종목 코드를 복사했어요");
$("cpList").onclick = () => {
  if (!res) return;
  const rows = [...document.querySelectorAll("#list .item")].map(b => res.list.find(o => o.tk === b.dataset.tk)).filter(Boolean);
  if (!rows.length) { toast("복사할 종목이 없습니다"); return; }
  const line = o => {
    const nm = names[o.tk] ? `${names[o.tk]}(${o.tk})` : o.tk;
    if (o.status === "new" || o.status === "hold") return `${nm}\t매수가 ${won(o.buy)}\t익절 ${won(o.tp)}\t손절 ${won(o.stop)}\t${md(o.entryDate)} 매수`;
    if (o.status === "exit") return `${nm}\t${o.exitReason}\t${md(o.exitDate)}`;
    return `${nm}\t매수가 ${won(o.buy)}\t종가 ${won(o.close)}\t매수가까지 ${pct(o.dist)}`;
  };
  const tab = $("tabs").querySelector("[aria-selected=true]");
  copy(rows.map(line).join("\n"), `${tab ? tab.firstChild.textContent : "목록"} ${rows.length}종목을 복사했어요`);
};

// ---------- 차트 ----------
const svg = $("chart");
let geo = null;
function draw() {
  const o = cur; if (!o) return;
  const W = svg.clientWidth || 600, Hh = svg.clientHeight || 420;
  const x = o.bars, n = x.length - 1, from = Math.max(0, o.i - 12), bars = x.slice(from);
  const lab = innerWidth < 600 ? 84 : 104, pl = 2, pt = 22;
  const priceH = Math.round(Hh * 0.76), volTop = priceH + 18, volH = Hh - volTop - 24, pw = W - pl - lab;
  const lines = [{ v: o.H, t: "고점", c: "var(--fib)", dash: "2 4" }, { v: o.L, t: "저점", c: "var(--fib)", dash: "2 4" }];
  if (F.fib) [[o.f382, "0.382"], [o.f618, "0.618"], [o.f786, "0.786"]].forEach(([v, t]) => lines.push({ v, t, c: "var(--fib)", dash: "4 4" }));
  lines.push({ v: o.buy, t: "매수", c: "var(--buy)", pill: true, w: 1.6 });
  if (o.leader && !o.addDone) lines.push({ v: o.add, t: "추매", c: "var(--add)", pill: true, dash: "5 4" });
  lines.push({ v: o.stop, t: "손절", c: "var(--stop)", pill: true, dash: "5 4" }, { v: o.tp, t: "익절", c: "var(--tp)", pill: true, dash: "5 4" });
  let lo = Math.min(...bars.map(b => b.l), ...lines.map(l => l.v)), hi = Math.max(...bars.map(b => b.h), ...lines.map(l => l.v));
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const Y = v => pt + (hi - v) / (hi - lo) * (priceH - pt);
  const step = pw / bars.length, cw = Math.max(2, Math.min(12, step * 0.56)), X = j => pl + step * (j + 0.5);
  const vmax = Math.max(...bars.map(b => b.amt), 8e10 * 1.15), VY = v => volTop + volH - v / vmax * volH;
  let s = "";
  const tick = niceStep((hi - lo) / 5), ticks = [];
  for (let v = Math.ceil(lo / tick) * tick; v <= hi; v += tick) {
    s += `<line x1="${pl}" x2="${pl + pw}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/>`;
    ticks.push(v);
  }
  s += `<rect x="${pl}" width="${pw}" y="${Y(o.tp)}" height="${Math.max(0, Y(o.buy) - Y(o.tp))}" fill="var(--tp)" opacity=".05"/>`;
  s += `<rect x="${pl}" width="${pw}" y="${Y(o.buy)}" height="${Math.max(0, Y(o.stop) - Y(o.buy))}" fill="var(--stop)" opacity=".05"/>`;
  bars.forEach((b, j) => {
    const idx = from + j, col = b.c >= b.o ? "var(--up)" : "var(--dn)", cx = X(j);
    s += `<line x1="${cx}" x2="${cx}" y1="${Y(b.h)}" y2="${Y(b.l)}" stroke="${col}" stroke-width="1.2"/>`;
    s += `<rect x="${cx - cw / 2}" y="${Y(Math.max(b.o, b.c))}" width="${cw}" height="${Math.max(1, Math.abs(Y(b.o) - Y(b.c)))}" rx="1.5" fill="${col}"/>`;
    s += `<rect x="${cx - cw / 2}" y="${VY(b.amt)}" width="${cw}" height="${volTop + volH - VY(b.amt)}" rx="1.5" fill="${b.amt >= 8e10 ? "var(--buy)" : "var(--fib)"}" opacity="${b.amt >= 8e10 ? .55 : .35}"/>`;
    if (idx === o.i) s += flag(cx, Y(b.h) - 6, "급등", "var(--ink)", true);
    if (idx === o.entryIdx) s += flag(cx, Y(b.l) + 6, "매수", "var(--buy)", false);
    if (o.addIdx != null && idx === o.addIdx && idx !== o.entryIdx) s += flag(cx, Y(b.l) + 6, "추매", "var(--add)", false);
    if (o.exitIdx != null && idx === o.exitIdx) s += flag(cx, Y(b.h) - 6, o.exitReason, "var(--stop)", true);
  });
  s += `<line x1="${pl}" x2="${pl + pw}" y1="${VY(8e10)}" y2="${VY(8e10)}" stroke="var(--buy)" stroke-dasharray="3 3" opacity=".6"/>`;
  s += `<text x="${W - 4}" y="${VY(8e10) + 4}" font-size="11" text-anchor="end" fill="var(--faint)">800억</text>`;
  s += `<text x="${pl + 2}" y="${volTop + 10}" font-size="11" fill="var(--faint)">거래대금</text>`;
  // 가격선과 오른쪽 이름표
  const lbs = lines.map(l => ({ ...l, y: Y(l.v) })).sort((a, b) => a.y - b.y);
  lbs.forEach((l, k) => { l.ly = k ? Math.max(l.y, lbs[k - 1].ly + 20) : l.y; });
  const lw = lab - 8;
  lbs.forEach(l => {
    s += `<line x1="${pl}" x2="${pl + pw}" y1="${l.y}" y2="${l.y}" stroke="${l.c}" stroke-width="${l.w || 1}" ${l.dash ? `stroke-dasharray="${l.dash}"` : ""}/>`;
    const bx = pl + pw + 6;
    if (l.pill) s += `<rect x="${bx}" y="${l.ly - 9}" width="${lw}" height="18" rx="9" fill="${l.c}"/><text x="${bx + lw / 2}" y="${l.ly + 4}" font-size="11" font-weight="600" text-anchor="middle" fill="var(--card)">${esc(l.t)} ${won(l.v)}</text>`;
    else s += `<rect x="${bx}" y="${l.ly - 9}" width="${lw}" height="18" rx="9" fill="var(--card)" stroke="var(--line)"/><text x="${bx + lw / 2}" y="${l.ly + 4}" font-size="11" text-anchor="middle" fill="var(--sub)">${esc(l.t)} ${won(l.v)}</text>`;
  });
  // 가격 눈금 숫자는 이름표와 겹치지 않을 때만
  ticks.forEach(v => { const y = Y(v); if (!lbs.some(l => Math.abs(l.ly - y) < 13)) s += `<text x="${W - 4}" y="${y + 4}" font-size="11" text-anchor="end" fill="var(--faint)">${won(v)}</text>`; });
  // 종가 점선
  const yc = Y(x[n].c), cc = x[n].c >= x[n].o ? "var(--up)" : "var(--dn)";
  s += `<line x1="${X(bars.length - 1)}" x2="${pl + pw}" y1="${yc}" y2="${yc}" stroke="${cc}" stroke-dasharray="1 3"/>`;
  const every = Math.ceil(bars.length / Math.max(3, Math.floor(pw / 60)));
  bars.forEach((b, j) => { if ((bars.length - 1 - j) % every === 0) s += `<text x="${X(j)}" y="${Hh - 6}" font-size="11" text-anchor="middle" fill="var(--faint)">${md(b.d)}</text>`; });
  s += `<line id="cross" x1="0" x2="0" y1="${pt}" y2="${volTop + volH}" stroke="var(--faint)" stroke-dasharray="2 3" visibility="hidden"/>`;
  svg.setAttribute("viewBox", `0 0 ${W} ${Hh}`);
  svg.innerHTML = s;
  geo = { from, bars, step, pl, X };
  hoverInfo(bars.length - 1);
}
function flag(cx, y, t, c, above) {
  const w = t.length * 11 + 12, yy = above ? y - 20 : y + 4;
  return `<rect x="${cx - w / 2}" y="${yy}" width="${w}" height="17" rx="8.5" fill="${c}"/><text x="${cx}" y="${yy + 12.5}" font-size="10.5" font-weight="600" text-anchor="middle" fill="var(--card)">${esc(t)}</text>`;
}
function niceStep(r) { const p = Math.pow(10, Math.floor(Math.log10(r))), m = r / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
function hoverInfo(j) {
  const b = geo && geo.bars[j]; if (!b) return;
  const prev = cur.bars[geo.from + j - 1], chg = prev ? b.c / prev.c - 1 : 0;
  $("hover").innerHTML = `${esc(b.d)} &nbsp; 시가 ${won(b.o)} · 고가 ${won(b.h)} · 저가 ${won(b.l)} · 종가 <b class="${chg >= 0 ? "pos" : "neg"}">${won(b.c)} (${pct(chg)})</b> · 거래대금 ${Math.round(b.amt / 1e8).toLocaleString("ko-KR")}억`;
}
svg.addEventListener("pointermove", e => {
  if (!geo) return;
  const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) * (svg.viewBox.baseVal.width / r.width);
  const j = Math.max(0, Math.min(geo.bars.length - 1, Math.floor((vx - geo.pl) / geo.step)));
  const c = $("cross"); if (c) { c.setAttribute("x1", geo.X(j)); c.setAttribute("x2", geo.X(j)); c.setAttribute("visibility", "visible"); }
  hoverInfo(j);
});
svg.addEventListener("pointerleave", () => { const c = $("cross"); if (c) c.setAttribute("visibility", "hidden"); if (geo) hoverInfo(geo.bars.length - 1); });
const ro = new ResizeObserver(() => draw()); ro.observe(svg);

const hot = window.claude && window.claude.hot;
if (hot) { hot.snapshot(() => ({ sel })); hot.ready(d => { if (d && d.sel) sel = d.sel; }); }
}
