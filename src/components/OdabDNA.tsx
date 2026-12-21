import { useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Note, Subject } from '@/types';
import { MathText } from '@/components/MathText';
import { Dna, Loader2, Sparkles, ArrowUpRight, ArrowDownRight, Minus, AlertTriangle, Clock } from 'lucide-react';

// 오답 DNA (기둥1 Phase 1-1) — 시간축 누적 약점 진단.
//  AnalysisTab이 '지금 스냅샷'이라면, 여기는 '몇 주에 걸친 반복 궤적'.
//  범용 AI(ChatGPT)는 과거를 모르지만 꼬집은 안다 — 이게 핵심 차별화.
//  정량(반복 원인·교정 지속성·추세)은 클라이언트에서 계산하고, 서사 진단만 odab-dna 엣지함수로.

const DAY = 24 * 60 * 60 * 1000;
type Trend = 'up' | 'down' | 'flat';

interface Recurring {
  cause: string;
  notes: number;         // 이 원인이 등장한 오답 수
  uncorrected: number;   // 그중 아직 교정(corrected) 안 된 수
  area: string;          // 가장 자주 엮인 영역
  recent: boolean;       // 최근 14일 내 재발
  trend: Trend;          // 전반부 대비 후반부 빈도
}

function daysAgoLabel(ts: string, now: number): string {
  const d = Math.max(0, Math.floor((now - new Date(ts).getTime()) / DAY));
  if (d <= 1) return '최근';
  if (d < 7) return `${d}일 전`;
  const w = Math.round(d / 7);
  return `${w}주 전`;
}

export function OdabDNA({ notes, subject }: { notes: Note[]; subject: Subject }) {
  const [loading, setLoading] = useState(false);
  const [diag, setDiag] = useState('');
  const [err, setErr] = useState('');

  const dna = useMemo(() => {
    const now = Date.now();
    const rows = notes
      .filter((n) => (n.subject === 'math' ? 'math' : 'english') === subject)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const total = rows.length;
    if (total === 0) return null;

    const spanDays = Math.max(1, Math.round((now - new Date(rows[0].created_at).getTime()) / DAY));

    // 전반부/후반부로 쪼개 추세 계산
    const mid = Math.floor(total / 2);
    const firstHalf = rows.slice(0, mid);
    const secondHalf = rows.slice(mid);
    const halfFreq = (half: Note[], cause: string) => half.filter((n) => (n.causes || []).includes(cause)).length;

    // 원인별 집계
    type Acc = { notes: number; uncorrected: number; areas: Map<string, number>; lastTs: number };
    const byCause = new Map<string, Acc>();
    for (const n of rows) {
      const corrected = !!n.corrected_at || n.pass;
      const ts = new Date(n.created_at).getTime();
      for (const c of (n.causes || [])) {
        const a = byCause.get(c) || { notes: 0, uncorrected: 0, areas: new Map(), lastTs: 0 };
        a.notes += 1;
        if (!corrected) a.uncorrected += 1;
        a.areas.set(n.area || '기타', (a.areas.get(n.area || '기타') || 0) + 1);
        a.lastTs = Math.max(a.lastTs, ts);
        byCause.set(c, a);
      }
    }

    const recurring: Recurring[] = [...byCause.entries()]
      .filter(([, a]) => a.notes >= 2)
      .map(([cause, a]) => {
        const topArea = [...a.areas.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '기타';
        const f1 = halfFreq(firstHalf, cause) / Math.max(1, firstHalf.length);
        const f2 = halfFreq(secondHalf, cause) / Math.max(1, secondHalf.length);
        let trend: Trend = 'flat';
        if (total >= 6) {
          if (f2 > f1 * 1.3 + 0.001) trend = 'up';
          else if (f2 < f1 * 0.7) trend = 'down';
        }
        return {
          cause,
          notes: a.notes,
          uncorrected: a.uncorrected,
          area: topArea,
          recent: now - a.lastTs <= 14 * DAY,
          trend,
        };
      })
      .sort((x, y) => y.notes - x.notes || y.uncorrected - x.uncorrected);

    // 시그니처 조합 (영역 × 원인)
    const comboMap = new Map<string, number>();
    for (const n of rows) {
      for (const c of (n.causes || [])) {
        const k = `${n.area || '기타'}|${c}`;
        comboMap.set(k, (comboMap.get(k) || 0) + 1);
      }
    }
    const combos = [...comboMap.entries()]
      .filter(([, c]) => c >= 2)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 3)
      .map(([k, c]) => { const [area, cause] = k.split('|'); return { area, cause, count: c }; });

    // 과거↔최근 사고 샘플 (가장 반복된 원인 기준)
    const topCause = recurring[0]?.cause;
    const timeline: { when: string; area: string; thought: string }[] = [];
    if (topCause) {
      const withCause = rows.filter((n) => (n.causes || []).includes(topCause));
      const pick = (n: Note) => (n.fields?.a1 || '').trim() || (n.one_line || '').trim() || (n.last_wrong_reason || '').trim();
      const oldest = withCause.find((n) => pick(n));
      const newest = [...withCause].reverse().find((n) => pick(n) && n !== oldest);
      for (const n of [oldest, newest]) {
        if (!n) continue;
        timeline.push({ when: daysAgoLabel(n.created_at, now), area: n.area || '기타', thought: pick(n) });
      }
    }

    return { total, spanDays, recurring, combos, timeline, topCause };
  }, [notes, subject]);

  async function runDiag() {
    if (loading || !dna) return;
    setLoading(true); setErr(''); setDiag('');
    const profile =
      `기간: 약 ${dna.spanDays}일간 오답 ${dna.total}개\n\n` +
      `반복 원인(2회 이상):\n` +
      (dna.recurring.length
        ? dna.recurring.map((r) =>
            `- ${r.cause} · ${r.notes}회 (주로 ${r.area}) · 미교정 ${r.uncorrected}/${r.notes}` +
            `${r.recent ? ' · 최근 재발' : ''} · 추세 ${r.trend === 'up' ? '악화' : r.trend === 'down' ? '개선' : '유지'}`
          ).join('\n')
        : '- 아직 2회 이상 반복된 원인 없음') +
      `\n\n시그니처 조합(영역×원인):\n` +
      (dna.combos.length ? dna.combos.map((c) => `- ${c.area} × ${c.cause}: ${c.count}회`).join('\n') : '- 없음') +
      (dna.timeline.length
        ? `\n\n같은 약점에 대한 사고 변화('${dna.topCause}'):\n` +
          dna.timeline.map((t) => `- [${t.when} · ${t.area}] ${t.thought}`).join('\n')
        : '');

    const { data, error } = await supabase.functions.invoke('odab-dna', { body: { subject, profile } });
    setLoading(false);
    if (error || !data?.text) {
      let msg = 'AI 진단에 실패했어. 잠시 후 다시 시도해.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setErr(msg);
      return;
    }
    setDiag(data.text);
  }

  const accentBtn = subject === 'math' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600';

  return (
    <div className="rounded-2xl border border-primary-200 bg-paper p-4">
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="text-caption font-extrabold text-primary-800 inline-flex items-center gap-1.5">
          <Dna size={16} className="text-primary-800" /> 오답 DNA
        </p>
        <span className="text-micro font-bold text-primary-800 bg-success-soft rounded-full px-2 py-0.5">시간축 분석</span>
      </div>
      <p className="text-micro text-neutral-600 mb-3">한 번의 해설이 아니라, 몇 주에 걸쳐 <b>반복되는 약점</b>을 추적해요. 범용 AI가 못 하는 꼬집만의 진단.</p>

      {!dna ? (
        <p className="text-micro text-neutral-500 py-3">오답이 쌓이면 반복 패턴이 여기 나타나요.</p>
      ) : dna.recurring.length === 0 ? (
        <p className="text-micro text-neutral-500 py-2">
          아직 2회 이상 반복된 원인이 없어요. 오답이 조금 더 쌓이면 <b>너만의 반복 약점(DNA)</b>을 뽑아줄게요. (현재 {dna.total}개 · 약 {dna.spanDays}일)
        </p>
      ) : (
        <>
          {/* 반복 약점 시그니처 */}
          <div className="space-y-2">
            {dna.recurring.slice(0, 4).map((r) => {
              const uncorrPct = Math.round((r.uncorrected / r.notes) * 100);
              return (
                <div key={r.cause} className="rounded-xl border border-line bg-paper p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-caption font-bold text-neutral-800 truncate">{r.cause}</span>
                      <span className="text-micro text-neutral-500 shrink-0">· {r.area}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {r.recent && (
                        <span className="inline-flex items-center gap-0.5 text-micro font-bold text-warning bg-warning-soft rounded px-1.5 py-0.5">
                          <Clock size={10} /> 최근 재발
                        </span>
                      )}
                      {r.trend === 'up' && <span className="inline-flex items-center gap-0.5 text-micro font-bold text-danger bg-danger-soft rounded px-1.5 py-0.5"><ArrowUpRight size={11} /> 악화</span>}
                      {r.trend === 'down' && <span className="inline-flex items-center gap-0.5 text-micro font-bold text-primary-800 bg-success-soft rounded px-1.5 py-0.5"><ArrowDownRight size={11} /> 개선</span>}
                      {r.trend === 'flat' && <span className="inline-flex items-center gap-0.5 text-micro font-bold text-neutral-500 bg-neutral-50 rounded px-1.5 py-0.5"><Minus size={11} /> 유지</span>}
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="text-micro text-neutral-500 w-10 shrink-0">{r.notes}회</span>
                    <div className="flex-1 h-2 rounded-full bg-primary-100 overflow-hidden">
                      <div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.max(uncorrPct, r.uncorrected > 0 ? 8 : 0)}%` }} />
                    </div>
                    <span className="text-micro text-primary-600 w-20 shrink-0 text-right inline-flex items-center justify-end gap-0.5">
                      {r.uncorrected > 0 && <AlertTriangle size={10} className="text-warning" />}미교정 {r.uncorrected}/{r.notes}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 시그니처 조합 */}
          {dna.combos.length > 0 && (
            <div className="mt-2.5">
              <p className="text-micro text-neutral-500 mb-1">전형적 실점 패턴</p>
              <div className="flex flex-wrap gap-1.5">
                {dna.combos.map((c) => (
                  <span key={`${c.area}-${c.cause}`} className="text-micro font-semibold text-neutral-800 bg-primary-100 rounded-full px-2 py-0.5">
                    {c.area} × {c.cause} <span className="text-neutral-500">{c.count}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* AI 누적 진단 */}
          <div className="mt-3 pt-3 border-t border-line">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-micro font-extrabold text-primary-800">AI 궤적 진단</p>
              <button
                onClick={runDiag}
                disabled={loading}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-micro font-bold text-white transition-colors disabled:opacity-60 ${accentBtn}`}
              >
                {loading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                {loading ? '진단 중…' : diag ? '다시 진단' : '내 오답 DNA 진단받기'}
              </button>
            </div>
            {err && <p className="text-micro text-danger mt-1">{err}</p>}
            {diag ? (
              <MathText text={diag} className="text-caption text-neutral-800 mt-2" />
            ) : !err && !loading ? (
              <p className="text-micro text-neutral-500 mt-1">버튼을 누르면 언제부터 뭐가 반복됐는지, 고쳐지고 있는지까지 짚어줘요.</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
