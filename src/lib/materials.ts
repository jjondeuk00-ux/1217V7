// 학습 자료(교재·단어장) 등록 + 플랜 자동배정.
// 인강 등록(PlanTab의 CurriculumView)과 같은 user_courses/assignments 구조를 재사용하되,
// user_courses.kind = 'book' | 'vocab' 로 자료 종류를 구분한다. (plan 통합을 위해 assignments.kind 는 'lecture' 로 둔다)
// PlanTab.tsx 는 건드리지 않는다 — distributeCourse 로직을 여기에 자체 포함.
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types';

export type MaterialKind = 'book' | 'vocab';

export interface MaterialInput {
  title: string;
  subjectArea: string;      // 독해 | 문법 | 어휘 | 논리 | 수학 | 기타
  kind: MaterialKind;       // 교재 | 단어장
  unitLabel: string;        // 단원 | 페이지 | 문제 | 단어
  total: number;            // 총량 (총 단원/페이지/문제/단어 수)
  dailyTarget: number | null; // 하루 목표 (단위/일)
  startDate: string;        // YYYY-MM-DD (빈 문자열이면 자동배정 생략)
  endDate: string;
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function pickEvenly<T>(pool: T[], n: number): T[] {
  if (n >= pool.length) return [...pool];
  if (n <= 0) return [];
  const out: T[] = [];
  const step = pool.length / n;
  for (let i = 0; i < n; i++) out.push(pool[Math.min(pool.length - 1, Math.floor(i * step + step / 2))]);
  return out;
}

/** 시작~종료일 + 총량 → 날짜별 할 일 분배 (PlanTab distributeCourse 의 자료 일반화 버전) */
function distribute(
  title: string, startIso: string, endIso: string, total: number, weekly: number | null, unit: string, verb: string,
): { due_date: string; title: string; detail: string }[] {
  if (!startIso || !endIso || !total || endIso < startIso) return [];
  const dates: string[] = [];
  for (let d = startIso; d <= endIso; d = addDays(d, 1)) dates.push(d);
  const weeks: string[][] = [];
  let cur: string[] = [];
  for (const d of dates) {
    const wd = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // 월=0
    if (wd === 0 && cur.length) { weeks.push(cur); cur = []; }
    cur.push(d);
  }
  if (cur.length) weeks.push(cur);
  const perWeek = weekly && weekly > 0 ? weekly : Math.ceil(total / weeks.length);
  const rows: { due_date: string; title: string; detail: string }[] = [];
  let n = 1;
  for (const wk of weeks) {
    if (n > total) break;
    const weekAmt = Math.min(perWeek, total - n + 1);
    if (weekAmt <= 0) continue;
    const weekdays = wk.filter((x) => { const g = new Date(x + 'T00:00:00Z').getUTCDay(); return g >= 1 && g <= 5; });
    const pool = weekdays.length ? weekdays : wk;
    const sessions = Math.min(weekAmt, pool.length);
    const chosen = pickEvenly(pool, sessions);
    const base = Math.floor(weekAmt / sessions);
    let extra = weekAmt - base * sessions;
    for (const day of chosen) {
      if (n > total) break;
      let cnt = base + (extra > 0 ? 1 : 0); if (extra > 0) extra--;
      cnt = Math.min(cnt, total - n + 1);
      if (cnt <= 0) continue;
      const a = n, b = n + cnt - 1;
      rows.push({
        due_date: day,
        title: `${title} ${a === b ? `${a}${unit}` : `${a}~${b}${unit}`}`,
        detail: `${cnt}${unit} ${verb}`,
      });
      n += cnt;
    }
  }
  return rows;
}

/** 자료 등록 → user_courses insert (+ 기간 지정 시 assignments 자동배정). returns 생성된 할 일 개수 */
export async function registerMaterial(profile: Profile, input: MaterialInput): Promise<{ courseId: string | null; assigned: number }> {
  const weekly = input.dailyTarget && input.dailyTarget > 0 ? input.dailyTarget * 5 : null; // 하루목표 → 주당(평일 5일)
  const { data: course, error } = await supabase
    .from('user_courses')
    .insert({
      user_id: profile.id,
      title: input.title.trim(),
      subject_area: input.subjectArea,
      total_lectures: input.total,
      weekly_target: weekly,
      done_lectures: 0,
      kind: input.kind,
      unit_label: input.unitLabel,
    })
    .select('id')
    .single();
  if (error) throw error;

  let assigned = 0;
  if (input.startDate && input.endDate && input.total) {
    const verb = input.kind === 'vocab' ? '암기' : '학습';
    const rows = distribute(input.title.trim(), input.startDate, input.endDate, input.total, weekly, input.unitLabel, verb);
    if (rows.length) {
      const { error: aErr } = await supabase.from('assignments').insert(
        rows.map((r) => ({
          group_code: profile.group_code || '', owner_id: profile.id, created_by: profile.id,
          title: r.title, detail: r.detail, start_date: null, due_date: r.due_date,
          all_day: true, start_time: null, end_time: null, kind: 'lecture', status: 'todo', done: false,
        })),
      );
      if (!aErr) assigned = rows.length;
    }
  }
  return { courseId: course?.id ?? null, assigned };
}

export async function bumpMaterialDone(id: string, total: number | null, done: number, delta: number): Promise<void> {
  const next = Math.max(0, Math.min(total || 9999, done + delta));
  await supabase.from('user_courses').update({ done_lectures: next, updated_at: new Date().toISOString() }).eq('id', id);
}

export async function deleteMaterial(id: string): Promise<void> {
  await supabase.from('user_courses').delete().eq('id', id);
}
