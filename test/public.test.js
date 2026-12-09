// 공개 단계 변환 — 분야 묶기·같은 활동 판정·공개 칸 이름. 매주 무인으로 도는 규칙이라 시험이 지킨다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { 분야Of, 같은활동, toPublic } = require('../scripts/build');

const 과학 = '과학·공학·수학생명·AI';

test('수학 대회는 「수학」, 나머지 과학은 가운뎃점을 고친 공개 이름', () => {
  assert.equal(분야Of({ 활동명: 'AMC (American Mathematics Competitions)', 분야: 과학, 과목태그: ['수학'] }), '수학');
  assert.equal(분야Of({ 활동명: '한국수학올림피아드(KMO)', 분야: 과학, 과목태그: ['수학'] }), '수학');
  assert.equal(분야Of({ 활동명: 'Imperial College London Global Summer School', 분야: 과학, 과목태그: ['과학', '수학'] }), '과학·공학·생명·AI', '활동명에 수학이 없으면 과학');
  assert.equal(분야Of({ 활동명: '기후수학능력시험', 분야: '환경·예술·공익', 과목태그: ['환경'] }), '환경·예술·공익', '과학 분야 밖은 그대로');
  assert.equal(분야Of({ 활동명: '전국 청소년 스피치 대회', 분야: '국제·리더십·사회참여' }), '스피치·토론');
});

test('같은 활동 — 이름만 조금 다르게 다시 들어온 것', () => {
  assert.ok(같은활동(
    { _정규이름: '토요타 드림 카 아트 콘테스트 한국 예선', 웹사이트: 'https://www.toyota.co.kr/dcacgallery/' },
    { _정규이름: '토요타 드림 카 아트 콘테스트', 웹사이트: 'https://www.toyota.co.kr/' }));
  assert.ok(같은활동(
    { _정규이름: '삼성휴먼테크논문대상', 웹사이트: 'https://humantech.samsung.com' },
    { _정규이름: '삼성휴먼테크논문대상 고교부문', 웹사이트: 'https://humantech.samsung.com/' }));
  assert.ok(같은활동(
    { _정규이름: '전국민 AI 경진대회 — 로보틱스 챌린지', 웹사이트: 'https://aichallenge4all.or.kr/competitions/ai-robot' },
    { _정규이름: '전국민 AI 경진대회 — 청소년 로보틱스 챌린지', 웹사이트: 'https://aichallenge4all.or.kr/competitions/ai-robot' }));
});

test('다른 활동은 묶지 않는다', () => {
  assert.ok(!같은활동(
    { _정규이름: '주니어 TESAT', 웹사이트: 'https://www.tesat.or.kr/html.frm.junior.intro/outline.regular' },
    { _정규이름: 'TESAT(한경 경제이해력검증시험)', 웹사이트: 'https://www.tesat.or.kr' }), '주니어판은 다른 시험');
  assert.ok(!같은활동(
    { _정규이름: 'Yale Model United Nations Korea (YMUN Korea)', 웹사이트: 'https://ymunkorea.squarespace.com' },
    { _정규이름: 'Yale Model United Nations (YMUN)', 웹사이트: 'https://www.ymun.org/' }), '한국 대회와 미국 본대회');
  assert.ok(!같은활동(
    { _정규이름: '차세대 보안리더 양성 프로그램 화이트햇스쿨', 웹사이트: 'https://www.kisa.or.kr/401/form?postSeq=3642' },
    { _정규이름: '차세대 보안리더 양성 프로그램 BoB', 웹사이트: 'https://www.kisa.or.kr/401/form?postSeq=3643' }), '같은 게시판의 다른 글');
  assert.ok(!같은활동(
    { _정규이름: 'Wharton Global Youth Program — 온라인 여름 프로그램', 웹사이트: 'https://globalyouth.wharton.upenn.edu/' },
    { _정규이름: 'Wharton Global Youth Program — 캠퍼스 여름 프로그램', 웹사이트: 'https://globalyouth.wharton.upenn.edu/' }), '한 기관의 다른 프로그램');
});

test('공개 칸 — 내부 요약·판정 칸을 이름 붙여 내고, 없으면 내지 않는다', () => {
  const o = toPublic({ id: 'x', 활동명: 'X', 분야: 과학, _대상요약: '고1~고3', _신청요약: '2026.12.14 ~ 12.28', _접수시작: '2026-12-14', _유형: '대회·공모전', _심사선발: false });
  assert.equal(o.대상요약, '고1~고3');
  assert.equal(o.접수시작, '2026-12-14');
  assert.equal(o.유형, '대회·공모전');
  assert.equal(o.심사선발, false, 'false 도 그대로 낸다');
  assert.ok(!('_대상요약' in o));
  const p = toPublic({ id: 'y', 활동명: 'Y', 분야: 과학 });
  assert.ok(!('심사선발' in p) && !('대상요약' in p));
});

test('요약에 메모·날짜 지나면 틀리는 말·영어 문장이 섞이면 그 칸만 빠진다', () => {
  const o = toPublic({ id: 'z', 활동명: 'Z', 분야: 과학,
    _대상요약: '고등학생 (학년 요건은 페이지에 없음)',
    _신청요약: 'Late Registration 2026.12.07~12.27 (오늘 기준 접수 중)',
    _예년요약: '매년 12월 접수 · 1월 대회',
    _유형: '대회', _접수시작: '12/14' });
  assert.ok(!('대상요약' in o), '조사 메모');
  assert.ok(!('신청요약' in o), '날짜 지나면 틀리는 말');
  assert.equal(o.예년요약, '매년 12월 접수 · 1월 대회');
  assert.ok(!('유형' in o) && !('접수시작' in o), '허용값·날짜 꼴 밖');
  assert.equal(toPublic({ id: 'w', 활동명: 'W', 분야: 과학, _대상요약: 'AMC 10/12 · 고1~고3' }).대상요약, 'AMC 10/12 · 고1~고3', '짧은 영문 이름은 괜찮다');
});

test('참가 장소·참가비 — 허용값·숫자만 내고, 무료 0 은 그대로 낸다', () => {
  const o = toPublic({ id: 'p', 활동명: 'P', 분야: 과학, _참가장소: '국내·온라인 → 해외 본선', _비용요약: '출품료 US$30~60 (약 4~8만 원)', _비용원화: 42000 });
  assert.equal(o.참가장소, '국내·온라인 → 해외 본선');
  assert.equal(o.비용요약, '출품료 US$30~60 (약 4~8만 원)');
  assert.equal(o.비용원화, 42000);
  assert.equal(toPublic({ id: 'f', 활동명: 'F', 분야: 과학, _비용원화: 0 }).비용원화, 0, '무료(0)는 빠지면 안 된다');
  const bad = toPublic({ id: 'b', 활동명: 'B', 분야: 과학, _참가장소: '어딘가', _비용원화: null, _비용요약: '공식 페이지에 없음(추정)' });
  assert.equal(bad.참가장소, undefined, '허용값 밖은 내지 않는다');
  assert.equal(bad.비용원화, undefined, 'null 은 내지 않는다 — 화면이 「금액 안내 없음」으로 센다');
  assert.equal(bad.비용요약, undefined, '조사 메모는 내지 않는다');
});

test('한 줄 — 조사 메모 조각만 빼고 나머지는 낸다', () => {
  const o = toPublic({ id: 'h', 활동명: 'H', 분야: 과학, _한줄: 'Kenyon Review 고교생 시 공모 · 10·11학년 · 무료 · 해외 응모 확인 필요' });
  assert.equal(o.한줄, 'Kenyon Review 고교생 시 공모 · 10·11학년 · 무료');
  assert.equal(toPublic({ id: 'a', 활동명: 'A', 분야: 과학, _한줄: '수학 경시 · AMC 8 접수 중(~1/8) · 6만6천 원' }).한줄, '수학 경시 · 6만6천 원');
});
