// 인강 커리큘럼 (피그마 WF 34) + 주차별 계획 (WF 48)
import { useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { EmptyState } from '@/components/EmptyState';
import { ArrowLeft, Monitor, BookOpen, CalendarDays, Plus, Minus, Check, Trash2, ChevronDown } from 'lucide-react';
import { SubHeader } from '@/components/SubHeader';
import {
  type Assignment, type Course, type PlanProfile, type Kind,
  courseTasks, courseWeeks, distributeByWeekly, insertTasks, lastAssigned, mondayOf, mdOf, slashMd, todayIso, unitOf, parseRange,
} from './planShared';

const COLORS = ['#734db8', '#8f6bd0', '#4b2c83', '#a58ad6', '#6f6a80'];
const TINTS: Record<string, string> = { '#734db8': '#f1ecfa', '#8f6bd0': '#f1ecfa', '#4b2c83': '#f1ecfa', '#a58ad6': '#f1ecfa', '#6f6a80': '#f1ecfa' };
const AREAS = ['독해', '문법', '어휘', '논리', '수학', '기타'];
const primaryBtn = 'w-full flex items-center justify-center gap-1.5 min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold disabled:opacity-50';
const inputCls = 'w-full px-3 py-2.5 rounded-control bg-neutral-100 border border-transparent text-body text-neutral-900 placeholder:text-neutral-500 focus:outline-none focus:border-primary-400';

export function BackHead({ title, sub, onBack, right }: { title: string; sub?: React.ReactNode; onBack: () => void; right?: React.ReactNode }) {
  return <SubHeader title={title} sub={sub} onBack={onBack} right={right} className="mb-4" />;
}

// ---------- WF 34 인강 커리큘럼 ----------
export function CurriculumList({ courses, tasks, onBack, onAdd, onOpenWeeks, onChanged }: {
  courses: Course[]; tasks: Assignment[]; onBack: () => void; onAdd: () => void; onOpenWeeks: (c: Course) => void; onChanged: () => void;
}) {
  const [editId, setEditId] = useState<string | null>(null);
  return (
    <div>
      <BackHead title="인강 커리큘럼" onBack={onBack} />
      {courses.length === 0 ? (
        <div className="rounded-card bg-paper">
          <EmptyState title="등록한 커리큘럼이 없어요" desc="듣는 인강을 등록하면 진도와 주차 계획을 잡아 플랜에 나눠 넣어 드려요."
            action={<button onClick={onAdd} className="px-5 py-2.5 rounded-control bg-primary-600 text-white text-body font-bold">인강 등록</button>} />
        </div>
      ) : (
        <>
          <p className="flex items-center gap-2 text-body font-bold text-neutral-800 mb-2.5 px-0.5">등록한 커리큘럼 <span className="text-neutral-500">{courses.length}</span><span className="ml-auto text-caption font-bold text-primary-600">플래너 연동</span></p>
          <div className="space-y-3">
            {courses.map((c, i) => editId === c.id
              ? <CourseEdit key={c.id} c={c} onDone={() => { setEditId(null); onChanged(); }} onCancel={() => setEditId(null)} />
              : <CourseCard key={c.id} c={c} color={c.kind === 'vocab' || c.kind === 'book' ? '#734db8' : COLORS[i % 2]} tasks={tasks} onWeeks={() => onOpenWeeks(c)} onEdit={() => setEditId(c.id)} />)}
          </div>
          <button onClick={onAdd} className="mt-3.5 w-full flex items-center justify-center gap-1.5 py-3.5 rounded-2xl bg-primary-100 text-body font-bold text-primary-800">
            <Plus size={16} /> 인강 등록
          </button>
        </>
      )}
    </div>
  );
}

function CourseCard({ c, color, tasks, onWeeks, onEdit }: { c: Course; color: string; tasks: Assignment[]; onWeeks: () => void; onEdit: () => void }) {
  const total = c.total_lectures || 0;
  const u = unitOf(c);
  const pct = total ? Math.round((c.done_lectures / total) * 100) : 0;
  const left = Math.max(0, total - c.done_lectures);
  const weeksLeft = c.weekly_target && left ? Math.round((left / c.weekly_target) * 10) / 10 : null;
  const Icon = c.kind === 'vocab' || c.kind === 'book' ? BookOpen : Monitor;
  const assigned = courseTasks(c, tasks).length;
  const pace = c.weekly_target ? `주 ${c.weekly_target}${u} · ` : '';
  return (
    <div className="rounded-card bg-paper p-4">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: TINTS[color] }}><Icon size={20} style={{ color }} /></span>
        <div className="flex-1 min-w-0">
          <p className="text-section font-bold text-neutral-900 truncate">{c.title}</p>
          <p className="text-micro text-neutral-600 mt-0.5">{c.subject_area || '전체'} · 총 {total || '-'}{u}</p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-section font-bold tabular-nums text-neutral-900">{c.done_lectures}/{total || '-'}</p>
          {total > 0 && <p className="text-micro text-neutral-500">{pct}%</p>}
        </div>
      </div>
      <div className="h-[7px] rounded-full bg-primary-100 mt-3 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} /></div>
      <div className="flex items-center gap-2 mt-3">
        <CalendarDays size={14} className="text-neutral-500 shrink-0" />
        <span className="text-caption text-neutral-600 truncate">{pace}{total ? `남은 ${left}${u}` : '총 분량 미입력'}{weeksLeft ? `(${weeksLeft}주)` : ''}</span>
        <button onClick={onWeeks} className="text-caption font-bold text-primary-600 ml-2 shrink-0">주차 계획{assigned ? '' : ' 짜기'}</button>
        <button onClick={onEdit} className="ml-auto text-micro font-bold text-neutral-500 shrink-0">수정</button>
      </div>
    </div>
  );
}

function CourseEdit({ c, onDone, onCancel }: { c: Course; onDone: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(c.title);
  const [area, setArea] = useState(c.subject_area || '독해');
  const [total, setTotal] = useState(c.total_lectures ? String(c.total_lectures) : '');
  const [weekly, setWeekly] = useState(c.weekly_target ? String(c.weekly_target) : '');
  const [confirmDel, setConfirmDel] = useState(false);
  const save = async () => {
    await supabase.from('user_courses').update({ title: title.trim() || c.title, subject_area: area, total_lectures: total ? Number(total) : null, weekly_target: weekly ? Number(weekly) : null, updated_at: new Date().toISOString() }).eq('id', c.id);
    onDone();
  };
  const del = async () => { await supabase.from('user_courses').delete().eq('id', c.id); onDone(); };
  return (
    <div className="rounded-card bg-paper p-4 space-y-2.5">
      <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} aria-label="강의명" />
      <div className="flex gap-1.5 flex-wrap">
        {AREAS.map((a) => (
          <button key={a} onClick={() => setArea(a)} className={`px-3.5 py-1.5 rounded-full text-caption font-bold ${area === a ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-600'}`}>{a}</button>
        ))}
      </div>
      <div className="flex gap-2">
        <input aria-label={`총 ${unitOf(c)} 수`} value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder={`총 ${unitOf(c)} 수`} className={inputCls} />
        <input aria-label={`주당 ${unitOf(c)} 수`} value={weekly} onChange={(e) => setWeekly(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder={`주당 ${unitOf(c)} 수`} className={inputCls} />
      </div>
      <div className="flex gap-2 pt-1">
        {confirmDel ? (
          <button onClick={del} className="inline-flex items-center gap-1 px-3 py-2 rounded-control bg-danger-soft text-danger text-caption font-bold"><Trash2 size={14} /> 정말 삭제</button>
        ) : (
          <button onClick={() => setConfirmDel(true)} className="inline-flex items-center gap-1 px-3 py-2 rounded-control text-danger text-caption font-bold"><Trash2 size={14} /> 삭제</button>
        )}
        <button onClick={onCancel} className="ml-auto px-3.5 py-2 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">취소</button>
        <button onClick={save} className="px-4 py-2 rounded-control bg-primary-600 text-white text-caption font-bold">저장</button>
      </div>
      {confirmDel && <p className="text-micro text-neutral-600">커리큘럼만 지워지고, 이미 플랜에 들어간 할 일은 남아요.</p>}
    </div>
  );
}

// ---------- WF 48 주차별 계획 ----------
export function WeekPlan({ course, tasks, profile, onBack, onChanged }: {
  course: Course; tasks: Assignment[]; profile: PlanProfile; onBack: () => void; onChanged: (msg?: string) => void;
}) {
  const today = todayIso();
  const thisMon = mondayOf(today);
  const u = unitOf(course);
  const total = course.total_lectures || 0;
  const [perWeek, setPerWeek] = useState<number>(course.weekly_target || 5);
  const [done, setDone] = useState(course.done_lectures);
  const [saving, setSaving] = useState(false);
  const mine = courseTasks(course, tasks);
  const dirty = perWeek !== (course.weekly_target || 5);
  const fullyAssigned = total > 0 && lastAssigned(course, tasks) >= total;

  // 미리보기: 지난 할 일·끝낸 할 일은 두고, 오늘부터 남은 분량을 주당 N강으로 다시 나눔
  const preview = useMemo(() => {
    const keep = mine.filter((t) => t.done || (t.due_date || '') < today);
    let from = done;
    for (const t of keep) { const r = parseRange(t.title); if (r && r.b > from) from = r.b; }
    const rows = total ? distributeByWeekly(course.title, today, from + 1, total, perWeek, u) : [];
    const drop = mine.filter((t) => !keep.includes(t));
    const fake: Assignment[] = rows.map((r, i) => ({ id: `new-${i}`, title: r.title, detail: r.detail, due_date: r.due_date, start_date: null, kind: 'lecture', done: false, status: 'todo', progress: null, owner_id: null }));
    return { keep, rows, drop, all: [...keep, ...fake] };
  }, [mine, today, done, total, perWeek, course.title, u]); // eslint-disable-line react-hooks/exhaustive-deps

  const showPreview = total > 0 && (dirty || !fullyAssigned);
  const weeks = courseWeeks(course, showPreview ? preview.all : mine);
  const lastWeek = weeks[weeks.length - 1];
  const finish = showPreview ? preview.rows[preview.rows.length - 1]?.due_date : mine[mine.length - 1]?.due_date;

  const bump = async (d: number) => {
    const next = Math.max(0, Math.min(total || 9999, done + d));
    setDone(next);
    await supabase.from('user_courses').update({ done_lectures: next, updated_at: new Date().toISOString() }).eq('id', course.id);
  };
  const apply = async () => {
    if (!preview.rows.length) return;
    setSaving(true);
    if (preview.drop.length) await supabase.from('assignments').delete().in('id', preview.drop.map((t) => t.id));
    await insertTasks(profile, preview.rows.map((r) => ({ ...r, kind: 'lecture' as Kind })));
    await supabase.from('user_courses').update({ weekly_target: perWeek, updated_at: new Date().toISOString() }).eq('id', course.id);
    setSaving(false);
    onChanged(`${preview.rows.length}개 수업을 주별·일별로 나눠 넣었어요.`);
  };
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <BackHead title="주차별 계획" sub={`${course.title} 진도 배분`} onBack={() => onBack()} />
      <div className="rounded-card bg-paper p-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-primary-100 flex items-center justify-center shrink-0"><Monitor size={20} className="text-primary-600" /></span>
          <div className="flex-1 min-w-0">
            <p className="text-section font-bold text-neutral-900">총 {total || '-'}{u} · {done}{u} 완료{total ? ` · 남은 ${Math.max(0, total - done)}${u}` : ''}</p>
            <p className="text-micro text-neutral-600 mt-0.5">주 {perWeek}{u} 목표{finish ? ` · 완강 예정 ${slashMd(finish)}` : ''}</p>
          </div>
        </div>
        <div className="h-[7px] rounded-full bg-primary-100 mt-3 overflow-hidden"><div className="h-full rounded-full bg-primary-600" style={{ width: `${pct}%` }} /></div>
        <div className="flex items-center gap-2 mt-3">
          <span className="text-caption font-medium text-neutral-600">들은 {u} 수 맞추기</span>
          <button onClick={() => bump(-1)} className="ml-auto w-8 h-8 rounded-control bg-primary-100 text-primary-600 flex items-center justify-center" aria-label="하나 빼기"><Minus size={15} /></button>
          <span className="w-10 text-center text-body font-bold text-primary-600 tabular-nums">{done}</span>
          <button onClick={() => bump(1)} className="w-8 h-8 rounded-control bg-primary-600 text-white flex items-center justify-center" aria-label="하나 더하기"><Plus size={15} /></button>
        </div>
      </div>

      {!total ? (
        <p className="mt-4 text-caption text-neutral-600 text-center rounded-card bg-paper py-6 px-4">총 {u} 수를 입력하면 주차별로 나눠 드려요. 커리큘럼 화면에서 수정을 눌러 주세요.</p>
      ) : (
        <>
          <div className="flex items-center gap-2 mt-5 mb-2.5 px-0.5">
            <p className="text-body font-bold text-neutral-800">주차별 배분</p>
            <label className="relative inline-flex items-center text-caption font-bold text-primary-600">
              주당 {perWeek}{u} <ChevronDown size={13} className="ml-0.5" />
              <select value={perWeek} onChange={(e) => setPerWeek(Number(e.target.value))} className="absolute inset-0 opacity-0 cursor-pointer" aria-label="주당 분량">
                {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>주당 {n}{u}</option>)}
              </select>
            </label>
            {showPreview && <span className="ml-auto text-micro font-medium text-primary-600">미리보기</span>}
          </div>
          <div className="rounded-card bg-paper overflow-hidden">
            {weeks.map((w, wi) => {
              const allDone = w.total > 0 && w.done === w.total;
              const isNow = w.monday === thisMon;
              const past = w.monday < thisMon;
              const chip = ['#f1ecfa', '#734db8'];
              const isLast = w === lastWeek && w.b >= total;
              return (
                <div key={w.monday} className={`px-4 py-3.5 ${wi > 0 ? 'border-t border-line' : ''}`}>
                  <div className="flex items-center gap-3">
                    <span className="px-2 py-1 rounded-lg text-micro font-bold" style={{ background: chip[0], color: chip[1] }}>{w.week}주차</span>
                    <span className="text-micro text-neutral-600">{mdOf(w.monday)}~{mdOf(w.sunday)}</span>
                    <span className="text-section font-bold text-neutral-900 ml-auto">{w.a === w.b ? `${w.a}${u}` : `${w.a}~${w.b}${u}`}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    {allDone ? (
                      <span className="flex items-center gap-1 text-caption font-medium text-success"><Check size={14} /> 완료</span>
                    ) : isNow ? (
                      <>
                        <span className="text-caption font-medium text-primary-600">이번 주 · {w.lecDone}/{w.lecTotal}{u}</span>
                        <span className="ml-auto w-20 h-[6px] rounded-full bg-primary-100 overflow-hidden"><span className="block h-full rounded-full bg-primary-600" style={{ width: `${w.lecTotal ? Math.round((w.lecDone / w.lecTotal) * 100) : 0}%` }} /></span>
                      </>
                    ) : past ? (
                      <span className="text-caption font-medium text-primary-600">{w.lecDone}/{w.lecTotal}{u} · 못 끝냄</span>
                    ) : (
                      <span className="text-caption font-medium text-neutral-600">예정{isLast ? ' · 완강' : ''}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {showPreview && preview.rows.length > 0 && (
            <div className="fixed bottom-0 inset-x-0 z-40 bg-[rgba(255,255,255,0.94)] backdrop-blur-md border-t border-primary-200 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]"><div className="max-w-[480px] mx-auto"><button onClick={apply} disabled={saving} className={primaryBtn}>{saving ? '나눠 넣는 중...' : '이 계획대로 주별·일별로 나눠 넣기'}</button></div></div>
          )}
          {showPreview && preview.drop.length > 0 && (
            <p className="text-micro text-neutral-600 text-center mt-3 pb-24">오늘 이후 아직 안 한 이 강의 할 일 {preview.drop.length}개는 새 계획으로 바뀌어요.</p>
          )}
          {!showPreview && <p className="text-micro text-neutral-600 text-center mt-3">모든 분량이 플랜에 들어가 있어요. 주당 분량을 바꾸면 다시 나눌 수 있어요.</p>}
        </>
      )}
    </div>
  );
}
