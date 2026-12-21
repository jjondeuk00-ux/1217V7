import { useEffect, useState } from 'react';
import { Play, SkipForward, Square, RotateCcw } from 'lucide-react';

// 문제 풀이 타이머 — 뽀모도로식 원형 시계. 시간이 갈수록 시계침이 돌며 파이가 색으로 채워지고(생활계획표처럼),
// 목표시간을 넘으면 빨갛게 변해 압박감을 준다. 여러 문제면 '다음 문제'로 넘기며 문제당 시간 기록.
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const MIN_OPTS = [2, 3, 5, 10];
const R = 46, CX = 60, CY = 60;
const pt = (frac: number, r: number) => { const a = frac * 2 * Math.PI - Math.PI / 2; return [CX + r * Math.cos(a), CY + r * Math.sin(a)]; };
function wedge(frac: number) {
  if (frac <= 0) return '';
  if (frac >= 1) return `M ${CX} ${CY - R} A ${R} ${R} 0 1 1 ${CX - 0.01} ${CY - R} Z`;
  const [x, y] = pt(frac, R);
  return `M ${CX} ${CY} L ${CX} ${CY - R} A ${R} ${R} 0 ${frac > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;
}

export function ProblemTimer({ count }: { count: number }) {
  const n = Math.max(1, count);
  const [targetMin, setTargetMin] = useState(3);
  const [startAt, setStartAt] = useState<number | null>(null);
  const [cur, setCur] = useState(0);
  const [splits, setSplits] = useState<number[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [done, setDone] = useState(false);

  useEffect(() => { if (startAt == null || done) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [startAt, done]);
  const elapsed = startAt != null ? Math.max(0, Math.floor((now - startAt) / 1000)) : 0;
  const running = startAt != null && !done;
  const targetSec = targetMin * 60;
  const frac = elapsed / targetSec;
  const over = frac >= 1;
  const color = over ? '#dc2626' : frac >= 0.7 ? '#734db8' : '#734db8';

  function start() { setStartAt(Date.now()); setNow(Date.now()); setCur(0); setSplits([]); setDone(false); }
  function next() {
    const sec = startAt != null ? Math.max(0, Math.floor((Date.now() - startAt) / 1000)) : 0;
    const ns = [...splits, sec]; setSplits(ns);
    if (cur + 1 >= n) { setDone(true); setStartAt(null); }
    else { setCur(cur + 1); setStartAt(Date.now()); setNow(Date.now()); }
  }
  function reset() { setStartAt(null); setCur(0); setSplits([]); setDone(false); }
  const total = splits.reduce((a, b) => a + b, 0);

  if (done) {
    return (
      <div className="mb-3 rounded-xl border border-line bg-primary-100 px-3 py-2">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-micro font-bold text-primary-800">✅ 완료 · 총 {fmt(total)}</span>
          <button onClick={reset} className="ml-auto inline-flex items-center gap-1 text-micro font-bold text-neutral-500 hover:text-primary-800"><RotateCcw size={12} /> 다시</button>
        </div>
        {n > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {splits.map((s, i) => (
              <span key={i} className={`text-micro font-semibold rounded-full px-2 py-0.5 border ${s > targetSec ? 'border-danger/30 bg-danger-soft text-danger' : 'border-line bg-paper text-neutral-600'}`}>{i + 1}번 {fmt(s)}</span>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!running) {
    return (
      <div className="mb-3 rounded-xl border border-line bg-primary-100 px-3 py-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-micro font-bold text-neutral-600">⏱️ 문제당 목표</span>
          {MIN_OPTS.map(m => (
            <button key={m} onClick={() => setTargetMin(m)} className={`text-micro font-bold px-2 py-1 rounded-full border ${targetMin === m ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}>{m}분</button>
          ))}
          <button onClick={start} className="ml-auto inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600"><Play size={13} /> 타이머 시작</button>
        </div>
      </div>
    );
  }

  return (
    <div className={`mb-3 rounded-xl border px-3 py-2.5 ${over ? 'border-danger/30 bg-danger-soft animate-pulse' : 'border-line bg-primary-100'}`}>
      <div className="flex items-center gap-3">
        {/* 뽀모도로 원형 시계 */}
        <svg viewBox="0 0 120 120" className="w-20 h-20 shrink-0">
          <circle cx={CX} cy={CY} r={R} fill="#fff" stroke="#eee7f8" strokeWidth="2" />
          <path d={wedge(Math.min(1, frac))} fill={color} opacity={over ? 0.9 : 0.7} />
          {/* 시각 눈금 */}
          {Array.from({ length: 12 }).map((_, k) => { const [x1, y1] = pt(k / 12, R); const [x2, y2] = pt(k / 12, R - (k % 3 === 0 ? 7 : 4)); return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#a39bb5" strokeWidth={k % 3 === 0 ? 1.4 : 0.8} />; })}
          {/* 시계침 */}
          {(() => { const [hx, hy] = pt(Math.min(1, frac), R - 6); return <line x1={CX} y1={CY} x2={hx} y2={hy} stroke={color} strokeWidth="2.5" strokeLinecap="round" />; })()}
          <circle cx={CX} cy={CY} r="3" fill={color} />
        </svg>

        <div className="min-w-0 flex-1">
          <p className="text-micro font-bold text-neutral-600">문제 <b style={{ color }}>{cur + 1}</b>{n > 1 ? ` / ${n}` : ''} <span className="text-neutral-500">· 목표 {targetMin}분</span></p>
          <p className="text-screen font-black tabular-nums leading-tight" style={{ color }}>{fmt(elapsed)}</p>
          {over && <p className="text-micro font-bold text-danger">⏰ 목표시간 초과! 서둘러</p>}
          {splits.length > 0 && <p className="text-micro text-neutral-500 truncate">이전: {splits.map((s, i) => `${i + 1}번 ${fmt(s)}`).join(' · ')}</p>}
        </div>

        <button onClick={next} className="shrink-0 inline-flex items-center gap-1 text-micro font-bold text-white rounded-lg px-3 py-2 self-center" style={{ background: color }}>
          {cur + 1 >= n ? <><Square size={13} /> 종료</> : <><SkipForward size={13} /> 다음</>}
        </button>
      </div>
    </div>
  );
}
