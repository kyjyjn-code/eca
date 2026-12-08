// notify.mjs — 주간 자동 갱신의 알림 세 갈래 (2026-12-08 사용자 결정: 작업 기록 «막힘» · 휴대폰(FORWARD) · 컴퓨터 화면)
// 한 갈래가 실패해도 나머지는 보낸다. 무엇이 실패했는지는 돌려준다.
import { spawnSync } from "node:child_process";

export const PATHS = {
  node: process.execPath,
  worklog: "C:/Users/Pro User/OneDrive/2. 교수부장/0. SDC 교수부장 업무/worklog.mjs",
  forward: "C:/Users/Pro User/OneDrive/2. 교수부장/4. 일정 앱/forward/scripts/scope-tasks.mjs",
};
const SESSION = "외부활동 자동 갱신";
// 작업 기록 제목은 하나로 고정한다 — 같은 세션·같은 제목은 가장 늦은 기록이 현재 상태라서,
// 다음 성공 회차의 「완료」가 지난 「막힘」을 닫는다(제목이 회차마다 다르면 막힘이 목록에 영영 남는다).
export const WL_TITLE = "외부활동 주간 자동 갱신";

const run = (args) => spawnSync(PATHS.node, args, { encoding: "utf8", timeout: 120000 });

export function worklog(status, title, did) {
  const r = run([PATHS.worklog, "add", "--session", SESSION, "--title", title, "--status", status, "--did", did]);
  return r.status === 0 ? null : `작업 기록 실패: ${(r.stderr || r.stdout || "").trim().slice(0, 200)}`;
}

function forward(title, detail) {
  const t = new Date(Date.now() + 3 * 60000);
  const hhmm = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  const r = run([PATHS.forward, "add", `⚠ ${title}`, "--date", "today", "--time", hhmm, "--remind", "0", "--notes", detail.slice(0, 900), "--json"]);
  return r.status === 0 ? null : `FORWARD 실패: ${(r.stderr || r.stdout || "").trim().slice(0, 200)}`;
}

function toast(title, detail) {
  const esc = (s) => s.replace(/'/g, "''").replace(/[<>&]/g, " ");
  const ps = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml('<toast><visual><binding template="ToastGeneric"><text>${esc(title)}</text><text>${esc(detail.slice(0, 180))}</text></binding></visual></toast>')
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))`;
  const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], { encoding: "utf8", timeout: 60000 });
  return r.status === 0 ? null : `화면 알림 실패: ${(r.stderr || "").trim().slice(0, 200)}`;
}

/** 막혔을 때 세 갈래로 알린다. 실패한 갈래의 설명 배열을 돌려준다. */
export function alertAll(title, detail) {
  return [worklog("막힘", WL_TITLE, `${title} — ${detail}`), forward(title, detail), toast(title, detail)].filter(Boolean);
}
