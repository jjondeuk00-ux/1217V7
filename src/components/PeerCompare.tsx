import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Users, Loader2 } from 'lucide-react';

// 또래(같은 목표 라인) 대비 주간 리포트 — 사회비교 강제성.
//  순위가 아니라 '평균 대비 / 상위 %'로 지지형. 개인은 노출하지 않고 서버 RPC의 집계값만 받는다.
//  코호트 표본이 적으면(n<5) 비교를 숨기고 '아직 쌓이는 중' + 내 지표만 보여준다.
const fmtH = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h > 0 ? `${h}시간 ${m}분` : `${m}분`; };

function weekStartKST(): string {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const diff = (kst.getUTCDay() + 6) % 7; // 월요일까지 뒤로
  kst.setUTCDate(kst.getUTCDate() - diff);
  return kst.toISOString().slice(0, 10);
}

type Cmp = {
  has_me: boolean; line?: string | null; n?: number; insufficient?: boolean;
  me?: { study_seconds: number; review_done: number; active_days: number };
  avg?: { study_seconds: number; review_done: number; active_days: number };
  percentile?: { study_seconds: number };
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-neutral-50 px-2 py-1.5 text-center">
      <p className="text-micro text-neutral-500 font-semibold">{label}</p>
      <p className="text-caption font-extrabold text-neutral-800">{value}</p>
    </div>
  );
}

export function PeerCompare() {
  const { profile } = useAuth();
  const [data, setData] = useState<Cmp | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile?.id) return;
    (async () => {
      const wk = weekStartKST();
      await supabase.rpc('compute_weekly_stats', { p_week_start: wk });
      const { data: d } = await supabase.rpc('cohort_weekly_compare', { p_week_start: wk });
      setData((d as Cmp) ?? null);
      setLoading(false);
    })();
  }, [profile?.id]);

  if (loading) return <div className="rounded-2xl border border-line bg-paper p-4 flex justify-center"><Loader2 size={18} className="animate-spin text-neutral-500" /></div>;
  if (!data || !data.has_me || !data.me) return null;

  const me = data.me;
  const line = data.line;

  return (
    <div className="rounded-2xl border border-line bg-paper p-4">
      <h3 className="text-caption font-extrabold text-primary-800 inline-flex items-center gap-1.5 mb-2"><Users size={15} /> 또래 대비 · 이번 주</h3>

      <div className="grid grid-cols-3 gap-2 mb-2">
        <Stat label="학습" value={fmtH(me.study_seconds)} />
        <Stat label="복습" value={`${me.review_done}개`} />
        <Stat label="활동일" value={`${me.active_days}일`} />
      </div>

      {data.insufficient ? (
        <p className="text-micro text-neutral-500 leading-relaxed bg-neutral-50 rounded-lg px-3 py-2">
          {line
            ? `${line} 라인 또래 데이터가 아직 쌓이는 중이야 (${data.n ?? 0}명). 더 모이면 여기에 '평균 대비·상위 %'가 떠.`
            : '목표 대학을 설정하면 같은 라인 또래와 비교해줄게.'}
        </p>
      ) : (
        <div className="bg-primary-100 rounded-lg px-3 py-2.5">
          <p className="text-caption font-bold text-primary-800">{line} 라인 {data.n}명 중 <span className="text-primary-600">상위 {data.percentile?.study_seconds}%</span> 🔥</p>
          <p className="text-micro text-neutral-600 mt-1">평균 — 학습 {fmtH(data.avg!.study_seconds)} · 복습 {data.avg!.review_done}개 · 활동 {data.avg!.active_days}일</p>
        </div>
      )}
    </div>
  );
}
