// lib.mjs — 주간 회차의 판단 부분만 모음(시험: test/weekly.test.js). 2026-12-31: 12/14 · 12/21 · 12/28 세 번 실패한 뒤 만듦.
import fs from "node:fs";
import path from "node:path";

const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 회차 이름 = 가장 가까운 지난 화요일(오늘 포함). 수요일에 이어서 돌아도 같은 회차가 되게 한다. */
export function weekKey(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() - 2 + 7) % 7));
  return ymd(d);
}

/** claude 출력에서 사용량 한도 문구를 찾는다. 없으면 null, 있으면 { text, at: 풀리는 때(모르면 null) }. */
export function limitIn(text, now = new Date()) {
  const m = /(hit your [a-z0-9 -]*limit|usage limit reached)[^\n]*/i.exec(text || "");
  if (!m) return null;
  const line = m[0].trim().slice(0, 160);
  const t = /resets\s+(?:([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(line);
  if (!t) return { text: line, at: null };
  const h = (Number(t[3]) % 12) + (t[5].toLowerCase() === "pm" ? 12 : 0);
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, Number(t[4] || 0));
  if (t[1]) {
    const mon = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(t[1].toLowerCase());
    if (mon < 0) return { text: line, at: null };
    at.setMonth(mon, Number(t[2]));
    if (at < now) at.setFullYear(at.getFullYear() + 1);
  } else if (at <= now) at.setDate(at.getDate() + 1);
  return { text: line, at };
}

/** n개씩 돌린다. stop() 이 참이 되면 아직 시작 안 한 것은 건너뛴다(결과 "건너뜀"). */
export async function pool(items, n, fn, stop = () => false) {
  const out = new Array(items.length).fill("건너뜀");
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length && !stop()) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

export const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

/**
 * 구획마다 KEY 앞의 가장 최근 «실제 자료가 있는» 파일. 없으면 첫 회차 자료(sweep · verify) 가운데 있는 것 모두.
 * 12/28 회차가 빈 폴더만 남겨, 폴더 이름만 보고 고르면 다음 회차가 자료 283건을 이어받지 못한다.
 */
export function previousFiles(root, key, section) {
  const base = path.join(root, "data", "raw", "weekly");
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d < key).sort().reverse() : [];
  for (const d of dirs) {
    const f = path.join(base, d, `${section}.json`);
    if (readJson(f)?.items?.length) return [f];
  }
  return ["2026-12-sweep", "2026-12-verify"].map((d) => path.join(root, "data", "raw", d, `${section}.json`)).filter((f) => fs.existsSync(f));
}

/** 그 PID 의 프로그램이 아직 살아 있나 */
export function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
