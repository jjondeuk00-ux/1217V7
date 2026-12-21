import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Search, X, Plus, Pencil, Trash2, ExternalLink, RefreshCw, GraduationCap, Map as MapIcon, List, ChevronDown } from 'lucide-react';
import { AdmissionsMap, MAP_SCHOOLS } from '@/components/AdmissionsMap';
import { LoadingCards } from '@/components/LoadingCards';

interface Admission {
  id: string;
  school: string;
  year: number | null;
  edu_type: string | null;
  quota: string | null;
  eligibility: string | null;
  english: string | null;
  method: string | null;
  schedule: string | null;
  competition: string | null;
  note: string | null;
  source_url: string | null;
  auto: boolean;
  updated_at: string;
}

const EMPTY: Omit<Admission, 'id' | 'updated_at'> = {
  school: '', year: null, edu_type: '일반편입', quota: '', eligibility: '',
  english: '', method: '', schedule: '', competition: '', note: '', source_url: '', auto: false,
};

function fmtDate(ts: string) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

// 값이 있는 항목만 라벨과 함께 표시
function Field({ label, value }: { label: string; value: string | null }) {
  if (!value?.trim()) return null;
  return (
    <div className="flex gap-2 text-caption">
      <span className="shrink-0 w-[68px] font-bold text-neutral-600">{label}</span>
      <span className="text-neutral-800 whitespace-pre-wrap">{value}</span>
    </div>
  );
}

export function AdmissionsView() {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  const [rows, setRows] = useState<Admission[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Admission | 'new' | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [view, setView] = useState<'list' | 'map'>('list');
  const [mapPick, setMapPick] = useState<string | null>(null);
  const [openSchool, setOpenSchool] = useState<string | null>(null);

  async function load() {
    const { data, error } = await supabase
      .from('admissions')
      .select('*')
      .order('school', { ascending: true })
      .order('year', { ascending: false });
    if (error) { setRows([]); setLoading(false); return; }
    setRows((data || []) as Admission[]);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  function openNew() { setForm({ ...EMPTY }); setEditing('new'); setMsg(''); }
  function openEdit(a: Admission) {
    setForm({
      school: a.school, year: a.year, edu_type: a.edu_type ?? '일반편입', quota: a.quota ?? '',
      eligibility: a.eligibility ?? '', english: a.english ?? '', method: a.method ?? '',
      schedule: a.schedule ?? '', competition: a.competition ?? '', note: a.note ?? '',
      source_url: a.source_url ?? '', auto: a.auto,
    });
    setEditing(a); setMsg('');
  }

  async function save() {
    if (!form.school.trim()) { setMsg('학교명을 입력해 주세요.'); return; }
    setSaving(true); setMsg('');
    const payload = {
      ...form,
      school: form.school.trim(),
      year: form.year || null,
      auto: false, // 손으로 고친 건 자동수집이 덮어쓰지 않게
      updated_at: new Date().toISOString(),
    };
    const res = editing === 'new'
      ? await supabase.from('admissions').insert(payload)
      : await supabase.from('admissions').update(payload).eq('id', (editing as Admission).id);
    setSaving(false);
    if (res.error) { setMsg('저장하지 못했어요. 멘토 권한과 인터넷 연결을 확인해 주세요.'); return; }
    setEditing(null);
    load();
  }

  async function remove(a: Admission) {
    if (!confirm(`${a.school} 모집요강을 삭제할까요?`)) return;
    const { error } = await supabase.from('admissions').delete().eq('id', a.id);
    if (!error) load();
  }

  const q = query.trim().toLowerCase();
  const filtered = rows.filter(a => !q ||
    [a.school, a.eligibility, a.method, a.english, a.edu_type, a.note].some(v => (v || '').toLowerCase().includes(q)));

  // 학교별로 묶기 (입력 순서 = 학교 오름차순, 연도 내림차순 유지)
  const bySchool: [string, Admission[]][] = [];
  for (const a of filtered) {
    const last = bySchool[bySchool.length - 1];
    if (last && last[0] === a.school) last[1].push(a);
    else bySchool.push([a.school, [a]]);
  }

  return (
    <div className="bg-paper border border-line rounded-2xl p-4 mt-4 shadow-sm">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-1.5">
          <GraduationCap size={17} className="text-primary-800" />
          <h2 className="text-caption font-bold text-neutral-800">학교별 편입 모집요강</h2>
        </div>
        {isMentor && (
          <button onClick={openNew} className="flex items-center gap-1 text-caption font-bold px-3 py-1.5 rounded-xl bg-primary-600 text-white hover:bg-primary-600 transition-colors">
            <Plus size={14} /> 추가
          </button>
        )}
      </div>
      <p className="text-micro text-neutral-500 mb-3">공식 입학처에서 자동으로 모은 정보예요. 정확한 내용은 항상 원본(공식 발표)을 확인해 주세요.</p>

      <div className="flex gap-2 mb-3">
        <button onClick={() => setView('list')} className={`flex-1 flex items-center justify-center gap-1 text-caption font-bold py-2 rounded-lg border transition-colors ${view === 'list' ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line'}`}><List size={14} /> 목록</button>
        <button onClick={() => setView('map')} className={`flex-1 flex items-center justify-center gap-1 text-caption font-bold py-2 rounded-lg border transition-colors ${view === 'map' ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line'}`}><MapIcon size={14} /> 지도</button>
      </div>

      {view === 'map' ? (
        <>
          <AdmissionsMap schools={[...new Set(rows.map(r => r.school))].filter(s => MAP_SCHOOLS.includes(s))} onSelect={setMapPick} />
          <p className="text-micro text-neutral-500 mt-2 text-center">지도에서 학교 이름을 누르면 그 학교 모집요강이 떠. (실제 위치 기반)</p>
        </>
      ) : (
        <>
      <div className="relative mb-3">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none" />
        <input aria-label="모집요강 검색"
          type="text" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="학교·지원자격·전형방법으로 검색"
          className="w-full border border-line rounded-xl pl-9 pr-9 py-2.5 text-caption text-neutral-800 outline-none focus:border-primary-500 bg-paper"
        />
        {query && (
          <button onClick={() => setQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-primary-800" aria-label="지우기"><X size={15} /></button>
        )}
      </div>

      {editing && (
        <div className="border border-primary-200 rounded-xl p-3 mb-3 bg-neutral-50">
          <p className="text-micro font-bold text-neutral-600 mb-2">{editing === 'new' ? '모집요강 추가' : '모집요강 수정'}</p>
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="학교명" value={form.school} onChange={e => setForm(f => ({ ...f, school: e.target.value }))} placeholder="학교명 *" className="col-span-1 border border-primary-200 rounded-lg px-2.5 py-2 text-caption outline-none focus:border-primary-500 bg-paper" />
            <input aria-label="학년도" value={form.year ?? ''} onChange={e => setForm(f => ({ ...f, year: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null }))} placeholder="학년도 (예: 2027)" className="col-span-1 border border-primary-200 rounded-lg px-2.5 py-2 text-caption outline-none focus:border-primary-500 bg-paper" />
          </div>
          {([
            ['edu_type', '전형구분 (일반편입/학사편입)'], ['quota', '모집인원'], ['eligibility', '지원자격'],
            ['english', '영어 반영/전형요소'], ['method', '전형방법'], ['schedule', '전형일정 (원서접수·시험·발표)'],
            ['competition', '전년 경쟁률'], ['note', '기타 특이사항'], ['source_url', '공식 입학처 링크'],
          ] as [keyof typeof form, string][]).map(([k, ph]) => (
            <input aria-label={ph} key={k} value={(form[k] as string) ?? ''} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} placeholder={ph} className="w-full border border-primary-200 rounded-lg px-2.5 py-2 text-caption outline-none focus:border-primary-500 bg-paper mt-2" />
          ))}
          {msg && <p className="text-micro text-danger mt-2">{msg}</p>}
          <div className="flex gap-2 mt-2.5">
            <button onClick={save} disabled={saving} className="flex-1 py-2 rounded-lg bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 disabled:opacity-60">{saving ? '저장 중…' : '저장'}</button>
            <button onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg border border-primary-200 text-caption font-semibold text-neutral-600">취소</button>
          </div>
        </div>
      )}

      {loading ? (
        <LoadingCards />
      ) : bySchool.length === 0 ? (
        <div className="text-center py-10">
          <p className="text-display mb-2">🎓</p>
          <p className="text-caption font-bold text-neutral-600">{q ? '검색 결과가 없어요' : '아직 등록된 모집요강이 없어요'}</p>
          <p className="text-micro text-neutral-500 mt-1">{q ? '다른 키워드로 검색해 보세요.' : '편입 시즌이 되면 공식 입학처 정보로 자동으로 채워져요. 멘토는 직접 추가할 수도 있어요.'}</p>
        </div>
      ) : (
        <div className="rounded-xl border border-line overflow-hidden divide-y divide-line">
          {bySchool.map(([school, list]) => {
            const open = openSchool === school;
            return (
              <div key={school}>
                <button
                  onClick={() => setOpenSchool(o => (o === school ? null : school))}
                  className={`w-full flex items-center justify-between px-3.5 py-3 text-left transition-colors ${open ? 'bg-primary-100' : 'bg-paper hover:bg-neutral-50'}`}
                >
                  <span className="font-bold text-neutral-800 text-caption">{school}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    {list[0]?.year && <span className="text-micro text-neutral-500">{list[0].year}학년도</span>}
                    <ChevronDown size={16} className={`text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </span>
                </button>
                {open && (
                  <div className="bg-primary-100">
                    {list.map(a => (
                      <div key={a.id} className="px-3.5 py-3 border-t border-line">
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {a.year && <span className="text-micro font-bold bg-primary-100 text-primary-800 rounded-md px-1.5 py-0.5">{a.year}학년도</span>}
                            {a.edu_type && <span className="text-micro text-neutral-600">{a.edu_type}</span>}
                            {a.auto && <span className="text-micro inline-flex items-center gap-0.5 text-neutral-500"><RefreshCw size={9} /> 자동수집</span>}
                          </div>
                          {isMentor && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button onClick={() => openEdit(a)} className="text-neutral-500 hover:text-primary-800" aria-label="수정"><Pencil size={13} /></button>
                              <button onClick={() => remove(a)} className="text-danger hover:text-danger" aria-label="삭제"><Trash2 size={13} /></button>
                            </div>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Field label="모집인원" value={a.quota} />
                          <Field label="지원자격" value={a.eligibility} />
                          <Field label="영어" value={a.english} />
                          <Field label="전형방법" value={a.method} />
                          <Field label="전형일정" value={a.schedule} />
                          <Field label="전년경쟁" value={a.competition} />
                          <Field label="특이사항" value={a.note} />
                        </div>
                        <div className="flex items-center justify-between mt-2">
                          {a.source_url
                            ? <a href={a.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-micro font-semibold text-primary-800 hover:underline"><ExternalLink size={11} /> 공식 입학처 원본</a>
                            : <span />}
                          <span className="text-micro text-neutral-500">업데이트 {fmtDate(a.updated_at)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {mapPick && (
        <div className="fixed inset-0 z-[1000] bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={() => setMapPick(null)}>
          <div className="bg-paper rounded-2xl w-full max-w-md max-h-[80vh] overflow-y-auto p-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-body font-bold text-neutral-800">🎓 {mapPick} 모집요강</h3>
              <button onClick={() => setMapPick(null)} className="text-neutral-500 hover:text-primary-800" aria-label="닫기"><X size={18} /></button>
            </div>
            {rows.filter(r => r.school === mapPick).length === 0 ? (
              <p className="text-caption text-neutral-500 py-4 text-center">등록된 모집요강이 없어요.</p>
            ) : rows.filter(r => r.school === mapPick).map(a => (
              <div key={a.id} className="border-t border-line pt-3 mt-3 first:border-0 first:pt-0 first:mt-0">
                <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                  {a.year && <span className="text-micro font-bold bg-primary-100 text-primary-800 rounded-md px-1.5 py-0.5">{a.year}학년도</span>}
                  {a.edu_type && <span className="text-micro text-neutral-600">{a.edu_type}</span>}
                </div>
                <div className="space-y-1">
                  <Field label="모집인원" value={a.quota} />
                  <Field label="지원자격" value={a.eligibility} />
                  <Field label="영어" value={a.english} />
                  <Field label="전형방법" value={a.method} />
                  <Field label="전형일정" value={a.schedule} />
                  <Field label="전년경쟁" value={a.competition} />
                  <Field label="특이사항" value={a.note} />
                </div>
                {a.source_url && <a href={a.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 mt-2 text-micro font-semibold text-primary-800 hover:underline"><ExternalLink size={11} /> 공식 입학처 원본</a>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
