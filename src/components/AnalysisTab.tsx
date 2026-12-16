import { useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Note, Subject } from '@/types';
import { MathText } from '@/components/MathText';
import { EmptyState } from '@/components/EmptyState';
import { Sparkles, Loader2, TrendingUp, Repeat, CheckCircle2, ListChecks } from 'lucide-react';

// 오답노트 분석 탭.
// 정량(영역별·원인별 빈도, 반복 오답 등)은 여기 클라이언트에서 집계하고,
// 개인화 코칭 코멘트만 analyze-notes 엣지함수(AI)로 받아온다.

function Bar({ label, count, max, accent }: { label: string; count: number; max: number; accent: 'green' | 'violet' }) {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0;
  const barCls = accent === 'violet' ? 'bg-primary-600' : 'bg-primary-600';
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-micro text-neutral-600 truncate text-right">{label}</span>
      <div className="flex-1 h-4 rounded-full bg-[#f0f2ed] overflow-hidden">
        <div className={`h-full rounded-full ${barCls}`} style={{ width: `${Math.max(pct, count > 0 ? 8 : 0)}%` }} />
      </div>
      <span className="w-7 shrink-0 text-micro font-bold text-neutral-600 text-right">{count}</span>
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Repeat; label: string; value: number; tone: string }) {
  return (
    <div className="flex-1 rounded-xl border border-line bg-paper px-3 py-2.5 text-center">
      <Icon size={16} className={`mx-auto mb-1 ${tone}`} />
      <div className="text-section font-extrabold text-neutral-800 leading-none">{value}</div>
      <div className="text-micro text-neutral-500 mt-1">{label}</div>
    </div>
  );
}

export function AnalysisTab({ notes, subject, onSubjectChange }: { notes: Note[]; subject: Subject; onSubjectChange: (s: Subject) => void }) {
  const accent: 'green' | 'violet' = subject === 'math' ? 'violet' : 'green';

  const [loading, setLoading] = useState(false);
  const [coach, setCoach] = useState('');
  const [err, setErr] = useState('');

  const agg = useMemo(() => {
    const rows = notes.filter((n) => (n.subject === 'math' ? 'math' : 'english') === subject);
    const total = rows.length;
    const passCount = rows.filter((n) => n.pass).length;
    const todo = total - passCount;
    const repeat = rows.filter((n) => (n.wrong_count || 0) > 0).length;

    const areaMap = new Map<string, number>();
    const causeMap = new Map<string, number>();
    for (const n of rows) {
      const a = n.area || '기타';
      areaMap.set(a, (areaMap.get(a) || 0) + 1);
      for (const c of (n.causes || [])) causeMap.set(c, (causeMap.get(c) || 0) + 1);
    }
    const byArea = [...areaMap.entries()].sort((x, y) => y[1] - x[1]);
    const byCause = [...causeMap.entries()].sort((x, y) => y[1] - x[1]);

    // AI 코치용 대표 '틀린 사고' 샘플
    const samples: string[] = [];
    for (const n of [...rows].sort((x, y) => (y.wrong_count || 0) - (x.wrong_count || 0))) {
      const thought = (n.fields?.a1 || '').trim() || (n.one_line || '').trim() || (n.last_wrong_reason || '').trim();
      if (!thought) continue;
      const cs = (n.causes || []).join(', ');
      samples.push(`[${n.area}${n.topic ? ' · ' + n.topic : ''}] ${thought}${cs ? ` (원인: ${cs})` : ''}`);
      if (samples.length >= 10) break;
    }

    return { total, passCount, todo, repeat, byArea, byCause, samples };
  }, [notes, subject]);

  async function runCoach() {
    if (loading || agg.total === 0) return;
    setLoading(true); setErr(''); setCoach('');
    const summary =
      `총 오답 ${agg.total}개 (PASS ${agg.passCount}개, 복습 필요 ${agg.todo}개, 반복 오답 ${agg.repeat}개)\n` +
      `영역별 오답: ${agg.byArea.map(([a, c]) => `${a} ${c}`).join(', ') || '없음'}\n` +
      `원인별 빈도: ${agg.byCause.map(([c, n]) => `${c} ${n}`).join(', ') || '없음'}`;
    const { data, error } = await supabase.functions.invoke('analyze-notes', {
      body: { subject, summary, samples: agg.samples },
    });
    setLoading(false);
    if (error || !data?.text) {
      let msg = 'AI 분석에 실패했어. 잠시 후 다시 시도해.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setErr(msg);
      return;
    }
    setCoach(data.text);
  }

  const maxArea = agg.byArea[0]?.[1] || 0;
  const maxCause = agg.byCause[0]?.[1] || 0;
  const passRate = agg.total > 0 ? Math.round((agg.passCount / agg.total) * 100) : 0;

  return (
    <div className="mt-4">
      {/* 과목 토글 */}
      <div className="inline-flex gap-1 mb-3 p-0.5 rounded-lg bg-primary-100 border border-line">
        {([['english', '영어'], ['math', '수학']] as [Subject, string][]).map(([s, l]) => (
          <button
            key={s}
            onClick={() => { onSubjectChange(s); setCoach(''); setErr(''); }}
            className={`text-caption font-bold px-3.5 py-1 rounded-md transition-colors ${
              subject === s
                ? (s === 'math' ? 'bg-paper text-primary-600 shadow-sm' : 'bg-paper text-primary-800 shadow-sm')
                : 'text-neutral-500 hover:text-neutral-600'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {agg.total === 0 ? (
        <EmptyState emoji="📊" title="분석할 오답이 아직 없어요" desc="오답노트를 쌓으면 영역·원인별 패턴과 AI 코칭을 볼 수 있어요." />
      ) : (
        <div className="space-y-3">
          {/* 요약 카드 */}
          <div className="flex gap-2">
            <Stat icon={ListChecks} label="총 오답" value={agg.total} tone="text-neutral-500" />
            <Stat icon={CheckCircle2} label={`PASS (${passRate}%)`} value={agg.passCount} tone="text-primary-800" />
            <Stat icon={TrendingUp} label="복습 필요" value={agg.todo} tone="text-amber-500" />
            <Stat icon={Repeat} label="반복 오답" value={agg.repeat} tone="text-red-500" />
          </div>

          {/* 영역별 */}
          <div className="rounded-2xl border border-line bg-paper p-4">
            <p className="text-caption font-extrabold text-neutral-600 mb-2.5">영역별 오답</p>
            <div className="space-y-1.5">
              {agg.byArea.map(([a, c]) => <Bar key={a} label={a} count={c} max={maxArea} accent={accent} />)}
            </div>
          </div>

          {/* 원인별 */}
          <div className="rounded-2xl border border-line bg-paper p-4">
            <p className="text-caption font-extrabold text-neutral-600 mb-2.5">가장 자주 하는 실수 (원인)</p>
            {agg.byCause.length === 0 ? (
              <p className="text-micro text-neutral-500">원인 태그가 기록된 오답이 아직 없어요.</p>
            ) : (
              <div className="space-y-1.5">
                {agg.byCause.slice(0, 7).map(([c, n]) => <Bar key={c} label={c} count={n} max={maxCause} accent={accent} />)}
              </div>
            )}
          </div>

          {/* AI 코치 */}
          <div className="rounded-2xl border border-line bg-paper p-4">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-caption font-extrabold text-neutral-600">AI 코치 분석</p>
              <button
                onClick={runCoach}
                disabled={loading}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-micro font-bold text-white transition-colors disabled:opacity-60 ${
                  accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'
                }`}
              >
                {loading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                {loading ? '분석 중…' : coach ? '다시 분석' : '내 오답 분석 받기'}
              </button>
            </div>
            {err && <p className="text-micro text-red-500 mt-1">{err}</p>}
            {coach ? (
              <MathText text={coach} className="text-body text-neutral-800 mt-2" />
            ) : !err && !loading ? (
              <p className="text-micro text-neutral-500 mt-1">버튼을 누르면 네 오답 패턴을 분석해서 이번 주 훈련을 처방해줘.</p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
