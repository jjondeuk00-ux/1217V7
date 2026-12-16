import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Loader2, Target, RotateCcw, ThumbsUp, BarChart3 } from 'lucide-react';

// 검증 KPI — "꼬집이 실제로 오답을 교정하는가"를 숫자로. 개인 지표 + (멘토) 전체 집계.
interface Kpi {
  notes_total: number; notes_passed: number; notes_reviewed: number;
  by_area: { area: string; total: number; passed: number }[];
  retry: { attempted: number; correct: number };
  satisfaction: { up: number; down: number };
  exam: { avg_score: number; count: number };
  score_trend?: { d: string; score: number }[];
  users?: number;
}
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-line bg-paper p-3">
      <div className="inline-flex items-center gap-1 text-micro font-bold text-neutral-500">{icon} {label}</div>
      <p className="text-screen font-black text-primary-800 leading-tight mt-0.5">{value}</p>
      {sub && <p className="text-micro text-neutral-500">{sub}</p>}
    </div>
  );
}

export function VerificationKPI() {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  const [tab, setTab] = useState<'me' | 'all'>('me');
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const fn = tab === 'all' && isMentor ? 'global_correction_kpi' : 'my_correction_kpi';
    supabase.rpc(fn).then(({ data }) => { setKpi((data as Kpi) ?? null); setLoading(false); });
  }, [tab, isMentor]);

  const correctionRate = kpi ? pct(kpi.notes_passed, kpi.notes_total) : 0;
  const reviewRate = kpi ? pct(kpi.notes_reviewed, kpi.notes_total) : 0;
  const retryRate = kpi ? pct(kpi.retry.correct, kpi.retry.attempted) : 0;
  const satTotal = kpi ? kpi.satisfaction.up + kpi.satisfaction.down : 0;
  const satRate = kpi ? pct(kpi.satisfaction.up, satTotal) : 0;

  return (
    <div className="rounded-2xl border border-line bg-paper p-4">
      <div className="flex items-center justify-between mb-2.5 gap-2 flex-wrap">
        <p className="text-caption font-extrabold text-neutral-800 inline-flex items-center gap-1.5"><Target size={15} className="text-primary-800" /> 오답 교정 검증 지표</p>
        {isMentor && (
          <div className="inline-flex bg-primary-100 rounded-lg p-0.5">
            {([['me', '내 지표'], ['all', '전체 집계']] as ['me' | 'all', string][]).map(([t, l]) => (
              <button key={t} onClick={() => setTab(t)} className={`text-micro font-bold px-2.5 py-1 rounded-md ${tab === t ? 'bg-paper text-primary-800 shadow-sm' : 'text-neutral-500'}`}>{l}</button>
            ))}
          </div>
        )}
      </div>

      {loading || !kpi ? (
        <div className="py-6 flex justify-center"><Loader2 size={18} className="animate-spin text-neutral-500" /></div>
      ) : (
        <>
          {tab === 'all' && kpi.users != null && <p className="text-micro text-neutral-500 mb-2">전체 사용자 {kpi.users}명 기준</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat icon={<Target size={12} />} label="오답 교정률" value={`${correctionRate}%`} sub={`${kpi.notes_passed}/${kpi.notes_total}건 교정`} />
            <Stat icon={<BarChart3 size={12} />} label="복습 착수율" value={`${reviewRate}%`} sub={`${kpi.notes_reviewed}/${kpi.notes_total}건 복습`} />
            <Stat icon={<RotateCcw size={12} />} label="재도전 정답률" value={kpi.retry.attempted ? `${retryRate}%` : '—'} sub={`맞춤문제 ${kpi.retry.correct}/${kpi.retry.attempted}`} />
            <Stat icon={<ThumbsUp size={12} />} label="답변 만족도" value={satTotal ? `${satRate}%` : '—'} sub={`좋아요 ${kpi.satisfaction.up} · 아쉬움 ${kpi.satisfaction.down}`} />
          </div>

          {/* 영역별 교정 */}
          {kpi.by_area.length > 0 && (
            <div className="mt-3">
              <p className="text-micro font-bold text-neutral-600 mb-1.5">영역별 교정 현황</p>
              <div className="space-y-1.5">
                {kpi.by_area.map(a => {
                  const r = pct(a.passed, a.total);
                  return (
                    <div key={a.area} className="flex items-center gap-2">
                      <span className="text-micro text-neutral-600 w-16 shrink-0 truncate">{a.area}</span>
                      <div className="flex-1 h-2.5 rounded-full bg-primary-100 overflow-hidden">
                        <div className="h-full rounded-full bg-primary-600" style={{ width: `${r}%` }} />
                      </div>
                      <span className="text-micro text-neutral-500 w-16 shrink-0 text-right">{a.passed}/{a.total} ({r}%)</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 기출 점수 추이 */}
          {kpi.score_trend && kpi.score_trend.length >= 2 && (
            <div className="mt-3">
              <p className="text-micro font-bold text-neutral-600 mb-1.5">기출 점수 추이 <span className="text-micro font-normal text-neutral-500">(최근 {kpi.score_trend.length}회)</span></p>
              <div className="flex items-end gap-1.5 h-20 border-b border-line pt-1">
                {kpi.score_trend.map((p, i) => {
                  const h = Math.max(6, Math.round(p.score)); // 0~100
                  const up = i > 0 && p.score >= kpi.score_trend![i - 1].score;
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center justify-end gap-0.5 min-w-0">
                      <span className="text-micro font-bold text-neutral-600">{Math.round(p.score)}</span>
                      <div className={`w-full rounded-t ${up ? 'bg-primary-600' : 'bg-success'}`} style={{ height: `${h}%` }} />
                      <span className="text-micro text-neutral-500 truncate w-full text-center">{p.d}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <p className="text-micro text-neutral-500 mt-3">‘교정’ = 핵심복습을 통과해 그 오답을 제대로 다시 설명한 것. 시험 시즌(11~12월)에 이 지표로 ‘꼬집이 성적을 바꾼다’를 검증해요.</p>
        </>
      )}
    </div>
  );
}
