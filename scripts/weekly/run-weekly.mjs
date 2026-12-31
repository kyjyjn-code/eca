// run-weekly.mjs — 외부활동 주간 회차 (Windows 예약 작업 \SDC\EcaWeekly, 매주 화 01:13 · 수 01:13 은 못 끝낸 것 이어서)
// 2026-12-08 사용자 결정: 매주 넓게 조사 · 검사 통과 시 자동 게시 · 회차마다 HTML 을 보관 폴더에 남김 ·
// 안 돌았거나 막히면 작업 기록 «막힘» + 휴대폰(FORWARD) + 컴퓨터 화면으로 알림.
//
// 순서: git 맞추기 → 구획 8개 조사(claude -p, 2개씩) → 구획 8개 판정(2개씩) → 합치기 → merge → 링크 → 포스터 → 엑셀
//       → build(날짜별 보관) → KPI → 게시 전 검사(관문) → git 커밋·push(main = 공개 페이지·교사앱 EC) → 보관 폴더 복사 → 작업 기록
// 2026-12-31 고침(12/14 · 12/21 사용량 한도, 12/28 창이 닫혀 끊김): 요일을 한도가 풀린 뒤(월 19시)인 화요일로 · 2개씩 ·
//   한도에 걸리면 남은 구획을 띄우지 않고, 5시간 30분 안에 풀리면 기다렸다 이어서 · 끝난 구획은 다시 돌리지 않음 · 실패한 구획만 한 번 더.
// 손으로 돌리기: node scripts/weekly/run-weekly.mjs [--key YYYY-MM-DD] [--no-publish]
// 시험: node scripts/weekly/run-weekly.mjs --only 01   (그 구획만 조사 · 판정하고 끝. 마스터 · 게시 · 알림은 건드리지 않음)
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { alertAll, worklog, WL_TITLE } from "./notify.mjs";
import { alive, limitIn, pool, previousFiles, readJson, weekKey, ymd } from "./lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLAUDE = "C:/Users/Pro User/.local/bin/claude.exe";
const KEEP = "C:/Users/Pro User/OneDrive/2. 교수부장/0. SDC 교수부장 업무/7. 조사·기획/외부활동 대조사/회차별 보관";
const ALL_SECTIONS = ["01-speech-debate", "02-olympiad-domestic", "03-volunteer-leadership", "04-government-public",
  "05-university", "06-corporate-foundation", "07-writing-humanities-econ", "08-international-stem-arts"];
const AGENT_TIMEOUT_MIN = 150;
const PARALLEL = 2;              // 8개를 한꺼번에 띄우면 한도를 빨리 쓰고 .claude.json 쓰기가 부딪힌다(12/14)
const MAX_WAIT_H = 5.5;          // 이 안에 풀리는 한도면 기다렸다 이어서 한다
const MAX_WAITS = 2;

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? null : (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true); };
const TODAY = ymd(new Date());
const ONLY = typeof opt("only") === "string" ? opt("only") : null;
const SECTIONS = ONLY ? ALL_SECTIONS.filter((s) => s.startsWith(ONLY)) : ALL_SECTIONS;
if (ONLY && SECTIONS.length !== 1) { console.error(`--only 는 01~08 가운데 하나: ${ONLY}`); process.exit(2); }
// 시험 폴더 이름은 날짜 꼴이 아니라서 다음 회차가 «지난 회차»로 읽지 않는다.
const KEY = ONLY ? `시험-${TODAY}` : typeof opt("key") === "string" ? opt("key") : weekKey();
const PUBLISH = !opt("no-publish") && !ONLY;

const R = (...p) => path.join(ROOT, ...p);
const RAW = R("data", "raw", "weekly", KEY);
const CUR = R("data", "curated", "weekly", KEY);
const REP = R("data", "reports", "weekly");
const LOGDIR = path.join(REP, KEY);
const STATUS = path.join(REP, `${KEY}.status.json`);
for (const d of [RAW, CUR, LOGDIR]) fs.mkdirSync(d, { recursive: true });

const logFile = path.join(LOGDIR, "_진행.log");
const log = (m) => { const line = `[${new Date().toLocaleString("ko-KR")}] ${m}`; fs.appendFileSync(logFile, line + "\n"); console.log(line); };
const setStatus = (o) => fs.writeFileSync(STATUS, JSON.stringify({ key: KEY, ...o }, null, 2));
const patchStatus = (o) => setStatus({ ...(readJson(STATUS) || {}), ...o });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Stop extends Error {}
const sh = (cmd, args, { allowFail = false } = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", timeout: 30 * 60000 });
  fs.appendFileSync(path.join(LOGDIR, "_명령.log"), `\n$ ${cmd} ${args.join(" ")}\n${r.stdout || ""}${r.stderr || ""}`);
  if (r.status !== 0 && !allowFail) throw new Stop(`${path.basename(cmd)} ${args.slice(0, 2).join(" ")} 실패(종료코드 ${r.status}): ${(r.stderr || r.stdout || "").trim().split("\n").slice(-3).join(" / ")}`);
  return r;
};
const node = (script, ...a) => sh(process.execPath, [R("scripts", script), ...a]);
const git = (...a) => sh("git", a);

function agent(prompt, tools, logName) {
  return new Promise((resolve) => {
    const out = fs.openSync(path.join(LOGDIR, logName), "w");
    const [bin, pre] = process.env.ECA_FAKE ? [process.execPath, [process.env.ECA_FAKE]] : [CLAUDE, []];   // ECA_FAKE = 시험용 가짜 조사원
    const p = spawn(bin, [...pre, "-p", prompt, "--model", "opus", "--permission-mode", "acceptEdits", "--allowedTools", tools],
      { cwd: ROOT, stdio: ["ignore", out, out], windowsHide: true });
    const t = setTimeout(() => { spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"]); }, AGENT_TIMEOUT_MIN * 60000);
    p.on("close", (code) => { clearTimeout(t); fs.closeSync(out); resolve(code); });
    p.on("error", () => { clearTimeout(t); resolve(-1); });
  });
}
/**
 * 한 단계(조사 · 판정)를 PARALLEL 개씩 돌린다. 끝난 구획은 상태 파일에 적어, 다시 돌 때 건너뛴다.
 * ok(s) = 산출 파일이 쓸 만한가. 돌려주는 값 = 끝내 못 한 구획 [이름, 종료코드].
 */
let waits = 0;
async function phase(name, tools, promptOf, ok) {
  const doneOf = () => new Set(readJson(STATUS)?.완료?.[name] || []);
  const finished = (s) => doneOf().has(s) && ok(s);
  const codes = {};
  let failures = 0, round = 0;
  let todo = SECTIONS.filter((s) => !finished(s));
  if (todo.length < SECTIONS.length) log(`${name}: 앞서 끝난 ${SECTIONS.length - todo.length}개는 건너뜀`);
  while (todo.length) {
    round++;
    let limit = null;
    await pool(todo, PARALLEL, async (s) => {
      const logName = `${name}-${s}${round > 1 ? `-${round}` : ""}.txt`;
      const at = Date.now();
      const code = codes[s] = await agent(promptOf(s), tools, logName);
      if (code === 0 && ok(s)) {
        const st = readJson(STATUS) || {};
        patchStatus({ 완료: { ...st.완료, [name]: [...new Set([...(st.완료?.[name] || []), s])] } });
        log(`${name} ${s} 끝 (${Math.round((Date.now() - at) / 60000)}분)`);
      } else {
        const l = limitIn(fs.readFileSync(path.join(LOGDIR, logName), "utf8"));
        if (l) limit = l;
        log(`${name} ${s} 못 끝냄 (종료 ${code}${l ? ` · ${l.text}` : ""})`);
      }
    }, () => limit !== null);
    todo = todo.filter((s) => !finished(s));
    if (!todo.length) break;
    if (limit) {
      const ms = limit.at ? limit.at - Date.now() + 3 * 60000 : Infinity;
      if (ms > MAX_WAIT_H * 3600000 || waits >= MAX_WAITS)
        throw new Stop(`사용량 한도(${limit.text}) — ${name} ${SECTIONS.length - todo.length}/${SECTIONS.length}개 끝, 남은 구획은 띄우지 않음. 수요일 새벽 회차나 손으로 다시 돌리면 남은 것부터 이어서 한다`);
      waits++;
      log(`사용량 한도 — ${new Date(Date.now() + ms).toLocaleString("ko-KR")} 까지 기다렸다 이어서 (${waits}/${MAX_WAITS})`);
      await sleep(ms);
    } else if (++failures > 1) break;   // 한도가 아닌 실패는 한 번만 더
    else log(`${name} 실패 ${todo.length}개만 한 번 더`);
  }
  return todo.map((s) => [s, codes[s] ?? "건너뜀"]);
}

async function main() {
  const st = readJson(STATUS);
  if (st?.state === "running" && alive(st.pid)) { console.log("이미 도는 중 — 끝냄"); return; }
  if (st?.state === "done" && !ONLY) { console.log("이번 회차는 이미 끝남 — 끝냄"); return; }
  setStatus({ state: "running", started: new Date().toISOString(), pid: process.pid, 완료: ONLY ? undefined : st?.완료 });
  log(`주간 회차 ${KEY} 시작 (게시 ${PUBLISH ? "함" : "안 함"})`);

  // 1) git — 공개 페이지는 main 의 docs/ 다. 로컬이 main 이 아니거나 앞뒤가 어긋나면 손대지 않고 멈춘다.
  if (!ONLY) {
  const branch = git("rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  if (branch !== "main") throw new Stop(`git 갈래가 main 이 아님(${branch})`);
  git("pull", "--ff-only", "origin", "main");
  }

  // 2) 조사 — 2개씩
  const prevOf = Object.fromEntries(SECTIONS.map((s) => [s, previousFiles(ROOT, KEY.startsWith("시험") ? TODAY : KEY, s)]));
  const rel = (f) => path.relative(ROOT, f).replaceAll("\\", "/");
  log(`지난 회차 입력: ${[...new Set(Object.values(prevOf).flat().map((f) => path.dirname(rel(f))))].join(", ") || "없음"}`);
  const failed = await phase("조사", "WebSearch WebFetch Read Write Glob Grep Bash(node:*)", (s) =>
    `SDC 외부활동 주간 회차 조사입니다. 오늘은 ${TODAY} 입니다. prompts/weekly-sweep.md 를 먼저 읽고 그대로 따르세요(그 안에서 가리키는 prompts/sweep-research-base.md 도 끝까지 읽습니다). `
      + `당신의 구획 파일 이름은 ${s}.json 입니다. 지난 회차의 이 구획 파일: ${prevOf[s].map(rel).join(" , ") || "(없음 — 처음부터 넓게)"}. `
      + `산출 파일은 data/raw/weekly/${KEY}/${s}.json 하나뿐입니다. 다른 파일은 쓰거나 고치지 마세요.`,
    (s) => Array.isArray(readJson(path.join(RAW, `${s}.json`))?.items));
  const fellBack = failed.map(([s, c]) => `${s}(종료 ${c})`);
  if (fellBack.length >= Math.min(4, SECTIONS.length)) throw new Stop(`조사 구획 ${fellBack.length}개 실패: ${fellBack.join(", ")}`);
  for (const [s] of failed) if (prevOf[s][0]) fs.copyFileSync(prevOf[s][0], path.join(RAW, `${s}.json`));
  if (fellBack.length) log(`조사 실패 → 지난 회차 그대로 씀: ${fellBack.join(", ")}`);

  // 3) 판정 — 2개씩. id 집합이 raw 와 다르면 그 구획은 이번 병합에서 뺀다(지난 게시분은 마스터에 그대로 남는다).
  const sameIds = (s) => {
    const raw = readJson(path.join(RAW, `${s}.json`)); const cur = readJson(path.join(CUR, `${s}.json`));
    if (!Array.isArray(cur)) return false;
    const a = new Set((raw?.items || []).map((x) => x.id)); const b = new Set(cur.map((x) => x.id));
    return a.size === b.size && [...a].every((id) => b.has(id));
  };
  await phase("판정", "Read Write Glob Grep Bash(node:*)", (s) =>
    `SDC 외부활동 주간 회차 판정입니다. 오늘(기준일)은 ${TODAY} 입니다. prompts/weekly-curate.md 를 먼저 읽고 그대로 따르세요(그 안에서 가리키는 prompts/sweep-curate-base.md 도 끝까지 읽습니다). `
      + `입력 raw 파일: data/raw/weekly/${KEY}/${s}.json . 산출 파일: data/curated/weekly/${KEY}/${s}.json 하나뿐입니다. 웹에 접근하지 말고 다른 파일은 쓰거나 고치지 마세요.`,
    sameIds);
  const badCur = [];
  for (const s of SECTIONS) {
    if (!sameIds(s)) {
      badCur.push(s);
      try { fs.renameSync(path.join(CUR, `${s}.json`), path.join(CUR, `${s}.json.불일치`)); } catch {}
    }
  }
  if (badCur.length) log(`판정 불일치로 이번 병합에서 뺀 구획: ${badCur.join(", ")}`);
  if (badCur.length >= Math.min(4, SECTIONS.length)) throw new Stop(`판정 구획 ${badCur.length}개 불일치: ${badCur.join(", ")}`);

  if (ONLY) {
    const n = readJson(path.join(RAW, `${SECTIONS[0]}.json`)).items.length;
    setStatus({ state: "done", started: readJson(STATUS).started, finished: new Date().toISOString(), note: `시험 — ${SECTIONS[0]} ${n}건, 합치기 · 게시 안 함` });
    log(`시험 끝 — ${SECTIONS[0]} 조사 ${n}건 · 판정 id 모두 맞음 · 합치기 · 게시 안 함`);
    return;
  }

  // 안전장치(§4): 게시 건수가 10건 미만이거나 지난 게시의 70% 아래로 떨어지면 게시하지 않는다.
  const prevShown = (readJson(R("docs", "data.json")) || []).length;

  // 4) 합치기 → 병합 → 링크 → 포스터 → 엑셀 → 빌드(날짜별 보관) → KPI → 게시 전 검사(관문)
  const merged = path.join(CUR, "_합침.json");
  const combine = node("sweep-to-curated.js", "--out", merged, `${RAW}=${CUR}`);
  log(combine.stdout.trim());
  log(node("merge.js", "--file", merged).stdout.trim().split("\n").slice(-3).join(" / "));
  node("check-links.js");
  sh(process.execPath, [R("scripts", "fetch-posters.js")], { allowFail: true }); // 포스터는 없어도 게시한다
  node("export-excel.js");
  log(node("build.js", "--archive-key", KEY).stdout.trim().split("\n").pop());
  node("compute-kpi.js");
  node("check-guardrails.js"); // 실패하면 Stop — 게시하지 않는다

  // 5) 게시
  const master = readJson(R("data", "master.json")) || [];
  const shown = master.filter((x) => String(x.게시상태 || "").startsWith("게시")).length;
  if (shown < Math.max(10, Math.floor(prevShown * 0.7)))
    throw new Stop(`게시 건수가 급감(지난 ${prevShown}건 → 이번 ${shown}건) — 게시하지 않음. 로컬 변경은 커밋되지 않은 채 남아 있음`);
  if (PUBLISH) {
    git("add", "data", "docs", "records");
    const diff = sh("git", ["diff", "--cached", "--quiet"], { allowFail: true });
    if (diff.status !== 0) {
      git("commit", "-m", `chore(eca): 주간 회차 ${KEY} — 게시 ${shown}건`);
      git("push", "origin", "HEAD:main");
      log("push 완료 → 공개 페이지·교사앱 EC 갱신(GitHub Pages 반영에 1~2분)");
    } else log("바뀐 것 없음 — 커밋하지 않음");
  }

  // 6) 보관 폴더 — 회차마다 HTML·자료·엑셀 한 벌
  const keep = path.join(KEEP, KEY);
  fs.mkdirSync(keep, { recursive: true });
  fs.cpSync(R("docs", "archive", KEY), keep, { recursive: true });
  const xlsx = fs.readdirSync(R("records")).filter((f) => f.endsWith(".xlsx")).sort().pop();
  if (xlsx) fs.copyFileSync(R("records", xlsx), path.join(keep, xlsx));

  const note = [fellBack.length ? `조사 실패(지난 회차 사용) ${fellBack.join(", ")}` : "", badCur.length ? `판정 불일치로 뺀 구획 ${badCur.join(", ")}` : ""].filter(Boolean).join(" · ");
  setStatus({ state: "done", started: readJson(STATUS).started, finished: new Date().toISOString(), shown, note });
  const w = worklog("완료", WL_TITLE,
    `${KEY} 회차 — 게시 ${shown}건${PUBLISH ? "" : " (게시 안 함)"} · ${combine.stdout.trim()}${note ? " · " + note : ""} · 보관: 7. 조사·기획/외부활동 대조사/회차별 보관/${KEY}`);
  if (w) log(w);
  log("끝");
}

main().catch((e) => {
  const msg = e instanceof Stop ? e.message : `예상 못 한 오류: ${e?.stack || e}`;
  try { log(`막힘: ${msg}`); } catch {}
  const prev = readJson(STATUS) || {};
  setStatus({ state: "failed", started: prev.started, finished: new Date().toISOString(), error: msg.slice(0, 1000), 완료: prev.완료 });
  if (ONLY) { process.exitCode = 1; return; }
  const undelivered = alertAll(`외부활동 자동 갱신 막힘 (${KEY})`, `${msg.slice(0, 600)} — 기록: EC Researcher/data/reports/weekly/${KEY}/`);
  if (undelivered.length) try { log(`알림 일부 실패: ${undelivered.join(" / ")}`); } catch {}
  process.exitCode = 1;
});
