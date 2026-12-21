// 오늘의 복습 개수 (홈 '오늘의 복습' 줄과 플랜 일간 복습 카드가 같은 숫자를 보여 주도록 한곳에서 계산)
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { pickReviewNotes } from '@/components/ProblemReview';

// 오늘의 복습 한 번에 나오는 분량 (TodayReview가 실제로 내는 개수와 같아야 해요)
export const PROBLEM_LIMIT = 5;
export const WORD_LIMIT = 20;
export const SENT_LIMIT = 10;
export const GRAMMAR_COUNT = 6;

const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const dayStartIso = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };

// 복습할 때가 된 항목 수 (오늘 0시 전에 마지막으로 봤거나 한 번도 안 본 것). 목록을 받아 세면 1000개에서 잘려서 정확한 개수를 따로 세요.
export async function countDue(uid: string, table: 'vocabulary' | 'sentences'): Promise<number> {
  const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true })
    .eq('user_id', uid).eq('learned', false).or(`reviewed_at.is.null,reviewed_at.lt.${dayStartIso()}`);
  return error ? 0 : count || 0;
}

export interface ReviewBase { problem: number; vocab: number; sent: number; grammar: number; total: number; sub: string }
export interface ReviewCounts extends ReviewBase { vocabBacklog: number; sentBacklog: number }
// 홈 '오늘의 복습' · 학습 허브 · 플랜 일간 복습 카드가 모두 같은 숫자(= 복습 시작하면 실제로 나오는 개수)를 보여 줘요.
export async function loadReviewCounts(uid: string, notes: Note[]): Promise<ReviewCounts> {
  const [vDue, sDue] = await Promise.all([countDue(uid, 'vocabulary'), countDue(uid, 'sentences')]);
  let grammarDone = false;
  try { grammarDone = !!localStorage.getItem(`kkojib_gox_done_${uid}_${kstToday()}`); } catch { /* ignore */ }
  const gWrong = notes.filter((n) => n.area === '문법' && n.subject !== 'math' && !(n as { understood_at?: string | null }).understood_at && !n.corrected_at).length;
  const p = pickReviewNotes(notes, PROBLEM_LIMIT).length;
  const r = reviewSummary(p, Math.min(WORD_LIMIT, vDue), Math.min(SENT_LIMIT, sDue), grammarDone ? 0 : Math.min(GRAMMAR_COUNT, gWrong)); // 문법 = 틀린 문법 문제 개념 요약
  return { ...r, vocabBacklog: vDue, sentBacklog: sDue };
}
export function reviewSummary(problem: number, vocab: number, sent: number, grammar: number): ReviewBase {
  const total = problem + vocab + sent + grammar;
  const sub = total === 0 ? '오늘 복습할 건 다 했어요'
    : [vocab ? `단어 ${vocab}` : '', sent ? `구문 ${sent}` : '', grammar ? `문법 ${grammar}` : '', problem ? `오답 ${problem}` : ''].filter(Boolean).join(' · ');
  return { problem, vocab, sent, grammar, total, sub };
}
