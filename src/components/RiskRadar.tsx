import { useMemo } from 'react';
import type { Note } from '@/types';
import { AlertTriangle, Target, ShieldCheck } from 'lucide-react';

// 오답 예측 / 리스크 레이더 (기둥1 Phase 1-3).
//  내 반복 패턴(미교정·최근 재발·악화 추세)을 근거로 "또 틀릴 위험이 높은 유형"을
//  학생이 찾기 전에 먼저 띄운다. 선제성이 핵심 — 범용 AI엔 '예측할 내 과거'가 없다.
//  정직하게: 가짜 확률(%) 대신 위험 '등급'으로 표기.

const DAY = 24 * 60 * 60 * 1000;
type GoTab = 'write' | 'list' | 'memo' | 'board';

interface Flag {
  cause: string;
  area: string;
  isMath: boolean;
  notes: number;
  uncorrected: number;
  recent: boolean;
  worsening: boolean;
  score: number;
  level: '높음' | '주의';
  reason: string;
}

export function RiskRadar({ notes, onGo }: { notes: Note[]; onGo: (t: GoTab) => void }) {
  const flags = useMemo<Flag[]>(() => {
    const now = Date.now();
    const bySubject = (s: 'english' | 'math') =>
      notes.filter(n => (n.subject === 'math' ? 'math' : 'english') === s)
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    const out: Flag[] = [];
    for (const subj of ['english', 'math'] as const) {
      const rows = bySubject(subj);
      if (rows.length < 3) continue;
      const mid = Math.floor(rows.length / 2);
      const first = rows.slice(0, mid), second = rows.slice(mid);
      const rate = (half: Note[], c: string) => half.filter(n => (n.causes || []).includes(c)).length / Math.max(1, half.length);

      type Acc = { notes: number; uncorrected: number; areas: Map<string, number>; lastTs: number };
      const m = new Map<string, Acc>();
      for (const n of rows) {
        const corrected = !!n.corrected_at || n.pass;
        const ts = new Date(n.created_at).getTime();
        for (const c of (n.causes || [])) {
          const a = m.get(c) || { notes: 0, uncorrected: 0, areas: new Map(), lastTs: 0 };
          a.notes += 1;
          if (!corrected) a.uncorrected += 1;
          a.areas.set(n.area || '기타', (a.areas.get(n.area || '기타') || 0) + 1);
          a.lastTs = Math.max(a.lastTs, ts);
          m.set(c, a);
        }
      }

      for (const [cause, a] of m) {
        if (a.notes < 2 || a.uncorrected < 1) continue; // 반복 + 아직 안 고쳐진 것만 '위험'
        const area = [...a.areas.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '기타';
        const uncorrPct = a.uncorrected / a.notes;
        const recent = now - a.lastTs <= 14 * DAY;
        const worsening = rows.length >= 6 && rate(second, cause) > rate(first, cause) * 1.3 + 0.001;
        const score = a.notes * (0.4 + 0.6 * uncorrPct) * (recent ? 1.4 : 1) * (worsening ? 1.4 : 1);

        const bits: string[] = [`${a.notes}번 반복 · 미교정 ${a.uncorrected}건`];
        if (recent) bits.push('최근 재발');
        if (worsening) bits.push('빈도 증가 중');
        out.push({
          cause, area, isMath: subj === 'math', notes: a.notes, uncorrected: a.uncorrected,
          recent, worsening, score,
          level: score >= 3.2 ? '높음' : '주의',
          reason: bits.join(' · '),
        });
      }
    }
    return out.sort((x, y) => y.score - x.score).slice(0, 2);
  }, [notes]);

  if (flags.length === 0) return null;

  return (
    <div className="rounded-2xl border border-line bg-paper p-4">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary-100 text-primary-600"><Target size={15} /></span>
        <p className="text-section font-bold text-neutral-800 tracking-tight">오늘 조심할 유형</p>
        <span className="ml-auto text-micro font-semibold text-primary-600 bg-primary-100 rounded-full px-2.5 py-1">오답 예측</span>
      </div>
      <p className="text-micro text-neutral-500 mb-3 leading-relaxed">기록상 <b className="font-semibold text-neutral-600">또 틀릴 위험</b>이 높은 유형이에요. 시험장에서 만나기 전에 지금 잡아요.</p>

      <div className="space-y-2">
        {flags.map((f, i) => (
          <div key={i} className="rounded-xl border border-primary-100 bg-paper p-2.5">
            <div className="flex items-center gap-1.5 mb-1">
              <span className={`text-micro font-extrabold px-1.5 py-0.5 rounded ${f.level === '높음' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                위험 {f.level}
              </span>
              <span className="text-caption font-bold text-neutral-800 truncate">{f.isMath ? '📐' : '📘'} {f.area} · {f.cause}</span>
            </div>
            <p className="text-micro text-neutral-600 inline-flex items-center gap-1">
              <AlertTriangle size={11} className="text-primary-600 shrink-0" /> {f.reason}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-3">
        <button
          onClick={() => onGo('write')}
          className="w-full inline-flex items-center justify-center gap-1 text-micro font-bold text-white bg-primary-600 hover:bg-primary-600 rounded-xl py-2.5 transition-colors"
        >
          <ShieldCheck size={14} /> 핵심복습으로 잡기
        </button>
      </div>
    </div>
  );
}
