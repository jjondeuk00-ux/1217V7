// iCalendar(.ics) 생성 — 애플/삼성/구글 캘린더 공통 포맷.
// 파일을 열면 OS가 "캘린더에 추가"를 띄운다(모바일 포함). 별도 벤더 API 불필요.

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (s: string) => s.replaceAll('-', '');
function nextDayYmd(s: string): string {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d + 1);
  return `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}`;
}
function esc(s: string): string {
  return s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
}
// KST 날짜+시간 → UTC 스탬프(YYYYMMDDTHHMMSSZ)
function kstToUtcStamp(date: string, time: string): string {
  const dt = new Date(`${date}T${time.slice(0, 5)}:00+09:00`);
  return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`;
}

export interface IcsEvent {
  uid: string;
  start: string;        // 'YYYY-MM-DD'
  end?: string;         // 'YYYY-MM-DD' (기간 종료일, 포함). 없으면 당일
  title: string;
  url?: string;
  desc?: string;
  startTime?: string;   // 'HH:MM' — 지정 시 시간 일정(종일 아님)
  endTime?: string;
}

export function buildIcs(events: IcsEvent[]): string {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//odapnote//exam//KO', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    L.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`);
    if (e.startTime) {
      L.push(`DTSTART:${kstToUtcStamp(e.start, e.startTime)}`, `DTEND:${kstToUtcStamp(e.start, e.endTime || e.startTime)}`);
    } else {
      L.push(`DTSTART;VALUE=DATE:${ymd(e.start)}`, `DTEND;VALUE=DATE:${nextDayYmd(e.end || e.start)}`); // 종료일 배타적 → +1일
    }
    L.push(`SUMMARY:${esc(e.title)}`);
    if (e.desc) L.push(`DESCRIPTION:${esc(e.desc)}`);
    if (e.url) L.push(`URL:${e.url}`);
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.join('\r\n');
}

export function downloadIcs(filename: string, events: IcsEvent[]) {
  if (events.length === 0) return;
  const blob = new Blob([buildIcs(events)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
