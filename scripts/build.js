// build.js — 마스터에서 게시 항목만 추려 고정 HTML 틀에 끼워 docs/ 사이트 생성 (설계서 4.7)
// 출력: docs/index.html + docs/data.json + docs/og-image.png(없으면 생성) + docs/archive/YYYY-MM/ 스냅샷
// LLM이 아닌 결정적 스크립트라 매월 동일 품질. 내용과 형식 분리.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { P, readJson, writeJson, ensureDir, month, today, args, log } = require('./lib');
const { loadSeeds, upcomingFor } = require('./seeds');

// 최종 배포 URL (5단계에서 실제 Pages 주소로 채움). 카카오톡 OG 미리보기는 절대 URL 필요.
const SITE_URL = (process.env.SDC_SITE_URL || '').replace(/\/$/, '');

// 사이트에 내보낼 필드만 추림 (_로 시작하는 내부 필드 제거)
const PUBLIC_FIELDS = ['id', '활동명', '분야', '과목태그', '키워드', '대상_학년', '대상_원문',
  '주최', '마감일', '신청기간_원문', '비용_구분', '핵심내용', '웹사이트', '포스터',
  '미국입시_관련도', 'SDC_적합도', '갱신일', '선발성', '국제성'];

// 2026-12-08 사이트 개편 때 더한 공개 칸 — 내부 칸(_)에서 뽑아 이름을 붙여 낸다.
//   회차: 접수중 | 접수예정 | 상시 | 대기 (마감 지남은 보는 날짜로 화면이 다시 판정한다)
//   한줄: 카드 설명 · 예년주기: 「자세히」 · 접수월: 「예년 ○월 접수」와 대기 정렬
function 회차Of(item) {
  const s = String(item._회차상태 || '');
  if (/^상시/.test(s) && !/연\s*1회|미확인|미공시/.test(s)) return '상시';
  if (/^(접수중|일반접수 진행)/.test(s)) return '접수중';
  if (/^접수예정/.test(s)) return '접수예정';
  return '대기';
}

// 스피치·토론 대회는 공개 목록에서 따로 묶는다(사용자 요청 2026-12-08). 내부 분야(5개, KPI 기준)는 건드리지 않는다.
// 「대토론회」(정책 포럼)·「토론 팀대회」(물리 토너먼트)·모의유엔은 들지 않게 대회 낱말까지 본다.
const SPEECH = /스피치|말하기\s*대회|웅변|연설\s*대회|Oratorical|Speech|Student Talks|토론\s*대회|토론대회|Debat/i;
function 분야Of(item) {
  return SPEECH.test(`${item.활동명 || ''} ${item._한줄 || ''}`) ? '스피치·토론' : item.분야;
}
// 보기만 해서는 뜻을 모를 약자 — 글 안에서 처음 한 번만 풀어 쓴다. 이미 괄호로 풀었으면 두지 않는다.
const GLOSS = [
  [/SDGs?(?![A-Za-z(])/, '유엔 지속가능발전목표'],
  [/STEM(?![A-Za-z(])/, '과학·기술·공학·수학'],
  [/(?<![(A-Za-z])CTF(?![A-Za-z)(])/, '해킹 문제 풀이'],
  [/(?<![A-Za-z])CS(?![A-Za-z(])/, '컴퓨터과학'],
];
function gloss(text, done) {
  if (!text) return text;
  let t = text;
  for (const [re, mean] of GLOSS) {
    if (done.has(re)) continue;
    const m = t.match(re);
    if (!m) continue;
    done.add(re);
    if (t[m.index - 1] === '(') continue;
    t = t.slice(0, m.index) + m[0] + '(' + mean + ')' + t.slice(m.index + m[0].length);
  }
  return t;
}
// 활동명은 공식 표기 그대로 둔다(나중에 학생 기록과 이을 때 표기 통일의 기준). 이름에만 약자가 있으면 설명 끝에 풀이를 단다.
function glossName(name, done) {
  const out = [];
  for (const [re, mean] of GLOSS) {
    if (done.has(re)) continue;
    const m = String(name || '').match(re);
    if (m) out.push(m[0] + ': ' + mean);
  }
  return out.length ? ' (' + out.join(' · ') + ')' : '';
}

function toPublic(item) {
  const o = {};
  for (const f of PUBLIC_FIELDS) if (item[f] !== undefined) o[f] = item[f];
  o.분야 = 분야Of(item);
  o.회차 = 회차Of(item);
  const done = new Set();
  if (item._한줄) o.한줄 = gloss(item._한줄, done);
  if (o.핵심내용) o.핵심내용 = gloss(o.핵심내용, done);
  if (o.핵심내용) o.핵심내용 += glossName(o.활동명, done);
  if (item._예년주기) o.예년주기 = item._예년주기;
  if (Array.isArray(item._접수월) && item._접수월.length) o.접수월 = item._접수월;
  return o;
}

async function ensureOgImage() {
  const out = path.join(P.docs, 'og-image.png');
  if (fs.existsSync(out)) return;
  // SDC 명의의 자체 제작 배너 1장 (활동 포스터를 대표 이미지로 쓰지 않음)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#eef4ff"/><stop offset="1" stop-color="#f7fff9"/>
    </linearGradient></defs>
    <rect width="1200" height="630" fill="url(#g)"/>
    <rect x="0" y="0" width="1200" height="12" fill="#3b5ba5"/>
    <text x="80" y="270" font-family="Segoe UI, sans-serif" font-size="76" font-weight="700" fill="#2b3a67">SDC 대외활동 모음</text>
    <text x="80" y="350" font-family="Segoe UI, sans-serif" font-size="40" fill="#5a6b8c">초·중·고 대회·공모전·프로그램</text>
    <text x="80" y="560" font-family="Segoe UI, sans-serif" font-size="26" fill="#8a97b3">매월 업데이트 · 신청 전 공식 페이지 확인</text>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(out);
  log('OG 배너 생성 — docs/og-image.png');
}

// 사이트 틀은 templates/site.html 에 있다(2026-12-08 개편 — 문자열로 박아 두면 Write/Edit 화면 검사가 안 돈다).
function html(dataJson) {
  const ogImage = SITE_URL ? `${SITE_URL}/og-image.png` : 'og-image.png';
  const ogUrl = SITE_URL ? `<meta property="og:url" content="${SITE_URL}">` : '';
  const tpl = fs.readFileSync(path.join(P.root, 'templates', 'site.html'), 'utf8');
  // 함수 치환으로 넣는다 — 데이터 안의 $& 같은 글자가 치환 패턴으로 읽히지 않게.
  return tpl
    .replace('__DATA__', () => dataJson.replace(/</g, '\\u003c'))
    .replace('__BUILT_ON__', () => today())
    .replace('__OG_IMAGE__', () => ogImage)
    .replace('__OG_URL_META__', () => ogUrl);
}

async function main() {
  const m = month();
  const master = readJson(P.master, []);
  const published = master.filter((x) => typeof x.게시상태 === 'string' && x.게시상태.startsWith('게시'));

  ensureDir(P.docs);
  await ensureOgImage();

  const publicData = published.map(toPublic);
  const dataJson = JSON.stringify(publicData);

  // 공고 예정 — 씨앗 메타데이터의 렌더다. master 수록이 아니다.
  // data.json 의 배열 형태를 지키려고 별도 파일로 낸다(예정을 섞으면 배열이 객체가 되어
  // 교사앱 직독이 깨진다 — 계약 D7). 화면은 인라인으로 그리므로 이 파일을 fetch 하지 않는다.
  const seeds = loadSeeds(readJson(path.join(P.data, 'sources.json'), {}));
  const upcoming = upcomingFor(seeds, master.map((x) => x.id), m);

  writeJson(path.join(P.docs, 'data.json'), publicData);
  writeJson(path.join(P.docs, 'upcoming.json'), upcoming);
  fs.writeFileSync(path.join(P.docs, 'index.html'), html(dataJson), 'utf8');

  // 아카이브 스냅샷 — 주간 회차는 --archive-key YYYY-MM-DD 로 날짜별 폴더에 남긴다(2026-12-08)
  const archiveKey = typeof args()['archive-key'] === 'string' ? args()['archive-key'] : m;
  const archiveDir = path.join(P.archive, archiveKey);
  ensureDir(archiveDir);
  fs.writeFileSync(path.join(archiveDir, 'index.html'), html(dataJson), 'utf8');
  writeJson(path.join(archiveDir, 'data.json'), publicData);
  writeJson(path.join(archiveDir, 'upcoming.json'), upcoming);

  if (!SITE_URL) log('참고: SDC_SITE_URL 미설정 → OG:image 는 상대경로. 5단계에서 실제 Pages 주소로 설정하면 카톡 미리보기가 완전해집니다.');
  log(`빌드 완료 — 게시 ${published.length}건 · 공고 예정 ${upcoming.length}건 → docs/index.html, docs/data.json, docs/upcoming.json (아카이브: ${archiveKey})`);
}

main();
