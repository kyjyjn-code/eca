// merge.js — 당월 curated 를 동적 마스터(master.json)에 병합 (설계서 4.3)
// - 신규 id → 추가
// - 기존 id → 필드 갱신(최신 수집분 우선), 갱신일 기록
// - 마감일이 지난 항목 → 마스터에서 제거 (아카이브에는 남김)
// - 마감일 null 항목 → 자동 제거하지 않음 (링크 검증이 생존 관리)
// - 병합 리포트(신규/갱신/제거)를 파일로 남겨 pr-summary.js 가 PR 요약에 사용
const fs = require('fs');
const path = require('path');
const { P, readJson, writeJson, ensureDir, today, month, args, isExpired, log } = require('./lib');
const { apply: 별점적용 } = require('./score');
const { 같은활동 } = require('./build');

function pickCuratedFile() {
  const a = args();
  if (typeof a.file === 'string') return path.resolve(a.file); // 주간 회차: 합친 파일을 직접 준다(2026-12-08)
  const m = a.month || month();
  const byMonth = path.join(P.curated, `${m}.json`);
  if (fs.existsSync(byMonth)) return byMonth;
  // 지정 월 파일이 없으면 curated 폴더에서 가장 최근 파일
  if (!fs.existsSync(P.curated)) return null;
  // YYYY-MM.json 형식만 후보로 본다 — curated 폴더에 다른 파일이 생겨도
  // 그것을 당월 큐레이션 결과로 오인하지 않기 위함.
  const files = fs.readdirSync(P.curated).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort();
  return files.length ? path.join(P.curated, files[files.length - 1]) : null;
}

function main() {
  const ref = today();
  // --month 를 주면 입력·리포트·수집월이 모두 그 달을 따른다 (소급 실행용).
  const m = args().month || month();
  const curatedFile = pickCuratedFile();

  const master = readJson(P.master, []);
  const masterById = new Map(master.map((x) => [x.id, x]));

  const report = { 기준일: ref, 월: m, curated파일: curatedFile ? path.basename(curatedFile) : null,
    신규: [], 갱신: [], 제거_마감경과: [], 별점_보정: [], 별점_미판정: [], 중복_제외: [] };

  // 1) 당월 curated 병합
  const curated = curatedFile ? readJson(curatedFile, []) : [];
  for (const item of curated) {
    if (!item || !item.id) { log('경고: id 없는 항목 건너뜀'); continue; }
    if (masterById.has(item.id)) {
      // 기존 갱신: 새 수집분을 덮되, 이미 내려받은 포스터 로컬 경로는 보존
      const prev = masterById.get(item.id);
      const merged = { ...prev, ...item };
      if (!item.포스터 && prev.포스터) merged.포스터 = prev.포스터;
      merged.수집월 = prev.수집월 || item.수집월; // 최초 수집월 유지
      merged.갱신일 = ref;
      masterById.set(item.id, merged);
      report.갱신.push({ id: item.id, 활동명: item.활동명 });
    } else {
      const added = { ...item };
      added.수집월 = item.수집월 || m;
      added.갱신일 = ref;
      if (!added.게시상태) added.게시상태 = '게시';
      // 이름만 조금 다른 같은 활동이 새 id 로 들어오면 게시하지 않는다(2026-12-08 — 토요타·LG 캠프 등 5쌍이 두 장씩 나갔다).
      const 짝 = added.게시상태 === '게시' && [...masterById.values()].find((x) => String(x.게시상태).startsWith('게시') && 같은활동(x, added));
      if (짝) {
        added.게시상태 = `제외(중복: ${짝.id})`;
        report.중복_제외.push({ id: added.id, 활동명: added.활동명, 기존: 짝.id });
      }
      masterById.set(item.id, added);
      report.신규.push({ id: added.id, 활동명: added.활동명, 주최: added.주최 || '', 마감일: added.마감일 ?? null });
    }
  }

  // 2) 마감 경과 제거 (마감일 null 은 유지)
  const kept = [];
  const removed = [];
  for (const item of masterById.values()) {
    if (isExpired(item.마감일, ref)) {
      removed.push(item);
      report.제거_마감경과.push({ id: item.id, 활동명: item.활동명, 마감일: item.마감일 });
    } else {
      kept.push(item);
    }
  }

  // 3) 별점 재계산 — 네 축이 데이터 칸이므로 별점은 순수 함수다.
  //    큐레이터가 매긴 값은 자문이고, 계산값이 이긴다. 다르면 리포트에 남겨 사람이 본다.
  //    판정 근거가 없는(미판정축이 있는) 항목은 기존 별점을 그대로 보존한다.
  for (const item of kept) {
    const r = 별점적용(item);
    if (r.미판정축.length) {
      report.별점_미판정.push({ id: item.id, 활동명: item.활동명, 미판정축: r.미판정축 });
    } else if (r.변경됨) {
      report.별점_보정.push({ id: item.id, 활동명: item.활동명, 큐레이터: r.이전, 계산: r.이후, 축: r.축 });
    }
  }

  // 4) 정렬: 마감일 오름차순, null(상시)은 맨 뒤, 그다음 활동명
  kept.sort((x, y) => {
    const dx = x.마감일 || '9999-99-99';
    const dy = y.마감일 || '9999-99-99';
    if (dx !== dy) return dx < dy ? -1 : 1;
    return String(x.활동명 || '').localeCompare(String(y.활동명 || ''), 'ko');
  });

  writeJson(P.master, kept);

  // 5) 제거분 아카이브 (마감경과 항목 보존)
  if (removed.length) {
    const archiveDir = path.join(P.archive, m);
    ensureDir(archiveDir);
    writeJson(path.join(archiveDir, 'removed-expired.json'), removed);
  }

  // 6) 리포트 저장
  ensureDir(P.reports);
  writeJson(path.join(P.reports, `merge-${m}.json`), report);

  log(`병합 완료 — 신규 ${report.신규.length} / 갱신 ${report.갱신.length} / 제거(마감경과) ${report.제거_마감경과.length} / 마스터 총 ${kept.length}건`);
  if (report.별점_보정.length) log(`  별점 보정 ${report.별점_보정.length}건 (큐레이터 값과 계산값이 다름 — PR 본문에 표로 실린다)`);
  if (report.중복_제외.length) log(`  중복 제외 ${report.중복_제외.length}건 — ${report.중복_제외.map((x) => `${x.id}→${x.기존}`).join(', ')}`);
  if (report.별점_미판정.length) log(`  별점 미판정 ${report.별점_미판정.length}건 (선발성·국제성 근거 없음 — 기존 별점 보존)`);
}

main();
