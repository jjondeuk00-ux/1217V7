import { supabase } from '@/lib/supabase';

// 기출단어 간격 반복: 단계별 다음 복습까지 일수
export const SRS_STEPS = [1, 3, 7, 14, 30];
const DAY = 24 * 60 * 60 * 1000;

export interface Progress {
  word_key: string; word: string; ko: string; school: string | null; school_label: string | null; year: number | null;
  status: 'known' | 'unknown'; stage: number; due_at: string; reviewed_at: string | null; review_count: number; wrong_count: number;
}
export const wordKey = (w: string) => w.trim().toLowerCase();
const after = (days: number) => new Date(Date.now() + days * DAY).toISOString();

export async function loadProgress(): Promise<Map<string, Progress>> {
  const out = new Map<string, Progress>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('exam_vocab_progress').select('*').range(from, from + PAGE - 1);
    if (error || !data?.length) break;
    for (const r of data as Progress[]) out.set(r.word_key, r);
    if (data.length < PAGE) break;
  }
  return out;
}

// 목록에서 외움/모름 체크: 모름 → 오늘 바로 복습 대상, 외움 → 14일 뒤 확인 복습
export async function markWord(
  w: { word: string; ko: string; school: string; school_label: string; year: number },
  status: 'known' | 'unknown', prev?: Progress,
): Promise<Progress> {
  const row: Progress = {
    word_key: wordKey(w.word), word: w.word.trim(), ko: w.ko, school: w.school, school_label: w.school_label, year: w.year,
    status,
    stage: status === 'known' ? 3 : 0,
    due_at: status === 'known' ? after(SRS_STEPS[3]) : new Date().toISOString(),
    reviewed_at: prev?.reviewed_at ?? null,
    review_count: prev?.review_count ?? 0,
    wrong_count: (prev?.wrong_count ?? 0) + (status === 'unknown' ? 1 : 0),
  };
  await supabase.from('exam_vocab_progress').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'user_id,word_key' });
  return row;
}

export async function unmarkWord(key: string) {
  await supabase.from('exam_vocab_progress').delete().eq('word_key', key);
}

// 복습 카드 채점: 외웠어 → 다음 단계로(간격 늘림), 아직 → 처음 단계(내일 다시)
export async function gradeReview(p: Progress, remembered: boolean): Promise<Progress> {
  const stage = remembered ? Math.min(p.stage + 1, SRS_STEPS.length - 1) : 0;
  const next: Progress = {
    ...p,
    stage,
    status: remembered && stage >= 3 ? 'known' : remembered ? p.status : 'unknown',
    due_at: after(remembered ? SRS_STEPS[stage] : SRS_STEPS[0]),
    reviewed_at: new Date().toISOString(),
    review_count: p.review_count + 1,
    wrong_count: p.wrong_count + (remembered ? 0 : 1),
  };
  await supabase.from('exam_vocab_progress').update({
    stage: next.stage, status: next.status, due_at: next.due_at, reviewed_at: next.reviewed_at,
    review_count: next.review_count, wrong_count: next.wrong_count, updated_at: new Date().toISOString(),
  }).eq('word_key', p.word_key);
  return next;
}

export function dueLabel(p: Progress): string {
  const d = Math.ceil((new Date(p.due_at).getTime() - Date.now()) / DAY);
  return d <= 0 ? '오늘 복습' : `D-${d}`;
}
