// sweep-to-curated.js — 구획별 조사(raw) + 판정(curated) 을 merge.js 가 받는 배열 하나로 합친다.
// 2026-12-08 주간 회차용. 사용:
//   node scripts/sweep-to-curated.js --out <파일> <입력> [<입력> ...]
//   입력 = <raw 폴더>=<curated 폴더>  (NN-*.json 의 items 와 같은 이름의 판정 배열을 id 로 잇는다)
//        | <합친 json 파일>            (이미 판정이 얹힌 배열 — 예: 2026-12-sweep/_merged.json)
// - 판정이 없는 항목은 싣지 않는다(판정 없이 게시하지 않는다).
// - 같은 활동이 여러 구획에서 나오면 하나로 묶는다: 같은 id, 또는 같은 _정규이름.
//   대표는 접수중 > 접수예정 > 상시 > 미공개 > 마감 순, 같으면 자격 설명이 긴 것(build-roadmap.py 와 같은 규칙).
// - 학교 밖 「불가」 또는 대상 학년이 비면 게시상태를 「제외(…)」로 둔다 — 지원 불가 활동은 게시하지 않는다(공통 원칙 4).
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
if (outIdx < 0 || !argv[outIdx + 1]) { console.error('--out <파일> 이 필요합니다'); process.exit(2); }
const out = argv[outIdx + 1];
const inputs = argv.filter((a, i) => i !== outIdx && i !== outIdx + 1);
if (!inputs.length) { console.error('입력이 필요합니다'); process.exit(2); }

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const all = [];
let 판정없음 = 0;
for (const inp of inputs) {
  if (inp.toLowerCase().endsWith('.json')) { all.push(...readJson(inp)); continue; }
  const [rawDir, curDir] = inp.split('=');
  if (!curDir) { console.error(`입력 형식 오류: ${inp}`); process.exit(2); }
  for (const f of fs.readdirSync(rawDir).filter((x) => /^\d\d-.*\.json$/.test(x)).sort()) {
    const raw = readJson(path.join(rawDir, f));
    const curFile = path.join(curDir, f);
    const judged = new Map((fs.existsSync(curFile) ? readJson(curFile) : []).map((c) => [c.id, c]));
    for (const item of raw.items || []) {
      const j = judged.get(item.id);
      if (!j) { 판정없음++; continue; }
      all.push({ ...item, ...j, _구획: raw.구획 || f });
    }
  }
}

const RANK = { 접수중: 0, 접수예정: 1, 상시: 2, '2027미공개': 3, 이번회차마감: 4 };
const rank = (x) => RANK[String(x._회차상태 || '').split('(')[0].trim()] ?? 9;
const norm = (s) => String(s || '').toLowerCase().replace(/[\s()\[\]·・,.'"‘’“”\-–—:]/g, '');
const better = (a, b) => (rank(a) !== rank(b) ? rank(a) < rank(b) : String(a.지원자격_확인 || '').length >= String(b.지원자격_확인 || '').length);

const groups = []; const byKey = new Map();
for (const x of all) {
  const keys = [`id:${x.id}`, x._정규이름 ? `n:${norm(x._정규이름)}` : null].filter(Boolean);
  const g = keys.map((k) => byKey.get(k)).find(Boolean);
  if (g) { if (better(x, g.top)) g.top = x; g.n++; } else { const ng = { top: x, n: 1 }; groups.push(ng); keys.forEach((k) => byKey.set(k, ng)); }
  keys.forEach((k) => byKey.set(k, g || byKey.get(k)));
}
const list = groups.map(({ top }) => {
  const m = { ...top };
  if (m._학교밖 === '불가') m.게시상태 = '제외(학교 밖 지원 불가)';
  else if (!Array.isArray(m.대상_학년) || m.대상_학년.length === 0) m.게시상태 = '제외(초중고 대상 아님)';
  return m;
});
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(list, null, 2) + '\n', 'utf8');
const 제외 = list.filter((x) => String(x.게시상태 || '').startsWith('제외')).length;
console.log(`입력 ${all.length}건 → 묶은 뒤 ${list.length}건 (게시 대상 ${list.length - 제외} · 제외 ${제외}) · 판정 없어 뺀 것 ${판정없음} → ${out}`);
