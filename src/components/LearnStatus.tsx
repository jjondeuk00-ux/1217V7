import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { BookText, FileText, BookmarkX, SpellCheck, TrendingUp, AlertTriangle } from 'lucide-react';

// 학습 현황 — 지금까지 암기한 단어·푼 기출·오답노트·외운 문법 + 주로 틀리는 유형/실수 집계
// counts 를 주면(멘토가 멤버 학습현황을 볼 때) 내 계정 조회 대신 그 숫자를 써요
export function LearnStatus({ notes = [], counts, heading = '학습 현황', sub = '지금까지 쌓인 내 학습 데이터' }: { notes?: Note[]; counts?: { vocab: number; exam: number; grammar: number }; heading?: string; sub?: string }) {
  const { profile } = useAuth();
  const [vocabLearned, setVocabLearned] = useState<number | null>(null);
  const [examCount, setExamCount] = useState<number | null>(null);
  const [grammarLearned, setGrammarLearned] = useState<number | null>(null);

  useEffect(() => {
    if (counts) { setVocabLearned(counts.vocab); setExamCount(counts.exam); setGrammarLearned(counts.grammar); return; }
    if (!profile?.id) return;
    (async () => {
      const [v, e, g] = await Promise.all([
        supabase.from('vocabulary').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).eq('learned', true),
        supabase.from('exam_attempts').select('id', { count: 'exact', head: true }).eq('user_id', profile.id),
        supabase.from('grammar_points').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).eq('learned', true),
      ]);
      setVocabLearned(v.count ?? 0);
      setExamCount(e.count ?? 0);
      setGrammarLearned(g.count ?? 0);
    })();
  }, [profile?.id, counts]);

  // 주로 틀리는 유형: 우선 '영어'만. 구체 유형(fields.qtype, WF04) 기준, 없으면 영역으로 폴백
  const engNotes = notes.filter((n) => n.subject !== 'math');
  const typeCount = new Map<string, number>();
  for (const n of engNotes) { const k = (n.fields?.qtype || n.area || '기타').trim() || '기타'; typeCount.set(k, (typeCount.get(k) ?? 0) + 1); }
  const types = [...typeCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxType = types[0]?.[1] ?? 1;

  // 자주 하는 실수: causes(오답 원인) 집계
  const causeCount = new Map<string, number>();
  for (const n of notes) for (const c of (n.causes || [])) causeCount.set(c, (causeCount.get(c) ?? 0) + 1);
  const causes = [...causeCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxCause = causes[0]?.[1] ?? 1;

  const tiles = [
    { value: vocabLearned, label: '암기한 단어', color: '#734db8', icon: BookText },
    { value: examCount, label: '푼 기출', color: '#734db8', icon: FileText },
    { value: notes.length, label: '오답노트', color: '#d65454', icon: BookmarkX },
    { value: grammarLearned, label: '외운 문법', color: '#3d8f61', icon: SpellCheck },
  ];
  const TYPE_COLORS = ['#734db8', '#734db8', '#734db8', '#3d8f61', '#8f6bd0'];

  return (
    <div className="space-y-3">
      <div className="px-1">
        <h2 className="text-section font-black text-neutral-900">{heading}</h2>
        <p className="text-micro text-neutral-500 mt-0.5">{sub}</p>
      </div>

      {/* 통계 4타일 */}
      <div className="grid grid-cols-2 gap-2.5">
        {tiles.map((t) => {
          const Icon = t.icon;
          return (
            <div key={t.label} className="rounded-card bg-paper p-3.5 shadow-[0_6px_16px_rgba(107,77,158,0.08)] border border-[#f0ecf7]">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] shrink-0" style={{ background: `${t.color}22`, color: t.color }}><Icon size={16} /></span>
                <span className="text-screen font-black leading-none" style={{ color: t.color }}>{t.value ?? '–'}</span>
              </div>
              <p className="text-micro text-neutral-600 mt-1.5">{t.label}</p>
            </div>
          );
        })}
      </div>

      {/* 주로 틀리는 유형 — 영어, 구체 유형 */}
      <div className="rounded-[18px] bg-paper p-4 shadow-[0_7px_18px_rgba(107,77,158,0.1)] space-y-2.5">
        <div className="flex items-center gap-1.5">
          <TrendingUp size={15} className="text-primary-600" />
          <p className="text-body font-black text-neutral-900">주로 틀리는 유형</p>
          <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-full px-2 py-0.5">영어</span>
        </div>
        {types.length === 0 ? (
          <p className="text-micro text-neutral-500 py-2">오답노트가 쌓이면 자주 틀리는 유형을 보여 드려요. (오답노트를 쓸 때 유형을 고르면 더 정확해져요)</p>
        ) : (
          types.map(([name, cnt], i) => {
            const color = TYPE_COLORS[i % TYPE_COLORS.length];
            return (
              <div key={name} className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-caption font-bold text-[#3a3350] truncate">{i + 1}. {name}</span>
                  <span className="text-micro font-bold shrink-0 ml-2" style={{ color }}>{cnt}개</span>
                </div>
                <div className="h-[7px] rounded-[4px] bg-primary-100 overflow-hidden"><div className="h-full rounded-[4px]" style={{ width: `${Math.round((cnt / maxType) * 100)}%`, background: color }} /></div>
              </div>
            );
          })
        )}
      </div>

      {/* 자주 하는 실수 */}
      {causes.length > 0 && (
        <div className="rounded-[18px] bg-paper p-4 shadow-[0_7px_18px_rgba(107,77,158,0.1)] space-y-2.5">
          <div className="flex items-center gap-1.5">
            <AlertTriangle size={15} className="text-primary-600" />
            <p className="text-body font-black text-neutral-900">자주 하는 실수</p>
          </div>
          <div className="space-y-1.5">
            {causes.map(([name, cnt]) => (
              <div key={name} className="flex items-center gap-2.5">
                <span className="text-micro font-semibold text-[#564a73] flex-1 min-w-0 truncate">{name}</span>
                <div className="w-20 h-[6px] rounded-[4px] bg-primary-100 overflow-hidden shrink-0"><div className="h-full rounded-[4px] bg-primary-600" style={{ width: `${Math.round((cnt / maxCause) * 100)}%` }} /></div>
                <span className="text-micro font-bold text-primary-600 shrink-0 w-7 text-right">{cnt}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
