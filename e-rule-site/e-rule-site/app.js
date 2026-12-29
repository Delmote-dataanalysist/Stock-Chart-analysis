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

const ST = { new: "오늘부터 매수 가능", hold: "매수 가능", wait: "매수 대기", watch: "관찰", exit: "종료" };
const TABS = [["new", "오늘부터 매수"], ["hold", "매수 가능"], ["wait", "매수 대기"], ["exit", "종료"], ["watch", "관찰"]];
const AV = ["#4e7cf6", "#12a37f", "#e3803a", "#8b6cf2", "#e0517a", "#2a9fc0", "#6b7684", "#c79a12"];
let F = { tab: "wait", leader: false, near: false, fib: false, tf: "d" };
try { Object.assign(F, JSON.parse(localStorage.getItem("eChart3") || "{}")); } catch (e) {}
const save = () => { try { localStorage.setItem("eChart3", JSON.stringify(F)); } catch (e) {} };
let rawBy = new Map(), WK = null, wkLoading = false, markets = {}, allTk = [], res = null, names = {}, sel = null, cur = null, db = null, stored = [], counts = {}, firstPick = true;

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
  rawBy = new Map(); for (const r of p.rows) { if (!rawBy.has(r.tk)) rawBy.set(r.tk, []); rawBy.get(r.tk).push(r); }
  WK = null;
  names = p.names; markets = p.markets || {};
  const byDate = new Map();
  for (const r of p.rows) { if (!byDate.has(r.d)) byDate.set(r.d, []); byDate.get(r.d).push(r); }
  const keepDates = [...byDate.keys()].sort().slice(-33);
  const rows = keepDates.flatMap(d => byDate.get(d));
  BASE = { rows, names: { ...p.names }, markets: { ...(p.markets || {}) } };
  const nm = names; compute2(rows, keepDates.length); names = nm;
  fillDatalist(); renderHold();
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

// 하루치 추가: 지금 데이터에 새 날짜를 더하고(같은 날짜는 새 파일로 바꿈), 합친 latest.csv를 내려받게 한다
let BASE = null;
const CSV_HEAD = ["티커", "시가", "고가", "저가", "종가", "거래량", "거래대금", "등락률", "시가총액", "날짜", "시장", "종목명"];
function mergeDay(text) {
  const p = ERule.parseCSV(text);
  if (!p.rows.length) throw new Error("파일에 종목 데이터가 없어요.");
  const newDates = [...new Set(p.rows.map(r => r.d))].sort();
  const old = BASE ? BASE.rows : [];
  const oldLast = old.reduce((m, r) => (r.d > m ? r.d : m), "");
  const nd = new Set(newDates);
  const all = old.filter(r => !nd.has(r.d)).concat(p.rows);
  const byDate = new Map(); for (const r of all) { if (!byDate.has(r.d)) byDate.set(r.d, []); byDate.get(r.d).push(r); }
  const keep = [...byDate.keys()].sort().slice(-33);
  const rows = keep.flatMap(d => byDate.get(d));
  const nm = { ...(BASE ? BASE.names : {}), ...p.names }, mk = { ...(BASE ? BASE.markets : {}), ...(p.markets || {}) };
  const csv = "\ufeff" + CSV_HEAD.join(",") + "\n" + rows.map(r => [r.tk, r.o, r.h, r.l, r.c, r.v, r.amt, r.r, r.cap, r.d, mk[r.tk] || "", /[",]/.test(nm[r.tk] || "") ? '"' + nm[r.tk].replace(/"/g, '""') + '"' : (nm[r.tk] || "")].join(",")).join("\n") + "\n";
  return { csv, newDates, added: newDates.filter(d => d > oldLast), replaced: newDates.filter(d => d <= oldLast && old.some(r => r.d === d)), last: keep[keep.length - 1], n: keep.length };
}
let MERGED = null;
$("file").addEventListener("change", e => {
  const file = e.target.files[0]; e.target.value = "";
  if (!file) return;
  $("msg").textContent = file.name + " 읽는 중…";
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const m = mergeDay(fr.result); MERGED = m;
      firstPick = true; useCSV(m.csv);
      const what = m.added.length ? m.added.map(md).join(", ") + " 데이터를 더했어요" : m.replaced.length ? m.replaced.map(md).join(", ") + " 데이터를 새 파일로 바꿨어요" : "새로 더할 날짜가 없었어요";
      $("msg").innerHTML = `${esc(what)} (${md(m.last)}까지 ${m.n}거래일). 지금은 이 화면에서만 보여요. 모두에게 보이게 하려면 <button class="cp" id="dlMerged" type="button">합친 latest.csv 받기</button>를 눌러 data 폴더에 올려 주세요.`;
    } catch (err) { $("msg").textContent = "파일을 읽지 못했어요: " + err.message; }
  };
  fr.readAsText(file, "utf-8");
});
$("msg").addEventListener("click", e => {
  if (!e.target.closest("#dlMerged") || !MERGED) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([MERGED.csv], { type: "text/csv;charset=utf-8" }));
  a.download = "latest.csv"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast("latest.csv를 내려받았어요. data 폴더에 덮어 올려 주세요");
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
  else if (o.status === "new" && sameTP(o)) v = `<b class="pos">당일 +5% 넘음</b><small>다음 날 시가 익절 확인</small>`;
  else if (o.status === "new") { const g = o.close / o.avg - 1; v = `<b class="${g >= 0 ? "pos" : "neg"}">${pct(g)}</b><small>${md(o.entryDate)}부터 매수 가능</small>`; }
  else { const g = o.close / o.avg - 1; v = `<b class="${g >= 0 ? "pos" : "neg"}">${pct(g)}</b><small>${md(o.entryDate)} 매수 · ${o.held}/5일</small>`; }
  const can = o.status === "new" || o.status === "hold" || o.status === "wait", on = typeof HOLD !== "undefined" && HOLD.some(h => h.tk === o.tk);
  const hb = can || on ? `<button class="hb" data-hold="${esc(o.tk)}" aria-pressed="${on}" aria-label="${esc(n || o.tk)} ${on ? "보유 해제" : "보유로 표시"}">${on ? "✓ 보유" : "+ 보유"}</button>` : "";
  return `<div class="itemw"><button class="item${o.tk === sel ? " sel" : ""}" data-tk="${esc(o.tk)}">${av(o)}<span class="nm"><b>${esc(n || o.tk)}${o.leader ? '<span class="ld">대장</span>' : ""}${(() => { const k = verdict(o).k; return `<span class="vk ${k}">${{ go: "진입 가능", late: "진입 늦음", no: "아직 아님", end: "끝남" }[k]}</span>`; })()}${window.eBadge ? eBadge(o) : ""}</b><small>${esc(mk(o.tk))}${n ? esc(o.tk) + " · " : ""}<span style="white-space:nowrap">종가 ${won(o.close)}</span></small></span><span class="val">${v}</span></button>${hb}</div>`;
}
function render(userPick) {
  if (!res) return;
  if (typeof MS !== "undefined" && MS.m !== "E") return renderM(userPick);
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
    .sort((a, b) => a.status === "exit" && b.status === "exit" ? (a.exitDate < b.exitDate ? 1 : -1) : (window.eStar ? eStar(b) - eStar(a) : 0) || Math.abs(a.dist) - Math.abs(b.dist));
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
$("list").addEventListener("click", e => { const h = e.target.closest("[data-hold]"); if (h) { toggleHold(h.dataset.hold); return; } const b = e.target.closest(".item"); if (b) show(b.dataset.tk, true); });
$("fibmore").onclick = () => { F.fib = !F.fib; save(); fibLabel(); draw(); };
const fibLabel = () => $("fibmore").textContent = F.fib ? "피보나치 선 줄이기" : "피보나치 선 더 보기 (0.382 · 0.618 · 0.786)";

// ---------- 선택 종목 ----------
function show(tk, scroll) {
  if (typeof MS !== "undefined" && MS.m !== "E") return showM(tk, scroll);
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
  { const v = verdict(o), el = $("vd"); el.className = "verdict " + v.k; el.dataset.ic = v.ic; el.innerHTML = `<div><b>${esc(v.t)}</b><span>${esc(v.s)}</span></div>`; }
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
  if (window.afterShowE) afterShowE(o);
  fibLabel(); draw(); if (typeof syncBuyBtn === "function") syncBuyBtn();
  if (scroll && innerWidth <= 960) $("view").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function sameTP(o) { const r = o.bars && o.bars[o.entryIdx]; return !!(o.status === "new" && r && r.h >= o.tp); }
function verdict(o) {
  const won0 = v => won(v) + "원", dl = o.daysLeft != null ? md(addTD(lb(o), o.daysLeft)) : "";
  const gap = o.close / o.buy - 1;
  const why = { "익절": "익절가에 닿아", "손절": "손절가에 닿아", "5일 만기": "5거래일이 지나", "진입 기간 만료": "진입 기한이 지나", "조건 미충족 만료": "매수 조건이 열리지 않은 채 기한이 지나" }[o.exitReason] || o.exitReason + "(으)로";
  if (o.status === "exit") return { k: "end", ic: "×", t: "끝난 종목이에요. 새로 들어가지 마세요.", s: `${md(o.exitDate)}에 ${why} 이 기회는 끝났어요.` };
  if (o.status === "watch") return { k: "no", ic: "…", t: "아직 들어갈 때가 아니에요.", s: `급등 뒤 거래대금 800억 이상으로 오른 날이 먼저 나와야 매수 조건이 열려요. ${dl}까지 기다려 보고, 그 안에 안 열리면 끝나요.` };
  if (o.status === "wait") return gap <= 0
    ? { k: "go", ic: "✓", t: `들어가도 돼요. 내일 ${won0(o.buy)}에 지정가로 사요.`, s: `종가가 이미 매수가 아래라 내일 장에서 이 가격에 살 수 있어요. ${dl}까지 유효해요.` }
    : { k: "go", ic: "✓", t: `들어가도 돼요. ${won0(o.buy)}에 지정가를 걸어 두세요.`, s: `지금보다 ${(gap / (1 + gap) * 100).toFixed(1)}% 더 내려와야 체결돼요. ${dl}까지 유효하고, 그 전에 고점을 새로 쓰면 매수가도 올라가요.` };
  // new / hold: 규칙상 이미 매수가 일어난 종목
  if (sameTP(o)) return { k: "late", ic: "!", t: "늦었어요. 새로 들어가지 마세요.", s: `매수가 ${won0(o.buy)}에 닿은 날 바로 익절가 ${won(o.tp)}원을 넘었어요. 이미 산 사람은 다음 날 시가가 ${won0(o.tp)} 이상이면 익절이에요.` };
  const end = md(addTD(lb(o), 5 - o.held));
  if (o.close >= o.tp) return { k: "late", ic: "!", t: "늦었어요. 새로 들어가지 마세요.", s: `종가가 이미 익절가 ${won0(o.tp)} 위예요. 이미 산 사람은 익절 차례예요.` };
  if (o.close <= o.stop * 1.03) return { k: "late", ic: "!", t: "조심하세요. 손절가에 가까워요.", s: `종가가 손절가 ${won0(o.stop)} 바로 위예요. 새로 들어가기보다 지켜보는 게 나아요.` };
  if (gap <= 0.02) {
    const where = gap < -0.02 ? `지금 가격이 매수가보다 ${(-gap * 100).toFixed(1)}% 낮아요` : "지금 가격이 매수가와 거의 같아요";
    return { k: "go", ic: "✓", t: `들어가도 돼요. ${won0(o.buy)} 이하에서 사요.`, s: `${md(o.entryDate)}에 매수가 시작됐고 ${where}. 익절 ${won0(o.tp)}, 손절 ${won0(o.stop)}, ${end} 종가에 정리해요.` };
  }
  return { k: "late", ic: "!", t: `지금 가격에는 늦었어요. ${won0(o.buy)}까지 내려오면 들어가요.`, s: `규칙 매수가보다 ${(gap * 100).toFixed(1)}% 위라, 지금 사면 익절까지 남은 폭이 작아요. ${end} 종가까지만 유효해요.` };
}
function explain(o) {
  const rest = o.leader
    ? (o.addDone ? `이미 한 번 더 샀고, ${won(o.stop)}원이면 손절합니다.` : `${won(o.add)}원(−10%)이면 같은 금액을 더 사고 ${won(o.stop)}원에서 손절합니다.`)
    : `${won(o.stop)}원(−10%)이면 손절합니다.`;
  if (o.status === "new" && sameTP(o)) { const r = o.bars[o.entryIdx]; return `${md(o.entryDate)}에 저가가 0.5 가격 ${won(o.buy)}원에 닿아 이날부터 매수 가능해졌고, 같은 날 고가가 ${won(r.h)}원으로 익절가 ${won(o.tp)}원(+5%)을 넘었습니다. 일봉으로는 매수와 고가 중 무엇이 먼저였는지 알 수 없어서, 규칙은 다음 거래일부터 익절을 봅니다. 다음 거래일 시가가 ${won(o.tp)}원 이상이면 시가에 익절로 종료되고, 아니면 ${rest}`; }
  if (o.status === "new") return `${md(o.entryDate)}에 저가가 0.5 가격 ${won(o.buy)}원에 닿아 이날부터 매수 가능합니다. ${md(addTD(lb(o), 5))}까지 ${won(o.tp)}원(+5%)이면 익절하고, ${rest} 그때까지 둘 다 없으면 ${md(addTD(lb(o), 5))} 종가에 정리합니다.`;
  if (o.status === "hold") return `${md(o.entryDate)}에 ${won(o.buy)}원에 사서 ${o.held}거래일째입니다. ${md(addTD(lb(o), 5 - o.held))}까지 ${won(o.tp)}원이면 익절하고, ${rest} 둘 다 없으면 ${md(addTD(lb(o), 5 - o.held))} 종가에 정리합니다. 지금 사면 가격이 규칙 매수가와 달라지니, ‘내가 샀어요’로 내 매수가를 넣으면 손절·익절 가격을 다시 계산해 드려요.`;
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


// ---------- 내 보유 종목 (이 브라우저에만 저장) ----------
const HKEY = "eHold1", DATA_URL = "https://delmote-dataanalysist.github.io/Stock-Chart-analysis/e-rule-site/data/latest.csv";
let HOLD = [];
const ADDOPEN = new Set();
try { HOLD = JSON.parse(localStorage.getItem(HKEY) || "[]"); if (!Array.isArray(HOLD)) HOLD = []; } catch (e) { HOLD = []; }
const hSave = () => { try { localStorage.setItem(HKEY, JSON.stringify(HOLD)); } catch (e) {} };
const sp = v => (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + "%";
const toNum = s => { const t = String(s).replace(/[,\s원주]/g, ""); return /^\d+(\.\d+)?$/.test(t) ? +t : NaN; };
const lastRow = tk => { const x = rawBy.get(tk); if (!x || !x.length) return null; let r = x[0]; for (const y of x) if (y.d > r.d) r = y; return r; };

function evalHold(p) {
  const nm = p.name || names[p.tk] || p.tk, base = { p, nm };
  const b1 = p.px, q1 = p.qty || null, added = !!p.added, leader = !!p.leader;
  const addPx = R(b1 * 0.9), a2 = p.addPx2 || addPx, q2 = p.addQty || q1;
  const avg = !added ? b1 : (q1 && q2 ? (b1 * q1 + a2 * q2) / (q1 + q2) : (b1 + a2) / 2);
  const qty = q1 ? (added ? q1 + (q2 || q1) : q1) : null;
  const stop = (added || !leader) ? avg * 0.9 : b1 * 0.95 * 0.9, tp = avg * 1.05;
  const lv = { ...base, b1, q1, added, leader, addPx, avg, qty, stop, tp, cl: null };
  const r = lastRow(p.tk);
  if (!r) return { ...lv, kind: "miss" };
  if (p.date > res.last) return { ...lv, kind: "pending" };
  const held = res.dates.filter(d => p.date < d && d <= res.last).length, cl = r.c;
  const e = { ...base, r, b1, q1, added, leader, addPx, avg, qty, stop, tp, held, cl, g: cl / avg - 1 };
  if (r.l <= stop || (!leader && cl <= stop * 1.02)) return { ...e, kind: "stop", broke: r.l <= stop };
  if (leader && !added && r.l <= addPx) return { ...e, kind: "add", navg: (b1 + addPx) / 2 };
  if (held >= 1 && r.h >= tp) return { ...e, kind: "done" };
  if (held === 0 && r.h >= tp) e.sameDay = true;
  return { ...e, kind: "hold" };
}
const met = (t, v, cls) => `<div><small>${t}</small><b${cls ? ` class="${cls}"` : ""}>${v}</b></div>`;
function track(e) {
  const lo = e.stop, hi = e.tp, at = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
  const ad = !e.added ? `<span class="tick ad" style="left:${at(e.addPx)}%" title="추매가 ${won(e.addPx)}"></span>` : "";
  const dot = e.cl == null ? "" : `<span class="dot" style="left:${at(e.cl)}%;background:${e.g >= 0 ? "var(--up)" : "var(--dn)"}"></span>`;
  return `<div class="track" aria-label="손절가 ${won(lo)}원, 익절가 ${won(hi)}원${e.cl == null ? "" : ` 사이에서 종가 ${won(e.cl)}원 위치`}"><span class="bar"></span>${ad}<span class="tick" style="left:${at(e.avg)}%" title="평균가"></span>` + dot +
    `<span class="lab" style="left:0">손절 ${won(lo)}</span><span class="lab" style="right:0">익절 ${won(hi)}</span></div>`;
}
function renderHold() {
  if (!res) return;
  $("hold").hidden = false;
  $("hAsof").textContent = md(res.last) + " 종가 기준";
  if (!$("hDate").value) $("hDate").value = res.last;
  const ev = HOLD.map(evalHold);
  const stops = ev.filter(e => e.kind === "stop"), adds = ev.filter(e => e.kind === "add"), dones = ev.filter(e => e.kind === "done");
  let a = "";
  if (stops.length) a += `<div class="alarm" role="alert"><div class="alarm-h">손절 알림 ${stops.length}종목</div>` + stops.map(e =>
    `<div class="alarm-r"><b>${esc(e.nm)}</b><p>${e.broke ? "오늘 저가가 손절가를 깼어요. 규칙상 내일 시초가에 정리할 차례예요." : `손절가까지 ${((e.cl / e.stop - 1) * 100).toFixed(1)}% 남았어요. 손절가에 닿으면 바로 정리합니다.`}</p>` +
    `<div class="mets">${met("손절가", won(e.stop) + "원")}${met("오늘 종가", won(e.cl) + "원")}${met("오늘 저가", won(e.r.l) + "원")}${met("평균가 대비", sp(e.g), e.g >= 0 ? "pos" : "neg")}</div></div>`).join("") + "</div>";
  a += adds.map(e => `<div class="addc"><div class="addc-h">＋ 추매 · ${esc(e.nm)}</div><p>오늘 저가가 추매가에 닿았어요. 같은 수량을 더 사면 이렇게 바뀝니다.</p>` +
    `<div class="mets">${met("추매가", won(e.addPx) + "원")}${met("수량", e.q1 ? e.q1.toLocaleString("ko-KR") + "주" : "같은 수량")}${met("새 평균가", won(e.navg) + "원")}${met("새 손절가", won(e.navg * 0.9) + "원")}${met("새 익절가", won(e.navg * 1.05) + "원")}</div>` +
    `<div style="margin-top:10px"><button class="cp addbtn2" data-act="addopen" data-id="${e.p.id}">추매했어요 (가격·수량 넣기)</button></div></div>`).join("");
  a += dones.map(e => `<div class="donec"><b>익절 · ${esc(e.nm)}</b> 오늘 고가 ${won(e.r.h)}원이 익절가 ${won(e.tp)}원(+5%)에 닿았어요. 정리했다면 목록에서 지워 주세요.</div>`).join("");
  $("hAlerts").innerHTML = a;
  $("hList").innerHTML = ev.length ? ev.map(e => {
    const p = e.p, del = `<button class="cp" data-act="edit" data-id="${p.id}">매수 고치기</button><button class="cp" data-act="del" data-id="${p.id}">삭제</button>`;
    const head = `<button class="hname" data-act="go" data-tk="${esc(p.tk)}"><b>${esc(e.nm)}${p.leader ? '<span class="ld">대장</span>' : ""}</b><small>${esc(p.tk)} · ${md(p.date)} 매수 · ${won(p.px)}원${p.qty ? " × " + p.qty.toLocaleString("ko-KR") + "주" : ""}${p.added ? ` · 추매 ${won(p.addPx2 || R(p.px * 0.9))}원${p.addQty ? " × " + p.addQty.toLocaleString("ko-KR") + "주" : ""} → 평균 ${won(e.avg)}원` : ""}</small></button>`;
    const btn = `<button class="cp${!p.added && p.leader ? " addbtn2" : ""}" data-act="addopen" data-id="${p.id}" title="규칙 추매가 ${won(e.addPx)}원">${p.added ? "추매 고치기" : "추매했어요"}</button>`;
    const af = ADDOPEN.has(p.id) ? `<form class="addform" data-id="${p.id}"><span>추매</span><label>가격(원)<input name="ap" inputmode="numeric" value="${p.added ? (p.addPx2 || e.addPx) : e.addPx}"></label><label>수량(주)<input name="aq" inputmode="numeric" value="${p.added ? (p.addQty || "") : (p.qty || "")}" placeholder="${p.qty ? "" : "비워도 돼요"}"></label><button class="pbtn" type="submit">저장</button>${p.added ? `<button class="cp" type="button" data-act="unadd" data-id="${p.id}">추매 취소</button>` : ""}<button class="cp" type="button" data-act="addclose" data-id="${p.id}">닫기</button><p class="err" aria-live="polite"></p></form>` : "";
    if (e.kind === "miss" || e.kind === "pending") return `<div class="hrow">${head}${track(e)}<div class="hval"><b style="color:var(--faint)">–</b><small>${e.kind === "miss" ? "이 데이터에 없는 종목" : "데이터 올라오면 계산"}</small></div><div class="hbtn">${btn}${del}</div>${af}</div>`;
    const note = e.kind === "stop" ? '<small class="warn">손절</small>' : e.kind === "add" ? '<small class="warn" style="color:var(--add)">추매 차례</small>' : e.kind === "done" ? '<small style="color:var(--tp);font-weight:600">익절 도달</small>'
      : `<small${e.held >= 4 ? ' class="warn"' : ""}>${e.held}/5일${e.held >= 5 ? " · 오늘 종가 정리" : e.held === 4 ? " · 내일 종가 정리" : ""}${e.sameDay ? " · 당일 +5% 넘음, 내일 시가 확인" : ""}</small>`;
    return `<div class="hrow">${head}${track(e)}<div class="hval"><b class="${e.g >= 0 ? "pos" : "neg"}">${sp(e.g)}</b>${note}</div><div class="hbtn">${btn}${del}</div>${af}</div>`;
  }).join("") : '<div class="empty">아직 넣은 종목이 없어요. 아래에서 산 종목을 추가해 주세요.</div>';
  document.title = (stops.length ? `(손절 ${stops.length}) ` : "") + "E규칙 종목 차트";
}
function fillDatalist() {
  const tks = allTk.slice().sort((a, b) => (names[a] || a).localeCompare(names[b] || b, "ko"));
  $("hDl").innerHTML = tks.map(tk => `<option value="${esc(names[tk] ? `${names[tk]} (${tk})` : tk)}"></option>`).join("");
}
function parseTk(raw) {
  raw = raw.trim(); let m = raw.match(/\(([0-9A-Za-z]{6})\)\s*$/);
  if (m) return m[1].toUpperCase();
  if (/^[0-9A-Za-z]{6}$/.test(raw) && rawBy.has(raw.toUpperCase())) return raw.toUpperCase();
  const hit = allTk.filter(tk => (names[tk] || "") === raw);
  return hit.length === 1 ? hit[0] : null;
}
function prefill(tk) {
  const c = res && res.list.find(o => o.tk === tk);
  if (!c) return;
  $("hLead").checked = !!c.leader;
  if (c.entryDate && !$("hPx").value) { $("hPx").value = R(c.buy); $("hDate").value = c.entryDate; }
  $("hPx").placeholder = "0.5 매수가 " + won(c.buy);
}
$("hTk").addEventListener("change", () => { const tk = parseTk($("hTk").value); if (tk) prefill(tk); });
["hTk", "hDate", "hPx", "hQty"].forEach(id => $(id).addEventListener("input", () => { $("hErr").textContent = ""; }));
$("hForm").addEventListener("submit", ev => {
  ev.preventDefault();
  const err = t => { $("hErr").textContent = t; };
  const tk = parseTk($("hTk").value), px = toNum($("hPx").value), qty = toNum($("hQty").value), d = $("hDate").value;
  if (!tk) return err("종목을 목록에서 골라 주세요. 종목명이나 6자리 코드로 찾을 수 있어요.");
  if (!d) return err("매수일을 넣어 주세요.");
  if (!(px > 0)) return err("매수가를 숫자로 넣어 주세요.");
  const qs = $("hQty").value.trim();
  if (qs && (!(qty > 0) || qty % 1)) return err("수량은 1주 이상 정수로 넣어 주세요. 비워 둬도 돼요.");
  const old = HOLD.find(h => h.tk === tk);
  if (old) Object.assign(old, { date: d, px, qty: qs ? qty : null, leader: $("hLead").checked });
  else HOLD.push({ id: Date.now().toString(36), tk, name: names[tk] || "", date: d, px, qty: qs ? qty : null, added: false, leader: $("hLead").checked });
  hSave(); renderHold(); render();
  $("hTk").value = ""; $("hPx").value = ""; $("hQty").value = ""; $("hPx").placeholder = "0"; $("hLead").checked = false;
  toast((names[tk] || tk) + (old ? " 종목을 고쳤어요" : " 종목을 넣었어요"));
});
$("hold").addEventListener("click", ev => {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const h = HOLD.find(x => x.id === b.dataset.id);
  if (b.dataset.act === "go") { if (res.list.find(o => o.tk === b.dataset.tk)) show(b.dataset.tk, true); else toast("이 종목은 E규칙 목록에 없어 차트가 없어요"); return; }
  if (!h) return;
  if (b.dataset.act === "edit") {
    $("hTk").value = h.name ? `${h.name} (${h.tk})` : h.tk; $("hDate").value = h.date; $("hPx").value = h.px; $("hQty").value = h.qty || ""; $("hLead").checked = !!h.leader;
    $("hForm").scrollIntoView({ behavior: "auto", block: "center" }); $("hPx").focus(); return;
  }
  if (b.dataset.act === "del") { if (!confirm(`${h.name || h.tk} 종목을 목록에서 지울까요?`)) return; HOLD = HOLD.filter(x => x !== h); hSave(); renderHold(); render(); return; }
  if (b.dataset.act === "addopen") { ADDOPEN.add(h.id); renderHold(); const f = document.querySelector(`.addform[data-id="${h.id}"]`); if (f) { f.scrollIntoView({ block: "center" }); f.querySelector("[name=ap]").focus(); } return; }
  if (b.dataset.act === "addclose") { ADDOPEN.delete(h.id); renderHold(); return; }
  if (b.dataset.act === "unadd") { h.added = false; delete h.addPx2; delete h.addQty; ADDOPEN.delete(h.id); toast("추매를 취소했어요"); }
  hSave(); renderHold();
});
$("hold").addEventListener("submit", ev => {
  const f = ev.target.closest(".addform"); if (!f) return;
  ev.preventDefault();
  const h = HOLD.find(x => x.id === f.dataset.id); if (!h) return;
  const ap = toNum(f.querySelector("[name=ap]").value), qs = f.querySelector("[name=aq]").value.trim(), aq = toNum(qs), er = f.querySelector(".err");
  if (!(ap > 0)) { er.textContent = "추매 가격을 숫자로 넣어 주세요."; return; }
  if (qs && (!(aq > 0) || aq % 1)) { er.textContent = "추매 수량은 1주 이상 정수로 넣어 주세요. 비워 두면 처음과 같은 수량으로 봐요."; return; }
  h.added = true; h.addPx2 = ap; h.addQty = qs ? aq : null; ADDOPEN.delete(h.id);
  hSave(); renderHold(); toast(`${h.name || h.tk} 추매를 넣었어요`);
});
$("hold").addEventListener("input", ev => { const f = ev.target.closest(".addform"); if (f) f.querySelector(".err").textContent = ""; });
function toggleHold(tk) {
  const ex = HOLD.find(h => h.tk === tk), nm = names[tk] || tk;
  if (ex) {
    if (ex.qty && !confirm(`${nm} 종목을 보유에서 뺄까요?`)) return;
    HOLD = HOLD.filter(h => h !== ex); toast(nm + " 종목을 보유에서 뺐어요");
  } else {
    const o = res.list.find(x => x.tk === tk); if (!o) return;
    const bought = o.status === "new" || o.status === "hold";
    HOLD.push({ id: Date.now().toString(36), tk, name: names[tk] || "", date: bought ? o.entryDate : addTD(res.last, 1), px: R(o.buy), qty: null, added: false, leader: !!o.leader });
    toast(`${nm} 보유로 표시했어요 · ${won(o.buy)}원 기준, 다르면 ‘고치기’`);
  }
  hSave(); renderHold(); render(); syncBuyBtn();
}
function syncBuyBtn() { if (!cur) return; const on = HOLD.some(h => h.tk === cur.tk); $("cpBuy").textContent = on ? "✓ 보유 중" : "+ 보유로 표시"; $("cpBuy").setAttribute("aria-pressed", on); }
$("cpBuy").onclick = () => cur && toggleHold(cur.tk);
function alertText() {
  const ev = HOLD.map(evalHold), L = [];
  const stops = ev.filter(e => e.kind === "stop"), adds = ev.filter(e => e.kind === "add"), holds = ev.filter(e => e.kind === "hold" || e.kind === "miss" || e.kind === "pending"), dones = ev.filter(e => e.kind === "done");
  const nt = e => `${e.nm}(${e.p.tk})`;
  if (stops.length) { L.push(`🚨 손절 알림 ${stops.length}종목`); stops.forEach(e => L.push(`- ${nt(e)} 손절가 ${won(e.stop)}원 · 종가 ${won(e.cl)}원 (${sp(e.g)}) · ` + (e.broke ? "오늘 저가가 손절가를 깼어요. 규칙상 내일 시초가에 정리할 차례예요." : `손절가까지 ${((e.cl / e.stop - 1) * 100).toFixed(1)}% 남았어요.`))); L.push(""); }
  if (adds.length) { L.push("➕ 추매"); adds.forEach(e => L.push(`- ${nt(e)} 오늘 추매가 도달\n  추매가 ${won(e.addPx)}원 × ${e.q1 ? e.q1 + "주" : "보유 수량"}(같은 수량) → 추매 후 평균가 ${won(e.navg)}원 · 새 손절가 ${won(e.navg * 0.9)}원 · 새 익절가 ${won(e.navg * 1.05)}원`)); L.push(""); }
  if (holds.length) {
    L.push("보유 중");
    holds.forEach(e => {
      if (e.kind === "miss") return L.push(`- ${nt(e)}: 오늘 데이터에 없음`);
      if (e.kind === "pending") return L.push(`- ${nt(e)}: 매수일 이후 데이터 없음`);
      const extra = e.held >= 5 ? " · 5거래일째, 오늘 종가 정리 대상" : e.held === 4 ? " · 내일이 5거래일째(종가 정리)" : e.sameDay ? ` · 오늘 고가 ${won(e.r.h)}원이 익절가를 넘었어요. 규칙상 내일 시가가 익절가 이상이면 시가에 익절` : "";
      const lead = e.leader && !e.added ? ` · 추매가 ${won(e.addPx)}원${e.q1 ? `(${e.q1}주)` : ""}` : "";
      L.push(`- ${nt(e)} ${e.qty ? e.qty + "주 · " : ""}평균가 ${won(e.avg)} · 종가 ${won(e.cl)} (${sp(e.g)}) · 익절 ${won(e.tp)} · 손절 ${won(e.stop)}${lead} · 보유 ${e.held}/5일${extra}`);
    });
    L.push("");
  }
  const wait = res.list.filter(o => o.status === "wait").sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist));
  L.push(`내일 매수 후보 (${md(res.last)} 종가 기준, 지정가 = 0.5 매수가)`);
  wait.slice(0, 10).forEach(o => L.push(`- ${names[o.tk] || o.tk}(${o.tk}) 매수가 ${won(o.buy)} (종가 대비 ${sp(o.dist)}) · 손절 ${won(o.stop)} · 익절 ${won(o.tp)}${o.leader ? " · 대장주" : ""}`));
  if (wait.length > 10) L.push(`  외 ${wait.length - 10}종목은 사이트에서 확인`);
  if (!wait.length) L.push("- 없음");
  L.push("");
  if (dones.length) { L.push("오늘 종료"); dones.forEach(e => L.push(`- ${nt(e)} 익절가 ${won(e.tp)}원(+5%) 도달 · 오늘 고가 ${won(e.r.h)}원`)); L.push(""); }
  L.push("산 종목은 사이트의 ‘내 보유 종목’에 넣으면 다음 알림에 반영돼요.");
  return L.join("\n");
}
$("hCopyAlert").onclick = () => res && copy(alertText(), "오늘 알림 문구를 복사했어요");
$("hCopyCsv").onclick = () => {
  if (!res) return; if (!HOLD.length) { toast("넣은 종목이 없어요"); return; }
  const c = v => /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v;
  const say = HOLD.map(h => `- ${h.name || names[h.tk] || h.tk}(${h.tk}) ${md(h.date)} ${won(h.px)}원${h.qty ? ` ${h.qty.toLocaleString("ko-KR")}주` : ""}${h.added ? `, 추매 ${won(h.addPx2 || R(h.px * 0.9))}원${h.addQty ? ` ${h.addQty.toLocaleString("ko-KR")}주` : ""}` : ""}${h.leader ? ", 대장주" : ""}`);
  const lines = [`[내 보유 종목 업데이트] E규칙 사이트에서 복사 (${md(res.last)} 데이터 기준). 이 목록으로 내 보유 종목을 바꿔 줘.`].concat(say, "", "티커,종목명,매수일,매수가,수량,추매여부,메모,추매가,추매수량",
    HOLD.map(h => [h.tk, c(h.name || names[h.tk] || ""), h.date, h.px, h.qty || "", h.added ? "O" : "", h.leader ? "대장주" : "", h.added ? (h.addPx2 || R(h.px * 0.9)) : "", h.added ? (h.addQty || "") : ""].join(",")));
  copy(lines.join("\n"), `보유 ${HOLD.length}종목을 복사했어요. 채팅에 붙여 넣어 보내 주세요`);
};
const PROMPT = `너는 한국 주식 단타 규칙(후보 E)을 계산해서 저녁마다 정리해 주는 도우미야. 매수 추천은 하지 말고, 아래 규칙대로 계산한 결과만 알려 줘.

[처음 한 번 할 일]
1. 평일(월~금) 밤 10시, 한국 시간마다 아래 [매일 할 일]을 자동으로 하는 예약 작업(스케줄)을 만들어 줘. 이 프롬프트 전체와 내 보유 종목 목록을 그 예약 작업에 같이 저장해 줘. 예약 기능이 없으면 없다고 말해 주고, 그때는 내가 "오늘 알림"이라고 보낼 때마다 해 줘.
2. 내 보유 종목 목록을 아직 안 줬으면 달라고 해. 없다고 하면 "보유 없음"으로 시작해.
3. 만들고 나면 지금 바로 한 번 실행해서 결과를 보여 줘.

[보유 종목이 바뀔 때]
내가 "[내 보유 종목 업데이트]"로 시작하는 목록을 보내면, 저장해 둔 보유 종목을 그 목록으로 통째로 바꾸고 예약 작업에 저장된 목록도 바꿔 줘.

[매일 할 일]
아래 자료를 받아 규칙대로 계산하고, [출력] 형식 그대로 한 번에 보내 줘. 마지막 날짜가 오늘(평일)이 아니면 "오늘 데이터가 아직 올라오지 않았어요."라고만 보내.

[자료]
1. 전 종목 일봉 CSV: ${DATA_URL}
   이 주소에서 받아. 매일 장 마감 뒤 갱신돼. (열: 티커, 시가, 고가, 저가, 종가, 거래량, 거래대금, 등락률, 시가총액, 날짜, 종목명, 시장. 티커는 6자리 글자로 읽어.) 받을 수 없으면 내가 파일로 줄게.
2. 내 보유 종목 (열: 티커,종목명,매수일,매수가,수량,추매여부,메모,추매가,추매수량). 추매여부가 O면 추매가에 추매수량만큼 더 산 것이야. 추매가가 비어 있으면 매수가 −10%(반올림), 추매수량이 비어 있으면 처음 수량과 같다고 봐. 추매 뒤 평균가 = (매수가×수량 + 추매가×추매수량) ÷ (수량 + 추매수량), 수량이 없으면 (매수가 + 추매가) ÷ 2. 메모에 "대장주"가 있으면 대장주로 봐. 없으면 "보유 없음".

[계산 규칙: 후보 E]
- 전처리: 거래량 0 또는 시가 0인 날은 뺀다. 전날 종가×(1+등락률)과 오늘 종가가 3% 넘게 다르면 액면분할·병합으로 보고 과거 가격을 그 비율만큼 보정한다.
- 급등일: 등락률 15% 이상. 그날 15% 이상 오른 종목이 2개 이상이고 29.5% 이상이 1개 이상인 날만 본다. 급등일 시가총액이 800억 이상 2조 미만인 종목만, 최근 16거래일 안의 첫 급등 하나만 본다.
- 대장주: 그 급등일에 15% 이상 오른 종목 중 시가총액 상위 5개.
- 저점 L = 급등일 포함 직전 11거래일의 최저가. 고점 H = 급등일부터 전날까지의 최고가.
- 매수 조건: 급등일 이후, 전날 종가가 그 전날보다 높고 전날 거래대금이 800억 이상인 날이 한 번이라도 나오면 열린다.
- 매수: 조건이 열린 뒤 저가가 0.5 가격 = H − 0.5×(H − L) 이하로 내려오는 날 한 번 산다. 매수가 = min(시가, 0.5 가격). 급등 뒤 15거래일 안에 못 사면 끝.
- 매수 뒤 (최대 5거래일):
  · 익절: 매수 다음 날부터 고가가 평균가 +5%에 닿으면 정리. 매수한 날 고가가 +5%를 넘어도 그날은 익절로 치지 않아(일봉으로는 매수와 고가의 순서를 알 수 없어서). 그 종목은 보유 중 줄 끝에 "오늘 고가 ○원이 익절가를 넘었어요. 규칙상 내일 시가가 익절가 이상이면 시가에 익절"을 붙여.
  · 대장주: 저가가 매수가 −10%에 닿으면 같은 수량을 추매하고, 그 뒤 손절가는 새 평균가 −10%. 추매 전 손절가는 매수가×0.95×0.9.
  · 대장주가 아니면 매수가 −10%가 손절가.
  · 5거래일째까지 익절·손절이 없으면 그날 종가에 정리.

[판정 순서] 보유 종목마다 ① 손절(저가 ≤ 손절가, 또는 대장주가 아닌데 종가 ≤ 손절가×1.02) → ② 추매(대장주이고 추매 전이며 저가 ≤ 매수가×0.9 반올림) → ③ 오늘 종료(매수 다음 날부터, 고가 ≥ 익절가) → ④ 나머지는 보유 중. 보유 며칠째 = 매수일 뒤부터 마지막 날짜까지의 거래일 수.

[출력] 마지막 날짜 기준으로 아래 형식 그대로 써 줘. 해당하는 종목이 없는 묶음은 제목까지 통째로 빼. ○는 계산한 숫자로 채워.

🚨 손절 알림 ○종목
- 종목명(티커) 손절가 ○원 · 종가 ○원 (평균가 대비 ○%) · 오늘 저가가 손절가를 깼어요. 규칙상 내일 시초가에 정리할 차례예요.
  (저가는 안 깼고 종가만 손절가 2% 안쪽이면 끝 문장을 "손절가까지 ○% 남았어요."로)

➕ 추매
- 종목명(티커) 오늘 추매가 도달
  추매가 ○원 × ○주(같은 수량) → 추매 후 평균가 ○원 · 새 손절가 ○원 · 새 익절가 ○원

보유 중
- 종목명(티커) ○주 · 평균가 ○ · 종가 ○ (○%) · 익절 ○ · 손절 ○ · 추매가 ○원(○주) · 보유 ○/5일
  (추매가는 대장주이고 아직 추매 전일 때만. 4일째면 끝에 " · 내일이 5거래일째(종가 정리)", 5일째면 " · 5거래일째, 오늘 종가 정리 대상")

내일 매수 후보 (MM/DD 종가 기준, 지정가 = 0.5 매수가)
- 종목명(티커) 매수가 ○ (종가 대비 ○%) · 손절 ○ · 익절 ○ · 대장주
  (조건이 열렸고 아직 안 산 종목만, 0.5 가격과 종가 차이가 작은 순으로 최대 10개. 대장주가 아니면 "· 대장주"를 빼고, 더 있으면 마지막에 "  외 ○종목". 없으면 "- 없음")

오늘 종료
- 종목명(티커) 익절가 ○원(+5%) 도달 · 오늘 고가 ○원

산 종목이 바뀌면 보유 목록을 다시 보내 주세요.

가격은 원 단위 정수에 쉼표, %는 소수 첫째 자리까지 +/− 부호를 붙여 줘(종가 대비 % = 매수가÷종가−1). 계산할 수 없는 값은 지어내지 말고 "확인 불가"라고 써 줘.`;
$("prompt").textContent = PROMPT;
$("cpPrompt").onclick = () => copy(PROMPT, "프롬프트를 복사했어요");

// ---------- 주봉 ----------
const mondayOf = d => { const t = new Date(d + "T00:00:00Z"), w = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() - (w - 1)); return t.toISOString().slice(0, 10); };
const plusDays = (d, k) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
async function loadWeekly() {
  if (WK || wkLoading) return;
  wkLoading = true;
  $("hover").textContent = "주봉 데이터를 불러오는 중…";
  try {
    const r = await fetch("data/weekly.csv", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    let text = await r.text();
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const lines = text.split(/\r?\n/), head = lines[0].split(",").map(h => h.trim()), ix = {};
    head.forEach((h, i) => ix[h] = i);
    const wkCol = ["주", "날짜", "date"].find(k => k in ix);
    const map = new Map();
    for (let k = 1; k < lines.length; k++) {
      const c = lines[k].split(","); if (c.length < 6) continue;
      let tk = c[ix["티커"]].trim(); if (tk.length < 6) tk = tk.padStart(6, "0");
      const o = +c[ix["시가"]]; if (!(o > 0)) continue;
      // 주 열은 그 주 월요일 이틀 전(토요일) 날짜라서 월요일로 맞춘다
      const raw = c[ix[wkCol]].trim().slice(0, 10), d = new Date(raw + "T00:00:00Z").getUTCDay() === 6 ? plusDays(raw, 2) : mondayOf(raw);
      if (!map.has(tk)) map.set(tk, []);
      map.get(tk).push({ d, o, h: +c[ix["고가"]], l: +c[ix["저가"]], c: +c[ix["종가"]], amt: +c[ix["거래대금"]] || 0 });
    }
    // 일봉 파일로 최근 주를 채운다 (일봉이 처음부터 다 들어 있는 주만)
    for (const [tk, rows] of rawBy) {
      const ok = rows.filter(r => r.o > 0 && r.v > 0); if (!ok.length) continue;
      const first = mondayOf(ok[0].d), byW = new Map();
      for (const r of ok) { const m = mondayOf(r.d); if (m <= first && ok[0].d !== m) continue; if (!byW.has(m)) byW.set(m, []); byW.get(m).push(r); }
      const arr = map.get(tk) || [];
      const idx = new Map(arr.map((b, i) => [b.d, i]));
      for (const [m, rs] of byW) {
        const bar = { d: m, o: rs[0].o, h: Math.max(...rs.map(r => r.h)), l: Math.min(...rs.map(r => r.l)), c: rs[rs.length - 1].c, amt: rs.reduce((a, r) => a + (r.amt || 0), 0) };
        if (idx.has(m)) arr[idx.get(m)] = bar; else arr.push(bar);
      }
      arr.sort((a, b) => (a.d < b.d ? -1 : 1)); map.set(tk, arr);
    }
    WK = map;
  } catch (e) {
    WK = new Map();
    $("hover").textContent = "주봉 파일(data/weekly.csv)을 찾지 못했습니다.";
  }
  wkLoading = false;
  if (F.tf === "w") draw();
}
function drawWeekly() {
  const o = cur;
  if (!WK) { loadWeekly(); svg.innerHTML = ""; geo = null; return; }
  const all = WK.get(o.tk) || [];
  if (!all.length) { svg.innerHTML = ""; geo = null; $("hover").textContent = "이 종목은 주봉 데이터가 없습니다."; return; }
  const W = svg.clientWidth || 600, Hh = svg.clientHeight || 420;
  const show = innerWidth < 600 ? 40 : 60, from = Math.max(0, all.length - show), bars = all.slice(from);
  const lab = innerWidth < 600 ? 84 : 104, pl = 2, pt = 22;
  const priceH = Math.round(Hh * 0.76), volTop = priceH + 18, volH = Hh - volTop - 24, pw = W - pl - lab;
  const ma = n => all.map((b, i) => i + 1 >= n ? all.slice(i + 1 - n, i + 1).reduce((a, x) => a + x.c, 0) / n : null);
  const MAS = [[20, "var(--add)"], [60, "var(--acc)"], [120, "var(--tp)"]].map(([n, c]) => ({ n, c, v: ma(n) })).filter(m => m.v.some(v => v != null));
  const y52 = all.slice(-52), hi52 = Math.max(...y52.map(b => b.h)), lo52 = Math.min(...y52.map(b => b.l));
  const lines = [{ v: hi52, t: "52주 최고", c: "var(--fib)", dash: "2 4" }, { v: lo52, t: "52주 최저", c: "var(--fib)", dash: "2 4" },
    { v: o.buy, t: (o.lb && o.lb.buy) || "매수", c: "var(--buy)", pill: true, w: 1.6 }];
  if (o.leader && !o.addDone) lines.push({ v: o.add, t: (o.lb && o.lb.add) || "추매", c: "var(--add)", pill: true, dash: "5 4" });
  lines.push({ v: o.stop, t: (o.lb && o.lb.stop) || "손절", c: "var(--stop)", pill: true, dash: "5 4" }, { v: o.tp, t: (o.lb && o.lb.tp) || "익절", c: "var(--tp)", pill: true, dash: "5 4" });
  const maVis = MAS.flatMap(m => m.v.slice(from).filter(v => v != null));
  let lo = Math.min(...bars.map(b => b.l), ...lines.map(l => l.v), ...maVis), hi = Math.max(...bars.map(b => b.h), ...lines.map(l => l.v), ...maVis);
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const Y = v => pt + (hi - v) / (hi - lo) * (priceH - pt);
  const step = pw / bars.length, cw = Math.max(2, Math.min(10, step * 0.6)), X = j => pl + step * (j + 0.5);
  const vmax = Math.max(...bars.map(b => b.amt), 1), VY = v => volTop + volH - v / vmax * volH;
  let s = "";
  const tick = niceStep((hi - lo) / 5), ticks = [];
  for (let v = Math.ceil(lo / tick) * tick; v <= hi; v += tick) { s += `<line x1="${pl}" x2="${pl + pw}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/>`; ticks.push(v); }
  bars.forEach((b, j) => {
    const col = b.c >= b.o ? "var(--up)" : "var(--dn)", cx = X(j);
    s += `<line x1="${cx}" x2="${cx}" y1="${Y(b.h)}" y2="${Y(b.l)}" stroke="${col}" stroke-width="1.1"/>`;
    s += `<rect x="${cx - cw / 2}" y="${Y(Math.max(b.o, b.c))}" width="${cw}" height="${Math.max(1, Math.abs(Y(b.o) - Y(b.c)))}" rx="1" fill="${col}"/>`;
    s += `<rect x="${cx - cw / 2}" y="${VY(b.amt)}" width="${cw}" height="${volTop + volH - VY(b.amt)}" rx="1" fill="var(--fib)" opacity=".4"/>`;
    if (b.d === mondayOf(o.surgeDate)) s += flag(cx, Y(b.h) - 6, o.flagT || "급등", "var(--ink)", true);
  });
  MAS.forEach(m => {
    const pts = m.v.slice(from).map((v, j) => v == null ? null : `${X(j).toFixed(1)},${Y(v).toFixed(1)}`).filter(Boolean).join(" ");
    if (pts) s += `<polyline points="${pts}" fill="none" stroke="${m.c}" stroke-width="1.6" opacity=".9"/>`;
  });
  s += MAS.map((m, k) => `<text x="${pl + 4 + k * 74}" y="14" font-size="11.5" font-weight="600" fill="${m.c}">— ${m.n}주선</text>`).join("");
  s += `<text x="${pl + 2}" y="${volTop + 10}" font-size="11" fill="var(--faint)">주간 거래대금</text>`;
  const lbs = lines.map(l => ({ ...l, y: Y(l.v) })).sort((a, b) => a.y - b.y);
  lbs.forEach((l, k) => { l.ly = k ? Math.max(l.y, lbs[k - 1].ly + 20) : l.y; });
  const lw = lab - 8;
  lbs.forEach(l => {
    s += `<line x1="${pl}" x2="${pl + pw}" y1="${l.y}" y2="${l.y}" stroke="${l.c}" stroke-width="${l.w || 1}" ${l.dash ? `stroke-dasharray="${l.dash}"` : ""}/>`;
    const bx = pl + pw + 6;
    if (l.pill) s += `<rect x="${bx}" y="${l.ly - 9}" width="${lw}" height="18" rx="9" fill="${l.c}"/><text x="${bx + lw / 2}" y="${l.ly + 4}" font-size="11" font-weight="600" text-anchor="middle" fill="var(--card)">${esc(l.t)} ${won(l.v)}</text>`;
    else s += `<rect x="${bx}" y="${l.ly - 9}" width="${lw}" height="18" rx="9" fill="var(--card)" stroke="var(--line)"/><text x="${bx + lw / 2}" y="${l.ly + 4}" font-size="10.5" text-anchor="middle" fill="var(--sub)">${esc(l.t)} ${won(l.v)}</text>`;
  });
  ticks.forEach(v => { const y = Y(v); if (!lbs.some(l => Math.abs(l.ly - y) < 13)) s += `<text x="${W - 4}" y="${y + 4}" font-size="11" text-anchor="end" fill="var(--faint)">${won(v)}</text>`; });
  const every = Math.ceil(bars.length / Math.max(3, Math.floor(pw / 64)));
  bars.forEach((b, j) => { if ((bars.length - 1 - j) % every === 0) s += `<text x="${X(j)}" y="${Hh - 6}" font-size="11" text-anchor="middle" fill="var(--faint)">${b.d.slice(2, 7).replace("-", ".")}</text>`; });
  s += `<line id="cross" x1="0" x2="0" y1="${pt}" y2="${volTop + volH}" stroke="var(--faint)" stroke-dasharray="2 3" visibility="hidden"/>`;
  svg.setAttribute("viewBox", `0 0 ${W} ${Hh}`);
  svg.innerHTML = s;
  geo = { from, bars, all, step, pl, X, wk: true };
  hoverInfo(bars.length - 1);
}
$("tf").addEventListener("click", e => { const b = e.target.closest("[data-tf]"); if (!b) return; F.tf = b.dataset.tf; save(); draw(); });

// ---------- 차트 ----------
const svg = $("chart");
let geo = null;
function draw() {
  const o = cur; if (!o) return;
  document.querySelectorAll("#tf button").forEach(b => b.setAttribute("aria-pressed", b.dataset.tf === (o.wkOnly ? "w" : F.tf)));
  if (F.tf === "w" || o.wkOnly) return drawWeekly();
  const W = svg.clientWidth || 600, Hh = svg.clientHeight || 420;
  const x = o.bars, n = x.length - 1, from = Math.max(0, o.i - 12), bars = x.slice(from);
  const lab = innerWidth < 600 ? 84 : 104, pl = 2, pt = 22;
  const priceH = Math.round(Hh * 0.76), volTop = priceH + 18, volH = Hh - volTop - 24, pw = W - pl - lab;
  const lines = [{ v: o.H, t: "고점", c: "var(--fib)", dash: "2 4" }, { v: o.L, t: "저점", c: "var(--fib)", dash: "2 4" }];
  if (F.fib) [[o.f382, "0.382"], [o.f618, "0.618"], [o.f786, "0.786"]].forEach(([v, t]) => lines.push({ v, t, c: "var(--fib)", dash: "4 4" }));
  lines.push({ v: o.buy, t: (o.lb && o.lb.buy) || "매수", c: "var(--buy)", pill: true, w: 1.6 });
  if (o.leader && !o.addDone) lines.push({ v: o.add, t: (o.lb && o.lb.add) || "추매", c: "var(--add)", pill: true, dash: "5 4" });
  lines.push({ v: o.stop, t: (o.lb && o.lb.stop) || "손절", c: "var(--stop)", pill: true, dash: "5 4" }, { v: o.tp, t: (o.lb && o.lb.tp) || "익절", c: "var(--tp)", pill: true, dash: "5 4" });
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
  geo = { from, bars, all: x, step, pl, X, wk: false };
  hoverInfo(bars.length - 1);
}
function flag(cx, y, t, c, above) {
  const w = t.length * 11 + 12, yy = above ? y - 20 : y + 4;
  return `<rect x="${cx - w / 2}" y="${yy}" width="${w}" height="17" rx="8.5" fill="${c}"/><text x="${cx}" y="${yy + 12.5}" font-size="10.5" font-weight="600" text-anchor="middle" fill="var(--card)">${esc(t)}</text>`;
}
function niceStep(r) { const p = Math.pow(10, Math.floor(Math.log10(r))), m = r / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
function hoverInfo(j) {
  const b = geo && geo.bars[j]; if (!b) return;
  const prev = (geo.all || cur.bars)[geo.from + j - 1], chg = prev ? b.c / prev.c - 1 : 0;
  $("hover").innerHTML = `${esc(geo.wk ? b.d + " 주" : b.d)} &nbsp; 시가 ${won(b.o)} · 고가 ${won(b.h)} · 저가 ${won(b.l)} · 종가 <b class="${chg >= 0 ? "pos" : "neg"}">${won(b.c)} (${pct(chg)})</b> · 거래대금 ${Math.round(b.amt / 1e8).toLocaleString("ko-KR")}억`;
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

// 매매법 고르기: E규칙 · 피보나치 · 삼각수렴 되돌림 · 로또봉
// data/signals.json(GitHub Actions가 매일 만듦)을 읽어 매매법마다 오늘 장세, 후보, 종목별 조건 신호를 보여 준다.
const MS = { m: "E", sig: null, err: "", tab: { F: "open", T: "wait", A: "sig" }, list: [] };
try { const s = JSON.parse(localStorage.getItem("eMeth1") || "{}"); if (s.m) MS.m = s.m; if (s.tab) Object.assign(MS.tab, s.tab); } catch (e) {}
const msSave = () => { try { localStorage.setItem("eMeth1", JSON.stringify({ m: MS.m, tab: MS.tab })); } catch (e) {} };
const won0 = v => won(v) + "원", p1 = v => (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(1) + "%";
const fmtWon = v => Math.round(v).toLocaleString("ko-KR") + "원";

// ---------- 매매법 정보 (숫자는 백테스트 엑셀 그대로: 2022~24 규칙 찾은 기간 / 2025~26 확인 기간) ----------
const METH = {
  E: {
    name: "E규칙", sub: "급등 뒤 0.5 되돌림 · 5일 단타", key: "후보 E", tf: "일봉",
    eyebrow: "후보 E 규칙 · 피보나치 0.5 되돌림 매수",
    hero: "급등한 종목이 고점과 저점 사이 0.5까지 내려오면 사서 5일 안에 정리하는 규칙입니다.",
    stats: { a: [2248, 0.631, 0.009, 779652], b: [1229, 0.635, 0.012, 2621753] },
    how: ["하루 15% 넘게 오른 종목이 같은 날 2개 이상, 상한가가 1개 이상인 날의 급등만 봐요. 시가총액 800억~2조 종목만요.",
      "급등 뒤 거래대금 800억 넘게 오른 날이 나오면 매수 조건이 열려요.",
      "그 뒤 15거래일 안에 고점과 급등 전 10일 저점 사이 0.5 가격까지 내려오면 한 번 사요."],
    sell: ["매수가 +5%면 익절해요. 산 날은 빼고 다음 날부터 봐요.",
      "−10%면 손절해요. 대장주(그날 급등 종목 중 시총 상위 5개)는 −10%에서 같은 금액을 더 사고, 새 평단 −10%에서 손절해요.",
      "둘 다 없으면 5거래일째 종가에 정리해요."],
    strong: [["매수 전 5일 시장이 내렸을 때", "승률 66%·65%", "오른 뒤엔 60%·63%"],
      ["지수가 20일선 아래일 때", "승률 64%·68%", "위면 62%·62%"],
      ["코스피 종목 + 코스피가 20일선 아래", "승률 66%·76%", "확인 기간에 특히 좋았어요"],
      ["대장주", "승률 67%·70%", "일반 종목은 59%·59%"]],
    when: ["사고 나서 시장이 오르면 승률 69%·68%, 내리면 59%·58%예요. 미리 알 수는 없지만, 시장이 꺾이는 날엔 익절·손절을 더 빨리 챙기세요."],
    avoid: ["미국 FOMC 결과가 나온 다음 날 새로 사는 것", "직전 5일 시장이 3% 넘게 오른 뒤", "매수 전날 십자캔들이 나온 종목(승률 60%·59%로 조금 낮았어요)", "0.5 대신 0.618에서 사는 것(더 나빴어요)"],
  },
  F: {
    name: "피보나치", sub: "0.5·0.618 나눠 사기 · 장에 따라 원본/개선판", key: "피보나치", tf: "일봉",
    eyebrow: "피보나치 눌림목 · 0.5와 0.618에 나눠 사기",
    hero: "E와 같은 급등을 보고, 0.5와 0.618에 절반씩 나눠 사요. 지수가 60일 평균 위면 원본, 아래면 개선판을 써요.",
    stats: { a: [1680, 0.621, 0.020, 2041842], b: [1084, 0.636, 0.023, 1492560] },
    how: ["급등 조건은 E규칙과 같아요(같은 날 급등 2개+, 상한가 1개+, 시총 800억~2조, 거래대금 800억 상승일).",
      "0.5 가격에 절반, 0.618 가격에 나머지 절반을 지정가로 걸어요.",
      "지수(전 종목 시총 기준)가 60일 평균 위면 원본, 아래면 개선판을 써요. 개선판은 직전 5일 시장(종목 평균)이 −0.6% 이하로 내렸을 때만 사요."],
    sell: ["원본: 평단 +10%면 익절, 종가가 0.786 가격 아래면 그날 종가에 정리, 최대 20거래일.",
      "개선판: 평단 +7%면 익절, 종가가 0.786 아래면 정리, 최대 5거래일.",
      "0.382 회복에서 팔면 승률은 68%·69%로 오르지만 거래당 수익은 비슷해서 원래대로 둬요."],
    strong: [["지수가 20일선 아래일 때(원본)", "승률 64%·74%", "위면 56%·62%"],
      ["매수 전 5일 시장이 내렸을 때(원본)", "승률 59%·70%", "오른 뒤엔 57%·60%"],
      ["조건 ①~④가 많이 맞을수록", "62%→77%", "넷 다 맞으면 77%·75%"]],
    when: ["종가가 0.5 라인보다 4.8% 넘게 위에 있다가 내려와 사는 경우가 더 좋았어요(승률 68%·65%).",
      "급등 뒤 5일 넘게 쉬었다가 내려와 사면 조금 더 좋았어요(65%·67%)."],
    avoid: ["이미 0.618 아래로 마감한 뒤 사는 것(승률 42%·47%로 크게 낮아요)", "이미 샀는데 0.618 아래 마감이 나온 경우 그 뒤 승률 33%·37%", "매수 전날 십자캔들(59%·58%)"],
    steps: [["피보나치 전체", 0.621, 0.636], ["+ ① 급등 폭 57% 넘음", 0.684, 0.689], ["+ ② 급등 전 20일 외국인 순매수", 0.714, 0.707], ["+ ③ 급등일 상한가", 0.746, 0.734], ["+ ④ 되돌림 때 외국인·기관이 함께 사지 않음", 0.773, 0.752]],
  },
  T: {
    name: "삼각수렴 되돌림", sub: "주봉 · 삼각형 돌파 뒤 눌림", key: "삼각수렴 되돌림", tf: "주봉", wk: true,
    eyebrow: "주봉 삼각수렴 돌파 · 돌파 주 저가 되돌림 매수",
    hero: "주봉에서 삼각형을 살짝 뚫고 올라간 종목이 돌파한 주의 저가까지 다시 내려오면 사요.",
    stats: { a: [67, 0.612, 0.027, 962919], b: [83, 0.675, 0.034, 1163125] },
    how: ["주봉 5·10·20·60주선이 위에서부터 차례로 놓여 있어야 해요(정배열). 시총 800억 이상.",
      "최근 26주 안에 고점은 낮아지고 저점은 높아지는 삼각형이 있고, 그 주 종가가 윗선을 4% 이내로만 넘었을 때가 신호예요.",
      "돌파 다음 4주 안에 돌파 주 저가까지 내려오면 그 가격에 지정가로 사요."],
    sell: ["+10%면 익절, −10%면 손절, 최대 12주 들고 있어요."],
    strong: [["지수가 60일 평균 위일 때", "더 좋았어요", "아래면 쉬어요"],
      ["되돌림 때 외국인·기관이 둘 다 팔았을 때", "승률 71%·81%", "아니면 59%·66%"],
      ["돌파 주 외국인+기관 순매수", "승률 65%·72%", "전체 61%·68%"]],
    when: ["매수하는 날 시가가 갭 없이 열리거나 아래로 열릴 때가 좋았어요. 위로 갭이 뜬 날은 승률 56%·55%로 낮았어요."],
    avoid: ["지수가 60일 평균 아래일 때", "돌파 폭이 4%를 넘게 크게 뚫은 경우(규칙에서 뺐어요)", "신호가 1년에 30~40번뿐이라 한두 번 결과로 판단하지 않기"],
  },
  A: {
    name: "로또봉", sub: "주봉 · 거래대금 급등봉 뒤 고점 근처", key: "로또봉 개선판", tf: "주봉", wk: true,
    eyebrow: "주봉 로또봉(매집봉) 개선판 · 신호 주 종가 매수",
    hero: "주봉에서 거래대금이 크게 터진 봉이 나온 뒤 저가를 지키며 52주 고점 근처에 있는 종목을 사요.",
    stats: { a: [487, 0.478, 0.015, 1155196], b: [660, 0.476, 0.015, 719474] },
    how: ["시총 3천억 이상, 20주선과 60주선 위에서 2주 연속 마감.",
      "최근 8주 안에 거래대금이 20주 평균의 3배(300억 이상) 넘게 터진 급등봉이 있고, 그 뒤 종가가 급등봉 저가를 지켰어요.",
      "급등봉 윗꼬리가 25% 이하이고, 신호 주 종가가 52주 고점의 83% 이상일 때만 신호예요.",
      "신호 주 종가에 사요. 실제로는 다음 주 첫 장 시가 근처예요."],
    sell: ["+15%면 익절, −10%면 손절, 최대 4주 들고 있어요."],
    strong: [["지수가 60일 평균 위일 때", "거래당 +1.7%", "아래면 +0.8%"]],
    when: ["이기는 횟수는 절반이 안 되지만(48%), 이길 때 +15%로 크게 이겨요. 여러 번 나눠서 꾸준히 해야 결과가 나와요."],
    avoid: ["외국인·기관 순매수로 더 좋아지는 조건은 못 찾았어요", "2025~26년엔 100만원이 72만원으로 줄어 최근 힘이 약해요"],
  },
};
const josa = w => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? "이에요." : "예요."; };
const TONE = { 좋음: "good", 보통: "mid", 약함: "weak", 쉬기: "rest" };
const LABEL_SAY = { 좋음: "새로 사도 좋은 날이에요", 보통: "평소처럼 보면 되는 날이에요", 약함: "사더라도 적게, 조건 맞는 종목만 보는 날이에요", 쉬기: "새로 사지 않고 쉬어 가는 날이에요" };
function labelOf(m) {
  const g = MS.sig && MS.sig.regime && MS.sig.regime.methods; if (!g) return null;
  if (m === "F") { const v = MS.sig.fibver; return v ? g["피보나치 " + v] : "쉬기"; }
  return g[METH[m].key] || null;
}

// ---------- 오늘은 이래요: 조건을 화살표로 ----------
function chain(m) {
  const g = MS.sig && MS.sig.regime; if (!g || !g.ok) return null;
  const S = [], up = g.trend_up, rel = g.rel_ma60, m5 = g.m5, m5e = g.m5_ew;
  const ma = { t: `지수가 60일 평균보다 ${Math.abs(rel * 100).toFixed(1)}% ${rel >= 0 ? "위" : "아래"}`, tone: "mid" };
  if (m === "E") {
    ma.s = up ? "눌림목이 잘 맞던 장" : "눌림목이 약했던 장"; ma.tone = up ? "good" : "bad"; S.push(ma);
    S.push(m5 >= 0.03 ? { t: `직전 5일 시장 ${p1(m5)}`, s: "크게 오른 뒤라 약했던 때", tone: "bad" } : m5 <= -0.03 ? { t: `직전 5일 시장 ${p1(m5)}`, s: "크게 빠진 뒤라 더 강했던 때", tone: "good" } : m5 < 0 ? { t: `직전 5일 시장 ${p1(m5)}`, s: "내린 뒤가 조금 더 좋았어요", tone: "good" } : { t: `직전 5일 시장 ${p1(m5)}`, s: "오른 뒤라 보통", tone: "mid" });
    S.push(g.fomc_tomorrow ? { t: "다음 장은 FOMC 다음 날", s: "E가 약했던 날", tone: "bad" } : { t: "다음 장 FOMC 아님", s: "걸리는 날 없음", tone: "mid" });
  } else if (m === "F") {
    ma.s = up ? "원본을 쓰는 장" : "개선판만 쓰는 장"; ma.tone = up ? "good" : "bad"; S.push(ma);
    if (up) S.push(m5 >= 0.03 ? { t: `직전 5일 시장 ${p1(m5)}`, s: "크게 오른 뒤라 약했던 때", tone: "bad" } : { t: `직전 5일 시장 ${p1(m5)}`, s: m5 < 0 ? "내린 뒤라 더 좋았던 때" : "보통", tone: m5 < 0 ? "good" : "mid" });
    else S.push(g.imp_ok ? { t: `직전 5일 시장(종목 평균) ${p1(m5e)}`, s: "개선판 조건(−0.6% 이하)에 맞아요", tone: "good" } : { t: `직전 5일 시장(종목 평균) ${p1(m5e)}`, s: "개선판 조건(−0.6% 이하)이 아니에요", tone: "bad" });
  } else if (m === "T") {
    ma.s = up ? "삼각수렴이 잘 맞던 장" : "삼각수렴이 약했던 장"; ma.tone = up ? "good" : "bad"; S.push(ma);
    if (up) S.push(m5 >= 0.03 ? { t: `직전 5일 시장 ${p1(m5)}`, s: "크게 오른 뒤라 약했던 때", tone: "bad" } : { t: `직전 5일 시장 ${p1(m5)}`, s: "걸리는 것 없음", tone: "mid" });
    S.push({ t: `주봉 기준 ${md(MS.sig.last_week)} 주`, s: MS.sig.week_complete ? "이번 주 봉이 오늘로 끝나요" : "새 신호는 금요일 장 마감 뒤에 나와요", tone: "mid" });
  } else {
    ma.s = up ? "로또봉이 더 나았던 장" : "조금 약했던 장"; ma.tone = up ? "good" : "mid"; S.push(ma);
    S.push({ t: `주봉 기준 ${md(MS.sig.last_week)} 주`, s: MS.sig.week_complete ? "이번 주 봉이 오늘로 끝나요" : "새 신호는 금요일 장 마감 뒤에 나와요", tone: "mid" });
  }
  const lab = labelOf(m) || "보통";
  let name = METH[m].name;
  if (m === "F") name = MS.sig.fibver ? "피보나치 " + MS.sig.fibver : "피보나치";
  return { steps: S, lab, end: `오늘은 ${name} '${lab}'${josa(lab)} ${LABEL_SAY[lab] || ""}` };
}
function renderToday() {
  const el = $("today"); if (!el) return;
  if (!MS.sig) { el.innerHTML = `<div class="tnote">${esc(MS.err || "오늘 신호를 불러오는 중이에요…")}</div>`; return; }
  const c = chain(MS.m);
  if (!c) { el.innerHTML = `<div class="tnote">장세 기록이 모자라 오늘 판단을 못 했어요.</div>`; return; }
  const nd = MS.sig.next_day ? md(MS.sig.next_day) : "";
  el.innerHTML = `<div class="th"><b>오늘은 이래요</b><span>${md(MS.sig.asof)} 장 마감 기준 · ${nd} 매수 판단</span></div>
    <div class="flow">${c.steps.map(s => `<div class="st ${s.tone}"><b>${esc(s.t)}</b><small>${esc(s.s || "")}</small></div><span class="ar" aria-hidden="true">→</span>`).join("")}<div class="st end ${TONE[c.lab] || "mid"}"><b>${esc(c.end)}</b></div></div>`;
}

// ---------- 매매법 버튼 ----------
function renderMeth() {
  $("meth").innerHTML = Object.entries(METH).map(([k, v]) => {
    const lab = labelOf(k);
    return `<button data-m="${k}" aria-pressed="${MS.m === k}"><b>${esc(v.name)}</b><small>${esc(v.sub)}</small>${lab ? `<i class="mlab ${TONE[lab]}">${esc(lab)}</i>` : ""}</button>`;
  }).join("");
  const M = METH[MS.m];
  document.querySelector(".eyebrow").textContent = M.eyebrow;
  document.querySelector(".hero h1").textContent = M.name + " 종목 차트";
  $("heroP").textContent = M.hero;
  document.title = M.name + " 종목 차트";
}
$("meth").addEventListener("click", e => {
  const b = e.target.closest("[data-m]"); if (!b || b.dataset.m === MS.m) return;
  MS.m = b.dataset.m; msSave(); renderAll(true);
});

// ---------- 숫자로 비교 (100만원) + 설명 ----------
function renderNums() {
  const pc = v => (v * 100).toFixed(1) + "%", av = v => (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + "%";
  const res = v => `<b class="${v >= 1e6 ? "pos" : "neg"}">${fmtWon(v)}</b>`;
  let h = `<table class="ntab"><thead><tr><th>매매법</th><th>2022~24 승률</th><th>2022~24 100만원 →</th><th>2025~26 승률</th><th>2025~26 100만원 →</th><th>거래당 평균</th></tr></thead><tbody>`;
  for (const [k, v] of Object.entries(METH)) {
    const a = v.stats.a, b = v.stats.b;
    h += `<tr class="${k === MS.m ? "on" : ""}"><th>${esc(v.name)}<small>${a[0].toLocaleString()}번 · ${b[0].toLocaleString()}번 거래</small></th><td>${pc(a[1])}</td><td>${res(a[3])}</td><td>${pc(b[1])}</td><td>${res(b[3])}</td><td>${av(b[2])}</td></tr>`;
  }
  h += `</tbody></table><p class="nnote">2022~24년은 규칙을 찾은 기간, 2025~26년은 규칙을 바꾸지 않고 확인한 기간이에요. ‘100만원 →’은 각 기간 처음에 100만원으로 시작해 규칙대로만 사고판 뒤 남은 금액이에요. 거래당 평균은 2025~26년 기준이에요.</p>`;
  const M = METH[MS.m];
  if (M.steps) h += `<h4>조건이 하나씩 더 맞을 때 승률</h4><table class="ntab st2"><thead><tr><th>조건</th><th>2022~24</th><th>2025~26</th></tr></thead><tbody>${M.steps.map(([t, a, b]) => `<tr><th>${esc(t)}</th><td>${pc(a)}</td><td>${pc(b)}</td></tr>`).join("")}</tbody></table>`;
  $("nums").innerHTML = `<summary>숫자로 비교하기 (100만원 기준)</summary>` + h;
  const li = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
  $("guide").innerHTML = `<summary>${esc(M.name)} 설명 · 사는 법, 파는 자리, 잘 맞는 때</summary>
    <div class="gd"><div><h4>어떻게 고르고 사나요</h4>${li(M.how)}</div><div><h4>파는 자리</h4>${li(M.sell)}</div>
    <div><h4>잘 맞았던 때</h4><ul>${M.strong.map(([t, a, b]) => `<li><b>${esc(t)}</b> · ${esc(a)} <small>(${esc(b)})</small></li>`).join("")}</ul></div>
    <div><h4>이럴 때 사면 수익이 좋았어요</h4>${li(M.when)}</div><div><h4>피할 때</h4>${li(M.avoid)}</div></div>
    <p class="nnote">승률 두 개는 앞이 2022~24년, 뒤가 2025~26년이에요. 지난 결과라서 앞으로도 같다는 보장은 없어요.</p>`;
}

// ---------- 조건 신호 ----------
const COND4 = ["급등 폭 57% 넘음", "급등 전 20일 외국인 순매수", "급등일 상한가", "되돌림 때 외국인·기관이 함께 사지 않음"];
const CONDT = ["돌파 주 외국인+기관 순매수", "돌파 뒤 외국인·기관이 둘 다 팔았음"];
const mark = v => v === true ? "○" : v === false ? "✕" : "?";
let EIDX = null;
function eCond(o) {
  if (!MS.sig) return null;
  if (!EIDX) { EIDX = new Map(); for (const x of MS.sig.E) EIDX.set(x.tk + "|" + x.급등일, x); }
  return EIDX.get(o.tk + "|" + o.surgeDate) || null;
}
const starOf = c => !!(c && c.ok >= 3);
function badge(ok, n, star) { return `<span class="cb${star ? " star" : ""}">${star ? "★ " : ""}조건 ${ok}/${n}</span>`; }
window.eBadge = o => { const x = eCond(o); return x ? badge(x.조건.ok, 4, starOf(x.조건)) : ""; };
window.eStar = o => { const x = eCond(o); return x && starOf(x.조건) ? 1 : 0; };
function condHTML(list, vals, extra, foot) {
  return `<div class="conds"><b>조건 신호</b>${list.map((t, i) => `<div class="cr ${vals[i] === true ? "y" : vals[i] === false ? "n" : "q"}"><i>${mark(vals[i])}</i><span>${i < 9 ? "①②③④⑤"[i] + " " : ""}${esc(t)}${extra && extra[i] ? ` <small>${esc(extra[i])}</small>` : ""}</span></div>`).join("")}${foot ? `<p>${esc(foot)}</p>` : ""}</div>`;
}
function flowNote() { const f = MS.sig && MS.sig.flow_last; return f ? `?는 외국인·기관 자료가 모자라 아직 판단을 못 한 거예요(자료 ${md(f)}까지).` : "외국인·기관 자료가 아직 없어 ②④는 ?로 나와요."; }
window.afterShowE = o => {
  const x = eCond(o), el = $("conds");
  if (MS.m !== "E") return;
  const lab = labelOf("E");
  if (lab && (lab === "약함" || lab === "쉬기")) { const sp = $("vd").querySelector("span"); if (sp && ["new", "hold", "wait"].includes(o.status)) sp.textContent += ` 다만 오늘 장세는 E규칙에 '${lab}'${josa(lab)}`; }
  if (!x) { el.innerHTML = ""; return; }
  const c = x.조건;
  el.innerHTML = condHTML(COND4, c.c, [c.폭 != null ? `(지금 ${p1(c.폭)})` : "", "", "", ""],
    `조건 ①~④는 피보나치에서 찾은 거라 E규칙에서는 참고로만 보세요. E에서는 대장주가 더 잘 맞았어요(승률 67%·70%, 일반 59%·59%). ${c.known < 4 ? flowNote() : ""}`);
};

// ---------- 매매법별 종목 목록 ----------
function adjBars(tk) {
  const e = res && res.list.find(o => o.tk === tk); if (e) return e.bars;
  const x = (rawBy.get(tk) || []).filter(r => r.o > 0).map(r => ({ ...r })).sort((a, b) => (a.d < b.d ? -1 : 1));
  const inv = x.map((r, i) => { if (!i) return 1; let k = x[i - 1].c * (1 + r.r / 100) / r.c; if (Math.abs(k - 1) <= 0.03) k = 1; return 1 / k; });
  let fac = 1; for (let i = x.length - 1; i >= 0; i--) { const r = x[i]; r.o *= fac; r.h *= fac; r.l *= fac; r.c *= fac; fac *= inv[i]; }
  return x;
}
function buildList() {
  const s = MS.sig, m = MS.m, out = []; if (!s) return out;
  if (m === "F") {
    const tp = s.fibver === "개선판" ? 0.07 : 0.10, mh = s.fibver === "개선판" ? 5 : 20;
    for (const x of s.F) {
      const bars = adjBars(x.tk); if (!bars.length) continue;
      const i = bars.findIndex(b => b.d === x.급등일), n = bars.length - 1;
      out.push({ m, tk: x.tk, raw: x, tab: x.열림 ? "open" : "watch", bars, i, H: x.H, L: x.L, f382: x.H - 0.382 * (x.H - x.L), f618: x.l6, f786: x.l7,
        buy: x.l5, add: x.l6, stop: x.l7, tp: x.l5 * (1 + tp), tpR: tp, mh, leader: true, addDone: false, close: bars[n].c, cap: bars[n].cap, surgeDate: x.급등일,
        surgeRate: i >= 0 ? bars[i].r : 0, daysLeft: i >= 0 ? 15 - (n - i) : null, dist: bars[n].c / x.l5 - 1, cond: x.조건, star: starOf(x.조건),
        lb: { buy: "0.5 매수", add: "0.618 매수", stop: "0.786 정리", tp: `익절 +${tp * 100}%` } });
    }
  } else if (m === "T") {
    for (const x of s.T) {
      const bars = adjBars(x.tk); if (!bars.length) continue; const n = bars.length - 1, ok = x.조건.filter(v => v).length;
      out.push({ m, tk: x.tk, raw: x, tab: x.체결주 ? "done" : "wait", bars, wkOnly: true, buy: x.매수가, stop: x.매수가 * 0.9, tp: x.매수가 * 1.1, leader: false, close: bars[n].c, cap: bars[n].cap,
        surgeDate: x.돌파주, flagT: "돌파", dist: bars[n].c / x.매수가 - 1, ok, star: ok >= 2, lb: { buy: "매수", stop: "손절 −10%", tp: "익절 +10%" } });
    }
  } else if (m === "A") {
    for (const x of s.A) {
      const bars = adjBars(x.tk); if (!bars.length) continue; const n = bars.length - 1;
      out.push({ m, tk: x.tk, raw: x, tab: "sig", bars, wkOnly: true, buy: x.매수가, stop: x.매수가 * 0.9, tp: x.매수가 * 1.15, leader: false, close: bars[n].c, cap: bars[n].cap,
        surgeDate: x.급등봉, flagT: "급등봉", dist: bars[n].c / x.매수가 - 1, star: false, lb: { buy: "신호 주 종가", stop: "손절 −10%", tp: "익절 +15%" } });
    }
  }
  return out;
}
const MTABS = { F: [["open", "매수 대기"], ["watch", "관찰"]], T: [["wait", "매수 대기"], ["done", "이미 체결"]], A: [["sig", "이번 신호"]] };
function vdM(o) {
  const s = MS.sig, lab = labelOf(o.m), tail = lab === "쉬기" || lab === "약함" ? ` 다만 오늘 장세는 이 매매법에 '${lab}'${josa(lab)}` : "";
  if (o.m === "F") {
    const x = o.raw, dl = o.daysLeft != null ? md(addTD(lb(o), Math.max(0, o.daysLeft))) : "";
    if (!x.열림) return { k: "no", ic: "…", t: "아직 들어갈 때가 아니에요.", s: `급등 뒤 거래대금 800억 넘게 오른 날이 먼저 나와야 해요. ${dl}까지 기다려 보고, 그 안에 안 열리면 끝나요.` };
    if (!s.fibver) return { k: "no", ic: "…", t: "오늘은 피보나치를 쉬는 날이에요.", s: "지수가 60일 평균 아래인데 직전 5일 시장(종목 평균)이 −0.6% 이하가 아니라, 원본도 개선판도 조건이 아니에요." };
    if (o.close < x.l6) return { k: "late", ic: "!", t: "조심하세요. 이미 0.618 아래로 마감했어요.", s: `이렇게 0.618 아래로 마감한 뒤 사면 지난 승률이 42%·47%로 크게 낮았어요(보통 58%·64%). 종가가 0.786 가격 ${won0(x.l7)} 아래면 끝이에요.` };
    const rule = `${s.fibver}: 평단 +${o.tpR * 100}% 익절, 종가가 0.786 가격 ${won0(x.l7)} 아래면 정리, 최대 ${o.mh}거래일.`;
    if (o.close <= x.l5) return { k: "go", ic: "✓", t: `들어가도 돼요. 0.5 ${won0(x.l5)}과 0.618 ${won0(x.l6)}에 절반씩 지정가.`, s: `종가가 이미 0.5 가격 아래라 다음 장에 첫 절반이 바로 체결될 수 있어요. ${rule}${tail}` };
    return { k: "go", ic: "✓", t: `들어가도 돼요. 0.5 ${won0(x.l5)}에 절반, 0.618 ${won0(x.l6)}에 절반 지정가.`, s: `지금보다 ${(o.dist / (1 + o.dist) * 100).toFixed(1)}% 더 내려와야 첫 절반이 체결돼요. ${dl}까지 유효해요. ${rule}${tail}` };
  }
  if (o.m === "T") {
    const x = o.raw, rule = `익절 ${won0(o.tp)}(+10%), 손절 ${won0(o.stop)}(−10%), 최대 12주.`;
    if (x.체결주) return { k: "late", ic: "!", t: "이미 매수가에 닿은 종목이에요.", s: `${md(x.체결주)} 주에 돌파 주 저가 ${won0(x.매수가)}에 닿았어요. 새로 들어가기보다, 이미 산 사람은 ${rule}` };
    if (o.dist <= 0) return { k: "go", ic: "✓", t: `들어가도 돼요. ${won0(x.매수가)}에 지정가.`, s: `종가가 이미 매수가 아래라 다음 장에 체결될 수 있어요. ${md(x.기한)}(금)까지 유효해요. ${rule}${tail}` };
    return { k: "go", ic: "✓", t: `들어가도 돼요. ${won0(x.매수가)}에 지정가를 걸어 두세요.`, s: `돌파 주 저가예요. 지금보다 ${(o.dist / (1 + o.dist) * 100).toFixed(1)}% 더 내려와야 체결돼요. ${md(x.기한)}(금)까지 유효해요. ${rule}${tail}` };
  }
  const x = o.raw, rule = `익절 ${won0(o.tp)}(+15%), 손절 ${won0(o.stop)}(−10%), 최대 4주.`;
  if (o.close >= o.tp) return { k: "late", ic: "!", t: "늦었어요. 이미 익절가 위예요.", s: `신호 주 종가 ${won0(x.매수가)}에서 이미 15% 넘게 올랐어요.` };
  if (o.close <= o.stop) return { k: "end", ic: "×", t: "끝난 신호예요. 들어가지 마세요.", s: `신호 주 종가 ${won0(x.매수가)}에서 10% 넘게 빠져 손절 자리 아래예요.` };
  if (o.dist <= 0.03) return { k: "go", ic: "✓", t: `들어가도 돼요. 다음 장 시가 근처에서 사요.`, s: `규칙은 신호 주(${md(x.신호주)} 주) 종가 ${won0(x.매수가)}에 사요. 지금 가격은 ${p1(o.dist)} 차이예요. ${rule}${tail}` };
  return { k: "late", ic: "!", t: `지금 가격에는 늦었어요.`, s: `신호 주 종가 ${won0(x.매수가)}보다 ${p1(o.dist)} 위라 익절까지 남은 폭이 작아요. ${won0(x.매수가)} 근처로 내려오면 봐요.` };
}
function itemM(o) {
  const n = names[o.tk] || (MS.sig.names || {})[o.tk], v = vdM(o);
  const kt = { go: "진입 가능", late: "진입 늦음", no: "아직 아님", end: "끝남" }[v.k];
  const cb = o.m === "F" ? badge(o.cond.ok, 4, o.star) : o.m === "T" ? badge(o.ok, 2, o.star) : "";
  let val;
  if (o.m === "F") val = `<b>${pct(o.dist)}</b><small>0.5까지 · ${o.daysLeft != null ? md(addTD(lb(o), Math.max(0, o.daysLeft))) + "까지" : ""}</small>`;
  else if (o.m === "T") val = o.raw.체결주 ? `<b>${md(o.raw.체결주)} 주 체결</b><small>${md(o.raw.돌파주)} 주 돌파</small>` : `<b>${pct(o.dist)}</b><small>${md(o.raw.기한)}까지 진입</small>`;
  else val = `<b class="${o.dist >= 0 ? "pos" : "neg"}">${pct(o.dist)}</b><small>${md(o.raw.신호주)} 주 신호</small>`;
  return `<div class="itemw"><button class="item${o.tk === MS.sel ? " sel" : ""}" data-tk="${esc(o.tk)}">${av(o)}<span class="nm"><b>${esc(n || o.tk)}<span class="vk ${v.k}">${kt}</span>${cb}</b><small>${esc(mk(o.tk))}${n ? esc(o.tk) + " · " : ""}<span style="white-space:nowrap">종가 ${won(o.close)}</span></small></span><span class="val">${val}</span></button></div>`;
}
window.renderM = function (userPick) {
  MS.list = buildList();
  const tabs = MTABS[MS.m], cnt = {}; MS.list.forEach(o => cnt[o.tab] = (cnt[o.tab] || 0) + 1);
  if (!tabs.some(t => t[0] === MS.tab[MS.m])) MS.tab[MS.m] = tabs[0][0];
  $("tabs").innerHTML = tabs.map(([k, t]) => `<button role="tab" data-mtab="${k}" aria-selected="${MS.tab[MS.m] === k}">${t}<i>${cnt[k] || 0}</i></button>`).join("");
  const q = $("q").value.trim().toLowerCase(), hit = tk => tk.toLowerCase().includes(q) || ((names[tk] || "") + "").toLowerCase().includes(q);
  let arr = MS.list.filter(o => q ? hit(o.tk) : o.tab === MS.tab[MS.m]);
  arr.sort((a, b) => (b.star - a.star) || Math.abs(a.dist) - Math.abs(b.dist));
  $("tabs").style.opacity = q ? ".45" : "";
  const empty = !MS.sig ? esc(MS.err || "신호 파일을 불러오는 중이에요…") : MS.m === "T" ? "매수 기간 안의 삼각수렴 신호가 없어요" : MS.m === "A" ? `${md(MS.sig.last_week)} 주 로또봉 신호가 없어요` : "해당하는 종목이 없어요";
  $("list").innerHTML = arr.map(itemM).join("") || `<div class="none">${empty}</div>`;
  const keep = !userPick && MS.list.find(o => o.tk === MS.sel);
  showM(keep ? MS.sel : (arr[0] || {}).tk, false);
};
$("tabs").addEventListener("click", e => { const b = e.target.closest("[data-mtab]"); if (b) { MS.tab[MS.m] = b.dataset.mtab; msSave(); renderM(true); } });
window.showM = function (tk, scroll) {
  const o = MS.list.find(x => x.tk === tk);
  if (!o) { $("view").hidden = true; cur = null; return; }
  MS.sel = tk; cur = o; $("view").hidden = false;
  document.querySelectorAll(".item").forEach(b => b.classList.toggle("sel", b.dataset.tk === tk));
  const x = o.bars, n = x.length - 1, chg = n ? x[n].c / x[n - 1].c - 1 : 0, nm = names[o.tk] || (MS.sig.names || {})[o.tk];
  $("vt").textContent = nm || o.tk; $("vc").textContent = nm ? o.tk : "";
  const v = vdM(o);
  $("vs").className = "chip c-" + ({ go: "new", late: "hold", no: "watch", end: "exit" }[v.k]); $("vs").textContent = MTABS[o.m].find(t => t[0] === o.tab)[1];
  $("vs2").textContent = METH[o.m].name + " · " + METH[o.m].tf + " 차트";
  $("vp").textContent = won(o.close) + "원";
  $("vchg").className = chg > 0 ? "pos" : chg < 0 ? "neg" : "";
  $("vchg").textContent = chg ? `${chg > 0 ? "▲" : "▼"} ${won(Math.abs(x[n].c - x[n - 1].c))} (${pct(chg)})` : "보합 (0.00%)";
  const cap = o.cap ? ` · 시가총액 ${Math.round(o.cap / 1e8).toLocaleString("ko-KR")}억` : "";
  const el = $("vd"); el.className = "verdict " + v.k; el.dataset.ic = v.ic; el.innerHTML = `<div><b>${esc(v.t)}</b><span>${esc(v.s)}</span></div>`;
  let rows, say;
  if (o.m === "F") {
    const r = o.raw;
    $("vm").textContent = `${mk(o.tk)}${o.surgeDate ? md(o.surgeDate) + " " + pct(o.surgeRate / 100) + " 급등" : ""}${cap}`;
    rows = [["0.5 매수 (절반)", won0(r.l5), "var(--buy)"], ["0.618 매수 (절반)", won0(r.l6), "var(--add)"], [`익절 +${o.tpR * 100}%`, "평단 기준", "var(--tp)"], ["0.786 종가 정리", won0(r.l7), "var(--stop)"],
      ["고점 H", won0(r.H), "var(--fib)"], ["저점 L", won0(r.L), "var(--fib)"], ["급등일", md(r.급등일), "var(--ink)"], ["진입 마감", o.daysLeft != null ? md(addTD(lb(o), Math.max(0, o.daysLeft))) : "–", "var(--faint)"]];
    say = `0.5 가격 ${won0(r.l5)}에 절반, 0.618 가격 ${won0(r.l6)}에 나머지 절반을 사요. 둘 다 사면 평단은 ${won0((r.l5 + r.l6) / 2)}이고 익절은 ${won0((r.l5 + r.l6) / 2 * (1 + o.tpR))}이에요. 0.5만 샀다면 ${won0(r.l5 * (1 + o.tpR))}에서 익절해요.`;
    $("conds").innerHTML = condHTML(COND4, o.cond.c, [o.cond.폭 != null ? `(지금 ${p1(o.cond.폭)})` : "", "", "", ""],
      `넷 다 맞으면 지난 승률 77%·75%(전체 62%·64%)였어요. 3개 이상이면 ★를 붙이고 목록 위로 올려요. ${o.cond.known < 4 ? flowNote() : ""}`);
  } else if (o.m === "T") {
    const r = o.raw;
    $("vm").textContent = `${mk(o.tk)}${md(r.돌파주)} 주 삼각형 돌파(윗선보다 ${p1(r.돌파폭)})${cap}`;
    rows = [["매수 (돌파 주 저가)", won0(r.매수가), "var(--buy)"], ["익절 +10%", won0(o.tp), "var(--tp)"], ["손절 −10%", won0(o.stop), "var(--stop)"], ["돌파 주", md(r.돌파주) + " 주", "var(--ink)"], ["진입 마감", md(r.기한) + "(금)", "var(--faint)"], ["체결", r.체결주 ? md(r.체결주) + " 주" : "아직", "var(--buy)"]];
    say = `주봉 삼각형을 뚫은 주의 저가 ${won0(r.매수가)}까지 다시 내려오면 사요. 사고 나면 +10% 익절, −10% 손절, 최대 12주예요.`;
    $("conds").innerHTML = condHTML(CONDT, r.조건, null, `되돌림 때 외국인·기관이 둘 다 판 경우 지난 승률 71%·81%(아니면 59%·66%), 돌파 주에 외국인+기관이 산 경우 65%·72%(전체 61%·68%)였어요. 둘 다 맞으면 ★를 붙여요. 주 단위로 더한 값이라 백테스트와 기준이 조금 달라요.`);
  } else {
    const r = o.raw;
    $("vm").textContent = `${mk(o.tk)}${md(r.급등봉)} 주 급등봉 · 52주 고점의 ${(r.고점비 * 100).toFixed(0)}%${cap}`;
    rows = [["매수 (신호 주 종가)", won0(r.매수가), "var(--buy)"], ["익절 +15%", won0(o.tp), "var(--tp)"], ["손절 −10%", won0(o.stop), "var(--stop)"], ["신호 주", md(r.신호주) + " 주", "var(--ink)"], ["급등봉", md(r.급등봉) + " 주", "var(--ink)"], ["급등봉 윗꼬리", (r.윗꼬리 * 100).toFixed(0) + "%", "var(--faint)"], ["최대 보유", "4주", "var(--faint)"]];
    say = `신호 주 종가 ${won0(r.매수가)}에 사요(실제로는 다음 주 첫 장). +15% 익절, −10% 손절, 최대 4주예요.`;
    $("conds").innerHTML = `<div class="conds"><b>조건 신호</b><p>로또봉은 외국인·기관 순매수로 더 좋아지는 조건을 못 찾았어요. 대신 지수가 60일 평균 위일 때 거래당 수익이 두 배쯤 좋았어요(+1.7% vs +0.8%).</p></div>`;
  }
  $("say").textContent = say;
  $("info").innerHTML = rows.map(([t, v, c]) => `<div style="--c:${c}"><span>${t}</span><b>${v}</b></div>`).join("");
  $("tf").hidden = !!o.wkOnly; $("fibmore").hidden = o.m !== "F"; $("cpBuy").hidden = true; $("rules").hidden = true;
  fibLabel(); draw();
  if (scroll && innerWidth <= 960) $("view").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
};

function renderAll(userPick) {
  renderMeth(); renderToday(); renderNums();
  const e = MS.m === "E";
  $("pillsE").hidden = !e; $("cpList").hidden = !e;
  if (e) { $("tf").hidden = false; $("fibmore").hidden = false; $("cpBuy").hidden = false; $("rules").hidden = false; }
  if (typeof res !== "undefined" && res) render(userPick);
}
(async () => {
  renderAll(false);
  try {
    const r = await fetch("data/signals.json", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    MS.sig = await r.json(); EIDX = null;
  } catch (e) { MS.err = "오늘 신호 파일(data/signals.json)이 아직 없어요. 자동 갱신이 한 번 돌면 생겨요."; }
  renderAll(false);
})();
}
