import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { EmptyState } from '@/components/EmptyState';
import { ProblemReview, pickReviewNotes } from '@/components/ProblemReview';
import { WordDrill } from '@/components/WordDrill';
import { SyntaxDrill } from '@/components/SyntaxDrill';
import { GrammarReview } from '@/components/GrammarReview';
import { ProgressBar, PrimaryButton, Loading } from '@/components/ReviewUI';
import { loadReviewStreak, awardReviewOnce, dueToday, type ReviewStreak } from '@/lib/reviewStats';
import { BookOpen, PencilLine, FileText, Check, Bell } from 'lucide-react';
import { ReviewReminderSheet, loadRemindHour } from '@/components/ReviewReminder';

// 오늘의 복습 (피그마 WF 09 · 분리형) — 홈의 '오늘의 복습' 미션이 여는 화면.
//  문제 복습: 틀렸던 문제 다시 풀기(최대 5문항)
//  단어 · 구문 · 문법 복습: 각각 따로 시작
//  틀린 단어·구문은 다음 날 다시, 맞힌 건 졸업.
//  포도알: 문제·단어·구문 복습을 하나 끝내면 +1(하루 1번, award_review_points 'mission_review'),
//          문법 O/X는 기존처럼 자체 +1('mission_grammar').
// 한 번에 나오는 분량은 홈·학습 허브·플랜 숫자와 같도록 reviewCounts에서 같이 써요
import { PROBLEM_LIMIT, WORD_LIMIT, SENT_LIMIT, GRAMMAR_COUNT } from '@/lib/reviewCounts';
type View = 'home' | 'problem' | 'word' | 'syntax' | 'grammar';

const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

export function TodayReview({ notes: notesProp, onDrill }: { notes?: Note[]; onDrill?: (inDrill: boolean) => void } = {}) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [view, setView] = useState<View>('home');
  // 세부 복습(문제·단어·구문·문법) 중인지 부모(홈)에 알려서 '‹ 오늘의 복습' 머리를 숨겨요
  useEffect(() => { onDrill?.(view !== 'home'); return () => onDrill?.(false); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Note[]>(notesProp || []);
  const [problems, setProblems] = useState<Note[]>([]);
  const [words, setWords] = useState(0);
  const [wordsWrong, setWordsWrong] = useState(0);
  const [sents, setSents] = useState(0);
  const [grammarPts, setGrammarPts] = useState(0);
  const [grammarDone, setGrammarDone] = useState(false);
  const [streak, setStreak] = useState<ReviewStreak | null>(null);
  const [toast, setToast] = useState('');
  const [askRemind, setAskRemind] = useState(false);

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    const [nq, vq, sq, gq, st] = await Promise.all([
      notesProp
        ? Promise.resolve({ data: notesProp })
        : supabase.from('notes').select('*').eq('user_id', uid).eq('pass', false).order('created_at', { ascending: true }).limit(300),
      supabase.from('vocabulary').select('reviewed_at, wrong_count').eq('user_id', uid).eq('learned', false).limit(400),
      supabase.from('sentences').select('reviewed_at').eq('user_id', uid).eq('learned', false).limit(400),
      supabase.rpc('grammar_for_me'),
      loadReviewStreak(uid),
    ]);
    const ns = ((nq.data || []) as Note[]);
    setNotes(ns);
    setProblems(pickReviewNotes(ns, PROBLEM_LIMIT));
    const vDue = ((vq.data || []) as { reviewed_at: string | null; wrong_count: number }[]).filter(r => dueToday(r.reviewed_at));
    setWords(Math.min(WORD_LIMIT, vDue.length));
    setWordsWrong(vDue.filter(r => (r.wrong_count || 0) > 0).length);
    setSents(Math.min(SENT_LIMIT, ((sq.data || []) as { reviewed_at: string | null }[]).filter(r => dueToday(r.reviewed_at)).length));
    const gConcept = ((gq.data || []) as { learned?: boolean }[]).filter(g => !g.learned).length;
    const gWrong = ns.filter(n => n.area === '문법' && n.subject !== 'math' && !(n as { understood_at?: string | null }).understood_at && !n.corrected_at).length;
    setGrammarPts(gWrong); // 문법 복습 = 틀린 문법 문제 속 개념 요약 (문법노트 개념 수는 세지 않아요)
    void gConcept;
    try { setGrammarDone(!!localStorage.getItem(`kkojib_gox_done_${uid}_${kstToday()}`)); } catch { setGrammarDone(false); }
    setStreak(st);
    setLoading(false);
  }, [uid, notesProp]);
  useEffect(() => { load(); }, [load]);

  // 복습 하나를 끝내면 포도알 +1 (오늘 아직 안 받았을 때만)
  async function finish(didSomething: boolean) {
    if (didSomething && uid) {
      const r = await awardReviewOnce(uid);
      if (r.awarded) setToast(`복습 완료! 포도알 +1${r.total != null ? ` · 모은 포도알 ${r.total}개` : ''}`);
      // 처음 복습을 마치면 한 번만 '복습 알림 받기'(WF 76)를 물어봐요
      const key = `kkojib_remind_asked_${uid}`;
      let asked = true; try { asked = !!localStorage.getItem(key); } catch { /* */ }
      if (!asked) {
        const h = await loadRemindHour(uid);
        try { localStorage.setItem(key, '1'); } catch { /* */ }
        if (h === null) setAskRemind(true);
      }
    }
    setView('home');
    load();
  }
  const back = () => { setView('home'); load(); };

  if (view === 'problem') {
    return <ProblemReview notes={problems} onBack={back} finishLabel="단어·구문·문법 복습으로 넘어가기" onFinish={s => finish(s.done > 0)} />;
  }
  if (view === 'word') return <WordDrill onBack={back} limit={WORD_LIMIT} onFinish={s => finish(s.done > 0)} />;
  if (view === 'syntax') return <SyntaxDrill onBack={back} limit={SENT_LIMIT} onFinish={s => finish(s.done > 0)} />;
  if (view === 'grammar') {
    return <GrammarReview notes={notes.filter(n => n.area === '문법')} count={6} onBack={back} onDone={back} doneLabel="오늘의 복습으로 돌아가기" />;
  }

  if (loading) return <Loading text="오늘의 복습을 준비하고 있어요" />;

  const areaCounts: Record<string, number> = {};
  for (const n of problems) areaCounts[n.area] = (areaCounts[n.area] || 0) + 1;
  const grammarN = grammarPts > 0 && !grammarDone ? Math.min(GRAMMAR_COUNT, grammarPts) : 0;
  const etcTotal = words + sents + grammarN;
  const nothing = problems.length === 0 && etcTotal === 0;

  const rows = [
    { id: 'word' as const, n: words, title: '단어', icon: BookOpen, sub: `뜻 입력 · 말하기${wordsWrong ? ` · 틀렸던 단어 ${Math.min(wordsWrong, words)}개` : ''}`, done: false },
    { id: 'syntax' as const, n: sents, title: '구문', icon: PencilLine, sub: '해석을 쓰면 구조를 짚어 드려요', done: false },
    { id: 'grammar' as const, n: grammarN, title: '문법', icon: FileText, sub: '틀린 문제 속 문법 개념 요약', done: grammarDone },
  ];

  return (
    <div className="space-y-3.5">
      {askRemind && <ReviewReminderSheet initial={null} onClose={() => setAskRemind(false)} />}
      <div className="flex items-start gap-3 px-0.5">
        <p className="flex-1 text-caption text-neutral-600 leading-relaxed">맞힌 건 졸업하고, 틀린 건 맞힐 때까지 다음 날 다시 보여 드려요</p>
        <button type="button" onClick={() => setAskRemind(true)} aria-label="복습 알림 시간 설정" className="shrink-0 -mt-1 inline-flex items-center gap-1 h-9 px-3 rounded-control bg-paper border border-primary-100 text-micro font-bold text-primary-600"><Bell size={15} /> 알림</button>
      </div>

      {streak && (
        <div className="px-0.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-caption font-bold text-neutral-800">이번 주 복습 {streak.weekDays}일 / 7일</span>
            {streak.streak > 0 && <span className="text-caption font-bold text-primary-600">{streak.streak}일 연속</span>}
          </div>
          <ProgressBar value={streak.weekDays} total={7} />
        </div>
      )}

      {toast && (
        <div className="rounded-2xl bg-success-soft px-4 py-3 flex items-center gap-2">
          <Check size={16} className="text-success" />
          <p className="text-caption font-bold text-success">{toast}</p>
        </div>
      )}

      {nothing ? (
        <div className="rounded-card bg-paper">
          <EmptyState title="오늘 복습할 게 없어요" desc="틀린 문제·모르는 단어·막힌 문장을 오답노트에 남기면 다음 날 여기서 복습해요." />
        </div>
      ) : (
        <>
          {/* 문제 복습 */}
          <div>
            <p className="text-body font-bold text-neutral-800 mb-2 px-0.5">문제 복습 · {problems.length}문항</p>
            {problems.length > 0 ? (
              <div className="rounded-card bg-paper p-4">
                <p className="text-caption text-neutral-600">틀렸던 문제를 다시 풀고, 생각이 바로잡혔는지 확인해요</p>
                <div className="flex gap-1 mt-3 p-1 rounded-control bg-primary-200">
                  {['어휘', '논리', '문법', '독해'].filter(a => areaCounts[a]).map(a => (
                    <span key={a} className="text-micro font-medium rounded-control px-3 py-1.5 text-neutral-600">{a} {areaCounts[a]}</span>
                  ))}
                </div>
                <PrimaryButton className="mt-3" onClick={() => setView('problem')}>문제 복습 시작</PrimaryButton>
              </div>
            ) : (
              <div className="rounded-card bg-paper p-4 text-caption text-neutral-600">다시 풀 문제가 없어요.</div>
            )}
          </div>

          {/* ② 단어 · 구문 · 문법 */}
          <div>
            <p className="text-body font-bold text-neutral-800 mb-2 px-0.5">단어 · 구문 · 문법 복습 · {etcTotal}개</p>
            <div className="rounded-card bg-paper">
              {rows.map((r, i) => {
                const Icon = r.icon;
                const off = r.n === 0 && !r.done;
                return (
                  <button key={r.id} onClick={() => setView(r.id)} disabled={off}
                    className={`w-full flex items-center gap-3 px-4 py-3.5 text-left disabled:opacity-60 ${i > 0 ? 'border-t border-line' : ''}`}>
                    <span className="shrink-0 w-10 h-10 rounded-xl bg-primary-100 flex items-center justify-center"><Icon size={19} className="text-primary-600" /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-section font-bold text-neutral-900">{r.title} {r.n}</span>
                      <span className="block text-caption text-neutral-600 truncate">{r.done ? '오늘 복습을 마쳤어요' : r.n === 0 ? '오늘은 복습할 게 없어요' : r.sub}</span>
                    </span>
                    <span className={`shrink-0 text-caption font-bold ${r.n === 0 ? 'text-neutral-500' : 'text-primary-600'}`}>{r.done ? '결과' : r.n === 0 ? '완료' : '시작'}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-micro text-neutral-500 px-0.5">채점 기준: 단어는 핵심 뜻만 맞으면 정답</p>
        </>
      )}
    </div>
  );
}
