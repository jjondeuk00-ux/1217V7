import { useEffect, useState } from 'react';
import { FileText, PencilLine, BookMarked, BookText, Sigma, MessageCircleQuestion, ChevronRight } from 'lucide-react';
import type { Note } from '@/types';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { CountUp } from '@/components/CommonControls';

// 학습 탭의 하위 화면. 'syntax'·'grammar'는 복습노트 안에서도 열려요. 'status' = 맞춤 학습 리포트.
export type LearnView = 'hub' | 'exam' | 'note' | 'review' | 'word' | 'formula' | 'board' | 'syntax' | 'grammar' | 'status';

// 피그마 v2 · WF 26 학습 허브: 위 숫자 3개 + 추천 순서 + 6개 카드(기출분석·오답노트·복습노트·단어장·공식·질문게시판)
export function LearnHub({ onOpen, notes }: { onOpen: (v: LearnView) => void; notes?: Note[] }) {
  const { profile } = useAuth();
  const [vocabDue, setVocabDue] = useState<number | null>(null);
  const [reviewDue, setReviewDue] = useState<number | null>(null);
  const [vocabAll, setVocabAll] = useState<number | null>(null);
  const [formulas, setFormulas] = useState<number | null>(null);
  const [lastExam, setLastExam] = useState<number | null>(null);
  const [newAnswers, setNewAnswers] = useState(0);
  const unreviewed = (notes || []).filter((n) => !(n as { understood_at?: string | null }).understood_at).length;

  useEffect(() => {
    if (!profile?.id) return;
    const uid = profile.id;
    (async () => {
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const due = (r: string | null) => !r || new Date(r).getTime() < start.getTime();
      const [v, s, va, f, ex, na] = await Promise.all([
        supabase.from('vocabulary').select('reviewed_at').eq('user_id', uid).eq('learned', false).limit(1000),
        supabase.from('sentences').select('reviewed_at').eq('user_id', uid).eq('learned', false).limit(1000),
        supabase.from('vocabulary').select('id', { count: 'exact', head: true }).eq('user_id', uid),
        supabase.from('formulas').select('id', { count: 'exact', head: true }).eq('user_id', uid),
        supabase.from('my_exams').select('correct, total').eq('user_id', uid).order('created_at', { ascending: false }).limit(1),
        supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('type', 'comment').eq('read', false),
      ]);
      const vd = ((v.data || []) as { reviewed_at: string | null }[]).filter((r) => due(r.reviewed_at)).length;
      const sd = ((s.data || []) as { reviewed_at: string | null }[]).filter((r) => due(r.reviewed_at)).length;
      setVocabDue(vd); setReviewDue(vd + sd);
      setVocabAll(va.count ?? 0);
      if (!f.error) setFormulas(f.count ?? 0);
      const e = (ex.data as { correct: number; total: number }[] | null)?.[0];
      setLastExam(e && e.total ? Math.round((e.correct / e.total) * 100) : null);
      setNewAnswers(na.count ?? 0);
    })();
  }, [profile?.id]);

  const items: { view: LearnView; icon: typeof FileText; title: string; desc: string; badge?: string; badgeCls?: string; tint: string; fg: string }[] = [
    { view: 'exam', icon: FileText, title: '기출분석', desc: 'OMR체크 · 자동채점 · 맞춤분석 · 학교별 분석', badge: lastExam != null ? `최근 ${lastExam}점` : undefined, badgeCls: 'bg-primary-100 text-primary-600', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'note', icon: PencilLine, title: '오답노트', desc: '내가 왜 틀렸는지 분석해보세요', badge: unreviewed ? `미복습 ${unreviewed}` : undefined, badgeCls: 'bg-danger-soft text-danger', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'review', icon: BookMarked, title: '복습노트', desc: '오늘의 복습 · 다시풀기', badge: reviewDue ? `오늘 ${reviewDue}` : undefined, badgeCls: 'bg-primary-100 text-primary-600', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'word', icon: BookText, title: '단어장', desc: '내 단어장 · 학교별 기출단어장', badge: vocabAll ? `${vocabAll.toLocaleString('ko-KR')}개` : undefined, badgeCls: 'bg-primary-100 text-primary-600', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'formula', icon: Sigma, title: '공식', desc: '수학 공식 · 가리고 암기', badge: formulas ? `${formulas}개` : undefined, badgeCls: 'bg-primary-100 text-primary-600', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'board', icon: MessageCircleQuestion, title: '질문게시판', desc: '모르는 문제를 올리면 AI와 멘토가 답해요', badge: newAnswers ? `새 답변 ${newAnswers}` : undefined, badgeCls: 'bg-danger-soft text-danger', tint: '#f1ecfa', fg: '#734db8' },
  ];

  const Stat = ({ v, l }: { v: string; l: string; c?: string }) => (
    <div className="flex-1 text-center">
      <p className="text-display font-bold tabular-nums text-neutral-900 leading-none">{/^\d+$/.test(v) ? <CountUp value={Number(v)} /> : v}</p>
      <p className="text-micro text-neutral-600 mt-1.5">{l}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="rounded-card bg-paper py-4 flex">
        <Stat v={String(unreviewed)} l="미복습 오답" />
        <Stat v={vocabDue != null ? String(vocabDue) : '–'} l="오늘 단어" />
        <Stat v={lastExam != null ? `${lastExam}점` : '–'} l="최근 기출" />
      </div>
      <p className="text-caption text-neutral-500 px-1 -mb-1">추천 순서는 기출풀이, 오답노트, 복습이에요</p>
      <div className="kk-stagger rounded-card border border-line bg-paper px-card shadow-card">
        {items.map((it, i) => {
          const Icon = it.icon;
          return (
            <button key={it.view} onClick={() => onOpen(it.view)} className={`w-full flex items-center gap-3.5 py-4 text-left ${i < items.length - 1 ? 'border-b border-line' : ''}`}>
              <span className="grid size-tile shrink-0 place-items-center rounded-control bg-primary-100 text-primary-700"><Icon size={20} strokeWidth={2} /></span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-2">
                  <span className="text-section font-bold text-neutral-900">{it.title}</span>
                  {it.badge && <span className={`px-2 py-[3px] rounded-lg text-micro font-bold ${it.badgeCls}`}>{it.badge}</span>}
                </span>
                <span className="block text-caption text-neutral-600 mt-1 truncate">{it.desc}</span>
              </span>
              <ChevronRight size={18} className="text-neutral-500 shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
