import { useMemo } from 'react';
import type { Note } from '@/types';
import { THINK_CAUSES } from '@/types';
import { Brain, ArrowDownRight, ArrowUpRight, Minus, AlertTriangle } from 'lucide-react';

// 사고 교정 성공률 KPI — "같은 사고 오류가 시간이 지나며 줄어드는가"를 숫자로.
//  사고교정 AI의 효과 검증 지표. causes 중 '💭 사고 오류' 그룹(THINK_CAUSES)만 신호로 쓴다.
//  - 사고 교정률: 사고 오류가 달린 오답 중 교정(핵심복습 통과=corrected_at) 비율
//  - 추세: 전체 오답 중 '사고 오류 비중'이 전반부→후반부로 줄고 있나 (줄면 사고가 교정되는 중)
//  - 유형별: 어떤 사고 습관이 고쳐졌고 어떤 게 아직 반복되는지

const THINK = new Set(THINK_CAUSES);

export function ThinkingCorrectionKPI({ notes }: { notes: Note[] }) {
  const kpi = useMemo(() => {
    const rows = [...notes].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const total = rows.length;
    if (total < 3) return null;

    const isThink = (n: Note) => (n.causes || []).some(c => THINK.has(c));
    const corrected = (n: Note) => !!n.corrected_at || n.pass;

    const thinkNotes = rows.filter(isThink);
    const thinkTotal = thinkNotes.length;
    if (thinkTotal === 0) return { empty: true } as const;
    const thinkCorrected = thinkNotes.filter(corrected).length;
    const rate = Math.round((thinkCorrected / thinkTotal) * 100);

    // 추세: 전체 오답 중 '사고 오류 비중' 전반부 vs 후반부
    const mid = Math.floor(total / 2);
    const share = (half: Note[]) => half.length ? half.filter(isThink).length / half.length : 0;
    const s1 = share(rows.slice(0, mid)), s2 = share(rows.slice(mid));
    let trend: 'down' | 'up' | 'flat' = 'flat';
    if (total >= 6) {
      if (s2 < s1 * 0.8) trend = 'down';       // 사고오류 비중 감소 = 개선
      else if (s2 > s1 * 1.2) trend = 'up';    // 증가 = 악화
    }

    // 유형별 교정률
    const map = new Map<string, { n: number; corrected: number }>();
    for (const n of thinkNotes) {
      const done = corrected(n);
      for (const c of (n.causes || [])) {
        if (!THINK.has(c)) continue;
        const a = map.get(c) || { n: 0, corrected: 0 };
        a.n += 1; if (done) a.corrected += 1;
        map.set(c, a);
      }
    }
    const byType = [...map.entries()]
      .map(([cause, v]) => ({ cause, count: v.n, rate: Math.round((v.corrected / v.n) * 100), stuck: v.n - v.corrected }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return { empty: false, thinkTotal, thinkCorrected, rate, trend, byType } as const;
  }, [notes]);

  if (!kpi) return null;

  return (
    <div className="rounded-2xl border border-primary-200 bg-paper p-4">
      <p className="text-caption font-extrabold text-primary-800 inline-flex items-center gap-1.5">
        <Brain size={16} className="text-primary-800" /> 사고 교정 성공률
      </p>
      <p className="text-micro text-neutral-600 mt-0.5 mb-3">‘어떻게 생각해서 틀렸나(사고 오류)’가 시간이 지나며 고쳐지는지 — 사고교정 AI의 효과를 숫자로.</p>

      {kpi.empty ? (
        <p className="text-micro text-neutral-500 py-1">아직 ‘사고 오류’로 분류한 오답이 없어요. 오답노트에서 ‘사고 오류’ 항목을 체크하면 여기서 교정 추이를 봐줄게요.</p>
      ) : (
        <>
          <div className="flex items-stretch gap-2">
            <div className="flex-1 rounded-xl border border-line bg-paper p-3 text-center">
              <p className="text-micro font-bold text-neutral-500">사고 오류 교정률</p>
              <p className="text-screen font-black text-primary-800 leading-tight mt-0.5">{kpi.rate}%</p>
              <p className="text-micro text-neutral-500">{kpi.thinkCorrected}/{kpi.thinkTotal}건 교정</p>
            </div>
            <div className="flex-1 rounded-xl border border-line bg-paper p-3 text-center flex flex-col justify-center">
              <p className="text-micro font-bold text-neutral-500 mb-1">사고 오류 비중 추세</p>
              {kpi.trend === 'down' && <p className="inline-flex items-center justify-center gap-1 text-body font-extrabold text-primary-800"><ArrowDownRight size={16} /> 개선 중</p>}
              {kpi.trend === 'up' && <p className="inline-flex items-center justify-center gap-1 text-body font-extrabold text-red-600"><ArrowUpRight size={16} /> 늘고 있음</p>}
              {kpi.trend === 'flat' && <p className="inline-flex items-center justify-center gap-1 text-body font-extrabold text-neutral-500"><Minus size={16} /> 유지</p>}
              <p className="text-micro text-neutral-500 mt-0.5">최근 오답 중 사고오류 비율</p>
            </div>
          </div>

          <div className="mt-3">
            <p className="text-micro font-bold text-neutral-600 mb-1.5">사고 오류별 교정 현황</p>
            <div className="space-y-1.5">
              {kpi.byType.map(t => (
                <div key={t.cause} className="flex items-center gap-2">
                  <span className="text-micro text-neutral-600 w-32 shrink-0 truncate" title={t.cause}>{t.cause}</span>
                  <div className="flex-1 h-2.5 rounded-full bg-primary-100 overflow-hidden">
                    <div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.max(t.rate, 4)}%` }} />
                  </div>
                  <span className="text-micro text-neutral-500 w-20 shrink-0 text-right inline-flex items-center justify-end gap-0.5">
                    {t.stuck > 0 && <AlertTriangle size={10} className="text-amber-500" />}{t.rate}% ({t.count})
                  </span>
                </div>
              ))}
            </div>
          </div>

          <p className="text-micro text-neutral-500 mt-3">‘교정’ = 핵심복습을 통과해 그 오답을 제대로 다시 설명한 것. 사고 오류 비중이 줄고 교정률이 오르면, 사고 습관이 실제로 바뀌는 중이에요.</p>
        </>
      )}
    </div>
  );
}
