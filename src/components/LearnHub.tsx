import { useEffect, useState } from 'react';
import { FileText, PencilLine, BookMarked, BookText, Sigma, MessageCircleQuestion, ChevronRight } from 'lucide-react';
import type { Note } from '@/types';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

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
    { view: 'exam', icon: FileText, title: '기출분석', desc: 'OMR체크 · 자동채점 · 맞춤분석 · 학교별 분석', badge: lastExam != null ? `최근 ${lastExam}점` : undefined, badgeCls: 'bg-[#f1ecfa] text-[#734db8]', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'note', icon: PencilLine, title: '오답노트', desc: '내가 왜 틀렸는지 분석해보세요', badge: unreviewed ? `미복습 ${unreviewed}` : undefined, badgeCls: 'bg-[#fdf0f0] text-[#d65454]', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'review', icon: BookMarked, title: '복습노트', desc: '오늘의 복습 · 다시풀기', badge: reviewDue ? `오늘 ${reviewDue}` : undefined, badgeCls: 'bg-[#f1ecfa] text-[#734db8]', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'word', icon: BookText, title: '단어장', desc: '내 단어장 · 학교별 기출단어장', badge: vocabAll ? `${vocabAll.toLocaleString('ko-KR')}개` : undefined, badgeCls: 'bg-[#f1ecfa] text-[#734db8]', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'formula', icon: Sigma, title: '공식', desc: '수학 공식 · 가리고 암기', badge: formulas ? `${formulas}개` : undefined, badgeCls: 'bg-[#f1ecfa] text-[#734db8]', tint: '#f1ecfa', fg: '#734db8' },
    { view: 'board', icon: MessageCircleQuestion, title: '질문게시판', desc: '모르는 문제를 올리면 AI와 멘토가 답해요', badge: newAnswers ? `새 답변 ${newAnswers}` : undefined, badgeCls: 'bg-[#fdf0f0] text-[#d65454]', tint: '#f1ecfa', fg: '#734db8' },
  ];

  const Stat = ({ v, l }: { v: string; l: string; c?: string }) => (
    <div className="flex-1 text-center">
      <p className="text-[28px] font-bold tabular-nums text-[#1a1721] leading-none">{v}</p>
      <p className="text-[12px] text-[#6f6a80] mt-1.5">{l}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="rounded-[20px] bg-white py-4 flex">
        <Stat v={String(unreviewed)} l="미복습 오답" />
        <Stat v={vocabDue != null ? String(vocabDue) : '–'} l="오늘 단어" />
        <Stat v={lastExam != null ? `${lastExam}점` : '–'} l="최근 기출" />
      </div>
      <p className="text-[13px] text-[#8b859b] px-1 -mb-1">추천 순서는 기출풀이, 오답노트, 복습이에요</p>
      <div className="rounded-[20px] bg-white px-4">
        {items.map((it, i) => {
          const Icon = it.icon;
          return (
            <button key={it.view} onClick={() => onOpen(it.view)} className={`w-full flex items-center gap-3.5 py-4 text-left ${i < items.length - 1 ? 'border-b border-[#f0ebf7]' : ''}`}>
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: it.tint, color: it.fg }}><Icon size={20} strokeWidth={2} /></span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-2">
                  <span className="text-[16px] font-bold text-[#1a1721]">{it.title}</span>
                  {it.badge && <span className={`px-2 py-[3px] rounded-lg text-[11px] font-bold ${it.badgeCls}`}>{it.badge}</span>}
                </span>
                <span className="block text-[13px] text-[#6f6a80] mt-1 truncate">{it.desc}</span>
              </span>
              <ChevronRight size={18} className="text-[#c9bce6] shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
