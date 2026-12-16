// 플랜 탭 공용 타입·날짜 유틸·배정 로직 (피그마 WF 31~48)
import { supabase } from '@/lib/supabase';

export type Kind = 'lecture' | 'exam' | 'custom';

// assignments 테이블 (기존 칼럼만 사용)
export interface Assignment {
  id: string;
  title: string;
  detail: string | null;
  due_date: string | null;
  start_date: string | null;
  kind: string | null;
  done: boolean | null;
  status: string | null;
  progress: string | null;
  owner_id: string | null;
}
// user_courses 테이블
export interface Course {
  id: string;
  title: string;
  subject_area: string | null;
  total_lectures: number | null;
  done_lectures: number;
  weekly_target: number | null;
  kind?: string | null; // lecture | book | vocab
  unit_label?: string | null;
}
export type PlanProfile = { id?: string; group_code?: string; target_school?: string } | null;

// --- KST 날짜 유틸 ---
export const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const todayIso = () => isoOf(kstNow());
export const addDays = (iso: string, n: number) => isoOf(new Date(new Date(iso + 'T00:00:00Z').getTime() + n * 86400000));
export const WD = ['일', '월', '화', '수', '목', '금', '토'];
export const dowOf = (iso: string) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()];
export const mdOf = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;
export const slashMd = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
export const mondayOf = (iso: string) => addDays(iso, -((new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7));
export const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 86400000);

export const kindOf = (k: string | null): Kind => (k === 'lecture' || k === 'exam' || k === 'custom' ? k : 'custom');
export const KIND_TAG: Record<Kind, [string, string, string]> = {
  lecture: ['인강', '#f1ecfa', '#734db8'],
  exam: ['기출', '#f1ecfa', '#734db8'],
  custom: ['할 일', '#f1ecfa', '#4b2c83'],
};

export const unitOf = (c: Course) => c.unit_label || (c.kind === 'vocab' ? '일' : c.kind === 'book' ? '단원' : '강');

// "독해 인강 13~15강" → { base: '독해 인강', a: 13, b: 15 }
const RANGE_RE = /\s*(\d+)(?:~(\d+))?(강|단원|페이지|문제|단어|일)$/;
export function parseRange(title: string): { base: string; a: number; b: number; unit: string } | null {
  const m = title.match(RANGE_RE);
  if (!m) return null;
  const a = Number(m[1]); const b = m[2] ? Number(m[2]) : a;
  return { base: title.slice(0, m.index).trim(), a, b, unit: m[3] };
}

function pickEvenly<T>(arr: T[], n: number): T[] {
  if (n >= arr.length) return arr;
  const out: T[] = []; const step = arr.length / n;
  for (let i = 0; i < n; i++) out.push(arr[Math.floor(i * step)]);
  return out;
}

export interface PlanRow { due_date: string; title: string; detail: string }

// 한 주(날짜 배열)에 lecture a..(a+cnt-1)을 평일 위주로 나눠 담기
function fillWeek(rows: PlanRow[], title: string, unit: string, wk: string[], from: number, cnt: number) {
  const weekdays = wk.filter((x) => { const g = new Date(x + 'T00:00:00Z').getUTCDay(); return g >= 1 && g <= 5; });
  const pool = weekdays.length ? weekdays : wk;
  const sessions = Math.min(cnt, pool.length);
  if (!sessions) return 0;
  const chosen = pickEvenly(pool, sessions);
  const base = Math.floor(cnt / sessions);
  let extra = cnt - base * sessions;
  let lec = from;
  for (const day of chosen) {
    let n = base + (extra > 0 ? 1 : 0); if (extra > 0) extra--;
    if (n <= 0) continue;
    const a = lec, b = lec + n - 1;
    rows.push({ due_date: day, title: `${title} ${a === b ? `${a}${unit}` : `${a}~${b}${unit}`}`, detail: unit === "강" ? `${n}강 수강` : `${n}${unit}` });
    lec += n;
  }
  return lec - from;
}

// 시작~종료일에 맞춰 총 강수를 주/요일로 분배
export function distributeCourse(title: string, startIso: string, endIso: string, total: number, weekly: number | null, unit = '강', fromLec = 1): PlanRow[] {
  if (!startIso || !endIso || !total || endIso < startIso || fromLec > total) return [];
  const weeks: string[][] = [];
  let cur: string[] = [];
  for (let d = startIso; d <= endIso; d = addDays(d, 1)) {
    const wd = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
    if (wd === 0 && cur.length) { weeks.push(cur); cur = []; }
    cur.push(d);
  }
  if (cur.length) weeks.push(cur);
  const left = total - fromLec + 1;
  const perWeek = weekly && weekly > 0 ? weekly : Math.ceil(left / weeks.length);
  const rows: PlanRow[] = [];
  let lec = fromLec;
  for (const wk of weeks) {
    if (lec > total) break;
    lec += fillWeek(rows, title, unit, wk, lec, Math.min(perWeek, total - lec + 1));
  }
  return rows;
}

// 주당 N강 속도로 fromIso부터 끝날 때까지 분배 (주차별 계획 WF 48)
export function distributeByWeekly(title: string, fromIso: string, fromLec: number, total: number, perWeek: number, unit = '강'): PlanRow[] {
  const rows: PlanRow[] = [];
  if (!perWeek || fromLec > total) return rows;
  let lec = fromLec;
  let mon = mondayOf(fromIso);
  for (let guard = 0; lec <= total && guard < 104; guard++) {
    const wk = Array.from({ length: 7 }, (_, i) => addDays(mon, i)).filter((d) => d >= fromIso);
    lec += fillWeek(rows, title, unit, wk, lec, Math.min(perWeek, total - lec + 1));
    mon = addDays(mon, 7);
  }
  return rows;
}

// 강좌별 강의 할 일 (제목이 "<강좌명> N강" 형태)
export const courseTasks = (c: Course, tasks: Assignment[]) =>
  tasks.filter((t) => t.kind === 'lecture' && t.due_date && parseRange(t.title)?.base === c.title)
    .sort((a, b) => ((a.due_date || '') < (b.due_date || '') ? -1 : 1));

// 이미 배정된 마지막 강 번호
export function lastAssigned(c: Course, tasks: Assignment[]) {
  let m = 0;
  for (const t of courseTasks(c, tasks)) { const r = parseRange(t.title); if (r && r.b > m) m = r.b; }
  return m;
}

export interface WeekRow { week: number; monday: string; sunday: string; a: number; b: number; done: number; total: number; lecDone: number; lecTotal: number }
// 배정된 강의 할 일을 주차(월~일)로 묶기
export function courseWeeks(c: Course, tasks: Assignment[]): WeekRow[] {
  const map = new Map<string, Assignment[]>();
  for (const t of courseTasks(c, tasks)) {
    const mon = mondayOf(t.due_date as string);
    if (!map.has(mon)) map.set(mon, []);
    map.get(mon)!.push(t);
  }
  return [...map.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([monday, ts], i) => {
    let a = Infinity, b = 0, lecDone = 0, lecTotal = 0;
    for (const t of ts) {
      const r = parseRange(t.title); if (!r) continue;
      a = Math.min(a, r.a); b = Math.max(b, r.b);
      const n = r.b - r.a + 1; lecTotal += n; if (t.done) lecDone += n;
    }
    return { week: i + 1, monday, sunday: addDays(monday, 6), a: a === Infinity ? 0 : a, b, done: ts.filter((t) => t.done).length, total: ts.length, lecDone, lecTotal };
  });
}

// assignments에 개인 할 일 넣기
export async function insertTasks(profile: PlanProfile, rows: { title: string; detail: string | null; due_date: string; kind: Kind }[]) {
  if (!profile?.id || !rows.length) return { error: 'no rows' };
  const { error } = await supabase.from('assignments').insert(rows.map((r) => ({
    group_code: profile.group_code || '', owner_id: profile.id, created_by: profile.id,
    title: r.title, detail: r.detail, start_date: null, due_date: r.due_date,
    all_day: true, start_time: null, end_time: null, kind: r.kind, status: 'todo', done: false,
  })));
  return { error: error ? error.message : null };
}

// 학교명 비교용 (한양대학교 / 한양대 → 한양)
export const normSchool = (s: string) => (s || '').replace(/\s/g, '').replace(/(여자)?대학교$/, '').replace(/대학$/, '').replace(/대$/, '');

// 보강일 (WF 32) — 로컬 저장
export const MAKEUP_KEY = 'kkojib_makeup_day';
export const getMakeupDay = () => { try { return localStorage.getItem(MAKEUP_KEY) || '일'; } catch { return '일'; } };
export const makeupDateFrom = (today: string, day: string) => {
  const mon = mondayOf(today);
  const idx = ['월', '화', '수', '목', '금', '토', '일'].indexOf(day);
  const d = addDays(mon, idx < 0 ? 6 : idx);
  return d < today ? addDays(d, 7) : d;
};
