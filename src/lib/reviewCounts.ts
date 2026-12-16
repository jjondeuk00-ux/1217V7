// 오늘의 복습 개수 (홈 '오늘의 복습' 줄과 플랜 일간 복습 카드가 같은 숫자를 보여 주도록 한곳에서 계산)
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { pickReviewNotes } from '@/components/ProblemReview';

export interface ReviewCounts { problem: number; vocab: number; sent: number; grammar: number; total: number; sub: string }
export async function loadReviewCounts(uid: string, notes: Note[]): Promise<ReviewCounts> {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const due = (r: string | null) => !r || new Date(r).getTime() < start.getTime();
  const [vocab, sent, gram] = await Promise.all([
    supabase.from('vocabulary').select('reviewed_at').eq('user_id', uid).eq('learned', false).limit(400),
    supabase.from('sentences').select('reviewed_at').eq('user_id', uid).eq('learned', false).limit(400),
    supabase.rpc('grammar_for_me'),
  ]);
  const v = ((vocab.data || []) as { reviewed_at: string | null }[]).filter((r) => due(r.reviewed_at)).length;
  const s = Math.min(10, ((sent.data || []) as { reviewed_at: string | null }[]).filter((r) => due(r.reviewed_at)).length);
  const gConcept = ((gram.data || []) as { learned: boolean }[]).filter((g) => !g.learned).length;
  const gWrong = notes.filter((n) => n.area === '문법' && !(n as { understood_at?: string | null }).understood_at && !n.corrected_at).length;
  const p = pickReviewNotes(notes, 5).length;
  void gConcept;
  return reviewSummary(p, v, s, gWrong); // 문법 = 틀린 문법 문제 개념 요약
}
export function reviewSummary(problem: number, vocab: number, sent: number, grammar: number): ReviewCounts {
  const total = problem + vocab + sent + grammar;
  const sub = total === 0 ? '오늘 복습할 건 다 했어요'
    : [problem ? `문제 ${problem}` : '', vocab ? `단어 ${vocab}` : '', sent ? `구문 ${sent}` : '', grammar ? `문법 ${grammar}` : ''].filter(Boolean).join(' · ');
  return { problem, vocab, sent, grammar, total, sub };
}
