import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Subject } from '@/types';
import { Loader2, TrendingUp, Target, Trophy, AlertTriangle } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { LoadingCards } from '@/components/LoadingCards';

// 기출 분석 대시보드 — 학생이 기출 OMR 채점한 기록(exam_attempts)을 모아
// 유형별 정답률 / 학교별 점수 / 시간순 추이로 보여줘 약점을 짚어준다.
interface Attempt {
  school: string | null; year: string | null; track: string | null;
  subject: string | null; area: string | null;
  correct: number; total: number; score: number | null; total_score: number | null;
  wrong_q: number[] | null; created_at: string;
}

// 회차 점수%(가중 배점이면 획득/만점, 아니면 맞은/총)
function pctOf(a: Attempt) {
  if (a.total_score && a.score != null) return Math.round((a.score / a.total_score) * 100);
  return a.total ? Math.round((a.correct / a.total) * 100) : 0;
}

function Bar({ pct, accent }: { pct: number; accent: string }) {
  return (
    <div className="h-2 rounded-full bg-primary-100 overflow-hidden">
      <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(3, pct)}%`, background: accent }} />
    </div>
  );
}

// 상태 · 리포트 기록 부족(피그마 682:14669): 채점 기록이 없으면 빈 화면 + '기출 풀러 가기'
export function GichulDashboard({ subject, onStart }: { subject: Subject; onStart?: () => void }) {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const accent = subject === 'math' ? '#734db8' : '#734db8';

  const load = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    // 기출 채점 기록은 두 곳: 내 시험지 채점(my_exams) + 옛 기출뱅크 OMR(exam_attempts). 둘 다 모아 분석.
    const [me, ea] = await Promise.all([
      supabase.from('my_exams')
        .select('school, year, track, subject, correct, total, score, total_score, wrong_q, created_at')
        .eq('user_id', profile.id),
      supabase.from('exam_attempts')
        .select('school, year, track, subject, area, correct, total, score, total_score, wrong_q, created_at')
        .eq('user_id', profile.id),
    ]);
    const fromMine = ((me.data || []) as Omit<Attempt, 'area'>[]).map(r => ({ ...r, area: null }));
    const merged = [...fromMine, ...((ea.data || []) as Attempt[])]
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    setRows(merged);
    setLoading(false);
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);

  // 과목이 지정된 기록만(과거 데이터에 subject 없을 수 있어 null은 통과)
  const mine = useMemo(() => rows.filter(a => !a.subject || a.subject === subject), [rows, subject]);

  const summary = useMemo(() => {
    if (!mine.length) return null;
    const pcts = mine.map(pctOf);
    const avg = Math.round(pcts.reduce((s, v) => s + v, 0) / pcts.length);
    const best = Math.max(...pcts);
    const totalCorrect = mine.reduce((s, a) => s + a.correct, 0);
    const totalQ = mine.reduce((s, a) => s + a.total, 0);
    return { count: mine.length, avg, best, totalCorrect, totalQ };
  }, [mine]);

  // 유형(area)별 정답률 — 문항 수 가중
  const byArea = useMemo(() => {
    const m = new Map<string, { correct: number; total: number; n: number }>();
    mine.forEach(a => {
      const k = a.area || '기타';
      const e = m.get(k) || { correct: 0, total: 0, n: 0 };
      e.correct += a.correct; e.total += a.total; e.n += 1;
      m.set(k, e);
    });
    return [...m.entries()]
      .map(([area, e]) => ({ area, pct: e.total ? Math.round((e.correct / e.total) * 100) : 0, ...e }))
      .sort((x, y) => x.pct - y.pct); // 약한 유형이 위로
  }, [mine]);

  // 학교별 평균 점수%
  const bySchool = useMemo(() => {
    const m = new Map<string, { sum: number; n: number }>();
    mine.forEach(a => {
      const k = a.school || '기타';
      const e = m.get(k) || { sum: 0, n: 0 };
      e.sum += pctOf(a); e.n += 1;
      m.set(k, e);
    });
    return [...m.entries()]
      .map(([school, e]) => ({ school, pct: Math.round(e.sum / e.n), n: e.n }))
      .sort((x, y) => y.pct - x.pct);
  }, [mine]);

  // 시간순 추이(최근 12회)
  const trend = useMemo(() => mine.slice(-12).map(a => ({
    label: `${a.school || '기출'}${a.year ? ` ${a.year}` : ''}`,
    pct: pctOf(a),
    date: new Date(a.created_at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }),
  })), [mine]);

  const weakest = byArea.find(a => a.total >= 3) || byArea[0];

  if (loading) {
    return <LoadingCards />;
  }
  if (!summary) {
    return (
      <div className="rounded-2xl bg-paper">
        <EmptyState title="기출을 한 번 풀면 리포트가 열려요" desc="채점한 시험지가 있어야 영역별 정답률과 학교 분석을 보여 드릴 수 있어요. 한 회만 풀어도 돼요."
          action={onStart ? <button onClick={onStart} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">기출 풀러 가기</button> : undefined} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* 요약 카드 */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { icon: <Target size={14} />, label: '평균 점수', val: `${summary.avg}점`, sub: `${summary.count}회 응시` },
          { icon: <Trophy size={14} />, label: '최고 점수', val: `${summary.best}점`, sub: `누적 ${summary.totalCorrect}/${summary.totalQ}문항` },
          { icon: <TrendingUp size={14} />, label: '최근 추이', val: trend.length >= 2 ? `${trend[trend.length - 1].pct - trend[0].pct >= 0 ? '+' : ''}${trend[trend.length - 1].pct - trend[0].pct}점` : '—', sub: '처음 대비' },
        ].map((c, i) => (
          <div key={i} className="rounded-2xl bg-paper p-3">
            <div className="flex items-center gap-1 text-micro font-bold text-neutral-600" style={{ color: accent }}>{c.icon} {c.label}</div>
            <p className="text-section font-bold text-neutral-800 mt-0.5 leading-none">{c.val}</p>
            <p className="text-micro text-neutral-500 mt-1">{c.sub}</p>
          </div>
        ))}
      </div>

      {/* 약점 유형 하이라이트 */}
      {weakest && byArea.length > 0 && (
        <div className="rounded-xl bg-primary-100 p-3 flex items-start gap-2">
          <AlertTriangle size={16} className="text-primary-600 mt-0.5 shrink-0" />
          <p className="text-caption text-neutral-900 leading-relaxed">
            가장 약한 유형은 <b className="text-primary-600">{weakest.area}</b>예요 (정답률 {weakest.pct}%). 이 유형 기출과 오답을 집중해서 보는 걸 추천해요.
          </p>
        </div>
      )}

      {/* 유형별 정답률 */}
      <div className="rounded-2xl bg-paper p-4">
        <p className="text-caption font-bold text-neutral-800 mb-2.5">유형별 정답률 <span className="text-micro font-medium text-neutral-500">(약한 순)</span></p>
        <div className="space-y-2.5">
          {byArea.map(a => (
            <div key={a.area}>
              <div className="flex items-center justify-between text-micro mb-1">
                <span className="font-bold text-neutral-800">{a.area}</span>
                <span className="text-neutral-600"><b style={{ color: accent }}>{a.pct}%</b> · {a.correct}/{a.total}문항</span>
              </div>
              <Bar pct={a.pct} accent={a.pct < 60 ? '#d65454' : accent} />
            </div>
          ))}
        </div>
      </div>

      {/* 학교별 평균 */}
      {bySchool.length > 0 && (
        <div className="rounded-2xl bg-paper p-4">
          <p className="text-caption font-bold text-neutral-800 mb-2.5">학교별 평균 점수</p>
          <div className="space-y-2.5">
            {bySchool.map(s => (
              <div key={s.school}>
                <div className="flex items-center justify-between text-micro mb-1">
                  <span className="font-bold text-neutral-800">{s.school} <span className="text-micro text-neutral-500 font-medium">({s.n}회)</span></span>
                  <span className="font-bold" style={{ color: accent }}>{s.pct}점</span>
                </div>
                <Bar pct={s.pct} accent={accent} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 점수 추이 */}
      {trend.length >= 2 && (
        <div className="rounded-2xl bg-paper p-4">
          <p className="text-caption font-bold text-neutral-800 mb-3">점수 추이 <span className="text-micro font-medium text-neutral-500">(최근 {trend.length}회)</span></p>
          <div className="flex items-end gap-1.5 h-32">
            {trend.map((t, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                <span className="text-micro font-bold text-neutral-800">{t.pct}</span>
                <div className="w-full rounded-t transition-all" style={{ height: `${Math.max(4, t.pct)}%`, background: accent, opacity: 0.35 + 0.65 * (i / Math.max(1, trend.length - 1)) }} />
                <span className="text-micro text-neutral-500 truncate w-full text-center">{t.date}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
