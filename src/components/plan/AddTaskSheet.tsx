// 할 일 추가 (피그마 WF 47) + 인강 수강 배정 (WF 35) + 기출 풀기 배정 (WF 37)
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { BottomSheet } from '@/components/vocab/Sheet';
import { AppButton } from '@/components/CommonControls';
import { X, ArrowRight, Monitor, FileText, PencilLine, Check, Plus, Minus, CalendarDays, ChevronDown, ChevronLeft } from 'lucide-react';
import {
  type Assignment, type Course, type PlanProfile, type Kind,
  addDays, slashMd, mdOf, dowOf, distributeCourse, insertTasks, lastAssigned, unitOf, normSchool,
} from './planShared';

const primaryBtn = 'w-full flex items-center justify-center gap-1.5 min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold disabled:opacity-50';
const fieldCls = 'w-full px-4 py-3 rounded-control bg-paper border border-transparent text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:border-primary-400';
function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed bottom-0 inset-x-0 z-[71] bg-[rgba(255,255,255,0.94)] backdrop-blur-md border-t border-primary-200 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
      <div className="max-w-[620px] mx-auto">{children}</div>
    </div>
  );
}
const AREAS = ['독해', '문법', '어휘', '논리'];

// 전체 화면 시트 껍데기
export function PlanSheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] bg-primary-50 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="max-w-[660px] mx-auto px-5 pt-6 pb-32">{children}</div>
    </div>
  );
}

function SheetHead({ title, sub, onBack, close }: { title: string; sub?: string; onBack: () => void; close?: boolean }) {
  return (
    <div className="mb-4">
      <button onClick={onBack} className="flex items-center gap-2.5 text-screen font-bold text-neutral-900" aria-label={close ? '닫기' : '뒤로'}>
        {close ? <X size={22} /> : <ChevronLeft size={22} />} {title}
      </button>
      {sub && <p className="text-caption text-neutral-500 mt-1">{sub}</p>}
    </div>
  );
}

function Step({ n, label }: { n: number; label: string }) {
  return (
    <p className="flex items-center gap-2 text-body font-bold text-neutral-800 mt-5 mb-2.5">
      <span className="w-[22px] h-[22px] rounded-full bg-primary-100 text-primary-600 text-micro flex items-center justify-center">{n}</span>{label}
    </p>
  );
}

function Chip({ on, children, onClick }: { on: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`px-4 py-2 rounded-full text-caption font-bold transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{children}</button>
  );
}

// 오늘 / 내일 / 날짜 선택
function DatePick({ today, value, onChange, wide }: { today: string; value: string; onChange: (v: string) => void; wide?: boolean }) {
  const tmr = addDays(today, 1);
  const custom = value !== today && value !== tmr;
  const cls = (on: boolean) => wide
    ? `flex-1 py-2.5 rounded-control text-caption transition-colors ${on ? 'bg-paper text-primary-800 font-bold' : 'text-neutral-600 font-medium'}`
    : `px-4 py-2 rounded-full text-caption font-bold transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`;
  return (
    <div className={wide ? 'flex gap-1 p-1 rounded-control bg-primary-200' : 'flex gap-2'}>
      <button onClick={() => onChange(today)} className={cls(value === today)}>오늘 {slashMd(today)}</button>
      <button onClick={() => onChange(tmr)} className={cls(value === tmr)}>내일</button>
      <label className={`${cls(custom)} relative cursor-pointer text-center`}>
        {custom ? `${mdOf(value)} (${dowOf(value)})` : '날짜 선택'}
        <input type="date" value={value} min={today} onChange={(e) => e.target.value && onChange(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
      </label>
    </div>
  );
}

type Repeat = 'none' | 'daily' | 'weekly' | 'weekday';
const REPEAT_LABEL: Record<Repeat, string> = { none: '안 함', daily: '매일', weekly: '매주', weekday: '평일' };
const REPEAT_WEEKS = 4; // 반복은 4주 동안 만들어요

// ---------- WF 47 할 일 추가 ----------
export function AddTaskSheet({ today, date, profile, courses, tasks, onClose, onSaved }: {
  today: string; date: string; profile: PlanProfile; courses: Course[]; tasks: Assignment[]; onClose: () => void; onSaved: (msg?: string) => void;
}) {
  const [mode, setMode] = useState<'pick' | 'lecture' | 'exam'>('pick');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [area, setArea] = useState('');
  const [when, setWhen] = useState(date);
  const [repeat, setRepeat] = useState<Repeat>('none');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  if (mode === 'lecture') return <LectureAssignSheet today={today} date={when} profile={profile} courses={courses} tasks={tasks} onBack={() => setMode('pick')} onSaved={onSaved} />;
  if (mode === 'exam') return <ExamAssignSheet today={today} date={when} profile={profile} onBack={() => setMode('pick')} onSaved={onSaved} />;

  const dates = (() => {
    if (repeat === 'none') return [when];
    const out: string[] = [];
    for (let i = 0; i < REPEAT_WEEKS * 7; i++) {
      const d = addDays(when, i); const g = new Date(d + 'T00:00:00Z').getUTCDay();
      if (repeat === 'daily' || (repeat === 'weekly' && i % 7 === 0) || (repeat === 'weekday' && g >= 1 && g <= 5)) out.push(d);
    }
    return out;
  })();
  const save = async () => {
    if (!title.trim()) return;
    setSaving(true); setErr('');
    const detail = [amount.trim(), area].filter(Boolean).join(' · ') || null;
    const { error } = await insertTasks(profile, dates.map((d) => ({ title: title.trim(), detail, due_date: d, kind: 'custom' as Kind })));
    setSaving(false);
    if (error) { setErr('저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    onSaved(dates.length > 1 ? `할 일 ${dates.length}개를 ${REPEAT_LABEL[repeat]} 반복으로 넣었어요.` : undefined);
  };
  const whenLabel = when === today ? `오늘 ${slashMd(today)}` : when === addDays(today, 1) ? '내일' : `${mdOf(when)} (${dowOf(when)})`;
  const typeCard = (icon: ReactNode, tint: string, name: string, desc: string, right: ReactNode, onClick: () => void, on = false) => (
    <button onClick={onClick} className={`w-full flex items-center gap-3 p-4 text-left ${on ? 'bg-neutral-50' : ''}`}>
      <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: tint }}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-section font-bold text-neutral-900">{name}</span>
        <span className="block text-micro text-neutral-600 mt-0.5">{desc}</span>
      </span>
      {right}
    </button>
  );
  return (
    <BottomSheet title="할 일 추가" sub={`${whenLabel} 플랜에 추가`} onClose={onClose}>
      <p className="text-caption font-bold text-neutral-600 mb-2">유형</p>
      <div className="rounded-card bg-paper overflow-hidden divide-y divide-line">
        {typeCard(<Monitor size={20} className="text-primary-600" />, '#f1ecfa', '인강 수강', '커리큘럼에서 강 범위 배정',
          <span className="flex items-center gap-1 text-caption font-bold text-primary-600">배정 <ArrowRight size={14} /></span>, () => setMode('lecture'))}
        {typeCard(<FileText size={20} className="text-primary-600" />, '#f1ecfa', '기출 풀기', '학교·연도 기출 1세트',
          <span className="flex items-center gap-1 text-caption font-bold text-primary-600">선택 <ArrowRight size={14} /></span>, () => setMode('exam'))}
        {typeCard(<PencilLine size={20} className="text-primary-600" />, '#f1ecfa', '직접 입력', '자유 할 일',
          <span className="w-6 h-6 rounded-full bg-primary-600 text-white flex items-center justify-center"><Check size={14} strokeWidth={3} /></span>, () => {}, true)}
      </div>

      <div className="flex items-center gap-3 my-4"><span className="flex-1 h-px bg-primary-200" /><span className="text-micro text-neutral-500">직접 입력</span><span className="flex-1 h-px bg-primary-200" /></div>

      <p className="text-caption font-bold text-neutral-600 mb-2">할 일 내용</p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="할 일 내용" placeholder="예: 독해 지문 2개 정독 + 모르는 단어 정리" className={fieldCls} />
      <p className="text-caption font-bold text-neutral-600 mt-4 mb-2">분량 (구체적으로)</p>
      <div className="flex gap-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="분량" placeholder="예: 지문 2개 · 50단어" className={`${fieldCls} flex-1 min-w-0`} />
        <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="영역"
          className="shrink-0 px-3 rounded-control bg-paper text-body font-bold text-neutral-800 focus:outline-none">
          <option value="">영역</option>
          {[...AREAS, '기타'].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>
      <p className="text-caption font-bold text-neutral-600 mt-4 mb-2">언제</p>
      <DatePick today={today} value={when} onChange={setWhen} />
      <p className="text-caption font-bold text-neutral-600 mt-4 mb-2">반복</p>
      <div className="flex gap-2 flex-wrap">
        {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => <Chip key={r} on={repeat === r} onClick={() => setRepeat(r)}>{REPEAT_LABEL[r]}</Chip>)}
      </div>
      {repeat !== 'none' && <p className="text-micro text-neutral-600 mt-2">{mdOf(when)}부터 {REPEAT_WEEKS}주 동안 {dates.length}번 넣어요.</p>}
      {err && <p className="text-caption text-danger mt-3">{err}</p>}
      <AppButton onClick={save} busy={saving} disabled={!title.trim()} className="mt-4">
        <Plus size={18} /> {saving ? '추가하는 중...' : when === today ? '오늘 할 일에 추가' : '할 일에 추가'}
      </AppButton>
    </BottomSheet>
  );
}

// ---------- WF 35 인강 수강 (기존 강좌 진도 배정 / 새 커리큘럼 등록) ----------
export function LectureAssignSheet({ today, date, profile, courses, tasks, initialNew, onBack, onSaved }: {
  today: string; date: string; profile: PlanProfile; courses: Course[]; tasks: Assignment[]; initialNew?: boolean; onBack: () => void; onSaved: (msg?: string) => void;
}) {
  const lec = courses.filter((c) => !c.kind || c.kind === 'lecture');
  const [pickId, setPickId] = useState<string>(initialNew || !lec.length ? 'new' : lec[0].id);
  const course = lec.find((c) => c.id === pickId) || null;
  // 새 강좌
  const [title, setTitle] = useState('');
  const [area, setArea] = useState('독해');
  const [total, setTotal] = useState(24);
  const [weekly, setWeekly] = useState('');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addDays(today, 27));
  // 기존 강좌
  const next = course ? Math.max(lastAssigned(course, tasks), course.done_lectures) + 1 : 1;
  const left = course ? Math.max(0, (course.total_lectures || 0) - next + 1) : 0;
  const [count, setCount] = useState(3);
  const [when, setWhen] = useState(date);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (course) setCount(Math.max(1, Math.min(course.weekly_target ? Math.ceil(course.weekly_target / 5) : 3, left || 1))); }, [pickId]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveExisting = async () => {
    if (!course) return;
    const total = course.total_lectures || 0;
    const b = total ? Math.min(total, next + count - 1) : next + count - 1;
    if (total && next > total) return;
    const u = unitOf(course);
    setSaving(true); setErr('');
    const { error } = await insertTasks(profile, [{ title: `${course.title} ${next === b ? `${next}${u}` : `${next}~${b}${u}`}`, detail: `${b - next + 1}${u} 수강`, due_date: when, kind: 'lecture' }]);
    setSaving(false);
    if (error) { setErr('저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    onSaved();
  };
  const saveNew = async () => {
    if (!title.trim() || !profile?.id) return;
    setSaving(true); setErr('');
    const weeklyN = weekly ? Number(weekly) : null;
    const { error } = await supabase.from('user_courses').insert({ user_id: profile.id, title: title.trim(), subject_area: area, total_lectures: total, weekly_target: weeklyN, done_lectures: 0 });
    if (error) { setSaving(false); setErr('커리큘럼을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    const rows = distributeCourse(title.trim(), start, end, total, weeklyN);
    let msg = '커리큘럼을 등록했어요.';
    if (rows.length) {
      const r = await insertTasks(profile, rows.map((x) => ({ ...x, kind: 'lecture' as Kind })));
      if (!r.error) msg = `커리큘럼을 등록하고 ${rows.length}개 수업을 플랜에 나눠 넣었어요.`;
    }
    setSaving(false);
    onSaved(msg);
  };
  const isNew = pickId === 'new';
  return (
    <PlanSheet onClose={onBack}>
      <SheetHead title="인강 수강" sub={isNew ? '듣는 인강을 등록하면 기간에 맞춰 나눠 넣어요' : '커리큘럼에서 강의를 골라 할 일에 넣어요'} onBack={onBack} />
      <Step n={1} label="수강할 커리큘럼" />
      {lec.length > 0 && (
        <div className="flex gap-2 flex-wrap mb-3">
          {lec.map((c) => <Chip key={c.id} on={pickId === c.id} onClick={() => setPickId(c.id)}>{c.title}</Chip>)}
          <Chip on={isNew} onClick={() => setPickId('new')}>+ 새 강의</Chip>
        </div>
      )}
      {isNew ? (
        <>
          <p className="text-caption font-bold text-neutral-600 mb-2">강의명</p>
          <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="강의·교재 이름" placeholder="예: 김영 독해 올인원" className={fieldCls} />
          <p className="text-caption font-bold text-neutral-600 mt-4 mb-2">영역</p>
          <div className="flex gap-2 flex-wrap">{[...AREAS, '수학'].map((a) => <Chip key={a} on={area === a} onClick={() => setArea(a)}>{a}</Chip>)}</div>
          <Step n={2} label="범위 선택" />
          <Stepper label="강의 수" value={total} unit="강" min={1} max={300} onChange={setTotal} />
          <Step n={3} label="계획하기" />
          <div className="rounded-card bg-paper px-4 py-3.5">
            <p className="flex items-center gap-1.5 text-caption font-bold text-neutral-600 mb-2"><CalendarDays size={14} className="text-primary-600" /> 수강 기간</p>
            <div className="flex items-center gap-2">
              <input type="date" aria-label="시작일" value={start} onChange={(e) => setStart(e.target.value)} className="flex-1 min-w-0 px-3 py-2 rounded-control bg-neutral-100 text-caption text-neutral-800" />
              <span className="text-neutral-500">~</span>
              <input type="date" aria-label="종료일" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className="flex-1 min-w-0 px-3 py-2 rounded-control bg-neutral-100 text-caption text-neutral-800" />
            </div>
            <input value={weekly} aria-label="주당 강수" onChange={(e) => setWeekly(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="주당 강수 (비우면 기간에 맞춰 자동)"
              className="w-full mt-2 px-3 py-2 rounded-control bg-neutral-100 text-caption text-neutral-800 placeholder:text-neutral-500 focus:outline-none" />
          </div>
          {err && <p className="text-caption text-danger mt-3">{err}</p>}
          <BottomBar><button onClick={saveNew} disabled={saving || !title.trim() || !start || !end || end < start} className={primaryBtn}>
            <Plus size={18} /> {saving ? '등록하는 중...' : '커리큘럼 등록'}
          </button></BottomBar>
        </>
      ) : course && (
        <>
          <p className="text-caption text-neutral-600">
            {course.subject_area || '전체'} · 총 {course.total_lectures || '-'}{unitOf(course)} · {left > 0 || !course.total_lectures ? `다음은 ${next}${unitOf(course)}부터예요` : '모두 배정했어요'}
          </p>
          <Step n={2} label="범위 선택" />
          <Stepper label="강의 수" value={count} unit={unitOf(course)} min={1} max={left || 50} onChange={setCount}
            hint={`${next}~${course.total_lectures ? Math.min(course.total_lectures, next + count - 1) : next + count - 1}${unitOf(course)}`} />
          <Step n={3} label="계획하기" />
          <DatePick today={today} value={when} onChange={setWhen} wide />
          {err && <p className="text-caption text-danger mt-3">{err}</p>}
          <BottomBar><button onClick={saveExisting} disabled={saving || (!!course.total_lectures && left <= 0)} className={primaryBtn}>
            <Plus size={18} /> {saving ? '추가하는 중...' : '할 일에 추가'}
          </button></BottomBar>
        </>
      )}
    </PlanSheet>
  );
}

function Stepper({ label, value, unit, min, max, onChange, hint }: { label: string; value: number; unit: string; min: number; max: number; onChange: (n: number) => void; hint?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-card bg-paper px-4 py-3">
      <span className="text-body font-bold text-neutral-900">{label}</span>
      <button onClick={() => onChange(Math.max(min, value - 1))} className="w-8 h-8 rounded-control bg-primary-100 text-primary-600 flex items-center justify-center" aria-label="줄이기"><Minus size={15} /></button>
      <span className="min-w-[48px] text-center text-section font-bold text-primary-600 tabular-nums">{value}{unit}</span>
      <button onClick={() => onChange(Math.min(max, value + 1))} className="w-8 h-8 rounded-control bg-primary-600 text-white flex items-center justify-center" aria-label="늘리기"><Plus size={15} /></button>
      {hint && <span className="ml-auto text-caption font-medium text-neutral-600">{hint}</span>}
    </div>
  );
}

// ---------- WF 37 기출 풀기 ----------
interface BankRow { school: string; year: string | number }
export function ExamAssignSheet({ today, date, profile, onBack, onSaved }: {
  today: string; date: string; profile: PlanProfile; onBack: () => void; onSaved: (msg?: string) => void;
}) {
  const [bank, setBank] = useState<BankRow[] | null>(null);
  const [school, setSchool] = useState('');
  const [year, setYear] = useState('');
  const [when, setWhen] = useState(date);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    supabase.from('exam_bank').select('school, year').in('subject', ['english', 'both']).then(({ data, error }) => {
      if (!alive) return;
      setBank(error ? [] : ((data || []) as BankRow[]));
    });
    return () => { alive = false; };
  }, []);
  const schools = useMemo(() => [...new Set((bank || []).map((r) => r.school).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')), [bank]);
  const years = useMemo(() => [...new Set((bank || []).filter((r) => r.school === school).map((r) => String(r.year)))].sort((a, b) => Number(b) - Number(a)), [bank, school]);
  useEffect(() => {
    if (!school && schools.length) {
      const mine = profile?.target_school ? schools.find((s) => normSchool(s) === normSchool(profile.target_school!)) : undefined;
      setSchool(mine || schools[0]);
    }
  }, [schools]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (years.length && !years.includes(year)) setYear(years[0]); }, [years]); // eslint-disable-line react-hooks/exhaustive-deps
  const manual = bank !== null && schools.length === 0;
  const save = async () => {
    if (!school.trim() || !year.trim()) return;
    setSaving(true); setErr('');
    const { error } = await insertTasks(profile, [{ title: `${school.trim()} ${year.trim()} 기출 1세트`, detail: '풀고 채점까지 · 걸린 시간은 직접 적어요', due_date: when, kind: 'exam' }]);
    setSaving(false);
    if (error) { setErr('저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    onSaved();
  };
  const selCls = 'w-full appearance-none px-4 py-3 pr-9 rounded-control bg-paper border border-transparent text-body font-bold text-neutral-900 focus:outline-none focus:border-primary-400';
  return (
    <PlanSheet onClose={onBack}>
      <SheetHead title="기출 풀기" sub="기출 세트를 골라 할 일에 넣어요" onBack={onBack} />
      <Step n={1} label="기출문제 선택" />
      {bank === null ? (
        <p className="text-caption text-neutral-600 py-3">기출 목록을 불러오는 중...</p>
      ) : (
        <div className="flex gap-3">
          <label className="flex-1 min-w-0">
            <span className="block text-caption font-bold text-neutral-600 mb-1.5">학교</span>
            {manual ? <input value={school} aria-label="학교" onChange={(e) => setSchool(e.target.value)} placeholder="예: 한양대" className={selCls} /> : (
              <span className="relative block">
                <select value={school} aria-label="학교" onChange={(e) => setSchool(e.target.value)} className={selCls}>{schools.map((s) => <option key={s} value={s}>{s}</option>)}</select>
                <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-primary-600 pointer-events-none" />
              </span>
            )}
          </label>
          <label className="flex-1 min-w-0">
            <span className="block text-caption font-bold text-neutral-600 mb-1.5">연도</span>
            {manual ? <input value={year} aria-label="연도" onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="예: 2024" className={selCls} /> : (
              <span className="relative block">
                <select value={year} aria-label="연도" onChange={(e) => setYear(e.target.value)} className={selCls}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
                <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-primary-600 pointer-events-none" />
              </span>
            )}
          </label>
        </div>
      )}
      <Step n={2} label="날짜 선택" />
      <DatePick today={today} value={when} onChange={setWhen} wide />
      {err && <p className="text-caption text-danger mt-3">{err}</p>}
      <BottomBar><button onClick={save} disabled={saving || !school.trim() || !year.trim()} className={primaryBtn}>
        <Plus size={18} /> {saving ? '추가하는 중...' : '할 일에 추가'}
      </button></BottomBar>
    </PlanSheet>
  );
}
