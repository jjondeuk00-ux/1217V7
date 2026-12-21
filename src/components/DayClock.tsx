import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Plus, X, Pencil, Check, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';

// 홈: 그날 플랜을 동그란 생활계획표(24시간 시계) + 리스트로. 일정 추가/수정/삭제, 완료 체크(오늘 한 일).
interface Block { s: string; e: string; label: string; color: string }
const DOW_KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DOW_LABEL: Record<string, string> = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' };
const PALETTE = ['#8f6bd0', '#7FA9C9', '#a58ad6', '#C99BB0', '#A99BC9', '#3d8f61', '#d98a8a', '#a39bb5'];

const toH = (t: string) => { const [h, m] = t.split(':').map(Number); return (h || 0) + (m || 0) / 60; };
const disp = (t: string) => { const [h, m] = t.split(':').map(Number); const pm = h >= 12; const h12 = ((h + 11) % 12) + 1; return `${pm ? '오후' : '오전'} ${h12}:${String(m).padStart(2, '0')}`; };
const keyOf = (b: Block) => `${b.s}~${b.e}|${b.label}`;
const CX = 120, CY = 120, RR = 96;
function ptOnClock(hour: number, r: number) { const a = (hour / 24) * 2 * Math.PI - Math.PI / 2; return [CX + r * Math.cos(a), CY + r * Math.sin(a)]; }
function wedge(s: number, e: number) {
  if (e <= s) e = s + 0.01;
  const [x1, y1] = ptOnClock(s, RR), [x2, y2] = ptOnClock(e, RR);
  const large = e - s > 12 ? 1 : 0;
  return `M ${CX} ${CY} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${RR} ${RR} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

// 시간 입력: 숫자(시/분) + 오전/오후. 시(hour)에 13~24를 넣으면 자동으로 오후로 넘어감.
function TimeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h24, m] = value.split(':').map(Number);
  const pm = h24 >= 12; const h12 = ((h24 + 11) % 12) + 1;
  const set = (nh12: number, nm: number, npm: boolean) => {
    let hh = (nh12 % 12) + (npm ? 12 : 0); if (hh > 23) hh = 23;
    onChange(`${String(hh).padStart(2, '0')}:${String(Math.max(0, Math.min(59, nm))).padStart(2, '0')}`);
  };
  return (
    <span className="inline-flex items-center gap-0.5">
      <button type="button" onClick={() => set(h12, m, !pm)} className={`text-micro font-bold px-1.5 py-1 rounded-md border ${pm ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-primary-100 text-primary-800 border-primary-200'}`}>{pm ? '오후' : '오전'}</button>
      <input inputMode="numeric" value={h12} onChange={e => { const v = parseInt(e.target.value.replace(/\D/g, '') || '0', 10); if (v >= 13 && v <= 24) set(v - 12, m, true); else set(Math.max(1, Math.min(12, v || 12)), m, pm); }}
        className="w-9 text-center border border-line rounded-md px-1 py-1 text-caption outline-none focus:border-primary-500" />
      <span className="text-neutral-500">:</span>
      <input inputMode="numeric" value={String(m).padStart(2, '0')} onChange={e => set(h12, parseInt(e.target.value.replace(/\D/g, '') || '0', 10), pm)}
        className="w-9 text-center border border-line rounded-md px-1 py-1 text-caption outline-none focus:border-primary-500" />
    </span>
  );
}

export function DayClock() {
  const { profile } = useAuth();
  const [all, setAll] = useState<Record<string, Block[]>>({});
  const [doneSet, setDoneSet] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [ns, setNs] = useState('09:00'); const [ne, setNe] = useState('10:00'); const [nl, setNl] = useState('');

  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const todayKey = DOW_KEY[kst.getUTCDay()];
  const kstDay = kst.toISOString().slice(0, 10);
  const blocks = (all[todayKey] || []).slice().sort((a, b) => toH(a.s) - toH(b.s));

  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('study_plan').select('blocks').eq('user_id', profile.id).maybeSingle()
      .then(({ data }) => { if (data?.blocks && typeof data.blocks === 'object') setAll(data.blocks as Record<string, Block[]>); });
    supabase.from('day_done').select('block_key').eq('user_id', profile.id).eq('done_date', kstDay)
      .then(({ data }) => setDoneSet(new Set((data || []).map(r => r.block_key as string))));
  }, [profile?.id, kstDay]);

  async function saveBlocks(next: Record<string, Block[]>) {
    setAll(next);
    if (profile?.id) await supabase.from('study_plan').upsert({ user_id: profile.id, blocks: next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  }
  const setToday = (list: Block[]) => saveBlocks({ ...all, [todayKey]: list });

  function addBlock() {
    if (!nl.trim()) { toast('할 일 이름을 적어 주세요.'); return; }
    const color = PALETTE[(all[todayKey]?.length || 0) % PALETTE.length];
    setToday([...(all[todayKey] || []), { s: ns, e: ne, label: nl.trim(), color }]); setNl('');
  }
  function editBlock(idx: number, patch: Partial<Block>) {
    const cur = all[todayKey] || []; setToday(cur.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
  }
  function removeBlock(idx: number) { const cur = all[todayKey] || []; setToday(cur.filter((_, i) => i !== idx)); }

  async function toggleDone(b: Block) {
    if (!profile?.id) return;
    const k = keyOf(b);
    const next = new Set(doneSet);
    if (next.has(k)) { next.delete(k); setDoneSet(next); await supabase.from('day_done').delete().eq('user_id', profile.id).eq('done_date', kstDay).eq('block_key', k); }
    else { next.add(k); setDoneSet(next); await supabase.from('day_done').upsert({ user_id: profile.id, done_date: kstDay, block_key: k }, { onConflict: 'user_id,done_date,block_key' }); window.dispatchEvent(new CustomEvent('studylog')); }
    window.dispatchEvent(new CustomEvent('daydone'));
  }

  const todo = blocks.filter(b => !doneSet.has(keyOf(b)));
  const doneList = blocks.filter(b => doneSet.has(keyOf(b)));

  return (
    <div className="rounded-3xl border border-line bg-paper p-5 shadow-sm">
      <div className="flex items-baseline justify-between mb-3">
        <p className="text-caption font-extrabold text-neutral-800">오늘의 생활계획표<span className="text-micro font-medium text-neutral-500">({DOW_LABEL[todayKey]}요일)</span></p>
        <button onClick={() => setEditing(v => !v)} className="text-micro font-bold text-primary-800 hover:text-primary-800 inline-flex items-center gap-1">
          {editing ? <><Check size={13} /> 완료</> : <><Pencil size={13} /> 편집</>}
        </button>
      </div>

      <div className="flex gap-4 items-start flex-col sm:flex-row">
        <svg viewBox="0 0 240 240" className="w-40 h-40 shrink-0 mx-auto sm:mx-0">
          <circle cx={CX} cy={CY} r={RR} fill="#f1ecfa" stroke="#eee7f8" strokeWidth="1.5" />
          {blocks.map((b, i) => <path key={i} d={wedge(toH(b.s), toH(b.e))} fill={b.color} opacity={doneSet.has(keyOf(b)) ? 0.35 : 0.85} />)}
          {Array.from({ length: 24 }).map((_, h) => { const [x1, y1] = ptOnClock(h, RR), [x2, y2] = ptOnClock(h, RR - (h % 6 === 0 ? 9 : 4)); return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#a39bb5" strokeWidth={h % 6 === 0 ? 1.6 : 0.8} />; })}
          {[0, 6, 12, 18].map(h => { const [x, y] = ptOnClock(h, RR - 20); return <text key={h} x={x} y={y} fontSize="11" fontWeight="700" fill="#8b859b" textAnchor="middle" dominantBaseline="central">{h}</text>; })}
          <circle cx={CX} cy={CY} r="3" fill="#6f6a80" />
        </svg>

        <div className="flex-1 min-w-0 w-full">
          {blocks.length === 0 ? (
            <p className="text-micro text-neutral-500">아직 오늘 계획이 없어. <b>편집</b>으로 시간대별 할 일을 넣어봐.</p>
          ) : editing ? (
            // 편집 중엔 재정렬하지 않고 원래 순서로 고정(시간 바꿔도 포커스 안 튀게)
            <div className="space-y-1.5">
              <p className="text-micro text-neutral-500 mb-0.5">시간·내용을 바로 고칠 수 있어. 바꾸면 자동 저장돼.</p>
              {(all[todayKey] || []).map((b, idx) => (
                <div key={idx} className="flex items-center gap-1.5 flex-wrap rounded-lg border border-line bg-primary-100 px-2 py-1.5">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: b.color }} />
                  <TimeField value={b.s} onChange={v => editBlock(idx, { s: v })} />
                  <span className="text-neutral-500">~</span>
                  <TimeField value={b.e} onChange={v => editBlock(idx, { e: v })} />
                  <input value={b.label} onChange={e => editBlock(idx, { label: e.target.value })} className="flex-1 min-w-[80px] border border-line rounded-md px-2 py-1 text-caption outline-none focus:border-primary-500" />
                  <button onClick={() => removeBlock(idx)} className="text-neutral-500 hover:text-danger shrink-0"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          ) : (
            <>
              {/* 오늘 할 일 */}
              <div className="space-y-1.5">
                {todo.map((b, i) => (
                  <button key={i} onClick={() => toggleDone(b)} className="w-full flex items-center gap-2 text-caption text-left">
                    <span className="w-4 h-4 rounded border border-primary-200 shrink-0" />
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: b.color }} />
                    <span className="tabular-nums text-neutral-500 shrink-0">{disp(b.s)}~{disp(b.e)}</span>
                    <span className="font-bold text-neutral-800 truncate">{b.label}</span>
                  </button>
                ))}
                {todo.length === 0 && <p className="text-micro text-primary-800 font-bold">오늘 계획 다 했어!</p>}
              </div>
              {/* 오늘 한 일 */}
              {doneList.length > 0 && (
                <div className="mt-2.5 pt-2.5 border-t border-dashed border-line">
                  <p className="text-micro font-bold text-neutral-500 mb-1">오늘 한 일 {doneList.length}</p>
                  <div className="space-y-1">
                    {doneList.map((b, i) => (
                      <button key={i} onClick={() => toggleDone(b)} className="w-full flex items-center gap-2 text-micro text-left text-neutral-500">
                        <Check size={15} className="text-primary-800 shrink-0" />
                        <span className="tabular-nums shrink-0">{disp(b.s)}~{disp(b.e)}</span>
                        <span className="line-through truncate">{b.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {editing && (
        <div className="mt-3 rounded-xl border border-line bg-primary-100 p-2.5 flex items-center gap-1.5 flex-wrap">
          <TimeField value={ns} onChange={setNs} />
          <span className="text-neutral-500">~</span>
          <TimeField value={ne} onChange={setNe} />
          <input value={nl} onChange={e => setNl(e.target.value)} onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing)) addBlock(); }} placeholder="할 일 (예: 영어 독해)"
            className="flex-1 min-w-[90px] border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500" />
          <button onClick={addBlock} className="px-3 py-1.5 rounded-lg bg-primary-600 text-white text-caption font-bold inline-flex items-center gap-1"><Plus size={14} /> 추가</button>
        </div>
      )}
      <p className="text-micro text-neutral-500 mt-3 text-center">체크하면 <b>오늘 한 일</b>로 넘어가고 플래너에도 반영돼. 공부 시간은 학습 시작→완료로 자동 기록.</p>
    </div>
  );
}
