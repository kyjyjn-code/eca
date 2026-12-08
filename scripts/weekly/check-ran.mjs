// check-ran.mjs — 월요일 아침 점검 (예약 작업 「SDC 외부활동 주간 갱신 점검」)
// 이번 주 회차가 끝나지 않았으면 알린다. 실패는 run-weekly.mjs 가 이미 알렸으므로 다시 알리지 않는다.
// 사용: node scripts/weekly/check-ran.mjs [--key YYYY-MM-DD]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { alertAll } from "./notify.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const pad = (n) => String(n).padStart(2, "0");
const d = new Date();
const i = process.argv.indexOf("--key");
const KEY = i > 0 ? process.argv[i + 1] : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const f = path.join(ROOT, "data", "reports", "weekly", `${KEY}.status.json`);
let st = null;
try { st = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}

let problem = null;
if (!st) problem = "이번 주 회차가 시작되지 않았습니다(예약 작업이 안 돌았거나 컴퓨터가 꺼져 있었음). 세션에서 「외부활동 주간 회차 손으로 돌려줘」라고 하시면 됩니다.";
else if (st.state === "running") problem = `시작(${new Date(st.started).toLocaleTimeString("ko-KR")}) 뒤 아직 끝나지 않았습니다. 기록: EC Researcher/data/reports/weekly/${KEY}/_진행.log`;

if (problem) {
  const failed = alertAll(`외부활동 자동 갱신 점검 (${KEY})`, problem);
  console.log(`알림 보냄: ${problem}${failed.length ? " / 일부 실패: " + failed.join(" / ") : ""}`);
  process.exitCode = 1;
} else console.log(`정상: ${st.state}`);
