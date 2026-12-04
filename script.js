/* Banker's Algorithm Simulator – front end.
   The algorithm runs in Python (banker.py) through the /api endpoints.
   If the Python server can't be reached (page opened from a plain static
   server or straight from the file), the same algorithm runs in the browser
   so the app never breaks. */
(() => {
  "use strict";

  const MAX_P = 10, MAX_R = 6;
  const BASE = 0;                       // processes are labelled P0, P1, ... like the lecture slides
  const $ = (id) => document.getElementById(id);
  const letter = (j) => String.fromCharCode(65 + j);

  /* Input state. Values are strings so blank cells stay blank. */
  let S = { n: 4, m: 3, total: [], alloc: [], max: [] };

  const EXAMPLE = {
    n: 5, m: 3, total: [10, 5, 7],
    alloc: [[0,1,0],[2,0,0],[3,0,2],[2,1,1],[0,0,2]],
    max:   [[7,5,3],[3,2,2],[9,0,2],[2,2,2],[4,3,3]],
  };

  /* =====================================================================
     Local copy of banker.py (used only when the server is unreachable)
     ===================================================================== */
  const Local = (() => {
    const leq = (a, b) => a.every((x, i) => x <= b[i]);
    const add = (a, b) => a.map((x, i) => x + b[i]);
    const sub = (a, b) => a.map((x, i) => x - b[i]);
    const bad = (msg) => { throw new Error(msg); };

    function buildState(total, allocation, maximum) {
      const n = allocation.length, m = total.length;
      if (!m) bad("Enter the total instances of each resource.");
      if (!n) bad("Add at least one process.");
      for (let i = 0; i < n; i++)
        for (let j = 0; j < m; j++)
          if (allocation[i][j] > maximum[i][j])
            bad(`P${i + BASE}: Allocation of ${letter(j)} (${allocation[i][j]}) is greater than its Max (${maximum[i][j]}).`);
      const need = allocation.map((r, i) => sub(maximum[i], r));
      const available = total.map((t, j) => {
        const used = allocation.reduce((s, r) => s + r[j], 0);
        if (used > t) bad(`Resource ${letter(j)}: allocated (${used}) is more than the total (${t}).`);
        return t - used;
      });
      return { n, m, total, allocation, max: maximum, need, available };
    }

    function safety(available, allocation, need) {
      const n = allocation.length;
      let work = [...available];
      const finish = Array(n).fill(false), sequence = [], steps = [];
      for (;;) {                                   // lowest-numbered unfinished process that fits, restart from the top
        let pick = -1;
        for (let i = 0; i < n; i++) if (!finish[i] && leq(need[i], work)) { pick = i; break; }
        if (pick < 0) break;
        const before = [...work];
        work = add(work, allocation[pick]);
        finish[pick] = true; sequence.push(pick);
        steps.push({ step: sequence.length, process: pick, ok: true, need: [...need[pick]], work: before, released: [...allocation[pick]], work_after: [...work] });
      }
      const stuck = [];
      for (let i = 0; i < n; i++) if (!finish[i]) stuck.push(i);
      stuck.forEach((i) => steps.push({
        step: null, process: i, ok: false, need: [...need[i]], work: [...work], released: null, work_after: null,
        short: work.map((w, j) => (need[i][j] > w ? letter(j) : null)).filter(Boolean),
      }));
      return { safe: !stuck.length, sequence, stuck, steps };
    }

    function request(state, process, req) {
      const label = `P${process + BASE}`;
      for (let j = 0; j < state.m; j++)
        if (req[j] > state.need[process][j])
          return { granted: false, reason: "exceeds_need",
            message: `Denied: ${label} asked for ${req[j]} of ${letter(j)} but its remaining need is only ${state.need[process][j]}.` };
      for (let j = 0; j < state.m; j++)
        if (req[j] > state.available[j])
          return { granted: false, reason: "not_available",
            message: `${label} must wait: only ${state.available[j]} of ${letter(j)} available, ${req[j]} requested.` };
      const alloc = state.allocation.map((r) => [...r]);
      const need = state.need.map((r) => [...r]);
      alloc[process] = add(alloc[process], req);
      need[process] = sub(need[process], req);
      const check = safety(sub(state.available, req), alloc, need);
      return check.safe
        ? { granted: true, reason: "safe", check, allocation: alloc, message: "Request granted: the system stays in a safe state." }
        : { granted: false, reason: "unsafe", check,
            message: `Denied: granting this request to ${label} would leave the system in an unsafe state (rolled back).` };
    }

    return {
      run(route, b) {
        const state = buildState(b.total, b.allocation, b.max);
        if (route === "/api/check") return { state, check: safety(state.available, state.allocation, state.need) };
        return { state, result: request(state, b.process, b.request) };
      },
    };
  })();

  /* =====================================================================
     UI helpers
     ===================================================================== */
  const blank = () => "";

  function resize() {
    const fit = (old, rows, cols) =>
      Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (old[i] && old[i][j]) || blank()));
    S.alloc = fit(S.alloc, S.n, S.m);
    S.max = fit(S.max, S.n, S.m);
    S.total = Array.from({ length: S.m }, (_, j) => S.total[j] ?? "");
  }

  /* "" -> {v:0, blank:true};  "3" -> {v:3};  anything else -> {bad:true} */
  function parse(str) {
    const s = String(str).trim();
    if (s === "") return { v: 0, blank: true };
    if (!/^\d+$/.test(s)) return { v: 0, bad: true };
    return { v: parseInt(s, 10) };
  }

  let resultShown = false;
  function markStale() { if (resultShown) $("result").classList.add("stale"); }

  function numInput(value, label, onInput) {
    const el = document.createElement("input");
    el.type = "text"; el.inputMode = "numeric"; el.autocomplete = "off"; el.maxLength = 4;
    el.className = "cell"; el.value = value; el.setAttribute("aria-label", label);
    el.addEventListener("focus", () => el.select());
    el.addEventListener("input", () => {
      const clean = el.value.replace(/\D/g, "");          // digits only
      if (clean !== el.value) el.value = clean;
      onInput(el.value, el); markStale();
    });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" && el.dataset.req !== undefined) onSubmit(); });
    return el;
  }

  function calcCell(label) {
    const el = document.createElement("div");
    el.className = "cell calc"; el.setAttribute("aria-label", label);
    return el;
  }

  /* ---------- rendering of the input areas ---------- */
  function renderTotals() {
    const box = $("totals"); box.innerHTML = "";
    const allocationTotal = $("total-allocation"); allocationTotal.innerHTML = "";
    const av = $("available"); av.innerHTML = "";
    for (let j = 0; j < S.m; j++) {
      const col = document.createElement("label");
      col.className = "col";
      col.appendChild(numInput(S.total[j], `Total Resources ${letter(j)}`, (v) => { S.total[j] = v; refresh(); }));
      box.appendChild(col);

      const totalCell = calcCell(`Total Allocation ${letter(j)}`);
      totalCell.classList.add("allocation-total");
      totalCell.dataset.allocTotal = j;
      allocationTotal.appendChild(totalCell);

      const c = calcCell(`Available ${letter(j)}`); c.dataset.av = j; av.appendChild(c);
    }
  }

  function renderMatrix() {
    const root = $("matrix"); root.innerHTML = "";

    const labels = document.createElement("div"); labels.className = "rowlabels";
    for (let i = 0; i < S.n; i++) labels.insertAdjacentHTML("beforeend", `<span data-row="${i}">P${i + BASE}</span>`);
    root.appendChild(labels);

    const block = (title, kind) => {
      const b = document.createElement("div"); b.className = "block";
      b.innerHTML = `<div class="block-title">${title}</div>`;
      const cols = document.createElement("div"); cols.className = "block-cols";
      for (let j = 0; j < S.m; j++) {
        const col = document.createElement("div"); col.className = "col";
        col.innerHTML = `<div class="col-head">${letter(j)}</div>`;
        for (let i = 0; i < S.n; i++) {
          if (kind === "need") {
            const c = calcCell(`Need P${i + BASE} ${letter(j)}`); c.dataset.need = `${i},${j}`; c.dataset.row = i; col.appendChild(c);
          } else {
            const inp = numInput(S[kind][i][j], `${title} P${i + BASE} ${letter(j)}`,
              (v) => { S[kind][i][j] = v; refresh(); });
            inp.dataset.row = i; col.appendChild(inp);
          }
        }
        cols.appendChild(col);
      }
      b.appendChild(cols); return b;
    };
    root.append(block("Allocation Matrix", "alloc"), block("Max Matrix", "max"), block("Need Matrix", "need"));

    // hovering/focusing a cell lights up its process label
    const light = (i, on) => { const l = root.querySelector(`.rowlabels [data-row="${i}"]`); if (l) l.classList.toggle("active", on); };
    root.querySelectorAll("[data-row]").forEach((el) => {
      if (el.closest(".rowlabels")) return;
      const i = el.dataset.row;
      el.addEventListener("mouseenter", () => light(i, true));
      el.addEventListener("mouseleave", () => light(i, false));
      el.addEventListener("focus", () => light(i, true));
      el.addEventListener("blur", () => light(i, false));
    });
  }

  function renderRequest() {
    const sel = $("req-process"); const prev = sel.value;
    sel.innerHTML = "";
    for (let i = 0; i < S.n; i++) sel.add(new Option(`P${i + BASE}`, i));
    if (prev !== "" && +prev < S.n) sel.value = prev;

    const box = $("req-values"); box.innerHTML = "";
    for (let j = 0; j < S.m; j++) {
      const col = document.createElement("label"); col.className = "col";
      col.innerHTML = `<span>${letter(j)}</span>`;
      const inp = numInput("", `Request ${letter(j)}`, () => {});
      inp.dataset.req = j; col.appendChild(inp); box.appendChild(col);
    }
  }

  /* ---------- live computed cells (Available, Need) ---------- */
  function refresh() {
    document.querySelectorAll("input.cell").forEach((el) => el.classList.toggle("invalid", parse(el.value).bad === true));

    // Total Allocation = sum of all process allocations for each resource.
    document.querySelectorAll("[data-alloc-total]").forEach((el) => {
      const j = +el.dataset.allocTotal;
      let used = 0;
      for (let i = 0; i < S.n; i++) used += parse(S.alloc[i][j]).v;
      el.textContent = used;
      el.classList.remove("neg");
    });

    // Available = Total Resources - Total Allocation.
    document.querySelectorAll("[data-av]").forEach((el) => {
      const j = +el.dataset.av;
      const t = parse(S.total[j]);
      if (t.blank || t.bad) { el.textContent = ""; el.classList.remove("neg"); return; }
      let used = 0;
      for (let i = 0; i < S.n; i++) used += parse(S.alloc[i][j]).v;
      const a = t.v - used;
      el.textContent = a; el.classList.toggle("neg", a < 0);
    });

    // Need = Max - Allocation
    document.querySelectorAll("[data-need]").forEach((el) => {
      const [i, j] = el.dataset.need.split(",").map(Number);
      const mx = parse(S.max[i][j]), al = parse(S.alloc[i][j]);
      if (mx.blank || mx.bad || al.bad) { el.textContent = ""; el.classList.remove("neg"); return; }
      const nd = mx.v - al.v;
      el.textContent = nd; el.classList.toggle("neg", nd < 0);
    });
  }

  function renderAll() { resize(); renderTotals(); renderMatrix(); renderRequest(); refresh(); }

  /* =====================================================================
     Talking to Python (with browser fallback)
     ===================================================================== */
  function collect() {
    const bad = []; let blanks = 0;
    const num = (s, what) => { const p = parse(s); if (p.bad) bad.push(what); if (p.blank) blanks++; return p.v; };
    const total = S.total.map((v, j) => num(v, `Total ${letter(j)}`));
    const allocation = S.alloc.map((r, i) => r.map((v, j) => num(v, `Allocation P${i + BASE}/${letter(j)}`)));
    const maximum = S.max.map((r, i) => r.map((v, j) => num(v, `Max P${i + BASE}/${letter(j)}`)));
    if (bad.length) throw new Error(`Use whole numbers (0 or more) only. Check: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? "…" : ""}`);
    const cells = S.m + 2 * S.n * S.m;
    if (blanks === cells) throw new Error("Nothing to check yet. Enter the totals, Allocation and Max, or press “Load example”.");
    return { body: { total, allocation, max: maximum }, blanks };
  }

  async function api(route, body) {
    try {
      const res = await fetch(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const isJSON = (res.headers.get("content-type") || "").includes("application/json");
      const data = isJSON ? await res.json() : null;
      if (data && res.ok) return { data, local: false };
      if (data && res.status === 400 && data.error) throw Object.assign(new Error(data.error), { fromServer: true });
    } catch (e) {
      if (e.fromServer) throw e;
    }
    return { data: Local.run(route, body), local: true };       // server unavailable -> same maths in the browser
  }

  /* ---------- language (tutorial + explanations) ---------- */
  let LANG = "en";
  try { const l = localStorage.getItem("bank-lang"); if (l === "en" || l === "tl") LANG = l; } catch (e) {}
  const T = () => window.I18N[LANG];
  function setLang(l) {
    LANG = l;
    try { localStorage.setItem("bank-lang", l); } catch (e) {}
  }

  /* ---------- rendering of results ---------- */
  const vec = (a) => `(${a.join(",")})`;
  const P = (i) => `P${i + BASE}`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function notice(kind, text) { return `<p class="notice ${kind}">${esc(text)}</p>`; }

  /* The last result is kept so the user can switch views / language without recalculating. */
  let R = null, view = null, explainOpen = false;

  function seqHTML(check) {
    const chip = (i, cls = "") => `<span class="chip ${cls}">${P(i)}</span>`;
    const seq = check.sequence.map((i, k) => `<span class="step" style="--i:${k}">${k ? '<span class="arrow">→</span>' : ""}${chip(i)}</span>`).join("");
    const stuck = check.stuck.length
      ? `<div class="stuck-row"><span class="stuck-label">Cannot finish:</span>${check.stuck.map((i) => chip(i, "bad")).join("")}</div>` : "";
    const pill = check.safe
      ? `<span class="pill safe">Safe state, No Deadlock</span>`
      : `<span class="pill unsafe">Unsafe state. Deadlock may occur</span>`;
    return `<div class="seq">${seq || '<span class="hint-inline">No process can finish.</span>'}</div>${stuck}<div class="pill-wrap">${pill}</div>`;
  }

  function traceTable(check, available) {
    const initial = `<tr class="init"><td class="num">Initial</td><td class="proc">–</td>
           <td class="mono">–</td><td class="mono">–</td><td class="mono">${vec(available)}</td></tr>`;
    const rows = initial + check.steps.map((s, k) => s.ok
      ? `<tr style="--i:${k + 1}"><td class="num">${s.step}</td><td class="proc">${P(s.process)}</td>
           <td class="mono">${vec(s.need)} ≤ ${vec(s.work)}</td><td class="mono rel">+ ${vec(s.released)}</td><td class="mono">${vec(s.work_after)}</td></tr>`
      : `<tr class="bad" style="--i:${k + 1}"><td class="num">–</td><td class="proc">${P(s.process)}</td>
           <td class="mono">${vec(s.need)} ≰ ${vec(s.work)}</td><td class="mono">–</td><td class="mono">blocked${s.short && s.short.length ? ` (${s.short.join(", ")})` : ""}</td></tr>`).join("");
    return `
      <div class="trace-scroll"><table class="trace">
        <thead><tr><th>Iter.</th><th>Process</th><th>Need ≤ Work Before</th><th>Allocation Released</th><th>Work After</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="formulas">
        <p class="formulas-title">How it’s computed</p>
        <p><b>Initial:</b> Work = Available ${vec(available)}</p>
        <p><b>Pick</b> the first unfinished process where <i>Need<sub>i</sub> ≤ Work</i></p>
        <p><b>Release:</b> <i>Work = Work + Allocation<sub>i</sub></i></p>
        <p><b>Safe</b> if every process can finish this way.</p>
      </div>`;
  }

  /* checklist for the resource-request algorithm */
  function requestSteps(r, proc, req) {
    const mark = (st, text) => `<li class="${st}"><span class="ico">${st === "ok" ? "✓" : st === "no" ? "✗" : "–"}</span>${text}</li>`;
    const reason = r.reason;
    const s1 = reason === "exceeds_need" ? "no" : "ok";
    const s2 = reason === "exceeds_need" ? "skip" : reason === "not_available" ? "no" : "ok";
    const s3 = reason === "unsafe" ? "no" : reason === "safe" ? "ok" : "skip";
    return `<ol class="req-steps">
      ${mark(s1, `<b>1.</b> Request ${vec(req)} ≤ Need of ${P(proc)}`)}
      ${mark(s2, `<b>2.</b> Request ≤ Available`)}
      ${mark(s3, `<b>3.</b> Pretend to allocate, then run the safety check`)}
    </ol>`;
  }

  /* read-only snapshot of the matrices that were checked */
  function matricesHTML(R) {
    const st = R.sim || R.state;                       // for a request: the "pretend" state when it got that far
    const head = (t) => `<th colspan="${R.state.m}" class="grp">${t}</th>`;
    const letters = Array.from({ length: R.state.m }, (_, j) => `<th>${letter(j)}</th>`).join("");
    const cells = (row) => row.map((v) => `<td>${v}</td>`).join("");
    let body = "";
    for (let i = 0; i < R.state.n; i++)
      body += `<tr><td class="proc">${P(i)}</td>${cells(st.allocation[i])}${cells(st.max[i])}${cells(st.need[i])}</tr>`;
    const foot = (label, v) => `<tr class="foot"><td class="proc">${label}</td><td colspan="${R.state.m * 3}" class="vec">${vec(v)}</td></tr>`;
    const note = R.sim ? `<p class="hint tight">${R.kind === "request" ? "Shown as it is after pretending to grant the request." : ""}</p>` : "";
    return `${note}<div class="trace-scroll"><table class="trace mat">
      <thead><tr><th></th>${head("Allocation")}${head("Max")}${head("Need")}</tr><tr><th></th>${letters}${letters}${letters}</tr></thead>
      <tbody>${body}</tbody><tfoot>${foot("Total", st.total)}${foot("Available", st.available)}</tfoot></table></div>`;
  }

  function summaryHTML(R) {
    let html = "";
    if (R.kind === "request") {
      html += notice(R.r.granted ? "ok" : (R.r.reason === "not_available" ? "info" : "warn"), R.r.message);
      html += requestSteps(R.r, R.proc, R.req);
    }
    if (R.check) html += `<p class="res-label">${esc(R.label)}</p>` + seqHTML(R.check);
    return html;
  }

  /* ---------- explanation (English / Tagalog) ---------- */
  function explainBlocks(R) {
    const E = T().ex, st = R.state, out = [];
    const used = (j) => st.allocation.reduce((s, r) => s + r[j], 0);
    const detail = st.total.map((t, j) => `${letter(j)}: ${t} − ${used(j)} = ${st.available[j]}`).join(" · ");
    const ALL = ["summary", "table", "matrices", "why"];
    out.push({ t: E.setupT, v: ALL, b: E.setup(detail, vec(st.available)) });

    if (R.kind === "request") {
      const p = P(R.proc), req = vec(R.req), need = st.need[R.proc], av = st.available;
      out.push({ t: E.reqIntroT(p, req), v: ["summary"], b: E.reqIntro(p) });
      const jN = R.req.findIndex((x, j) => x > need[j]);
      if (jN >= 0) {
        out.push({ t: E.c1T, st: "bad", v: ["summary"], b: E.c1no(p, letter(jN), R.req[jN], need[jN]) });
        return out;
      }
      out.push({ t: E.c1T, st: "ok", v: ["summary"], b: E.c1ok(p, req, vec(need)) });
      const jA = R.req.findIndex((x, j) => x > av[j]);
      if (jA >= 0) {
        out.push({ t: E.c2T, st: "bad", v: ["summary"], b: E.c2no(p, letter(jA), av[jA], R.req[jA]) });
        return out;
      }
      out.push({ t: E.c2T, st: "ok", v: ["summary"], b: E.c2ok(req, vec(av)) });
      const s = R.sim;
      out.push({ t: E.c3T, v: ["summary", "matrices"], b: E.c3(p, req, vec(av), vec(s.available), vec(s.allocation[R.proc]), vec(s.need[R.proc])) });
    }

    if (R.check) {
      const sim = R.sim || st, c = R.check, n = st.n;
      if (R.kind === "request") out.push({ t: E.safetyT, v: ["summary", "table", "why"], b: `Work = ${vec(sim.available)}` });
      c.steps.forEach((s) => {
        if (s.ok) out.push({ t: E.stepT(s.step, P(s.process)), st: "ok", v: ["summary", "table", "why"], b: E.step(P(s.process), vec(s.need), vec(s.work), vec(s.released), vec(s.work_after)) });
        else out.push({ t: E.stuckT(P(s.process)), st: "bad", v: ["summary", "table", "why"], b: E.stuck(P(s.process), vec(s.need), vec(s.work), (s.short || []).join(", ")) });
      });
      const seq = c.sequence.map(P).join(" → ");
      out.push(c.safe
        ? { t: E.safeT, st: "ok", v: ["summary", "table", "why"], b: E.safe(n, seq) }
        : { t: E.unsafeT, st: "bad", v: ["summary", "table", "why"], b: E.unsafe(c.sequence.length, n, seq || E.none, c.stuck.map(P).join(", ")) });
      if (R.kind === "request") {
        out.push(R.r.granted
          ? { t: E.grantedT, st: "ok", v: ["summary"], b: E.granted(P(R.proc)) }
          : { t: E.deniedT, st: "bad", v: ["summary"], b: E.denied(P(R.proc)) });
      }
    }
    return out;
  }

  function explainPaneHTML(R) {
    const U = T().ui;
    if (!explainOpen) return `<p class="hint rp-hint">${U.explainHint}</p>`;
    const blocks = explainBlocks(R).filter((b) => !b.v || b.v.includes(view));
    const langBtn = (l) => `<button type="button" class="lang-btn${LANG === l ? " on" : ""}" data-lang="${l}" aria-pressed="${LANG === l}">${l === "en" ? "EN" : "TL"}</button>`;
    const items = blocks.map((b, k) => `<li class="ex-item ${b.st || ""}">
        <span class="ex-n">${k + 1}</span>
        <div><p class="ex-t">${b.t}</p><p class="ex-b">${b.b}</p></div></li>`).join("");
    return `<div class="explain-head"><h3>${U.explainTitle}</h3>
        <div class="lang-switch" role="group" aria-label="${U.explainLang}">${langBtn("en")}${langBtn("tl")}</div></div>
      <div class="rp-scroll"><ol class="ex-list">${items}</ol></div>`;
  }

  const isUnsafe = () => !!(R && R.check && !R.check.safe);
  const tabList = () => { const U = T().ui; const t = [["summary", U.tabSummary], ["table", U.tabTable], ["matrices", U.tabMatrices]]; if (isUnsafe()) t.push(["why", U.tabWhy]); return t; };
  const mainTabs = () => tabList().filter(([k]) => k !== "why");

  /* "See why?" – which processes got stuck, and which resource they are short of */
  function whyHTML(R) {
    const U = T().ui, stuck = R.check.steps.filter((s) => !s.ok);
    const rows = stuck.map((s) => `<tr class="bad"><td class="proc">${P(s.process)}</td><td class="mono">${vec(s.need)}</td><td class="mono">${vec(s.work)}</td>
        <td class="mono">${(s.short || []).join(", ") || "–"}</td></tr>`).join("");
    const done = R.check.sequence.length ? R.check.sequence.map(P).join(" → ") : "–";
    return `<p class="notice warn">${U.whyIntro}</p>
      <div class="trace-scroll"><table class="trace"><thead><tr><th>${U.whyProc}</th><th>Need</th><th>Work (free)</th><th>${U.whyShort}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="res-label">${U.whyDone}</p><p class="why-done">${done}</p>`;
  }

  /* ---------- Safety Check card (right column): fixed size, status on top, buttons at the bottom ---------- */
  function statusHTML(R) {
    if (R.kind === "request") {
      const kind = R.r.granted ? "ok" : (R.r.reason === "not_available" ? "info" : "warn");
      return `<div class="status-box">${notice(kind, R.r.message)}</div>`;
    }
    const pill = R.check.safe
      ? `<span class="pill safe">Safe state, No Deadlock</span>`
      : `<span class="pill unsafe">Unsafe state, Deadlock</span>`;
    return `<div class="status-box center">${pill}</div>`;
  }

  function renderResult(animate) {
    const el = $("result");
    if (!R) return;
    const U = T().ui;
    el.innerHTML = statusHTML(R) +
      `<div class="result-btns" role="group" aria-label="${U.viewLabel}">${mainTabs().map(([k, label]) =>
        `<button type="button" class="btn btn-navy rbtn" data-view="${k}">${label}</button>`).join("")}` +
      (isUnsafe() ? `<button type="button" class="btn btn-why rbtn" data-view="why">${U.seeWhy}</button>` : "") + `</div>`;

    el.classList.remove("stale");
    if (animate) { el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
    resultShown = true;
    renderPanel();
  }

  /* ---------- result tab: result on the left, explanation on the right ---------- */
  let panelStyle = "";                     // remembers where the user put the tab (position + size)
  function defaultPanelStyle() {
    const w = Math.min(1100, Math.round(window.innerWidth * 0.72)), h = Math.round(window.innerHeight * 0.88);
    return `left:${Math.round((window.innerWidth - w) / 2)}px;top:${Math.round((window.innerHeight - h) / 2)}px;width:${w}px;height:${h}px;`;
  }
  function renderPanel() {
    const p = $("rpanel");
    const old = p.querySelector(".rp-card");
    if (old) panelStyle = old.style.cssText;
    if (!R || !view) { p.classList.add("hidden"); p.innerHTML = ""; return; }
    if (!panelStyle) panelStyle = defaultPanelStyle();
    const U = T().ui;
    let body;
    if (view === "table") body = R.check ? traceTable(R.check, R.sim ? R.sim.available : R.state.available) : `<p class="hint">${U.noCheckNeeded}</p>`;
    else if (view === "matrices") body = matricesHTML(R);
    else if (view === "why" && isUnsafe()) body = whyHTML(R);
    else body = summaryHTML(R);
    body += (R.blanks ? notice("info", "Blank cells were counted as 0.") : "") +
      (R.local ? `<p class="hint local-note">Calculated in your browser, the Python server wasn’t reachable. Results are the same.</p>` : "");
    const keep = p.querySelector(".rp-scroll");
    const keepTop = keep ? keep.scrollTop : 0;
    const title = (tabList().find(([k]) => k === view) || [])[1] || "";

    p.innerHTML = `<div class="rp-card" role="dialog" aria-label="${title}" style="${panelStyle}">
        <div class="rp-head">
          <div class="tabs" role="tablist" aria-label="${U.viewLabel}">${tabList().map(([k, label]) =>
            `<button type="button" role="tab" class="tab${view === k ? " on" : ""}" data-view="${k}" aria-selected="${view === k}">${label}</button>`).join("")}</div>
          <button type="button" class="rp-x" data-close="1" aria-label="${U.close}">×</button>
        </div>
        <div class="rp-body">
          <div class="rp-left"><h3 class="rp-title">${title}</h3><div class="view">${body}</div></div>
          <div class="rp-right">
            <button type="button" id="btn-explain" class="btn btn-explain" aria-expanded="${explainOpen}">
              <span class="bulb" aria-hidden="true">💡</span>${explainOpen ? U.hideExplain : U.explain}</button>
            ${explainPaneHTML(R)}
          </div>
        </div>
      </div>`;
    p.classList.remove("hidden");
    const sc = p.querySelector(".rp-scroll"); if (sc) sc.scrollTop = keepTop;
  }

  function setResult(title, newR, local) {
    $("h-result").textContent = title;
    R = Object.assign(newR, { local });
    view = null; explainOpen = false;
    renderResult(true);
  }

  function showError(msg) {
    R = null; view = null; renderPanel();
    $("h-result").textContent = "Safety Check";
    const el = $("result");
    el.innerHTML = notice("warn", msg);
    el.classList.remove("stale"); el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
    resultShown = true;
  }

  /* ---------- actions ---------- */
  async function onCheck() {
    try {
      const { body, blanks } = collect();
      const { data, local } = await api("/api/check", body);
      setResult("Safety Check", {
        kind: "check", state: data.state, check: data.check, blanks,
        label: data.check.safe ? "Safe Sequence" : "Partial Sequence",
      }, local);
    } catch (e) { showError(e.message); }
  }

  async function onSubmit() {
    try {
      const req = [...document.querySelectorAll("[data-req]")].map((el) => parse(el.value));
      if (req.some((r) => r.bad)) throw new Error("Request values must be whole numbers (0 or more).");
      if (req.every((r) => r.v === 0)) throw new Error("Enter how many instances the process is requesting.");
      const { body, blanks } = collect();
      const proc = parseInt($("req-process").value, 10);
      if (!Number.isInteger(proc)) throw new Error("Choose a process for the request.");

      const rq = req.map((x) => x.v);
      const { data, local } = await api("/api/request", { ...body, process: proc, request: rq });
      const r = data.result, st = data.state;

      let sim = null;                                   // the "pretend" state the safety check ran on
      if (r.check) {
        const allocation = st.allocation.map((row) => [...row]);
        const need = st.need.map((row) => [...row]);
        allocation[proc] = allocation[proc].map((v, j) => v + rq[j]);
        need[proc] = need[proc].map((v, j) => v - rq[j]);
        sim = { ...st, allocation, need, available: st.available.map((a, j) => a - rq[j]) };
      }

      if (r.granted) {                       // commit the new allocation to the table
        S.alloc = r.allocation.map((row) => row.map(String));
        document.querySelectorAll("[data-req]").forEach((el) => (el.value = ""));
        renderMatrix(); refresh();
        toast(`Granted: ${P(proc)} allocation updated`);
      }
      setResult("Request Result", {
        kind: "request", state: st, sim, r, proc, req: rq, check: r.check || null, blanks,
        label: r.granted ? "Sequence (after granting)" : "Sequence (if it were granted)",
      }, local);
    } catch (e) { showError(e.message); }
  }

  function clearResult() {
    R = null; explainOpen = false; view = null; renderPanel();
    $("h-result").textContent = "Safety Check";
    $("result").innerHTML = `<p class="hint">${T().ui.emptyHint}</p>`;
    $("result").classList.remove("stale");
    resultShown = false;
  }

  /* result-card + result-tab clicks: open a tab, switch tab, close, explain, language (event delegation) */
  function onResultClick(e) {
    if (!R) return;
    const t = e.target;
    const open = t.closest(".rbtn, .tab"), close = t.closest("[data-close]"), ex = t.closest("#btn-explain"), lg = t.closest(".lang-btn");
    if (open) { view = open.dataset.view; if (view === "why" && open.classList.contains("rbtn")) explainOpen = true; renderPanel(); }
    else if (close) { view = null; renderPanel(); }
    else if (ex) { explainOpen = !explainOpen; renderPanel(); }
    else if (lg) { setLang(lg.dataset.lang); renderResult(false); }
  }

  /* drag the result tab by its top bar so the calculator behind it stays usable */
  function bindPanelDrag() {
    const p = $("rpanel");
    p.addEventListener("pointerdown", (e) => {
      const head = e.target.closest(".rp-head");
      if (!head || e.target.closest("button") || window.innerWidth <= 760) return;
      const card = head.closest(".rp-card"), r = card.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId); head.classList.add("dragging");
      const move = (ev) => {
        const x = Math.max(0, Math.min(window.innerWidth - 120, ev.clientX - dx));
        const y = Math.max(0, Math.min(window.innerHeight - 60, ev.clientY - dy));
        card.style.left = x + "px"; card.style.top = y + "px";
      };
      const up = () => {
        head.classList.remove("dragging"); panelStyle = card.style.cssText;
        head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); head.removeEventListener("pointercancel", up);
      };
      head.addEventListener("pointermove", move); head.addEventListener("pointerup", up); head.addEventListener("pointercancel", up);
      e.preventDefault();
    });
  }

  function onReset() {
    S = { n: 4, m: 3, total: [], alloc: [], max: [] };
    renderAll(); clearResult(); syncSizeInputs(); renderSetup();
    showScreen("setup"); toast("Data reset");
  }

  function onExample() {
    S = JSON.parse(JSON.stringify(EXAMPLE));
    S.total = S.total.map(String);
    S.alloc = S.alloc.map((r) => r.map(String));
    S.max = S.max.map((r) => r.map(String));
    renderAll(); clearResult(); syncSizeInputs(); renderSetup();
    if (!$("setup").classList.contains("hidden")) showScreen("app");
    toast("Example loaded");
  }

  /* ---------- number of processes / resources ---------- */
  const SIZE = { n: { ids: ["in-n", "su-n"], max: MAX_P }, m: { ids: ["in-m", "su-m"], max: MAX_R } };

  function syncSizeInputs() {
    for (const k of ["n", "m"]) SIZE[k].ids.forEach((id) => { $(id).value = S[k]; $(id).classList.remove("invalid"); });
  }

  function setSize(key, v) {
    const { max } = SIZE[key];
    if (!Number.isInteger(v) || v < 1 || v > max) return false;
    if (v !== S[key]) { S[key] = v; renderAll(); clearResult(); renderSetup(); }
    syncSizeInputs();
    return true;
  }

  function bindSize(key, id) {
    const { max } = SIZE[key];
    const el = $(id);
    el.type = "text"; el.inputMode = "numeric"; el.maxLength = 2; el.autocomplete = "off";
    el.addEventListener("focus", () => el.select());
    el.addEventListener("input", () => {
      const clean = el.value.replace(/\D/g, "");
      if (clean !== el.value) el.value = clean;
      const v = clean === "" ? NaN : parseInt(clean, 10);
      const ok = Number.isInteger(v) && v >= 1 && v <= max;
      el.classList.toggle("invalid", !ok && clean !== "");
      if (ok) { const other = SIZE[key].ids.find((x) => x !== id); setSize(key, v); $(other).value = v; }
    });
    el.addEventListener("blur", () => { el.value = S[key]; el.classList.remove("invalid"); });   // snap back if left invalid
  }

  function bindSteppers() {
    document.querySelectorAll(".step-btn").forEach((b) => b.addEventListener("click", () => {
      const key = b.dataset.size, v = S[key] + parseInt(b.dataset.d, 10);
      if (!setSize(key, v)) toast(key === "n" ? `Processes: 1 to ${MAX_P}` : `Resources: 1 to ${MAX_R}`);
    }));
  }

  /* ---------- screens: start page <-> simulator ---------- */
  function showScreen(name) {
    $("setup").classList.toggle("hidden", name !== "setup");
    $("app").classList.toggle("hidden", name !== "app");
    window.scrollTo(0, 0);
    fitSetup();
  }

  /* The start page is pinned to the screen (never scrolls): the card is scaled down to fit short or narrow windows. */
  function fitSetup() {
    const page = $("setup"), card = $("setup-card");
    if (!page || !card || page.classList.contains("hidden")) return;
    card.style.scale = "1";
    const h = card.offsetHeight, w = card.offsetWidth;
    if (!h || !w) return;
    const extra = window.innerWidth <= 760 ? 52 : 0;                       // room for the (i) button on phones
    const k = Math.min(1, (window.innerHeight - 24 - extra) / h, (window.innerWidth - 16) / w);
    card.style.scale = k < 1 ? Math.max(k, 0.4).toFixed(3) : "1";
  }
  const currentScreen = () => ($("setup").classList.contains("hidden") ? "app" : "setup");

  function setupReady() {
    return S.total.length === S.m && S.total.every((v) => /^\d+$/.test(String(v).trim()));
  }

  function updateStart() {
    const ok = setupReady();
    $("btn-start").disabled = !ok;
    $("su-summary").textContent = "";
    $("su-hint").textContent = ok ? "Ready! Press Start to open the Process Table." : "Type the total of every resource to continue.";
    $("su-hint").classList.toggle("ready", ok);
  }

  function renderSetup() {
    const box = $("su-totals"); box.innerHTML = "";
    for (let j = 0; j < S.m; j++) {
      const col = document.createElement("label"); col.className = "col";
      col.innerHTML = `<span>Total ${letter(j)}</span>`;
      col.appendChild(numInput(S.total[j] ?? "", `Total ${letter(j)}`, (v) => { S.total[j] = v; refresh(); updateStart(); }));
      box.appendChild(col);
    }
    updateStart();
  }

  function onStart() {
    if (!setupReady()) { updateStart(); toast("Enter every total first"); return; }
    renderAll(); clearResult(); showScreen("app");
    const sec = $("sec-step2");
    setTimeout(() => {
      sec.scrollIntoView({ behavior: "smooth", block: "start" });
      sec.classList.remove("flash"); void sec.offsetWidth; sec.classList.add("flash");
    }, 80);
    const first = sec.querySelector("input.cell"); if (first) setTimeout(() => first.focus({ preventScroll: true }), 500);
    setTimeout(() => Tour.offerFirstTime("app"), 1200);       // the simulator has its own, separate tour
  }

  /* ---------- random practice data ---------- */
  function onRandom() {
    const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const { n, m } = S;
    const total = [], alloc = Array.from({ length: n }, () => Array(m).fill(0)), max = Array.from({ length: n }, () => Array(m).fill(0));
    for (let j = 0; j < m; j++) {
      const t = rnd(Math.max(5, n), Math.max(8, n + 6)); total.push(t);
      let left = Math.floor(t * 0.7);                      // keep some resources free
      for (let i = 0; i < n; i++) {
        const a = Math.min(left, rnd(0, 3)); alloc[i][j] = a; left -= a;
        max[i][j] = Math.min(t, a + rnd(0, Math.max(1, Math.ceil(t / 2))));
      }
    }
    S.total = total.map(String);
    S.alloc = alloc.map((r) => r.map(String));
    S.max = max.map((r) => r.map(String));
    renderAll(); clearResult(); renderSetup(); toast("Random data filled in");
  }

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
  }

  /* =====================================================================
     Tutorial (the "i" button)
     ===================================================================== */
  const Tour = (() => {
    let step = 0, hl = null, lastFocus = null, kind = "setup", raf = 0;
    const steps = () => T()[kind === "setup" ? "tourSetup" : "tourApp"];
    const box = () => $("tour");

    /* spotlight: four blurred/dimmed panels around the target + a ring on it */
    function spotUpdate() {
      const sp = $("spot"), W = document.documentElement.clientWidth, H = window.innerHeight;
      const set = (el, x, y, w, h) => Object.assign(el.style, { left: x + "px", top: y + "px", width: Math.max(0, w) + "px", height: Math.max(0, h) + "px" });
      const q = (c) => sp.querySelector("." + c);
      if (!hl) { q("t").style.clipPath = "none"; set(q("t"), 0, 0, W, H); set(q("b"), 0, 0, 0, 0); set(q("l"), 0, 0, 0, 0); set(q("r"), 0, 0, 0, 0); q("ring").style.display = "none"; return; }
      const r = hl.getBoundingClientRect(), pad = 4;
      const x1 = Math.max(0, r.left - pad), y1 = Math.max(0, r.top - pad), x2 = Math.min(W, r.right + pad), y2 = Math.min(H, r.bottom + pad);
      /* one full-screen dim/blur panel with a rounded hole that matches the ring (no sharp rectangle) */
      const rad = Math.min(32, (x2 - x1) / 2, (y2 - y1) / 2), t = q("t");
      set(t, 0, 0, W, H); set(q("b"), 0, 0, 0, 0); set(q("l"), 0, 0, 0, 0); set(q("r"), 0, 0, 0, 0);
      t.style.clipPath = `path(evenodd, "M0 0H${W}V${H}H0Z M${x1 + rad} ${y1}H${x2 - rad}A${rad} ${rad} 0 0 1 ${x2} ${y1 + rad}V${y2 - rad}A${rad} ${rad} 0 0 1 ${x2 - rad} ${y2}H${x1 + rad}A${rad} ${rad} 0 0 1 ${x1} ${y2 - rad}V${y1 + rad}A${rad} ${rad} 0 0 1 ${x1 + rad} ${y1}Z")`;
      const ring = q("ring"); ring.style.display = "block"; set(ring, x1, y1, x2 - x1, y2 - y1);
    }
    function spotLoop() { spotUpdate(); raf = requestAnimationFrame(spotLoop); }
    function spotOn() { $("spot").classList.remove("hidden"); if (!raf) spotLoop(); }
    function spotOff() { cancelAnimationFrame(raf); raf = 0; $("spot").classList.add("hidden"); hl = null; }

    function close(markSeen = true) {
      spotOff();
      box().classList.add("hidden"); box().innerHTML = "";
      document.body.classList.remove("touring");
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }

    function show(html, mode) {
      const b = box();
      b.className = `tour ${mode}`;
      b.innerHTML = html;
      b.querySelector("[data-focus]")?.focus({ preventScroll: true });
    }

    /* screen 1: choose English / Tagalog */
    function chooseLang() {
      spotOff(); document.body.classList.remove("touring");
      const en = window.I18N.en.ui, tl = window.I18N.tl.ui;
      show(`<div class="tour-backdrop" data-act="close"></div>
        <div class="tour-card tour-lang">
          <span class="tour-badge" aria-hidden="true">i</span>
          <h2 id="tour-title">${en.tutorial}</h2>
          <p class="tour-sub">${en.chooseLang}<br><span>${tl.chooseLang}</span></p>
          <div class="lang-choices">
            <button type="button" class="lang-card" data-act="pick" data-lang="en" data-focus><b>English</b><span>Start the tutorial</span></button>
            <button type="button" class="lang-card" data-act="pick" data-lang="tl"><b>Tagalog</b><span>Simulan ang tutorial</span></button>
          </div>
          <button type="button" class="tour-link" data-act="close">${en.notNow} · ${tl.notNow}</button>
        </div>`, "mode-lang");
    }

    /* screens 2..: the guided steps */
    function showStep() {
      const L = T(), list = steps(), s = list[step], U = L.ui;
      document.body.classList.add("touring");
      hl = s.target ? $(s.target) : null;
      if (hl) {
        const r = hl.getBoundingClientRect();
        window.scrollTo({ top: Math.max(0, r.top + window.scrollY - 90), behavior: "smooth" });
      } else window.scrollTo({ top: 0, behavior: "smooth" });
      spotOn();

      const dots = list.map((_, k) => `<span class="dot${k === step ? " on" : ""}${k < step ? " past" : ""}"></span>`).join("");
      show(`<div class="tour-card tour-step" role="document">
          <div class="tour-top"><span class="tour-count">${step + 1} / ${list.length}</span>
            <button type="button" class="tour-x" data-act="close" aria-label="${U.close}">×</button></div>
          <h2 id="tour-title">${s.title}</h2>
          <p class="tour-body">${s.body}</p>
          ${s.example ? `<button type="button" class="btn btn-green tour-try" data-act="example">${U.tryExample}</button>` : ""}
          <div class="dots" aria-hidden="true">${dots}</div>
          <div class="tour-nav">
            <button type="button" class="tour-link" data-act="lang">${U.changeLang}</button>
            <span class="grow"></span>
            ${step > 0 ? `<button type="button" class="btn btn-ghost" data-act="back">${U.back}</button>` : ""}
            <button type="button" class="btn btn-navy" data-act="next" data-focus>${step === list.length - 1 ? U.done : U.next}</button>
          </div></div>`, "mode-step");
    }

    function open() {
      lastFocus = document.activeElement;
      kind = currentScreen();
      step = 0; chooseLang();
    }

    function onClick(e) {
      const a = e.target.closest("[data-act]");
      if (!a) return;
      const act = a.dataset.act;
      if (act === "close") close();
      else if (act === "pick") { setLang(a.dataset.lang); step = 0; showStep(); if (R) renderResult(false); else if (!resultShown) clearResult(); }
      else if (act === "next") { if (step >= steps().length - 1) close(); else { step++; showStep(); } }
      else if (act === "back") { step = Math.max(0, step - 1); showStep(); }
      else if (act === "lang") chooseLang();
      else if (act === "example") { onExample(); }
    }

    function init() {
      box().addEventListener("click", onClick);
      document.addEventListener("keydown", (e) => {
        if (box().classList.contains("hidden")) return;
        if (e.key === "Escape") close();
        else if (e.key === "ArrowRight" && box().classList.contains("mode-step")) $("tour").querySelector('[data-act="next"]')?.click();
        else if (e.key === "ArrowLeft" && box().classList.contains("mode-step")) $("tour").querySelector('[data-act="back"]')?.click();
      });
      $("btn-info").addEventListener("click", open);
      $("btn-info2").addEventListener("click", open);
    }

    /* Opens automatically every time the program is launched (once per screen per launch). */
    const offered = {};
    function offerFirstTime(which) {
      if (offered[which] || currentScreen() !== which) return;
      offered[which] = true;
      open();
    }
    return { init, open, offerFirstTime };
  })();

  /* ---------- start-up ---------- */
  function startSplash() {
    const sp = $("splash");
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      sp.classList.add("leaving");
      setTimeout(() => { sp.remove(); showScreen("setup"); setTimeout(() => Tour.offerFirstTime("setup"), 500); }, 600);
    };
    setTimeout(() => sp.classList.add("show-title"), 900);
    setTimeout(() => sp.classList.add("show-loader"), 1800);
    setTimeout(finish, 3800);
    sp.addEventListener("click", finish);                        // click to skip
    document.addEventListener("keydown", finish, { once: true }); // or press any key
  }

  document.addEventListener("DOMContentLoaded", () => {
    window.addEventListener("resize", fitSetup);
    window.addEventListener("load", fitSetup);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSetup);
    bindSize("n", "in-n"); bindSize("m", "in-m");
    bindSize("n", "su-n"); bindSize("m", "su-m");
    $("btn-start").addEventListener("click", onStart);
    $("btn-su-example").addEventListener("click", onExample);
    $("btn-setup").addEventListener("click", () => { renderSetup(); showScreen("setup"); });
    $("su-totals").addEventListener("keydown", (e) => { if (e.key === "Enter") onStart(); });
    bindSteppers();
    $("btn-check").addEventListener("click", onCheck);
    $("btn-submit").addEventListener("click", onSubmit);
    $("btn-reset").addEventListener("click", onReset);
    $("btn-example").addEventListener("click", onExample);
    $("btn-random").addEventListener("click", onRandom);
    $("result").addEventListener("click", onResultClick);
    $("rpanel").addEventListener("click", onResultClick);
    bindPanelDrag();
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && view && $("tour").classList.contains("hidden")) { view = null; renderPanel(); }
    });
    $("req-process").addEventListener("change", markStale);
    Tour.init();
    renderAll();
    clearResult();
    renderSetup();
    startSplash();
  });
})();
