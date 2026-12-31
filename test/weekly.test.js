// 주간 회차의 판단 부분 — 12/14 · 12/21 · 12/28 세 번 실패한 까닭을 그대로 되살려 본다.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const lib = import("../scripts/weekly/lib.mjs");

test("회차 이름은 그 주 화요일 — 수요일에 이어 돌아도 같다", async () => {
  const { weekKey } = await lib;
  assert.equal(weekKey(new Date(2027, 0, 5, 1, 13)), "2027-01-05");
  assert.equal(weekKey(new Date(2027, 0, 6, 1, 13)), "2027-01-05");
  assert.equal(weekKey(new Date(2027, 0, 4, 23, 0)), "2026-12-29");
});

test("한도 문구를 알아보고 풀리는 때를 읽는다", async () => {
  const { limitIn } = await lib;
  const now = new Date(2026, 11, 21, 1, 14);
  assert.deepEqual(limitIn("You've hit your weekly limit · resets 7pm (Asia/Seoul)", now).at, new Date(2026, 11, 21, 19, 0));
  assert.deepEqual(limitIn("You've hit your session limit · resets 12:30am (Asia/Seoul)", now).at, new Date(2026, 11, 22, 0, 30));
  assert.deepEqual(limitIn("You've hit your weekly limit · resets Jan 4, 7pm (Asia/Seoul)", now).at, new Date(2027, 0, 4, 19, 0));
  assert.equal(limitIn("You've hit your weekly limit", now).at, null);
  assert.equal(limitIn("접수 마감 limit 없음 · 조사 41건", now), null);
});

test("2개씩만 돌고, 한도에 걸리면 나머지를 띄우지 않는다", async () => {
  const { pool } = await lib;
  let on = 0, max = 0, hit = false; const ran = [];
  const out = await pool([1, 2, 3, 4, 5, 6, 7, 8], 2, async (x) => {
    ran.push(x); max = Math.max(max, ++on); await new Promise((r) => setTimeout(r, 5)); on--; if (x === 3) hit = true; return 0;
  }, () => hit);
  assert.equal(max, 2);
  assert.ok(ran.length <= 4);
  assert.equal(out[7], "건너뜀");
});

test("빈 폴더만 남은 회차는 건너뛰고 자료가 있는 회차를 이어받는다", async () => {
  const { previousFiles } = await lib;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "eca-weekly-"));
  try {
    const put = (d, items) => { const p = path.join(root, "data", "raw", "weekly", d); fs.mkdirSync(p, { recursive: true }); if (items) fs.writeFileSync(path.join(p, "01-a.json"), JSON.stringify({ items })); };
    put("2026-12-21", [{ id: "x" }]); put("2026-12-28", null); put("시험-2026-12-31", [{ id: "시험" }]);
    assert.deepEqual(previousFiles(root, "2027-01-05", "01-a").map((f) => path.basename(path.dirname(f))), ["2026-12-21"]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
