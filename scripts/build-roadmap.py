# -*- coding: utf-8 -*-
"""
build-roadmap.py — 대조사(sweep) 기록을 합쳐 **교수부장용 외부활동 로드맵 엑셀**을 만든다.

  python scripts/build-roadmap.py <raw 폴더> <curated 폴더> <엑셀 경로> [기준일 YYYY-MM-DD]

읽는 것: raw 폴더의 NN-*.json (items · 미확인_후보 · 배제) + curated 폴더의 같은 이름 파일(판정 칸 배열)
쓰는 것: curated 폴더의 `_merged.json` (구획 간 중복을 묶은 전체 목록) + 엑셀 한 권
하지 않는 것: 웹 접근, master.json·docs 수정. 사이트 게시는 기존 파이프라인(merge.js → build.js)의 일이다.

2026-12-01 리뉴얼 첫 대조사 때 만들었다. 같은 대회가 구획마다 다른 id 로 들어온 것은 ALIAS 로 묶는다 —
새 중복을 발견하면 여기에 한 줄 더한다(왼쪽이 버리는 id, 오른쪽이 남기는 id).
"""
import json, sys, os, glob, re, collections, datetime

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

ALIAS = {
    "international-young-eco-hero-awards-2027": "young-eco-hero-awards-2027",
    "cern-beamline-for-schools-2027": "beamline-for-schools-2027",
    "ocean-awareness-contest-2027": "blue-planet-awareness-contest-2027",
    "ftc-korea-robot-championship-2027": "korea-robot-championship-ftc-2027",
    "harvard-model-united-nations-2027": "hmun-2027",
    "harvard-model-congress-asia-2027": "hmca-2027",
    "next-generation-ip-ceo-academy-2027": "kaist-ip-ceo-2027",
    "kbsi-junior-doctor-2026": "kbsi-junior-doctor-2027",
    "kyobo-chaekgalpi-letter-contest-2026": "kyobo-chaekgalpi-letter-contest-2027",
    "korea-code-fair-2026": "korea-code-fair-sw-contest-2027",
    "koai-ioai-2027": "koai-2027",
    "kopri-21c-dasan-junior-2026": "kopri-21c-dasan-junior-2027",
    "korea-talent-award-2026": "korea-talent-award-2027",
    "lidice-icefa-2027": "icefa-lidice-2027",
    "mizy-sydney-global-program-2027": "mizy-sydney-global-talent-2027",
    "wildlife-photographer-young-2026": "wildlife-photographer-young-2027",
    "nypc-2026": "nypc-2027",
    "youth-ocean-territory-debate-2026": "ocean-territory-debate-2027",
    "one-earth-young-filmmakers-2027": "one-earth-young-filmmakers-contest-2027",
    "national-science-exhibition-2026": "national-science-exhibition-2027",
    "national-student-invention-contest-2026": "national-student-science-invention-contest-2027",
    "hanwha-science-challenge-2026": "hanwha-science-challenge-2027",
    "tesat-2027": "tesat",
    "the-earth-prize-2027": "earth-prize-2027",
    "trinity-college-cambridge-essay-prizes-2027": "trinity-college-essay-prizes-2027",
    "sony-world-photography-youth-2027": "sony-world-photography-awards-youth-2027",
    "islp-statistics-poster-2027": "islp-poster-competition-2027",
    "korea-youth-startup-contest-2026": "korea-youth-startup-competition-2027",
    "korea-achievement-award": "youth-self-challenge-award-korea",
    "national-student-statistics-contest-2026": "national-student-statistics-contest-2027",
    "youth-special-assembly-2026": "youth-special-assembly-2027",
}

# 구획 파일 번호 → 엑셀에 보일 짧은 이름 (조사 에이전트가 적은 긴 이름 대신)
SECTION = {
    "01": "스피치·토론", "02": "국내 올림피아드·경시", "03": "봉사·리더십", "04": "정부·공공기관",
    "05": "대학·연구기관", "06": "기업·재단·예술·환경", "07": "글쓰기·인문·경제", "08": "해외 국제 대회",
}

STATUS_RANK = {"접수중": 0, "접수예정": 1, "상시": 2, "2027미공개": 3, "이번회차마감": 4}
OUT_OK = {"명시가능", "요건없음", "확인필요", "불가"}
OUT_LABEL = {"명시가능": "① 명시돼 있음", "요건없음": "② 재학 요건 없음", "확인필요": "③ 문의 필요", "불가": "④ 재학생만"}


def status_of(it):
    return str(it.get("_회차상태") or "").split("(")[0].strip()


def load(raw_dir, cur_dir):
    """구획 파일을 읽어 (항목, 미확인, 배제, 경고) 를 돌려준다. 항목은 raw 에 판정 칸을 얹은 것."""
    items, cands, excls, warns = [], [], [], []
    for f in sorted(glob.glob(os.path.join(raw_dir, "[0-9][0-9]-*.json"))):
        name = os.path.basename(f)
        raw = json.load(open(f, encoding="utf-8"))
        sect = SECTION.get(name[:2]) or raw.get("구획") or name
        cpath = os.path.join(cur_dir, name)
        cur = {}
        if os.path.exists(cpath):
            for c in json.load(open(cpath, encoding="utf-8")):
                cur[c["id"]] = c
        else:
            warns.append(f"판정 파일 없음: {name}")
        for it in raw.get("items", []):
            c = cur.get(it["id"])
            if c is None:
                warns.append(f"판정 없음: {name} {it['id']}")
                c = {}
            merged = {**it, **{k: v for k, v in c.items() if k != "id"}}
            merged["_구획"] = sect
            merged["_파일"] = name
            items.append(merged)
        for c in raw.get("미확인_후보", []):
            cands.append({**c, "_구획": sect})
        for e in raw.get("배제", []):
            excls.append({**e, "_구획": sect})
    return items, cands, excls, warns


def dedupe(items):
    """같은 활동을 한 줄로. 접수 중인 기록 > 자격 설명이 긴 기록 순으로 대표를 고른다."""
    groups = collections.OrderedDict()
    for it in items:
        groups.setdefault(ALIAS.get(it["id"], it["id"]), []).append(it)
    out = []
    for cid, g in groups.items():
        g.sort(key=lambda x: (STATUS_RANK.get(status_of(x), 9), -len(str(x.get("지원자격_확인") or ""))))
        top = dict(g[0])
        if top["id"] != cid:
            top["_원래id"] = top["id"]
            top["id"] = cid
        top["_겹친구획"] = sorted({x["_구획"] for x in g})
        out.append(top)
    return out


def as_date(s):
    try:
        return datetime.date.fromisoformat(str(s)[:10])
    except Exception:
        return None


def months(v):
    out = []
    for m in v or []:
        try:
            m = int(m)
        except Exception:
            continue
        if 1 <= m <= 12 and m not in out:
            out.append(m)
    return out


# ── 엑셀 ────────────────────────────────────────────────────────────────────
FONT = "맑은 고딕"
F = Font(name=FONT, size=10)
FB = Font(name=FONT, size=10, bold=True)
FH = Font(name=FONT, size=10, bold=True, color="FFFFFF")
FT = Font(name=FONT, size=14, bold=True)
FL = Font(name=FONT, size=10, color="0563C1", underline="single")
HEAD = PatternFill("solid", fgColor="1F3864")
G_OPEN = PatternFill("solid", fgColor="C6E0B4")   # 접수 — 일정 공개
G_PREV = PatternFill("solid", fgColor="FFF2CC")   # 접수 — 예년 기준
G_EVT = PatternFill("solid", fgColor="DDEBF7")    # 행사
G_OUT = {"명시가능": PatternFill("solid", fgColor="E2EFDA"), "불가": PatternFill("solid", fgColor="F8CBAD")}
THIN = Side(style="thin", color="D9D9D9")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
WRAP = Alignment(wrap_text=True, vertical="top")
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)


def header(ws, row, cols, widths):
    for i, (c, w) in enumerate(zip(cols, widths), 1):
        cell = ws.cell(row=row, column=i, value=c)
        cell.font, cell.fill, cell.alignment, cell.border = FH, HEAD, CENTER, BOX
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = ws.cell(row=row + 1, column=1)
    ws.row_dimensions[row].height = 30


def put(ws, r, c, v, link=None, fill=None, fmt=None, align=WRAP, font=None):
    cell = ws.cell(row=r, column=c, value=v)
    cell.font, cell.alignment, cell.border = (font or F), align, BOX
    if link:
        cell.hyperlink, cell.font = link, FL
    if fill:
        cell.fill = fill
    if fmt:
        cell.number_format = fmt
    return cell


def grades(it):
    return "·".join(it.get("대상_학년") or []) or "미상"


def out_label(it):
    return OUT_LABEL.get(it.get("_학교밖"), "미판정")


def tri(v):
    return "필요" if v is True else ("불필요" if v is False else "미상")


def cost_label(it):
    """참가비 문구가 기록에 없는 항목은 「무료」로 보이지 않게 한다 — 구획마다 null 과 잠정 「무료」가 섞여 들어왔다."""
    v = it.get("비용_구분")
    unsure = any("비용 재검증" in str(x) for x in (it.get("_재검증") or []))
    if v is None:
        return "미확인"
    if unsure:
        return "유료(추정)" if v == "유료" else "미확인"
    return v


def build(items, cands, excls, xlsx, today):
    wb = Workbook()

    # ── 읽는 법 ──
    ws = wb.active
    ws.title = "읽는 법"
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 100
    ws["A1"] = "SDC 외부활동 로드맵 — 교수부장용"
    ws["A1"].font = FT
    rows = [
        ("기준일", today.isoformat() + " (이 날 공식 페이지에서 확인한 내용입니다)"),
        ("확인된 활동", "='③ 전체 목록'!A1"),
        ("미확인 후보", "='④ 미확인 후보'!A1"),
        ("자격이 안 되는 것", "='⑤ 자격 안 됨'!A1"),
        ("", ""),
        ("① 곧 마감", "접수 마감일이 공개된 활동을 마감 순으로. 「남은 날」은 파일을 열 때마다 다시 계산됩니다."),
        ("② 연간 로드맵", "활동마다 한 줄, 달마다 한 칸. 초록 = 접수(일정 공개) · 노랑 = 접수(예년 기준 추정 — 지난 회차의 달을 내년에 옮겨 적은 것) · 파랑 = 대회·행사."),
        ("③ 전체 목록", "모든 칸. 머리글의 필터 단추로 학년·학교 밖 가능 여부·분야를 거릅니다."),
        ("④ 미확인 후보", "단서는 있으나 공식 페이지에서 확인하지 못한 것. 안내하기 전에 직접 확인해야 합니다."),
        ("⑤ 자격 안 됨", "한국 거주 학생이 지원할 수 없거나 폐지·상업성으로 뺀 것과 그 사유. 문의가 오면 답할 근거로 씁니다."),
        ("", ""),
        ("「학교 밖」 칸", "① 명시돼 있음 = 요강에 학교 밖 청소년·검정고시·홈스쿨·동일 연령이 적혀 있음 / ② 재학 요건 없음 = 나이·출생연도 기준만 있음 / "
                      "③ 문의 필요 = 문구가 재학생 기준이거나 모호함 / ④ 재학생만 = 재학생·학교 단위 접수·학교장 추천이 필수"),
        ("「접수 근거」 칸", "확정 = 이번 회차 일정이 공개됨 / 예년 = 지난 회차 일정으로 추정 — 접수 전에 공식 페이지를 다시 확인하세요 / 상시 = 연중 / 미상 = 기록에 달이 없음"),
        ("「관련도」 칸", "미국 대학 입시 맥락에서의 참고용 분류(높음·보통·낮음)입니다. 합격이나 수상을 보장하지 않습니다."),
        ("「비용」 칸", "무료 / 소액(약 3만 원·25달러 이하) / 유료. 「미확인」은 공식 페이지에서 참가비 문구를 찾지 못한 것입니다 — 무료라는 뜻이 아닙니다."),
        ("주의", "일정·자격·비용은 주최 측이 바꿀 수 있습니다. 학생·학부모께 안내하기 전에 「링크」 칸의 공식 페이지를 한 번 더 확인하세요."),
    ]
    for i, (a, b) in enumerate(rows, 3):
        ca = ws.cell(row=i, column=1, value=a)
        cb = ws.cell(row=i, column=2, value=b)
        ca.font, cb.font, cb.alignment, ca.alignment = FB, F, WRAP, WRAP

    link_col = None

    # ── ① 곧 마감 ──
    ws1 = wb.create_sheet("① 곧 마감")
    cols = ["마감일", "남은 날", "활동명", "대상", "학교 밖", "비용", "관련도", "한 줄", "접수 방식", "구획", "링크"]
    header(ws1, 1, cols, [12, 9, 44, 9, 16, 8, 8, 46, 40, 20, 12])
    soon = sorted((it for it in items if as_date(it.get("마감일")) and as_date(it["마감일"]) >= today),
                  key=lambda x: as_date(x["마감일"]))
    for r, it in enumerate(soon, 2):
        put(ws1, r, 1, as_date(it["마감일"]), fmt="yyyy-mm-dd", align=CENTER)
        put(ws1, r, 2, f"=A{r}-TODAY()", fmt="0", align=CENTER)
        put(ws1, r, 3, it["활동명"], font=FB)
        put(ws1, r, 4, grades(it), align=CENTER)
        put(ws1, r, 5, out_label(it), fill=G_OUT.get(it.get("_학교밖")))
        put(ws1, r, 6, cost_label(it), align=CENTER)
        put(ws1, r, 7, it.get("미국입시_관련도"), align=CENTER)
        put(ws1, r, 8, it.get("_한줄"))
        put(ws1, r, 9, it.get("_접수방식"))
        put(ws1, r, 10, it["_구획"])
        put(ws1, r, 11, "공식 페이지", link=it.get("웹사이트"))
    ws1.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{max(len(soon) + 1, 2)}"

    # ── ② 연간 로드맵 ──
    ws2 = wb.create_sheet("② 연간 로드맵")
    slots = [(today.year, 12)] + [(today.year + 1, m) for m in range(1, 13)]
    base = ["구획", "활동명", "대상", "학교 밖", "관련도", "접수 근거"]
    cols = base + [f"{str(y)[2:]}년 {m}월" for y, m in slots] + ["한 줄", "링크"]
    header(ws2, 1, cols, [18, 42, 9, 16, 8, 9] + [10] * len(slots) + [44, 12])

    def slot_marks(it):
        """달 칸마다 {'접수확정' | '접수예년' | '행사'}. 판정 칸의 달에는 연도가 없어서 여기서 정한다:
        일정이 공개된 회차라도 **마감일 뒤의 달**(= 이미 지난 올해의 접수 달)은 내년 같은 달의 「예년 추정」으로 찍는다."""
        marks = {}
        src = it.get("_접수월_근거")
        st = status_of(it)
        dl = as_date(it.get("마감일"))
        this_dec, next_year = (today.year, 12), today.year + 1
        live = src == "확정" and st != "이번회차마감"
        for m in months(it.get("_접수월")):
            if not live:
                marks.setdefault((next_year, m), set()).add("접수예년")
            elif m == 12:
                marks.setdefault(this_dec, set()).add("접수확정")
            elif dl is None or (next_year, m) <= (dl.year, dl.month):
                marks.setdefault((next_year, m), set()).add("접수확정")
            else:
                marks.setdefault((next_year, m), set()).add("접수예년")
        if st == "접수중":
            marks.setdefault(this_dec, set()).add("접수확정")
        for m in months(it.get("_행사월")):
            slot = this_dec if (m == 12 and live and (dl is None or dl < datetime.date(next_year, 6, 1))) else (next_year, m)
            marks.setdefault(slot, set()).add("행사")
        return marks

    def first_slot(it):
        mk = slot_marks(it)
        idx = [i for i, s in enumerate(slots) if mk.get(s, set()) & {"접수확정", "접수예년"}]
        return idx[0] if idx else 99

    road = sorted((it for it in items if it.get("_접수월_근거") != "상시" and status_of(it) != "상시"),
                  key=lambda x: (first_slot(x), x["_구획"], x["활동명"]))
    for r, it in enumerate(road, 2):
        put(ws2, r, 1, it["_구획"])
        put(ws2, r, 2, it["활동명"], font=FB)
        put(ws2, r, 3, grades(it), align=CENTER)
        put(ws2, r, 4, out_label(it), fill=G_OUT.get(it.get("_학교밖")))
        put(ws2, r, 5, it.get("미국입시_관련도"), align=CENTER)
        put(ws2, r, 6, it.get("_접수월_근거") or "미상", align=CENTER)
        mk = slot_marks(it)
        for i, s in enumerate(slots):
            got = mk.get(s, set())
            opened = got & {"접수확정", "접수예년"}
            text = "·".join(x for x, on in (("접수", opened), ("행사", "행사" in got)) if on)
            fill = None
            if "접수확정" in got:
                fill = G_OPEN
            elif "접수예년" in got:
                fill = G_PREV
            elif "행사" in got:
                fill = G_EVT
            put(ws2, r, len(base) + 1 + i, text or None, fill=fill, align=CENTER)
        put(ws2, r, len(base) + len(slots) + 1, it.get("_한줄"))
        put(ws2, r, len(base) + len(slots) + 2, "공식 페이지", link=it.get("웹사이트"))
    ws2.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{max(len(road) + 1, 2)}"
    ws2.freeze_panes = "C2"

    # ── ③ 전체 목록 ──
    ws3 = wb.create_sheet("③ 전체 목록")
    spec = [
        ("구획", 18, lambda it: it["_구획"]), ("분야", 18, lambda it: it.get("분야")), ("활동명", 42, lambda it: it["활동명"]),
        ("주최", 26, lambda it: it.get("주최")), ("대상", 9, grades), ("대상 (원문)", 34, lambda it: it.get("대상_원문")),
        ("학교 밖", 16, out_label), ("지원 자격 확인", 50, lambda it: it.get("지원자격_확인")),
        ("학원 단체 접수", 10, lambda it: it.get("_학원단체")), ("지도자", 8, lambda it: tri(it.get("_지도자필요"))),
        ("접수 방식", 34, lambda it: it.get("_접수방식")), ("회차 상태", 12, status_of),
        ("마감일", 12, lambda it: as_date(it.get("마감일"))), ("접수 기간 (원문)", 34, lambda it: it.get("신청기간_원문")),
        ("접수 근거", 9, lambda it: it.get("_접수월_근거")), ("예년 주기", 34, lambda it: it.get("_예년주기")),
        ("주요 일정", 34, lambda it: it.get("주요일정")), ("비용", 10, cost_label),
        ("비용 (원문)", 28, lambda it: it.get("비용_원문")), ("언어", 10, lambda it: it.get("_언어")),
        ("관련도", 8, lambda it: it.get("미국입시_관련도")),
        ("선발", 7, lambda it: "선발" if it.get("선발성") is True else ("개방" if it.get("선발성") is False else "")),
        ("국제", 7, lambda it: "국제" if it.get("국제성") is True else ("국내" if it.get("국제성") is False else "")),
        ("과목", 18, lambda it: " · ".join(it.get("과목태그") or [])), ("한 줄", 44, lambda it: it.get("_한줄")),
        ("핵심 내용", 44, lambda it: it.get("핵심내용")), ("메모", 44, lambda it: it.get("_메모")),
        ("재검증할 것", 30, lambda it: " / ".join(it.get("_재검증") or [])), ("확인일", 12, lambda it: it.get("_확인일")),
        ("겹친 구획", 22, lambda it: " · ".join(it.get("_겹친구획") or []) if len(it.get("_겹친구획") or []) > 1 else ""),
        ("id", 30, lambda it: it["id"]), ("링크", 12, None),
    ]
    ws3["A1"] = f'=COUNTA(C3:C{len(items) + 2})&"건"'
    ws3["A1"].font = FB
    header(ws3, 2, [s[0] for s in spec], [s[1] for s in spec])
    allrows = sorted(items, key=lambda x: (x["_구획"], x["활동명"]))
    for r, it in enumerate(allrows, 3):
        for c, (name, _w, fn) in enumerate(spec, 1):
            if fn is None:
                put(ws3, r, c, "공식 페이지", link=it.get("웹사이트"))
            elif name == "마감일":
                put(ws3, r, c, fn(it), fmt="yyyy-mm-dd", align=CENTER)
            elif name == "학교 밖":
                put(ws3, r, c, fn(it), fill=G_OUT.get(it.get("_학교밖")))
            else:
                put(ws3, r, c, fn(it), font=FB if name == "활동명" else None)
    ws3.auto_filter.ref = f"A2:{get_column_letter(len(spec))}{len(allrows) + 2}"
    ws3.freeze_panes = "D3"

    # ── ④ 미확인 후보 ──
    ws4 = wb.create_sheet("④ 미확인 후보")
    ws4["A1"] = f'=COUNTA(B3:B{len(cands) + 2})&"건"'
    ws4["A1"].font = FB
    header(ws4, 2, ["구획", "활동명", "왜 확인하지 못했나", "단서"], [20, 46, 70, 12])
    for r, c in enumerate(sorted(cands, key=lambda x: (x["_구획"], str(x.get("활동명")))), 3):
        put(ws4, r, 1, c["_구획"])
        put(ws4, r, 2, c.get("활동명"), font=FB)
        put(ws4, r, 3, c.get("왜_미확인"))
        url = c.get("단서_url")
        put(ws4, r, 4, "단서 열기" if url and str(url).startswith("http") else (url or ""), link=url if url and str(url).startswith("http") else None)
    ws4.auto_filter.ref = f"A2:D{len(cands) + 2}"

    # ── ⑤ 자격 안 됨 ──
    ws5 = wb.create_sheet("⑤ 자격 안 됨")
    ws5["A1"] = f'=COUNTA(B3:B{len(excls) + 2})&"건"'
    ws5["A1"].font = FB
    header(ws5, 2, ["구획", "활동명", "사유"], [20, 46, 90])
    for r, e in enumerate(sorted(excls, key=lambda x: (x["_구획"], str(x.get("활동명")))), 3):
        put(ws5, r, 1, e["_구획"])
        put(ws5, r, 2, e.get("활동명"), font=FB)
        put(ws5, r, 3, e.get("사유"))
    ws5.auto_filter.ref = f"A2:C{len(excls) + 2}"

    for w in wb.worksheets:
        w.sheet_view.zoomScale = 90
        # 인쇄: 가로 · 한 장 폭에 맞춤 (길이는 여러 장)
        w.page_setup.orientation = "landscape"
        w.sheet_properties.pageSetUpPr.fitToPage = True
        w.page_setup.fitToWidth, w.page_setup.fitToHeight = 1, 0
    os.makedirs(os.path.dirname(xlsx), exist_ok=True)
    wb.save(xlsx)
    return len(soon), len(road)


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        return 2
    raw_dir, cur_dir, xlsx = sys.argv[1:4]
    today = as_date(sys.argv[4]) if len(sys.argv) > 4 else datetime.date.today()
    items, cands, excls, warns = load(raw_dir, cur_dir)
    before = len(items)
    items = dedupe(items)
    bad = [f"{it['id']}: _학교밖={it.get('_학교밖')!r}" for it in items if it.get("_학교밖") not in OUT_OK]
    with open(os.path.join(cur_dir, "_merged.json"), "w", encoding="utf-8", newline="\n") as fp:
        json.dump(items, fp, ensure_ascii=False, indent=1)
    soon, road = build(items, cands, excls, xlsx, today)
    print(f"확인 {before}건 → 중복 묶어 {len(items)}건 · 미확인 {len(cands)} · 배제 {len(excls)}")
    print(f"곧 마감 {soon}건 · 로드맵 {road}건 · 엑셀 {xlsx}")
    print("학교 밖:", dict(collections.Counter(it.get("_학교밖") for it in items)))
    for w in (warns + bad)[:40]:
        print("경고:", w)
    if warns or bad:
        print(f"경고 {len(warns) + len(bad)}건")
        return 1
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
