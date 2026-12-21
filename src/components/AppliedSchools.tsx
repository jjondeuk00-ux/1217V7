// 원서 낸 학교 (홈 카드 + 체크 화면)
// 멘티가 원서 낸 학교를 체크하면(applied_schools) 그 학교들의 다가오는 공식 일정(transfer_schools)과
// 최근 바뀐 일정(transfer_change_log)을 홈에서 바로 보여 줘요. 카톡방 투표로 넣어 둔 학교도 여기서 보여요.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { AppButton } from '@/components/CommonControls';
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ExternalLink, Plus, Search, X } from 'lucide-react';

interface SchoolRow {
  school: string; status: string | null;
  apply_start: string | null; apply_end: string | null; apply_period: string | null;
  written_exam: string | null; written_exam_date: string | null;
  interview: string | null; stage1_result: string | null; documents: string | null; final_result: string | null;
  guideline_url: string | null; last_check_label: string | null;
}
interface ChangeRow { school: string; field: string; new_value: string | null; changed_at: string }
interface ExamNote {
  school: string; exam: string | null; white_out: string | null;
  items: { cat: string; text: string }[]; sources: { title: string; url: string; posted?: string; type?: string }[]; not_yet: string | null;
}
interface Ev { label: string; date: string; tone: 'apply' | 'exam' | 'etc' }

const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const md = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}(${WD[new Date(iso + 'T00:00:00Z').getUTCDay()]})`;
const dDay = (iso: string, today: string) => Math.round((new Date(iso + 'T00:00:00Z').getTime() - new Date(today + 'T00:00:00Z').getTime()) / 86400000);
export const shortSchool = (s: string) => s.replace('여자대학교', '여대').replace('대학교', '대').replace('캠퍼스', '').trim();

// 글 안의 첫 날짜 (2027.1.8 · 2027.01.08 · 2027-01-08)
function firstDate(text: string | null): string | null {
  if (!text) return null;
  const m = text.match(/(20\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
  if (!m) return null;
  const mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const NONE = /^(없음|해당 ?없음|-)/;
function eventsOf(r: SchoolRow, today: string): Ev[] {
  const out: Ev[] = [];
  if (r.apply_start && r.apply_start > today) out.push({ label: '원서접수 시작', date: r.apply_start, tone: 'apply' });
  if (r.apply_end) out.push({ label: r.apply_start && r.apply_start > today ? '원서 마감' : '원서 마감', date: r.apply_end, tone: 'apply' });
  if (r.written_exam_date) out.push({ label: '필기시험', date: r.written_exam_date, tone: 'exam' });
  const add = (label: string, t: string | null) => { if (t && !NONE.test(t.trim())) { const d = firstDate(t); if (d) out.push({ label, date: d, tone: 'etc' }); } };
  add('서류 제출', r.documents); add('1단계 발표', r.stage1_result); add('면접·실기', r.interview); add('합격자 발표', r.final_result);
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const FIELD_LABEL: Record<string, string> = {
  apply_period: '원서접수', apply_start: '원서접수', apply_end: '원서접수', written_exam: '필기시험', written_exam_date: '필기시험',
  interview: '면접·실기', stage1_result: '1단계 발표', documents: '서류 제출', final_result: '합격자 발표',
};
const SHOW_FIELDS = ['apply_period', 'written_exam', 'interview', 'stage1_result', 'documents', 'final_result'];
const RECENT_DAYS = 7;

export function useAppliedSchools(userId?: string) {
  const [schools, setSchools] = useState<string[] | null>(null);
  const load = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase.from('applied_schools').select('school').eq('user_id', userId);
    setSchools(((data as { school: string }[] | null) || []).map((r) => r.school));
  }, [userId]);
  useEffect(() => { load(); }, [load]);
  return { schools, setSchools, reload: load };
}

// 홈 카드
export function AppliedSchoolsCard({ userId }: { userId?: string }) {
  const { schools, setSchools } = useAppliedSchools(userId);
  const [rows, setRows] = useState<SchoolRow[]>([]);
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [notes, setNotes] = useState<Record<string, ExamNote>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const today = kstToday();

  useEffect(() => {
    if (!schools || schools.length === 0) { setRows([]); setChanges([]); return; }
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    Promise.all([
      supabase.from('transfer_schools').select('school, status, apply_start, apply_end, apply_period, written_exam, written_exam_date, interview, stage1_result, documents, final_result, guideline_url, last_check_label').in('school', schools),
      supabase.from('transfer_exam_notes').select('school, exam, white_out, items, sources, not_yet').in('school', schools),
      supabase.from('transfer_change_log').select('school, field, new_value, changed_at').in('school', schools).in('field', [...SHOW_FIELDS, 'apply_start', 'apply_end', 'written_exam_date']).gte('changed_at', since).order('changed_at', { ascending: false }).limit(80),
    ]).then(([ts, en, cl]) => {
      setRows((ts.data as SchoolRow[]) || []);
      setNotes(Object.fromEntries(((en.data as ExamNote[]) || []).map((n) => [n.school, n])));
      setChanges((cl.data as ChangeRow[]) || []);
    });
  }, [schools]);

  const list = useMemo(() => {
    const recentCut = new Date(Date.now() - RECENT_DAYS * 86400000).toISOString();
    return rows.map((r) => {
      const evs = eventsOf(r, today);
      const next = evs.find((e) => e.date >= today) || null;
      const ch = changes.filter((c) => c.school === r.school && SHOW_FIELDS.includes(c.field));
      const seen = new Set<string>();
      const latest = ch.filter((c) => (seen.has(c.field) ? false : (seen.add(c.field), true)));
      return { r, evs, next, latest, fresh: ch.some((c) => c.changed_at >= recentCut) };
    }).sort((a, b) => {
      if (a.fresh !== b.fresh) return a.fresh ? -1 : 1;
      if (!a.next) return 1; if (!b.next) return -1;
      return a.next.date < b.next.date ? -1 : 1;
    });
  }, [rows, changes, today]);

  if (schools === null) return null;
  const freshN = list.filter((x) => x.fresh).length;

  return (
    <section className="kk-card space-y-3" aria-labelledby="home-applied">
      <div className="flex items-center justify-between gap-2">
        <h2 id="home-applied" className="text-section text-neutral-900">내가 원서 낸 학교{schools.length > 0 && <span className="ml-1.5 text-caption font-bold text-primary-700">{schools.length}곳</span>}</h2>
        {schools.length > 0 && <AppButton variant="text" onClick={() => setPicker(true)} className="-mr-3"><Plus size={15} aria-hidden="true" />학교 체크</AppButton>}
      </div>
      {schools.length === 0 ? (
        <div className="space-y-3">
          <p className="text-caption text-neutral-600">원서 낸 학교를 체크하면 다가오는 시험·발표 일정과 새로 바뀐 일정을 여기서 바로 보여 드려요.</p>
          <AppButton onClick={() => setPicker(true)}>원서 낸 학교 체크하기</AppButton>
        </div>
      ) : (
        <>
          {freshN > 0 && <p className="rounded-control bg-primary-50 px-3 py-2 text-caption font-bold text-primary-800">최근 {RECENT_DAYS}일 동안 {freshN}곳 일정이 업데이트됐어요</p>}
          <ul className="divide-y divide-line">
            {list.map(({ r, evs, next, latest, fresh }) => {
              const isOpen = open === r.school;
              const d = next ? dDay(next.date, today) : null;
              return (
                <li key={r.school}>
                  <button onClick={() => setOpen(isOpen ? null : r.school)} aria-expanded={isOpen} className="flex min-h-touch w-full items-center gap-3 py-3 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-body font-bold text-neutral-900">{shortSchool(r.school)}</span>
                        {fresh && <span className="kk-chip shrink-0 bg-danger-soft px-2 text-micro font-bold text-danger">업데이트</span>}
                      </span>
                      <span className="mt-0.5 block truncate text-caption text-neutral-600">{next ? `${next.label} · ${md(next.date)}` : '남은 공식 일정이 없어요'}</span>
                    </span>
                    {d != null && <span className={`kk-chip shrink-0 px-2.5 font-bold tabular-nums ${d <= 3 ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>{d === 0 ? 'D-Day' : `D-${d}`}</span>}
                    <ChevronDown size={17} className={`shrink-0 text-neutral-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  {isOpen && (
                    <div className="space-y-3 pb-4">
                      {notes[r.school] && <ExamNoteBox n={notes[r.school]} />}
                      {latest.length > 0 && (
                        <div className="rounded-control bg-primary-50 px-3 py-2.5">
                          <p className="text-micro font-bold text-primary-800">최근 바뀐 일정</p>
                          <ul className="mt-1 space-y-1">
                            {latest.map((c) => (
                              <li key={c.field} className="text-caption text-neutral-800">
                                <span className="font-bold">{FIELD_LABEL[c.field] || c.field}</span>
                                <span className="text-neutral-500"> · {Number(c.changed_at.slice(5, 7))}.{Number(c.changed_at.slice(8, 10))} 업데이트</span>
                                <span className="block break-keep text-neutral-700">{(c.new_value || '').slice(0, 140)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {evs.length > 0 && (
                        <ul className="space-y-1.5">
                          {evs.map((e, i) => {
                            const past = e.date < today;
                            return (
                              <li key={i} className={`flex items-center gap-2 text-caption ${past ? 'text-neutral-400' : 'text-neutral-800'}`}>
                                <span className={`size-2 shrink-0 rounded-full ${past ? 'bg-neutral-300' : e.tone === 'exam' ? 'bg-danger' : e.tone === 'apply' ? 'bg-primary-500' : 'bg-warning'}`} aria-hidden="true" />
                                <span className="w-24 shrink-0 font-bold tabular-nums">{md(e.date)}</span>
                                <span className="flex-1">{e.label}{past && ' (지남)'}</span>
                                {!past && <span className="tabular-nums text-neutral-500">{dDay(e.date, today) === 0 ? '오늘' : `D-${dDay(e.date, today)}`}</span>}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <dl className="space-y-1 text-caption">
                        {([['필기', r.written_exam], ['면접·실기', r.interview], ['1단계', r.stage1_result], ['합격 발표', r.final_result]] as const).filter(([, v]) => v && !NONE.test(v.trim())).map(([k, v]) => (
                          <div key={k} className="flex gap-2"><dt className="w-16 shrink-0 font-bold text-neutral-700">{k}</dt><dd className="min-w-0 flex-1 break-keep text-neutral-600">{v}</dd></div>
                        ))}
                      </dl>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-neutral-500">
                        <span>입학처 공식 요강 기준{r.last_check_label ? ` · ${r.last_check_label}` : ''}</span>
                        {r.guideline_url && <a href={r.guideline_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-primary-700">모집요강 보기<ExternalLink size={12} aria-hidden="true" /></a>}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {picker && userId && <AppliedSchoolsPicker userId={userId} selected={schools} onChange={setSchools} onClose={() => setPicker(false)} />}
    </section>
  );
}

// 시험 유의사항 (입학처 공지·요강 원문 요약)
const CAT_ORDER = ['준비물', '입실', '필기구', '답안', '금지', '기타'];
function ExamNoteBox({ n }: { n: ExamNote }) {
  const items = [...(n.items || [])].sort((a, b) => CAT_ORDER.indexOf(a.cat) - CAT_ORDER.indexOf(b.cat));
  const wo = n.white_out && n.white_out !== '미표기' ? n.white_out : null;
  if (!wo && items.length === 0) return null;
  return (
    <div className="rounded-control border border-warning/40 bg-warning-soft px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-micro font-bold text-neutral-900"><AlertTriangle size={14} className="shrink-0 text-warning" aria-hidden="true" />시험 유의사항</p>
      {n.exam && <p className="mt-0.5 break-keep text-micro text-neutral-600">{n.exam}</p>}
      {wo && <p className="mt-1.5 rounded-lg bg-paper px-2.5 py-1.5 text-caption font-bold text-neutral-900">수정액·수정테이프: <span className="text-danger">{wo}</span></p>}
      {items.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {items.map((it, i) => (
            <li key={i} className="flex gap-2 text-caption text-neutral-800">
              <span className="w-12 shrink-0 font-bold text-neutral-600">{it.cat}</span>
              <span className="min-w-0 flex-1 break-keep">{it.text}</span>
            </li>
          ))}
        </ul>
      )}
      {n.not_yet && <p className="mt-1.5 text-micro text-neutral-500">{n.not_yet}</p>}
      {n.sources?.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-x-2 text-micro text-neutral-500">
          <span>출처: 입학처</span>
          {n.sources.slice(0, 2).map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-bold text-primary-700">{s.type === '요강' ? '모집요강' : '공지 원문'}<ExternalLink size={11} aria-hidden="true" /></a>)}
          <span>· 시험 전 원문을 꼭 다시 확인하세요</span>
        </p>
      )}
    </div>
  );
}

// 학교 체크 화면
export function AppliedSchoolsPicker({ userId, selected, onChange, onClose }: { userId: string; selected: string[]; onChange: (s: string[]) => void; onClose: () => void }) {
  const [all, setAll] = useState<{ school: string; status: string | null; apply_end: string | null }[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    supabase.from('transfer_schools').select('school, status, apply_end').order('school').then(({ data }) => {
      setAll(((data as { school: string; status: string | null; apply_end: string | null }[]) || []).filter((r) => r.status !== '편입미실시'));
    });
  }, []);
  const sel = new Set(selected);
  const qq = q.replace(/\s/g, '');
  const shown = all.filter((r) => !qq || r.school.replace(/\s/g, '').includes(qq) || shortSchool(r.school).replace(/\s/g, '').includes(qq))
    .sort((a, b) => Number(sel.has(b.school)) - Number(sel.has(a.school)));

  const toggle = async (school: string) => {
    if (busy) return;
    setBusy(school); setErr('');
    const on = sel.has(school);
    onChange(on ? selected.filter((s) => s !== school) : [...selected, school]);
    const res = on
      ? await supabase.from('applied_schools').delete().eq('user_id', userId).eq('school', school)
      : await supabase.from('applied_schools').insert({ user_id: userId, school, source: 'app' });
    if (res.error && !/duplicate/i.test(res.error.message)) {
      onChange(selected);
      setErr('저장하지 못했어요. 잠시 후 다시 눌러 주세요.');
    }
    setBusy(null);
  };

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-primary-50" role="dialog" aria-modal="true" aria-labelledby="applied-picker-title">
      <div className="mx-auto max-w-[660px] px-5 pb-32 pt-6">
        <button onClick={onClose} className="inline-flex items-center gap-1.5 text-screen font-bold tracking-[-0.01em] text-neutral-900" id="applied-picker-title"><ChevronLeft size={24} className="shrink-0" aria-hidden="true" />원서 낸 학교 체크</button>
        <p className="mt-2 text-caption text-neutral-600">체크한 학교는 홈에서 시험·발표 D-day와 바뀐 일정을 바로 보여 드리고, 일정이 바뀌면 알림도 보내 드려요.</p>
        <label className="mt-4 flex items-center gap-2 rounded-control border border-line bg-paper px-3">
          <Search size={17} className="shrink-0 text-neutral-500" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="학교 이름 검색 (예: 숙명, 건국)" className="min-h-touch flex-1 bg-transparent text-body focus:outline-none" />
          {q && <button onClick={() => setQ('')} aria-label="검색어 지우기"><X size={16} className="text-neutral-500" /></button>}
        </label>
        {selected.length > 0 && <p className="mt-3 text-caption font-bold text-primary-800">{selected.length}곳 체크함</p>}
        {err && <p className="mt-2 text-caption font-bold text-danger">{err}</p>}
        <ul className="mt-2 divide-y divide-line rounded-card border border-line bg-paper px-card">
          {shown.map((r) => {
            const on = sel.has(r.school);
            return (
              <li key={r.school}>
                <button onClick={() => toggle(r.school)} aria-pressed={on} className="flex min-h-touch w-full items-center gap-3 py-3 text-left">
                  <span className={`grid size-6 shrink-0 place-items-center rounded-lg border-2 ${on ? 'border-primary-600 bg-primary-600 text-white' : 'border-primary-300 text-transparent'}`}><Check size={14} strokeWidth={3} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-bold text-neutral-900">{r.school}</span>
                    <span className="block text-micro text-neutral-500">{r.status || ''}{r.apply_end ? ` · 원서 마감 ${Number(r.apply_end.slice(5, 7))}.${Number(r.apply_end.slice(8, 10))}` : ''}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-6 text-center text-caption text-neutral-500">찾는 학교가 없어요</li>}
        </ul>
      </div>
      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-paper/95 px-5 py-3 backdrop-blur">
        <div className="mx-auto max-w-[660px]"><AppButton onClick={onClose} className="w-full">완료</AppButton></div>
      </div>
    </div>
  );
}
