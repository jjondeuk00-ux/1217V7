import { useState } from 'react';
import { X } from 'lucide-react';

// 풀이 기록 (피그마 v2 · WF 19b) — 꼬집은 풀이 시간을 재지 않아요. 학생이 직접 적는 선택 항목.
//  - 걸린 시간(분), 영역 풀이 순서(누른 순서대로 번호), 못 풀거나 찍은 문항
export interface SolveLogValue { minutes: number | null; order: string[]; skipped: number[]; guessed: number[] }
export const EMPTY_SOLVE: SolveLogValue = { minutes: null, order: [], skipped: [], guessed: [] };

const solveKey = (examId: string) => `kkojib_solve_${examId}`;
export function saveSolveLocal(examId: string, v: SolveLogValue) { try { localStorage.setItem(solveKey(examId), JSON.stringify(v)); } catch { /* ignore */ } }
export function loadSolve(examId: string, row?: { solve_minutes?: number | null; solve_order?: string[] | null; skipped_q?: number[] | null; guessed_q?: number[] | null }): SolveLogValue | null {
  if (row && (row.solve_minutes != null || row.solve_order?.length || row.skipped_q?.length || row.guessed_q?.length)) {
    return { minutes: row.solve_minutes ?? null, order: row.solve_order || [], skipped: row.skipped_q || [], guessed: row.guessed_q || [] };
  }
  try { const v = localStorage.getItem(solveKey(examId)); return v ? (JSON.parse(v) as SolveLogValue) : null; } catch { return null; }
}
export const hasSolve = (v: SolveLogValue | null) => !!v && (v.minutes != null || v.order.length > 0 || v.skipped.length > 0 || v.guessed.length > 0);

const chip = (on: boolean) => `text-[13px] font-bold px-3 py-1.5 rounded-full ${on ? 'bg-[#734db8] text-white' : 'bg-white text-[#6f6a80]'}`;

export function SolveLogForm({ value, onChange, areas, numQ, limitMin }: { value: SolveLogValue; onChange: (v: SolveLogValue) => void; areas: string[]; numQ: number; limitMin?: number }) {
  const [qInput, setQInput] = useState('');
  // 못 풀거나 찍은 문항이 있나요? 있어요/없어요 (이미 적은 게 있으면 '있어요'로 시작)
  const [hasFlag, setHasFlag] = useState<boolean | null>(() => (value.skipped.length || value.guessed.length ? true : null));
  const set = (p: Partial<SolveLogValue>) => onChange({ ...value, ...p });
  const tapArea = (a: string) => set({ order: value.order.includes(a) ? value.order.filter((x) => x !== a) : [...value.order, a] });
  const addQ = () => {
    const nums = qInput.split(/[^0-9]+/).map(Number).filter((n) => n >= 1 && n <= numQ);
    if (!nums.length) return;
    const skipped = [...new Set([...value.skipped, ...nums.filter((n) => !value.guessed.includes(n))])].sort((a, b) => a - b);
    set({ skipped }); setQInput('');
  };
  const flip = (n: number) => {
    if (value.skipped.includes(n)) set({ skipped: value.skipped.filter((x) => x !== n), guessed: [...value.guessed, n].sort((a, b) => a - b) });
    else set({ guessed: value.guessed.filter((x) => x !== n), skipped: [...value.skipped, n].sort((a, b) => a - b) });
  };
  const remove = (n: number) => set({ skipped: value.skipped.filter((x) => x !== n), guessed: value.guessed.filter((x) => x !== n) });
  const tags = [...value.skipped.map((n) => [n, 'skip'] as const), ...value.guessed.map((n) => [n, 'guess'] as const)].sort((a, b) => a[0] - b[0]);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[14px] font-bold text-[#30253f]">풀이 기록 <span className="text-[12px] font-medium text-[#a39bb5]">선택</span></p>
        <p className="text-[12px] text-[#6f6a80] mt-0.5">꼬집은 풀이 시간을 재지 않아요. 타이머나 시계로 잰 시간을 적어 주세요. 리포트와 학교별 풀이 전략에 반영돼요.</p>
      </div>

      <div>
        <p className="text-[13px] font-bold text-[#30253f] mb-1.5">걸린 시간</p>
        <div className="flex items-center gap-2 rounded-[14px] bg-[#f6f3fb] focus-within:ring-1 focus-within:ring-[#a58ad6] px-4 py-2.5">
          <input inputMode="numeric" value={value.minutes ?? ''} onChange={(e) => { const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10); set({ minutes: Number.isFinite(n) ? Math.min(n, 300) : null }); }}
            placeholder="0" aria-label="걸린 시간(분)" className="w-16 text-[24px] font-bold text-[#734db8] outline-none bg-transparent" />
          <span className="text-[16px] font-bold text-[#4b2c83]">분</span>
          {limitMin && value.minutes != null && <span className="ml-auto text-[12px] text-[#6f6a80]">제한 {limitMin}분 중 {Math.max(0, limitMin - value.minutes)}분 남음</span>}
        </div>
        <div className="flex gap-1.5 flex-wrap mt-2">
          {[60, 80, 100].map((m) => <button key={m} type="button" onClick={() => set({ minutes: m })} className={chip(value.minutes === m)}>{m}분</button>)}
        </div>
      </div>

      <div>
        <p className="text-[13px] font-bold text-[#30253f]">영역 풀이 순서</p>
        <p className="text-[12px] text-[#6f6a80] mb-1.5">푼 순서대로 눌러 주세요. 누른 순서대로 번호가 붙어요.</p>
        <div className="flex gap-1.5 flex-wrap mb-2">
          <button type="button" onClick={() => set({ order: [...areas] })} className={chip(value.order.length === areas.length && areas.every((a, i) => value.order[i] === a))}>문제지 순서대로 풀었어요</button>
          <button type="button" onClick={() => set({ order: [] })} className={chip(false)}>건너뛰기</button>
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {areas.map((a) => { const i = value.order.indexOf(a); return (
            <button key={a} type="button" onClick={() => tapArea(a)} className={`inline-flex items-center gap-1.5 text-[13px] font-bold pr-3 py-1.5 rounded-full ${i >= 0 ? 'pl-1.5 bg-[#734db8] text-white' : 'pl-3 bg-white text-[#6f6a80]'}`}>
              {i >= 0 && <span className="w-5 h-5 rounded-full bg-white text-[#4b2c83] text-[11px] flex items-center justify-center">{i + 1}</span>}{a}
            </button>
          ); })}
        </div>
        {value.order.length > 0 && <p className="text-[13px] font-bold text-[#30253f] mt-2">{value.order.join(', ')} 순 <button type="button" onClick={() => set({ order: [] })} className="ml-1.5 text-[12px] text-[#734db8]">다시 고르기</button></p>}
      </div>

      <div>
        <p className="text-[13px] font-bold text-[#30253f] mb-1.5">못 풀거나 찍은 문항이 있나요?</p>
        <div className="flex gap-1.5 mb-2">
          <button type="button" onClick={() => setHasFlag(true)} className={chip(hasFlag === true)}>있어요</button>
          <button type="button" onClick={() => { setHasFlag(false); set({ skipped: [], guessed: [] }); setQInput(''); }} className={chip(hasFlag === false)}>없어요</button>
        </div>
        {hasFlag === true && (<>
        <div className="flex items-center gap-2 rounded-[14px] bg-[#f6f3fb] focus-within:ring-1 focus-within:ring-[#a58ad6] px-4 py-2.5">
          <input value={qInput} onChange={(e) => setQInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addQ(); } }}
            placeholder="문항 번호를 적어 주세요 (예: 29, 41)" className="flex-1 min-w-0 text-[14px] outline-none bg-transparent" />
          <button type="button" onClick={addQ} className="text-[13px] font-bold text-[#734db8]">추가</button>
        </div>
        {tags.length > 0 && (
          <div className="flex gap-1.5 flex-wrap mt-2">
            {tags.map(([n, k]) => (
              <span key={n} className="inline-flex items-center gap-1.5 rounded-full bg-[#f1ecfa] pl-3 pr-2 py-1">
                <button type="button" onClick={() => flip(n)} className="text-[13px] font-bold text-[#30253f]">{n}번 <span className="text-[12px] font-medium text-[#734db8]">{k === 'skip' ? '못 풂' : '찍음'}</span></button>
                <button type="button" onClick={() => remove(n)} aria-label={`${n}번 빼기`} className="text-[#a79fba]"><X size={12} strokeWidth={3} /></button>
              </span>
            ))}
          </div>
        )}
        <p className="text-[12px] text-[#6f6a80] mt-1.5">번호를 누르면 못 풂 / 찍음을 바꿀 수 있어요.</p>
        </>)}
      </div>
    </div>
  );
}

// 시험지 상세에 보여줄 '내 풀이 분석'
export function SolveLogCard({ v, numQ, limitMin }: { v: SolveLogValue; numQ: number; limitMin?: number }) {
  const rows: [string, string][] = [];
  if (v.minutes != null && numQ) { const sec = Math.round((v.minutes * 60) / numQ); rows.push(['문항당 평균', `약 ${Math.floor(sec / 60)}분 ${sec % 60}초`]); }
  if (v.skipped.length || v.guessed.length) rows.push(['못 풀거나 찍은 문항', [...v.skipped.map((n) => `${n}번 (못 풂)`), ...v.guessed.map((n) => `${n}번 (찍음)`)].join(', ')]);
  if (v.order.length) rows.push(['풀이 순서', v.order.join(', ') + ' 순']);
  const pct = v.minutes != null && limitMin ? Math.min(100, Math.round((v.minutes / limitMin) * 100)) : null;
  return (
    <div className="mt-3 rounded-2xl bg-white p-4">
      <p className="text-[14px] font-bold text-[#30253f]">내 풀이 분석</p>
      <p className="text-[12px] text-[#6f6a80] mt-0.5">직접 적은 시간 기준이에요. 꼬집은 풀이 시간을 재지 않아요.</p>
      {v.minutes != null && (
        <>
          {pct != null && <div className="h-[6px] rounded-full bg-[#ebe4f8] mt-3 overflow-hidden"><div className="h-full rounded-full bg-[#734db8]" style={{ width: `${pct}%` }} /></div>}
          <p className="flex mt-1.5 text-[12px]"><span className="font-bold text-[#4b2c83]">{v.minutes}분 사용</span>{limitMin && <span className="ml-auto text-[#6f6a80]">제한 {limitMin}분 · {Math.max(0, limitMin - v.minutes)}분 남음</span>}</p>
        </>
      )}
      <div className="mt-2 space-y-1.5">
        {rows.map(([k, val]) => <p key={k} className="flex gap-3 text-[13px]"><span className="text-[#6f6a80] shrink-0">{k}</span><span className="ml-auto text-right font-bold text-[#30253f]">{val}</span></p>)}
      </div>
    </div>
  );
}
