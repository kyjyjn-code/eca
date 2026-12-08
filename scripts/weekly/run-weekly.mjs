// run-weekly.mjs — 외부활동 주간 회차 (Windows 예약 작업 「SDC 외부활동 주간 갱신」, 매주 월요일 새벽)
// 2026-12-08 사용자 결정: 매주 넓게 조사 · 검사 통과 시 자동 게시 · 회차마다 HTML 을 보관 폴더에 남김 ·
// 안 돌았거나 막히면 작업 기록 «막힘» + 휴대폰(FORWARD) + 컴퓨터 화면으로 알림.
//
// 순서: git 맞추기 → 구획 8개 조사(claude -p, 동시) → 구획 8개 판정(동시) → 합치기 → merge → 링크 → 포스터 → 엑셀
//       → build(날짜별 보관) → KPI → 게시 전 검사(관문) → git 커밋·push(main = 공개 페이지·교사앱 EC) → 보관 폴더 복사 → 작업 기록
// 손으로 돌리기: node scripts/weekly/run-weekly.mjs [--key YYYY-MM-DD] [--no-publish]
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { alertAll, worklog, WL_TITLE } from "./notify.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLAUDE = "C:/Users/Pro User/.local/bin/claude.exe";
const KEEP = "C:/Users/Pro User/OneDrive/2. 교수부장/0. SDC 교수부장 업무/7. 조사·기획/외부활동 대조사/회차별 보관";
const SECTIONS = ["01-speech-debate", "02-olympiad-domestic", "03-volunteer-leadership", "04-government-public",
  "05-university", "06-corporate-foundation", "07-writing-humanities-econ", "08-international-stem-arts"];
const AGENT_TIMEOUT_MIN = 150;

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? null : (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true); };
const pad = (n) => String(n).padStart(2, "0");
const now = new Date();
const KEY = typeof opt("key") === "string" ? opt("key") : `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const PUBLISH = !opt("no-publish");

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
    const p = spawn(CLAUDE, ["-p", prompt, "--model", "opus", "--permission-mode", "acceptEdits", "--allowedTools", tools],
      { cwd: ROOT, stdio: ["ignore", out, out], windowsHide: true });
    const t = setTimeout(() => { spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"]); }, AGENT_TIMEOUT_MIN * 60000);
    p.on("close", (code) => { clearTimeout(t); fs.closeSync(out); resolve(code); });
    p.on("error", () => { clearTimeout(t); resolve(-1); });
  });
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

function previousInputs() {
  const base = R("data", "raw", "weekly");
  const prev = fs.readdirSync(base).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d < KEY).sort().pop();
  if (prev) return [path.join(base, prev)];
  return [R("data", "raw", "2026-12-sweep"), R("data", "raw", "2026-12-verify")]; // 첫 주간 회차
}

async function main() {
  const st = readJson(STATUS);
  if (st?.state === "running" && Date.now() - Date.parse(st.started) < 12 * 3600000) { console.log("이미 도는 중 — 끝냄"); return; }
  if (st?.state === "done") { console.log("이번 회차는 이미 끝남 — 끝냄"); return; }
  setStatus({ state: "running", started: new Date().toISOString() });
  log(`주간 회차 ${KEY} 시작 (게시 ${PUBLISH ? "함" : "안 함"})`);

  // 1) git — 공개 페이지는 main 의 docs/ 다. 로컬이 main 이 아니거나 앞뒤가 어긋나면 손대지 않고 멈춘다.
  const branch = git("rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  if (branch !== "main") throw new Stop(`git 갈래가 main 이 아님(${branch})`);
  git("pull", "--ff-only", "origin", "main");

  // 2) 조사 — 구획 8개 동시
  const prevDirs = previousInputs();
  log(`지난 회차 입력: ${prevDirs.map((d) => path.relative(ROOT, d)).join(", ")}`);
  const research = await Promise.all(SECTIONS.map((s) => {
    const prevFiles = prevDirs.map((d) => path.join(d, `${s}.json`)).filter((f) => fs.existsSync(f)).map((f) => path.relative(ROOT, f).replaceAll("\\", "/"));
    const prompt = `SDC 외부활동 주간 회차 조사입니다. 오늘은 ${KEY} 입니다. prompts/weekly-sweep.md 를 먼저 읽고 그대로 따르세요(그 안에서 가리키는 prompts/sweep-research-base.md 도 끝까지 읽습니다). `
      + `당신의 구획 파일 이름은 ${s}.json 입니다. 지난 회차의 이 구획 파일: ${prevFiles.join(" , ") || "(없음 — 처음부터 넓게)"}. `
      + `산출 파일은 data/raw/weekly/${KEY}/${s}.json 하나뿐입니다. 다른 파일은 쓰거나 고치지 마세요.`;
    return agent(prompt, "WebSearch WebFetch Read Write Glob Grep Bash(node:*)", `조사-${s}.txt`);
  }));
  const fellBack = [];
  SECTIONS.forEach((s, i) => {
    const f = path.join(RAW, `${s}.json`);
    const j = readJson(f);
    if (!j || !Array.isArray(j.items)) {
      fellBack.push(`${s}(종료 ${research[i]})`);
      const prev = prevDirs.map((d) => path.join(d, `${s}.json`)).find((p) => readJson(p)?.items);
      if (prev) fs.copyFileSync(prev, f);
    }
  });
  if (fellBack.length) log(`조사 실패 → 지난 회차 그대로 씀: ${fellBack.join(", ")}`);
  if (fellBack.length >= 4) throw new Stop(`조사 구획 ${fellBack.length}개 실패: ${fellBack.join(", ")}`);

  // 3) 판정 — 구획 8개 동시. id 집합이 raw 와 다르면 그 구획은 이번 병합에서 뺀다(지난 게시분은 마스터에 그대로 남는다).
  await Promise.all(SECTIONS.map((s) => {
    const prompt = `SDC 외부활동 주간 회차 판정입니다. 오늘(기준일)은 ${KEY} 입니다. prompts/weekly-curate.md 를 먼저 읽고 그대로 따르세요(그 안에서 가리키는 prompts/sweep-curate-base.md 도 끝까지 읽습니다). `
      + `입력 raw 파일: data/raw/weekly/${KEY}/${s}.json . 산출 파일: data/curated/weekly/${KEY}/${s}.json 하나뿐입니다. 웹에 접근하지 말고 다른 파일은 쓰거나 고치지 마세요.`;
    return agent(prompt, "Read Write Glob Grep Bash(node:*)", `판정-${s}.txt`);
  }));
  const badCur = [];
  for (const s of SECTIONS) {
    const raw = readJson(path.join(RAW, `${s}.json`)); const cur = readJson(path.join(CUR, `${s}.json`));
    const a = new Set((raw?.items || []).map((x) => x.id)); const b = new Set((cur || []).map((x) => x.id));
    if (!Array.isArray(cur) || a.size !== b.size || [...a].some((id) => !b.has(id))) {
      badCur.push(s);
      try { fs.renameSync(path.join(CUR, `${s}.json`), path.join(CUR, `${s}.json.불일치`)); } catch {}
    }
  }
  if (badCur.length) log(`판정 불일치로 이번 병합에서 뺀 구획: ${badCur.join(", ")}`);
  if (badCur.length >= 4) throw new Stop(`판정 구획 ${badCur.length}개 불일치: ${badCur.join(", ")}`);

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
  setStatus({ state: "failed", started: prev.started, finished: new Date().toISOString(), error: msg.slice(0, 1000) });
  const failed = alertAll(`외부활동 자동 갱신 막힘 (${KEY})`, `${msg.slice(0, 600)} — 기록: EC Researcher/data/reports/weekly/${KEY}/`);
  if (failed.length) try { log(`알림 일부 실패: ${failed.join(" / ")}`); } catch {}
  process.exitCode = 1;
});
