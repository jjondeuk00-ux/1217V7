// 자료 등록 — 교재·단어장을 user_courses(kind=book|vocab)로 등록하고 플랜에 자동 반영.
// 인강 등록(PlanTab의 CurriculumView)과 분리된 독립 화면. PlanTab/HomeTab/WriteTab 미접촉.
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { registerMaterial, bumpMaterialDone, deleteMaterial, type MaterialKind } from '@/lib/materials';
import { BookOpen, Languages, Trash2, X } from 'lucide-react';
import { LoadingCards } from '@/components/LoadingCards';

interface MaterialRow {
  id: string;
  title: string;
  subject_area: string | null;
  total_lectures: number | null;
  done_lectures: number;
  weekly_target: number | null;
  kind: string;
  unit_label: string | null;
}

const AREAS = ['독해', '문법', '어휘', '논리', '수학'];
const BOOK_UNITS = ['단원', '페이지', '문제'];

export function MaterialsTab() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<MaterialRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [kind, setKind] = useState<MaterialKind>('book');
  const [title, setTitle] = useState('');
  const [area, setArea] = useState('독해');
  const [unit, setUnit] = useState('단원');
  const [total, setTotal] = useState('');
  const [daily, setDaily] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!profile?.id) { setLoading(false); return; }
    const { data } = await supabase
      .from('user_courses')
      .select('id,title,subject_area,total_lectures,done_lectures,weekly_target,kind,unit_label')
      .eq('user_id', profile.id)
      .in('kind', ['book', 'vocab'])
      .order('created_at', { ascending: true });
    setRows((data || []) as MaterialRow[]);
    setLoading(false);
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);

  function pickKind(k: MaterialKind) {
    setKind(k);
    if (k === 'vocab') { setArea('어휘'); setUnit('단어'); } else { setArea('독해'); setUnit('단원'); }
  }
  function resetForm() { setTitle(''); setTotal(''); setDaily(''); setStart(''); setEnd(''); }

  async function submit() {
    if (!profile?.id || !title.trim() || !total) { setErr('제목과 총 분량을 입력해 주세요.'); return; }
    setBusy(true); setErr('');
    try {
      const { assigned } = await registerMaterial(profile, {
        title, subjectArea: area, kind, unitLabel: unit,
        total: Number(total), dailyTarget: daily ? Number(daily) : null,
        startDate: start, endDate: end,
      });
      setMsg(assigned ? `등록했어요. 할 일 ${assigned}개가 일간·주간·월간 플랜에 자동으로 잡혔어요.` : '자료를 등록했어요. 기간을 정하면 플랜에 자동으로 잡혀요.');
      resetForm(); load();
    } catch { setErr('등록하지 못했어요. 잠시 후 다시 시도해 주세요.'); }
    setBusy(false);
  }
  async function bump(r: MaterialRow, d: number) { await bumpMaterialDone(r.id, r.total_lectures, r.done_lectures, d); load(); }
  async function del(r: MaterialRow) {
    if (!confirm(`'${r.title}' 자료를 지울까요? (이미 잡힌 플랜 할 일은 그대로 남아요)`)) return;
    await deleteMaterial(r.id); load();
  }

  const inCls = 'w-full px-4 py-3 rounded-[14px] bg-[#f6f3fb] border border-transparent text-[14px] text-[#1a1721] placeholder:text-[#a39bb5] focus:outline-none focus:border-[#a58ad6]';
  const kindLabel = (k: string) => (k === 'vocab' ? '단어장' : '교재');
  const step = (n: number, label: string) => (
    <p className="text-[13px] font-bold text-[#6f6a80] mb-1.5" data-step={n}>{label}</p>
  );
  const pill = (on: boolean) => `text-[13px] font-bold px-4 py-2 rounded-full transition-colors ${on ? 'bg-[#734db8] text-white' : 'bg-[#f6f3fb] text-[#6f6a80]'}`;
  const totalN = Number(total) || 0;
  const setTotalN = (n: number) => setTotal(n > 0 ? String(n) : '');
  const open = true; // 프로토타입(WF50)처럼 등록 폼을 처음부터 열어 둬요

  return (
    <div className="mt-4">
      {msg && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-[14px] bg-[#f1ecfa] px-4 py-3">
          <p className="text-[13px] font-bold text-[#4b2c83]">{msg}</p>
          <button onClick={() => setMsg('')} className="text-[#6f6a80]" aria-label="닫기"><X size={15} /></button>
        </div>
      )}

      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <p className="text-[24px] font-bold text-[#1a1721]">자료 등록</p>
          <p className="text-[13px] text-[#6f6a80] mt-0.5">교재·단어장을 등록하면 플랜에 자동으로 할 일이 잡혀요</p>
        </div>
      </div>

      {open && (
        <div className="rounded-[20px] bg-white p-4 space-y-4 mb-5">
          {/* 자료 유형 */}
          <div className="flex bg-[#ebe4f8] rounded-[14px] p-1">
            {(['book', 'vocab'] as MaterialKind[]).map((k) => (
              <button key={k} onClick={() => pickKind(k)} className={`flex-1 inline-flex items-center justify-center gap-1.5 text-[14px] font-bold py-2.5 rounded-[11px] transition-colors ${kind === k ? 'bg-white text-[#4b2c83]' : 'text-[#6f6a80]'}`}>
                {k === 'book' ? <BookOpen size={15} /> : <Languages size={15} />}{kindLabel(k)}
              </button>
            ))}
          </div>

          <div>
            {step(1, kind === 'vocab' ? '단어장 이름' : '교재 제목')}
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'vocab' ? '예: 뜯어먹는 영단어' : '예: 해커스 리딩 1200제'} className={inCls} />
          </div>

          {kind === 'book' && (
            <div>
              {step(2, '영역')}
              <div className="flex gap-2 flex-wrap">
                {AREAS.map((a) => <button key={a} onClick={() => setArea(a)} className={pill(area === a)}>{a}</button>)}
              </div>
            </div>
          )}

          <div>
            {step(kind === 'book' ? 3 : 2, '범위 · 단위')}
            {kind === 'book' && (
              <div className="flex gap-2 mb-2.5">
                {BOOK_UNITS.map((u) => <button key={u} onClick={() => setUnit(u)} className={`text-[13px] font-bold px-4 py-1.5 rounded-full ${unit === u ? 'bg-[#734db8] text-white' : 'bg-[#f6f3fb] text-[#6f6a80]'}`}>{u}</button>)}
              </div>
            )}
            <div className="flex items-center gap-2 rounded-[14px] bg-[#f6f3fb] pl-4 pr-1.5 py-1.5">
              <span className="text-[14px] text-[#6f6a80] flex-1">총 {unit} 수</span>
              <button onClick={() => setTotalN(Math.max(0, totalN - 1))} className="w-9 h-9 rounded-[10px] bg-white text-[#4b2c83] text-[18px] font-bold" aria-label="줄이기">−</button>
              <input value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="0" aria-label={`총 ${unit} 수`}
                className="w-14 text-center text-[16px] font-bold text-[#30253f] bg-transparent focus:outline-none" />
              <button onClick={() => setTotalN(totalN + 1)} className="w-9 h-9 rounded-[10px] bg-[#734db8] text-white text-[18px] font-bold" aria-label="늘리기">+</button>
            </div>
          </div>

          <div>
            {step(kind === 'book' ? 4 : 3, '목표 · 기간')}
            <div className="flex items-center gap-2 rounded-[14px] bg-[#f6f3fb] px-4 py-1.5 mb-2">
              <span className="text-[14px] text-[#6f6a80]">하루</span>
              <input value={daily} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="선택"
                className="w-16 py-1.5 text-[14px] font-bold text-[#30253f] bg-transparent focus:outline-none" />
              <span className="text-[14px] text-[#6f6a80]">{unit}</span>
            </div>
            <p className="text-[12px] text-[#6f6a80] mb-1.5 px-0.5">기간을 정하면 월간·주간·일간 플랜에 나눠서 잡아 드려요</p>
            <div className="flex items-center gap-2">
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} aria-label="시작일" className="flex-1 min-w-0 px-3 py-2.5 rounded-[14px] bg-[#f6f3fb] border border-transparent text-[13px] text-[#30253f] focus:outline-none focus:border-[#a58ad6]" />
              <span className="text-[#8b859b] text-[13px]">~</span>
              <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} aria-label="종료일" className="flex-1 min-w-0 px-3 py-2.5 rounded-[14px] bg-[#f6f3fb] border border-transparent text-[13px] text-[#30253f] focus:outline-none focus:border-[#a58ad6]" />
            </div>
          </div>

          {err && <p className="text-[13px] font-bold text-[#d65454]">{err}</p>}
          <button onClick={submit} disabled={busy} className="w-full py-[15px] rounded-2xl bg-[#734db8] text-white text-[16px] font-bold disabled:opacity-60">{busy ? '등록하는 중…' : '+ 자료 등록'}</button>
        </div>
      )}

      {/* 등록한 자료 */}
      {loading ? (
        <LoadingCards />
      ) : rows.length > 0 && (
        <>
          <p className="text-[14px] font-bold text-[#30253f] mb-2 px-0.5">등록한 자료 <span className="text-[#a39bb5] font-medium">{rows.length}</span></p>
          <div className="rounded-[20px] bg-white overflow-hidden">
            {rows.map((r, ri) => {
              const t = r.total_lectures || 0;
              const unitL = r.unit_label || (r.kind === 'vocab' ? '단어' : '단원');
              const pct = t ? Math.round((r.done_lectures / t) * 100) : 0;
              const left = Math.max(0, t - r.done_lectures);
              return (
                <div key={r.id} className={`p-4 ${ri > 0 ? 'border-t border-[#f0ebf7]' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className={`shrink-0 w-10 h-10 rounded-xl inline-flex items-center justify-center bg-[#f1ecfa] text-[#734db8]`}>
                        {r.kind === 'vocab' ? <Languages size={18} /> : <BookOpen size={18} />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[16px] font-bold text-[#30253f] truncate">{r.title}</p>
                        <p className="text-[13px] text-[#6f6a80] mt-0.5">{kindLabel(r.kind)} · {r.subject_area || '전체'} · 총 {t || '-'}{unitL}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[14px] font-bold text-[#734db8] tabular-nums">{r.done_lectures}/{t || '-'}</span>
                      <button onClick={() => del(r)} className="text-[#8b859b] hover:text-[#d65454]" aria-label="자료 삭제"><Trash2 size={15} /></button>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#f1ecfa] mt-3 overflow-hidden">
                    <div className="h-full rounded-full bg-[#734db8]" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-[12px] text-[#6f6a80]">{left}{unitL} 남음</span>
                    <div className="flex gap-1.5">
                      <button onClick={() => bump(r, -1)} className="w-8 h-8 rounded-[10px] bg-[#f1ecfa] text-[#4b2c83] font-bold" aria-label="한 만큼 줄이기">−</button>
                      <button onClick={() => bump(r, 1)} className="w-8 h-8 rounded-[10px] bg-[#734db8] text-white font-bold" aria-label="한 만큼 늘리기">+</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
