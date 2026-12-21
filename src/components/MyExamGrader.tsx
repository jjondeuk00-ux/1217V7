import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { uploadNoteImage, signedUrl } from '@/lib/storage';
import { SignedImg } from '@/components/ImageViewer';
import { Loader2, Download, X, ChevronLeft, ChevronRight, ImagePlus, Trash2, BarChart3, Clock, Target, TrendingUp, Lightbulb, Camera, Check } from 'lucide-react';
import { NoteHeader, ThoughtForm, CorrectionStep, SavedDone, type SavedSummary } from '@/components/NoteSteps';
import { EmptyState } from '@/components/EmptyState';
import { ActionDock, AppButton, CountUp } from '@/components/CommonControls';
import { GichulDashboard } from '@/components/GichulDashboard';
import type { Subject } from '@/types';
import { SolveLogForm, SolveLogCard, EMPTY_SOLVE, saveSolveLocal, loadSolve, hasSolve, type SolveLogValue } from '@/components/SolveLog';
import { SubHeader } from '@/components/SubHeader';
import { toast } from '@/lib/toast';
import { LoadingCards } from '@/components/LoadingCards';
import { ExamPaper, paperText } from '@/components/ExamPaper';
import { DropLabel, AttachedFiles } from '@/components/FileDrop';
import { loadMentorCards, type MentorCard } from '@/components/ConsultShared';

// 내 시험지 채점: 학생이 학교·연도·과목·전형을 적고, OMR로 마킹하고, 정답지/해설지 사진을 올리면
// AI가 정답표를 읽어 자동 채점한다. 결과는 my_exams에 기록 → 시험지별 오답노트·암기장의 기준이 된다.
const TRACKS = ['공통', '자연계', '인문계'];
// 꼬집이 가진 공식 정답표(exam_bank.answer_key, 운영진 업로드) — 있으면 학생은 내 답만 마킹하면 돼요
const normSch = (s: string) => (s || '').replace(/\s|\(.*?\)/g, '').replace(/대학교$/, '대').replace(/학교$/, '').replace('한국외국어대', '한국외대');
const sameSchool = (a: string, b: string) => !!a && !!b && normSch(a) === normSch(b);
type AnsSrc = 'official' | 'ai_unverified' | null;
interface BankKey { id: string; school: string; year: string; track: string | null; area: string | null; answer_key: number[]; uploader_id?: string; image_urls?: string[] | null; answer_source?: AnsSrc }
const OFFICIAL_UPLOADER = '5d830c1b-8906-40f6-91d7-65d2454421c2';
const bankLabel = (b: BankKey) => [b.track, b.area].filter(Boolean).join(' · ') || '기본';
const trackOf = (t: string | null) => (t === '인문' ? '인문계' : t === '자연' ? '자연계' : '공통');
// 정답 출처 — 공식(입학처 검증) vs AI 임시풀이(검수 전). 데이터 무결성: 절대 섞지 않도록 분명히 표시.
const srcMeta = (s?: AnsSrc): { label: string; ok: boolean } | null =>
  s === 'official' ? { label: '공식정답', ok: true }
    : s === 'ai_unverified' ? { label: 'AI풀이 · 검수 전', ok: false }
      : null;
const SCHOOLS = ['한양대', '중앙대', '성균관대', '경희대', '건국대', '동국대', '홍익대', '숭실대', '국민대', '숙명여대', '이화여대', '서강대', '한국외대', '서울시립대', '아주대', '인하대', '가천대'];
// 이화여대 41~50번 텐블랭크: 보기 20개 중에서 고르는 문항. 답은 보기 번호(1~20)로 저장하고, 화면에는 단어로 보여 줘요.
// 정답은 ewha_tenblank(연도별 보기·정답)에 있으면 꼬집이 채워요.
const isEwha = (s: string) => /이화/.test(s || '');
const isTenQ = (school: string, n: number) => isEwha(school) && n >= 41 && n <= 50;
interface TenSet { year: number; box: { no: number; w: string; ko?: string }[]; items: { no: number; answer: number; sentence?: string }[] }
function useTenSet(school: string, year: string): TenSet | null {
  const [set, setSet] = useState<TenSet | null>(null);
  useEffect(() => {
    if (!isEwha(school) || !/^\d{4}$/.test(year)) { setSet(null); return; }
    let alive = true;
    supabase.from('ewha_tenblank').select('year, box, items').eq('year', Number(year)).maybeSingle()
      .then(({ data }) => { if (alive) setSet((data as TenSet | null) || null); }, () => {});
    return () => { alive = false; };
  }, [school, year]);
  return set;
}
const tenWord = (set: TenSet | null, v: number) => (v > 0 ? set?.box.find(b => b.no === v)?.w || `보기 ${v}` : '—');
const toArr = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number) : []);

// "apple, 사과" / "apple: 사과" / "apple" 한 줄 = 단어 하나
function parseVocab(raw: string): { en: string; ko: string }[] {
  return raw.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const idx = line.search(/[,:]/);
    return idx === -1 ? { en: line, ko: '' } : { en: line.slice(0, idx).trim(), ko: line.slice(idx + 1).trim() };
  }).filter(w => w.en || w.ko);
}

// 시험지별 단어장: '내 시험지' 서재 밑에 시험지명 폴더를 찾거나 만들어 그 id를 돌려준다(없으면 null).
const EXAM_VOCAB_SHELF = '내 시험지';
async function ensureExamVocabFolder(ex: MyExam, userId: string): Promise<string | null> {
  const { data } = await supabase.from('vocab_folders').select('id, name, parent_id, user_id');
  const mine = (data || []).filter((f: { user_id: string }) => f.user_id === userId);
  let shelf = mine.find((f: { name: string; parent_id: string | null }) => f.name === EXAM_VOCAB_SHELF && !f.parent_id);
  if (!shelf) {
    const { data: ins } = await supabase.from('vocab_folders').insert({ name: EXAM_VOCAB_SHELF }).select('id, name, parent_id, user_id').single();
    shelf = ins ?? undefined;
  }
  if (!shelf) return null;
  const examName = (ex.title || `${ex.school} ${ex.year}`).trim() || '시험지';
  const existing = mine.find((f: { name: string; parent_id: string | null }) => f.name === examName && f.parent_id === shelf!.id);
  if (existing) return existing.id;
  const { data: ins2 } = await supabase.from('vocab_folders').insert({ name: examName, parent_id: shelf.id }).select('id').single();
  return ins2?.id ?? null;
}

interface MyExam {
  id: string; school: string; year: string; subject: string; track: string; exam_type: string; title: string;
  num_q: number; choices: number; my_answers: number[]; answer_key: number[];
  correct: number; total: number; score: number; total_score: number; wrong_q: number[];
  answer_file: string; created_at: string; graded_at: string | null;
  solve_minutes?: number | null; solve_order?: string[] | null; skipped_q?: number[] | null; guessed_q?: number[] | null;
  area_map?: AreaTag[];
}

// 문항별 영역 태그 — my_exams.area_map(jsonb)에 [{q,area,src}]로 쌓여요.
//  area는 ENG_AREAS(논리/독해/문법/어휘) + 이화 '텐블랭크'. src: manual(내가 고침) > rule(규칙) > ai(자동)
type AreaSrc = 'manual' | 'rule' | 'ai';
interface AreaTag { q: number; area: string; src: AreaSrc }
function parseAreaMap(v: unknown): AreaTag[] {
  const arr = Array.isArray(v) ? v : (() => { try { const p = JSON.parse(String(v)); return Array.isArray(p) ? p : []; } catch { return []; } })();
  return (arr as unknown[]).map((x) => {
    const o = (x ?? {}) as { q?: unknown; area?: unknown; src?: unknown };
    const q = Number(o.q); const area = String(o.area ?? '').trim();
    const src: AreaSrc = o.src === 'manual' || o.src === 'rule' || o.src === 'ai' ? o.src : 'ai';
    return Number.isFinite(q) && q > 0 && area ? { q, area, src } : null;
  }).filter((t): t is AreaTag => !!t);
}

function parseFiles(v: string): string[] {
  if (!v) return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String) : [v]; } catch { return [v]; }
}

const CIRCLED = ['', '①', '②', '③', '④', '⑤', '⑥'];
const circ = (n: number) => (n > 0 ? CIRCLED[n] || String(n) : '—');
const subjLabel = (s: string) => (s === 'math' ? '편입수학' : '편입영어');
const examName = (ex: { school: string; year: string; subject: string }) => `${ex.school || '시험지'}${ex.year ? ` ${ex.year}` : ''} ${subjLabel(ex.subject)}`;
const pctOfExam = (ex: { correct: number; total: number }) => (ex.total ? Math.round((ex.correct / ex.total) * 100) : 0);
// 복기 대상 = 틀린 문항 + 찍어서 맞힌 문항(풀이 기록에 '찍음'으로 적은 것)
function reviewTargets(ex: MyExam): number[] {
  const sv = loadSolve(ex.id, ex);
  const guessed = (sv?.guessed || []).filter((n) => !ex.wrong_q.includes(n));
  return [...new Set([...ex.wrong_q, ...guessed])].sort((a, b) => a - b);
}

// WF 18 기출 선택 — 학교·연도를 골라 풀고, 풀었던 기출문제를 다시 보거나 다시 풀어요.
export function MyExamGrader({ subject = 'english', onSubject, startWith }: { subject?: Subject; onSubject?: (s: Subject) => void; startWith?: { school: string; year: string; nonce: number } | null } = {}) {
  const { profile } = useAuth();
  const [view, setView] = useState<'list' | 'new' | 'register'>('list');
  const [exams, setExams] = useState<MyExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<{ id: string; q?: number; tab?: 'report' | 'school' } | null>(null);
  const [school, setSchool] = useState('');
  const [year, setYear] = useState('');
  const [schoolOpen, setSchoolOpen] = useState(false);
  const [schoolSearch, setSchoolSearch] = useState('');
  const [recentSchools, setRecentSchools] = useState<string[]>(() => {
    try { const rows: unknown = JSON.parse(localStorage.getItem('kkojip_exam_recent_schools') || '[]'); return Array.isArray(rows) ? rows.filter((s): s is string => typeof s === 'string').slice(0, 3) : []; } catch { return []; }
  });
  const [bankIdx, setBankIdx] = useState<{ school: string; year: string; subject?: string | null; n?: number; pdf?: string | null; src?: AnsSrc }[]>([]);
  useEffect(() => {
    supabase.from('exam_bank').select('school, year, subject, uploader_id, answer_key, pdf_url, answer_source').not('answer_key', 'is', null)
      .then(({ data }) => {
        const rows = ((data || []) as { school: string; year: string; subject: string | null; uploader_id?: string; answer_key: number[] | null; pdf_url?: string | null; answer_source?: AnsSrc }[])
          .filter(r => Array.isArray(r.answer_key) && r.answer_key.length > 0)
          .sort((a, b) => Number(b.uploader_id === OFFICIAL_UPLOADER) - Number(a.uploader_id === OFFICIAL_UPLOADER));
        setBankIdx(rows.map(r => ({ school: r.school, year: r.year, subject: r.subject, n: (r.answer_key as number[]).length, pdf: r.pdf_url || null, src: r.answer_source ?? null })));
      }, () => {});
    supabase.from('ewha_tenblank').select('year')
      .then(({ data }) => setTenIdx(((data || []) as { year: number }[]).map(r => String(r.year))), () => {});
  }, []);
  const [tenIdx, setTenIdx] = useState<string[]>([]);
  const [preset, setPreset] = useState<{ school: string; year: string; subject?: Subject } | null>(null);
  // 유형 필터(WF18) · 학교별 연도 정보 — 문항 영역(exam_question_crops.area)·시험 시간(exam_type_profiles)이 데이터에 있을 때만 써요
  const [typeFilter, setTypeFilter] = useState('전체');
  const [areaByYear, setAreaByYear] = useState<Record<string, Record<string, number>>>({});
  const [profByYear, setProfByYear] = useState<Record<string, number | null>>({});
  // 학교 분석 탭에서 '채점'을 누르면 그 학교·연도로 바로 채점 화면을 열어요
  useEffect(() => { if (startWith?.nonce) { setPreset({ school: startWith.school, year: startWith.year }); setView('new'); } }, [startWith?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from('my_exams').select('*').order('created_at', { ascending: false });
    setExams(((data || []) as MyExam[]).map(e => ({ ...e, my_answers: toArr(e.my_answers), answer_key: toArr(e.answer_key), wrong_q: toArr(e.wrong_q), area_map: parseAreaMap(e.area_map) })));
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!school) { setAreaByYear({}); setProfByYear({}); return; }
    let alive = true;
    const names = schoolAliases(school);
    supabase.from('exam_question_crops').select('year, area').in('school', names).eq('subject', subject).not('area', 'is', null).limit(4000)
      .then(({ data }) => {
        if (!alive) return;
        const m: Record<string, Record<string, number>> = {};
        for (const r of (data || []) as { year: number | null; area: string | null }[]) {
          if (!r.year || !r.area) continue;
          const y = String(r.year); const a = DISP_AREA(r.area.trim());
          (m[y] ||= {})[a] = (m[y][a] || 0) + 1;
        }
        setAreaByYear(m);
      }, () => { if (alive) setAreaByYear({}); });
    supabase.from('exam_type_profiles').select('year, time_minutes').in('school', names).eq('subject', subject)
      .then(({ data }) => {
        if (!alive) return;
        const m: Record<string, number | null> = {};
        for (const r of (data || []) as { year: number | null; time_minutes: number | null }[]) if (r.year && r.time_minutes && !m[String(r.year)]) m[String(r.year)] = r.time_minutes;
        setProfByYear(m);
      }, () => { if (alive) setProfByYear({}); });
    return () => { alive = false; };
  }, [school, subject]);
  // 목표 학교가 있으면 먼저 골라 둬요
  useEffect(() => {
    if (school) return;
    const t = (profile?.target_school || '').replace(/학교$/, '');
    const hit = t ? SCHOOLS.find(s => s.includes(t) || t.includes(s.replace(/대$/, ''))) : null;
    setSchool(hit || exams[0]?.school || '');
  }, [profile?.target_school, exams, school]);

  if (view === 'register') return <RegisterExam initial={school ? { school, year } : null} onBack={() => setView('list')} onDone={(s, y) => { setBankIdx(b => [...b, { school: s, year: y }]); setPreset({ school: s, year: y }); setView('new'); }} />;
  if (view === 'new') return <NewExam initial={preset} prev={exams} onBack={() => setView('list')} onDone={(id, tab, q) => { setView('list'); load().then(() => setOpen({ id, tab, q })); }} />;

  const openExam = open ? exams.find(e => e.id === open.id) : undefined;
  if (openExam) return <ExamDetail key={openExam.id} ex={openExam} initialQ={open?.q} initialView={open?.tab} onBack={() => setOpen(null)} onDeleted={() => { setOpen(null); load(); }} onAreaMap={(tags) => setExams(list => list.map(e => e.id === openExam.id ? { ...e, area_map: tags } : e))} />;

  const years = [...new Set([...Array.from({ length: isEwha(school) ? 12 : 8 }, (_, i) => String(new Date().getFullYear() - i)), ...bankIdx.filter(r => sameSchool(r.school, school)).map(r => r.year)])].sort((a, b) => Number(b) - Number(a));
  const keyYears = new Set(bankIdx.filter(b => sameSchool(b.school, school)).map(b => b.year));
  const tenYears = new Set(isEwha(school) ? tenIdx : []);
  // 연도별 정답 출처(공식 우선) — 드롭다운에 공식/검수 전을 분명히 표시 (공식/AI 혼동 방지)
  const srcByYear = new Map<string, AnsSrc>();
  for (const b of bankIdx) if (sameSchool(b.school, school)) {
    const cur = srcByYear.get(b.year);
    if (cur === 'official') continue;
    srcByYear.set(b.year, b.src === 'official' ? 'official' : (cur ?? b.src ?? null));
  }
  const yearTag = (y: string) => keyYears.has(y)
    ? (srcByYear.get(y) === 'official' ? ' · 공식정답' : srcByYear.get(y) === 'ai_unverified' ? ' · 정답(검수 전)' : ' · 정답 있음')
    : tenYears.has(y) ? ' · 텐블랭크 정답 있음' : '';
  const schoolList = [...new Set([...SCHOOLS, ...bankIdx.map(b => b.school), ...exams.map(e => e.school).filter(Boolean)])];
  const recent = [...new Set([...recentSchools, ...exams.map(e => e.school).filter(Boolean)])].slice(0, 3);
  const query = schoolSearch.trim();
  const matchingSchools = schoolList.filter(s => s.replace(/\s/g, '').toLowerCase().includes(query.replace(/\s/g, '').toLowerCase()));
  const chooseSchool = (s: string) => {
    if (!sameSchool(s, school)) setYear('');
    setSchool(s); setSchoolSearch(''); setSchoolOpen(false);
    const next = [s, ...recentSchools.filter(r => !sameSchool(s, r))].slice(0, 3);
    setRecentSchools(next);
    try { localStorage.setItem('kkojip_exam_recent_schools', JSON.stringify(next)); } catch { /* optional history */ }
  };
  const pdfByYear = new Map<string, string>();
  for (const b of bankIdx) if (sameSchool(b.school, school) && (!b.subject || b.subject === subject) && b.pdf && !pdfByYear.has(b.year)) pdfByYear.set(b.year, b.pdf);
  const downloadPaper = async (y: string) => {
    const path = pdfByYear.get(y); if (!path) return;
    const { data } = await supabase.storage.from('exam-files').createSignedUrl(path, 60, { download: `${school}_${y}_시험지.pdf` });
    if (data?.signedUrl) window.open(data.signedUrl, '_blank'); else toast('파일을 내려받지 못했어요. 잠시 후 다시 시도해 주세요.');
  };
  const start = (s: string, y: string) => { setPreset({ school: s, year: y, subject }); setView('new'); };
  // 선택한 학교의 연도별 시험 카드: 꼬집에 정답이 있는 해 + 내가 이미 채점한 해
  const nByYear = new Map<string, number>();
  for (const b of bankIdx) if (sameSchool(b.school, school) && (!b.subject || b.subject === subject) && b.n && !nByYear.has(b.year)) nByYear.set(b.year, b.n);
  const taken = exams.filter(e => (!school || sameSchool(e.school, school)) && e.subject === subject);
  const allYears = [...new Set([...nByYear.keys(), ...taken.map(e => e.year).filter(Boolean)])].sort((a, b) => Number(b) - Number(a));
  const hasAreaData = Object.keys(areaByYear).length > 0;
  const filtering = subject === 'english' && typeFilter !== '전체' && hasAreaData;
  const cardYears = filtering ? allYears.filter(y => (areaByYear[y]?.[typeFilter] || 0) > 0) : allYears;
  const noYearTaken = taken.filter(e => !e.year);

  return (
    <div className="space-y-3">
      <div className="kk-card space-y-3">
        <h2 className="text-section text-neutral-900">학교와 연도 선택</h2>
        <input aria-label="학교 검색" placeholder="학교 검색" value={schoolSearch} onFocus={() => setSchoolOpen(true)} onChange={e => { setSchoolSearch(e.target.value); setSchoolOpen(true); }}
          onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) && query) chooseSchool(matchingSchools[0] || query); if (e.key === 'Escape') setSchoolOpen(false); }}
          className="w-full rounded-control bg-neutral-100 px-3 text-body text-neutral-900" />
        {!!recent.length && !query && <div className="flex flex-wrap items-center gap-1" aria-label="최근 본 학교">
          <span className="mr-1 text-caption font-bold text-neutral-600">최근</span>
          {recent.map(s => <button key={s} onClick={() => chooseSchool(s)} aria-pressed={sameSchool(s, school)} className="kk-chip bg-primary-50 text-primary-800">{s}</button>)}
        </div>}
        <div className="grid grid-cols-2 gap-2">
          <div className="relative">
            <p className="text-micro font-bold text-neutral-600 mb-1">학교</p>
            <button onClick={() => setSchoolOpen(o => !o)} aria-expanded={schoolOpen} className="flex min-h-touch w-full items-center rounded-control bg-neutral-100 px-3 py-2 text-body font-bold text-neutral-800">
              <span className="truncate">{school || '학교 선택'}</span><ChevronRight size={15} className={`ml-auto text-primary-600 transition-transform ${schoolOpen ? '-rotate-90' : 'rotate-90'}`} />
            </button>
          </div>
          <label className="block">
            <p className="text-micro font-bold text-neutral-600 mb-1">연도</p>
            <select value={year} onChange={e => setYear(e.target.value)} className="w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body font-bold text-neutral-800 outline-none">
              <option value="">연도 선택</option>
              {years.map(y => <option key={y} value={y}>{y}{yearTag(y)}</option>)}
            </select>
          </label>
        </div>
        {schoolOpen && (
          <div className="max-h-52 overflow-y-auto overscroll-contain rounded-control bg-neutral-100 px-2" aria-label="학교 목록">
            <div className="divide-y divide-line">
              {matchingSchools.map(s => (
                <button key={s} onClick={() => chooseSchool(s)} aria-pressed={sameSchool(s, school)} className={`flex min-h-touch w-full items-center justify-between gap-2 px-2 text-left text-caption font-bold ${sameSchool(s, school) ? 'text-primary-800' : 'text-neutral-800'}`}>
                  {s}
                  {sameSchool(s, school) ? <Check size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                </button>
              ))}
              {!matchingSchools.length && <button className="kk-text text-left" onClick={() => chooseSchool(query)}>‘{query}’ 직접 입력</button>}
            </div>
          </div>
        )}
        <AppButton onClick={() => { chooseSchool(school); start(school, year); }} disabled={!school}>
          {school ? `${school}${year ? ` ${year}` : ''} 채점하기` : '학교를 먼저 골라 주세요'}
        </AppButton>
        <AppButton variant="text" onClick={() => setView('register')}>시험지 직접 등록하기</AppButton>
        <p className="text-micro text-neutral-500">{school && year && keyYears.has(year) ? '꼬집에 이 시험 정답이 있어요. 내 답만 OMR에 마킹하면 바로 채점해요.' : '푼 시험지의 답을 OMR에 마킹하고, 정답지나 해설지(사진·PDF)를 올리면 채점해요. 꼬집에 정답이 있는 기출은 내 답만 마킹하면 돼요.'}</p>
      </div>

      <div className="rounded-2xl bg-paper p-4">
        <p className="text-section font-bold text-neutral-800 mb-2">풀었던 기출문제{school ? ` · ${school}` : ''}</p>
        {subject === 'english' && (
          <div className="mb-2">
            <div className="flex gap-1.5 flex-wrap">
              {['전체', '독해', '문법', '논리', '어휘'].map(t => (
                <button key={t} onClick={() => setTypeFilter(t)} className={`text-caption font-bold px-3 py-1.5 rounded-full ${typeFilter === t ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>{t}</button>
              ))}
            </div>
            {typeFilter !== '전체' && !hasAreaData && <p className="text-micro text-neutral-500 mt-1.5">{school || '이 학교'}는 문항별 유형 정보가 아직 없어서 전체 연도를 보여 드려요.</p>}
          </div>
        )}
        {loading ? (
          <LoadingCards />
        ) : cardYears.length === 0 && noYearTaken.length === 0 ? (
          <p className="text-caption text-neutral-600 py-5 text-center">{filtering ? `${typeFilter} 유형이 있는 연도가 아직 없어요.` : school ? `${school}는 꼬집에 정답이 있는 기출이 아직 없어요. 직접 채점하거나 시험지를 등록해 보세요.` : '학교를 먼저 골라 주세요.'}</p>
        ) : (
          <div className="divide-y divide-primary-50">
            {[...cardYears.map(y => ({ y, list: taken.filter(e => e.year === y) })), ...(noYearTaken.length ? [{ y: '', list: noYearTaken }] : [])].flatMap(({ y, list }) => {
              const n = y ? nByYear.get(y) : undefined;
              const limit = y ? profByYear[y] : null;
              const typeN = filtering ? areaByYear[y]?.[typeFilter] : 0;
              const meta = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');
              if (!list.length) {
                return [(
                  <div key={`y${y}`} className="flex items-center gap-2 py-3">
                    <button onClick={() => start(school, y)} className="min-w-0 flex-1 text-left">
                      <p className="text-body font-bold text-neutral-800 truncate">{school} {y} {subject === 'math' ? '편입수학' : '편입영어'}</p>
                      <p className="text-micro text-neutral-600 mt-0.5">{meta(['미응시', n ? `${n}문항` : '', limit ? `${limit}분` : '', typeN ? `${typeFilter} ${typeN}문항` : ''])}</p>
                    </button>
                    {pdfByYear.has(y) && <button onClick={() => downloadPaper(y)} className="shrink-0 inline-flex items-center gap-1 text-micro font-bold px-2.5 py-1.5 rounded-full bg-primary-100 text-primary-800"><Download size={13} />시험지 다운로드</button>}
                    <button onClick={() => start(school, y)} className="shrink-0 text-caption font-bold px-3 py-1.5 rounded-full bg-primary-600 text-white">OMR</button>
                  </div>
                )];
              }
              return list.map(ex => (
                <div key={ex.id} className="flex items-center gap-2 py-3">
                  <button onClick={() => setOpen({ id: ex.id })} className="min-w-0 flex-1 text-left">
                    <p className="text-body font-bold text-neutral-800 truncate">{examName(ex)}{ex.exam_type && ex.exam_type !== '일반' ? ` · ${ex.exam_type}편입` : ''}</p>
                    <p className="text-micro text-neutral-600 mt-0.5">{ex.total}문항{limit ? ` · ${limit}분` : ''} · {new Date(ex.created_at).toLocaleDateString('ko-KR')}{typeN ? ` · ${typeFilter} ${typeN}문항` : ''}</p>
                  </button>
                  <span className="shrink-0 text-body font-bold text-primary-600">{pctOfExam(ex)}점</span>
                  <button onClick={() => start(ex.school, ex.year)} className="shrink-0 text-caption font-bold px-3 py-1.5 rounded-full bg-primary-100 text-primary-800">다시 풀기</button>
                </div>
              ));
            })}
          </div>
        )}
      </div>

      <div className="flex items-center px-1 pt-1">
        <p className="text-section font-bold text-neutral-800">내 기출 분석</p>
        {onSubject && (
          <div className="ml-auto inline-flex gap-1 p-0.5 rounded-full bg-primary-100">
            {([['english', '영어'], ['math', '수학']] as [Subject, string][]).map(([s, l]) => (
              <button key={s} onClick={() => onSubject(s)} className={`text-micro font-bold px-3 py-1 rounded-full ${subject === s ? 'bg-paper text-primary-600' : 'text-neutral-600'}`}>{l}</button>
            ))}
          </div>
        )}
      </div>
      <GichulDashboard subject={subject} onStart={school ? () => start(school, year) : undefined} />
    </div>
  );
}

// ── WF 19 답안 입력 → WF 19b 풀이 시간 적기 → WF 20 채점 결과 ──
function NewExam({ initial, prev, onBack, onDone }: { initial: { school: string; year: string; subject?: Subject } | null; prev: MyExam[]; onBack: () => void; onDone: (id: string, tab?: 'report' | 'school', q?: number) => void }) {
  const { profile } = useAuth();
  const [step, setStep] = useState<'omr' | 'time' | 'result'>('omr');
  const [school, setSchool] = useState(initial?.school || '');
  const [year, setYear] = useState(initial?.year || '');
  const [subject, setSubject] = useState<'english' | 'math'>(initial?.subject === 'math' ? 'math' : 'english');
  const [track, setTrack] = useState('공통');
  const [examType, setExamType] = useState('일반'); // 학사편입 / 일반편입
  const [numQ, setNumQ] = useState(40);
  const [choices, setChoices] = useState(5);
  const [my, setMy] = useState<number[]>(() => Array(40).fill(0));
  const [key, setKey] = useState<number[]>(() => Array(40).fill(0));
  const [tab, setTab] = useState<'my' | 'key'>('my');
  const [imgNames, setImgNames] = useState<Record<string, string>>({}); // 정답지 파일 이름 (첨부 확인 표시용)
  const [imgs, setImgs] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiErr, setAiErr] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [infoOpen, setInfoOpen] = useState(!initial?.school);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [solve, setSolve] = useState<SolveLogValue>(EMPTY_SOLVE);
  const [saved, setSaved] = useState<{ id: string; correct: number; total: number; wrong: number[] } | null>(null);
  const [showAllWrong, setShowAllWrong] = useState(false);
  const [limitMin, setLimitMin] = useState<number | null>(null);
  // 꼬집 정답표: 학교·연도·과목이 맞는 공식 정답이 있으면 정답 입력(사진·마킹)을 건너뛰어요
  const [bankKeys, setBankKeys] = useState<BankKey[]>([]);
  const [bankPick, setBankPick] = useState<string | null>(null);
  const [useBank, setUseBank] = useState(true);
  useEffect(() => {
    if (!school.trim() || !/^\d{4}$/.test(year)) { setBankKeys([]); setBankPick(null); return; }
    let alive = true;
    supabase.from('exam_bank').select('id, school, year, track, area, answer_key, uploader_id, image_urls, answer_source').eq('year', year).eq('subject', subject).not('answer_key', 'is', null)
      .then(({ data }) => {
        if (!alive) return;
        const rows = ((data || []) as BankKey[]).filter(b => sameSchool(b.school, school) && Array.isArray(b.answer_key) && b.answer_key.length > 0)
          .sort((a, b) => Number(b.uploader_id === OFFICIAL_UPLOADER) - Number(a.uploader_id === OFFICIAL_UPLOADER));
        setBankKeys(rows);
        // 유형(A형/B형·회차·인문/자연) 그대로 매칭. 여러 개면 자동선택하지 않고 사용자가 고르게 둔다.
        const trEq = (b: BankKey) => (b.track || '공통') === track;
        const best = rows.length === 1 ? rows[0] : rows.find(b => trEq(b) && b.area === examType) || (rows.filter(trEq).length === 1 ? rows.find(trEq) : undefined);
        setBankPick(best?.id ?? null);
      }, () => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school, year, subject]);
  const bank = useBank ? bankKeys.find(b => b.id === bankPick) || null : null;
  useEffect(() => {
    if (!bank) return;
    const k = bank.answer_key.map(Number); const n = k.length;
    setNumQ(n); setMy(a => fit(a, n)); setKey(k);
    setChoices(Math.max(...k) >= 5 ? 5 : 4);
    setTrack(bank.track || '공통'); // A형/B형·회차 등 실제 유형을 그대로 기록 (my_exams.track)
    if (bank.area === '학사' || bank.area === '일반') setExamType(bank.area);
    setTab('my');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bank?.id]);
  function stopBank() { setUseBank(false); setKey(Array(numQ).fill(0)); }
  // 이화여대: 50문항(41~50 텐블랭크). 텐블랭크 정답은 꼬집 자료가 있으면 자동으로 채워요
  const ewha = isEwha(school);
  const ten = useTenSet(school, year);
  const [tenOpen, setTenOpen] = useState<number | null>(null);
  useEffect(() => { if (ewha && !bank && numQ < 50) setNum(50); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ewha]);
  useEffect(() => {
    if (!ten) return;
    setKey(k => { const b = [...k]; for (const it of ten.items || []) if (it.no >= 1 && it.no <= b.length && it.answer > 0) b[it.no - 1] = Number(it.answer); return b; });
  }, [ten, numQ, bank?.id, useBank]);
  const tenKeyed = !!ten && (ten.items || []).length > 0;

  // 시험 시간(기출 분석 데이터에 있으면) — 없으면 표시 안 함
  useEffect(() => {
    if (!school.trim()) { setLimitMin(null); return; }
    let alive = true;
    supabase.from('exam_type_profiles').select('time_minutes, total_questions, year').eq('subject', subject).eq('school', school.trim()).order('year', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => { if (alive) setLimitMin((data as { time_minutes: number | null } | null)?.time_minutes ?? null); }, () => {});
    return () => { alive = false; };
  }, [school, subject]);

  const fit = (a: number[], n: number) => { const b = a.slice(0, n); while (b.length < n) b.push(0); return b; };
  function setNum(n: number) { const nn = Math.max(1, Math.min(120, n || 1)); setNumQ(nn); setMy(a => fit(a, nn)); setKey(a => fit(a, nn)); }
  function mark(i: number, v: number) { setErr(''); const upd = (a: number[]) => { const b = [...a]; b[i] = b[i] === v ? 0 : v; return b; }; if (tab === 'my') setMy(upd); else setKey(upd); }

  async function readAI(paths: string[]) {
    if (aiLoading || !paths.length) return;
    setAiLoading(true); setAiErr('');
    setAiNote('');
    // 이화여대 41~50 텐블랭크: 보기 상자 단어를 같이 보내서 단어 정답 → 보기 번호로 바꿔 받아요
    const tenblank = ewha && numQ >= 41 ? { from: 41, to: Math.min(50, numQ), box: (ten?.box || []).map(b => b.w) } : undefined;
    const { data, error } = await supabase.functions.invoke('extract-answer-key', { body: { image_paths: paths, num_q: numQ, tenblank } });
    setAiLoading(false);
    if (error) {
      let msg = '정답을 읽지 못했어요. 잠시 후 다시 시도하거나 정답 탭에서 직접 마킹해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setAiErr(msg); return;
    }
    if (Array.isArray(data?.answer_key)) {
      const read = fit((data.answer_key as number[]).map(Number), numQ);
      // 꼬집이 가진 텐블랭크 정답이 있으면 그걸 우선해요
      setKey(prev => read.map((v, i) => (isTenQ(school, i + 1) && tenKeyed && prev[i] > 0 ? prev[i] : v)));
      setTab('key');
      const unread = read.map((v, i) => (v > 0 || (isTenQ(school, i + 1) && tenKeyed) ? 0 : i + 1)).filter(Boolean);
      const words = (data?.ten_words || {}) as Record<string, string>;
      const tenMiss = Object.entries(words).filter(([n]) => !(read[Number(n) - 1] > 0)).map(([n, w]) => `${n}번 ${w}`);
      setAiNote([
        unread.length ? `못 읽은 문항 ${unread.length}개(${unread.slice(0, 12).join(', ')}${unread.length > 12 ? ' …' : ''}) · 정답 탭에서 직접 마킹해 주세요.` : '',
        tenMiss.length && !tenKeyed ? `텐블랭크는 단어로 읽었어요: ${tenMiss.join(', ')} · 보기에서 골라 주세요.` : '',
      ].filter(Boolean).join(' '));
    }
  }
  // 정답지·해설지(사진 또는 PDF)를 올리면 바로 AI로 정답을 읽어요
  async function pickImages(files: File[]) {
    if (!files.length || !profile?.id) return;
    setUploading(true); setAiErr('');
    const added: string[] = [];
    for (const f of files) { const { path } = await uploadNoteImage(f, profile.id); if (path) { added.push(path); setImgNames(m => ({ ...m, [path]: f.name })); } }
    setUploading(false);
    if (added.length) toast(`정답지·해설지 ${added.length}개를 첨부했어요. 정답을 읽을게요`);
    if (added.length < files.length) setAiErr(`${files.length - added.length}개 파일은 올리지 못했어요. 다시 시도해 주세요.`);
    const all = [...imgs, ...added]; setImgs(all);
    if (added.length) readAI(all);
  }

  const answered = my.slice(0, numQ).filter(v => v > 0).length;
  const keyCount = key.slice(0, numQ).filter(v => v > 0).length;
  function toTime() {
    if (!school.trim()) { setErr('학교를 적어 주세요.'); setInfoOpen(true); return; }
    if (useBank && bankKeys.length > 1 && !bank) { setErr('어떤 시험지인지 골라 주세요.'); return; }
    if (!keyCount) { setErr('정답표가 비어 있어요. 정답지나 해설지를 올리거나 정답 탭에서 직접 마킹해 주세요.'); setTab('key'); return; }
    setErr(''); setStep('time');
  }
  async function gradeAndSave(withSolve: boolean) {
    if (!profile?.id || saving) return;
    let correct = 0, total = 0; const wrong: number[] = [];
    for (let i = 0; i < numQ; i++) if (key[i] > 0) { total++; if (my[i] === key[i]) correct++; else wrong.push(i + 1); }
    setSaving(true);
    const { data: ins, error } = await supabase.from('my_exams').insert({
      user_id: profile.id, school: school.trim(), year: year.trim(), subject, track, exam_type: examType,
      title: `${school.trim()} ${year.trim()} ${examType ? examType + '편입 ' : ''}${subject === 'math' ? '수학' : '영어'}`.replace(/\s+/g, ' ').trim(),
      num_q: numQ, choices, my_answers: my.slice(0, numQ), answer_key: key.slice(0, numQ),
      correct, total, score: correct, total_score: total,
      wrong_q: wrong, answer_file: JSON.stringify(imgs), graded_at: new Date().toISOString(),
    }).select('id').single();
    if (error || !ins?.id) { setSaving(false); setErr('채점 기록을 저장하지 못했어요. 다시 시도해 주세요.'); return; }
    // 풀이 기록(선택): 기기에 먼저 저장하고, DB 칸이 있으면 같이 저장(없으면 조용히 넘어감)
    if (withSolve && hasSolve(solve)) {
      saveSolveLocal(ins.id, solve);
      await supabase.from('my_exams').update({ solve_minutes: solve.minutes, solve_order: solve.order, skipped_q: solve.skipped, guessed_q: solve.guessed }).eq('id', ins.id).then(() => {}, () => {});
    }
    setSaving(false); setSaved({ id: ins.id, correct, total, wrong }); setStep('result');
  }

  // 채점 결과의 영역별 정답률·틀린 문항 영역 라벨: 문항 영역(area_map)이 있을 때만 (없으면 숨김)
  const [resTags, setResTags] = useState<AreaTag[] | null>(null);
  useEffect(() => {
    if (!saved) return;
    let alive = true;
    const exLike = { id: saved.id, school: school.trim(), year: year.trim(), subject, track, exam_type: examType, title: '', num_q: numQ, choices, my_answers: my.slice(0, numQ), answer_key: key.slice(0, numQ), correct: saved.correct, total: saved.total, score: saved.correct, total_score: saved.total, wrong_q: saved.wrong, answer_file: '', created_at: '', graded_at: null, area_map: [] } as MyExam;
    ensureAreaMap(exLike).then(r => { if (alive) setResTags(r || []); }, () => { if (alive) setResTags([]); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved?.id]);

  const title = `${school || '시험지'}${year ? ` ${year}` : ''} ${subjLabel(subject)}`;
  const head = (t: string, sub?: string, back?: () => void) => (
    <SubHeader title={t} sub={sub} onBack={back || onBack} className="" />
  );
  const chip = (on: boolean) => `text-caption font-bold px-3 py-1.5 rounded-full ${on ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-600'}`;
  const inCls = 'rounded-control bg-neutral-100 px-3 py-2 text-body text-neutral-800 outline-none focus:ring-1 focus:ring-primary-400';

  // ── WF 20 채점 결과 ──
  if (step === 'result' && saved) {
    const pct = saved.total ? Math.round((saved.correct / saved.total) * 100) : 0;
    const before = prev.filter(p => p.school === school.trim() && p.subject === subject && p.total > 0)[0];
    const diff = before ? pct - pctOfExam(before) : null;
    const wrongShown = showAllWrong ? saved.wrong : saved.wrong.slice(0, 5);
    const tagOf = new Map((resTags || []).map(t => [t.q, DISP_AREA(t.area)] as const));
    const gradedQs = Array.from({ length: numQ }, (_, i) => i + 1).filter(n => key[n - 1] > 0);
    const taggedQs = gradedQs.filter(n => tagOf.has(n));
    const resRows = (() => {
      if (taggedQs.length < 3 || taggedQs.length / Math.max(1, gradedQs.length) < 0.6) return [] as { area: string; c: number; t: number; p: number }[];
      const m = new Map<string, { c: number; t: number }>();
      for (const n of taggedQs) { const a = tagOf.get(n)!; const e = m.get(a) || { c: 0, t: 0 }; e.t++; if (my[n - 1] === key[n - 1]) e.c++; m.set(a, e); }
      return [...m.entries()].map(([area, { c, t }]) => ({ area, c, t, p: Math.round((c / t) * 100) })).sort((a, b) => a.p - b.p);
    })();
    return (
      <div className="space-y-3">
        <SubHeader title="채점 결과" onBack={() => onDone(saved.id)} sub={`${school} ${year}${hasSolve(solve) && solve.minutes != null ? ` · ${solve.minutes}분 (직접 입력)` : ''}`} className="" />
        <div className="kk-card kk-mount border-primary-200 bg-primary-50 text-primary-900">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="kk-number leading-none"><span className="text-hero font-bold"><CountUp value={pct} /></span><span className="ml-1 text-section font-bold">점</span></p>
              <p className="kk-number mt-1.5 text-caption text-neutral-700">정답 {saved.correct}/{saved.total}</p>
            </div>
            {diff != null && <span className="ml-auto text-caption font-bold bg-paper text-primary-800 rounded-full px-3 py-1">지난 회차 {diff >= 0 ? `+${diff}` : diff}</span>}
          </div>
          {bank && srcMeta(bank.answer_source) && (
            <span className={`mt-3 inline-block rounded-pill px-2 py-0.5 text-micro font-bold ${srcMeta(bank.answer_source)!.ok ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
              {srcMeta(bank.answer_source)!.ok ? '공식 정답 기준으로 채점' : 'AI풀이·검수 전 정답 기준 (참고용)'}
            </span>
          )}
          {saved.wrong.length > 0 && (
            <p className="mt-3 text-caption text-neutral-700">틀린 <span className="kk-number font-bold">{saved.wrong.length}문항</span>을 아래에서 복습해 보세요.</p>
          )}
        </div>

        {resRows.length > 0 && (
          <div className="rounded-2xl bg-paper p-4">
            <p className="text-section font-bold text-neutral-800">영역별 정답률 (이번 회차)</p>
            <p className="text-micro text-neutral-600 mt-0.5 mb-3">문항별 영역은 자동으로 나눈 값이에요 · {taggedQs.length}문항 기준</p>
            <div className="space-y-2.5">
              {resRows.map(({ area, c, t, p }, i) => (
                <div key={area}>
                  <div className="flex text-caption items-baseline">
                    <span className="font-bold text-neutral-800">{area}</span>
                    <span className="ml-1.5 text-micro text-neutral-500">{c}/{t}문항</span>
                    <span className={`ml-auto font-bold ${i === 0 ? 'text-danger' : 'text-primary-600'}`}>{p}%</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-pill bg-primary-100"><div className={`h-full rounded-pill ${i === 0 ? 'bg-danger' : 'bg-primary-600'}`} style={{ width: `${p}%` }} /></div>
                </div>
              ))}
            </div>
          </div>
        )}

        {saved.wrong.length > 0 ? (
          <div className="rounded-2xl bg-paper p-4">
            <p className="text-section font-bold text-neutral-800 mb-1">틀린 문항 {saved.wrong.length}개</p>
            <div className="divide-y divide-primary-50">
              {wrongShown.map(n => (
                <button key={n} onClick={() => onDone(saved.id, 'report', n)} className="w-full flex items-center gap-3 py-2.5">
                  <span className="grid size-tile shrink-0 place-items-center rounded-control bg-danger-soft text-body font-bold text-danger">{n}</span>
                  <span className="text-body text-neutral-600">{tagOf.get(n) || `${n}번`}</span>
                  <span className="ml-auto text-caption font-bold text-primary-700">오답노트</span><ChevronRight size={16} className="shrink-0 text-neutral-500" aria-hidden="true" />
                </button>
              ))}
            </div>
            {saved.wrong.length > 5 && <button onClick={() => setShowAllWrong(v => !v)} className="w-full pt-2 text-caption font-bold text-primary-600">{showAllWrong ? '접기' : `+ ${saved.wrong.length - 5}문항 더 보기`}</button>}
          </div>
        ) : (
          <div className="rounded-2xl bg-paper p-5 text-center"><p className="text-section font-bold text-neutral-800">모두 맞혔어요</p><p className="text-caption text-neutral-600 mt-1">찍어서 맞힌 문항이 있다면 리포트에서 다시 볼 수 있어요.</p></div>
        )}

        {saved.wrong.length > 0 && <button onClick={() => onDone(saved.id, 'report', saved.wrong[0])} className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">오답노트 하러 가기</button>}
        <button onClick={() => onDone(saved.id, 'school')} className="w-full py-2 text-body font-bold text-primary-600">이번 기출 · {school} 분석 리포트 보기</button>
      </div>
    );
  }

  // ── WF 19b 풀이 시간 적기 ──
  if (step === 'time') {
    return (
      <div className="space-y-3">
        {head('풀이 시간 적기', undefined, () => setStep('omr'))}
        <p className="text-caption text-neutral-600 px-1 leading-relaxed">꼬집은 풀이 시간을 재지 않아요. 타이머나 시계로 잰 시간을 적어 주세요. 학교별 풀이 전략을 짤 때 써요.</p>
        <div className="rounded-2xl bg-paper p-4">
          <p className="text-section font-bold text-neutral-800">{title}</p>
          <p className="text-caption text-neutral-600 mt-0.5">{numQ}문항{limitMin ? ` · 제한 ${limitMin}분` : ''}</p>
        </div>
        <SolveLogForm value={solve} onChange={setSolve} numQ={numQ} limitMin={limitMin ?? undefined}
          areas={school.includes('이화') ? ['어휘', '문법', '논리', '독해', '텐블랭크 41~50'] : ['어휘', '문법', '논리', '독해']} />
        <p className="text-micro text-neutral-600 px-1 leading-relaxed">찍어서 맞힌 문항도 오답노트 복기 목록에 넣어 둘게요. 적은 내용은 시험지 리포트와 학교별 풀이 전략에 반영돼요. 나중에 리포트에서 고칠 수 있어요.</p>
        {err && <p className="text-caption text-danger px-1">{err}</p>}
        <ActionDock><AppButton onClick={() => gradeAndSave(true)} busy={saving}>{saving ? '채점하는 중…' : '채점하기'}</AppButton></ActionDock>
        <button onClick={() => gradeAndSave(false)} disabled={saving} className="w-full py-2 text-body font-bold text-neutral-600">건너뛰기</button>
      </div>
    );
  }

  // ── WF 19 답안 입력 ──
  const arr = tab === 'my' ? my : key;
  return (
    <div className="space-y-3">
      <div className="sticky top-[var(--chrome-top)] z-20 bg-canvas pb-2">
        {head(title, '답안을 마킹하면 바로 채점해요')}
        <div className="rounded-control border border-line bg-paper px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-caption font-bold"><span>OMR 입력</span><span className="kk-number text-primary-800">{answered}/{numQ} 입력</span></div>
          <div role="progressbar" aria-label="내 답안 입력" aria-valuenow={answered} aria-valuemin={0} aria-valuemax={numQ} className="mt-1 h-1.5 overflow-hidden rounded-pill bg-primary-100"><div className="h-full rounded-pill bg-primary-600" style={{ width: `${Math.round((answered / Math.max(1, numQ)) * 100)}%` }} /></div>
        </div>
      </div>

      <div className="rounded-2xl bg-paper p-4">
        <button onClick={() => setInfoOpen(o => !o)} className="w-full flex items-center text-left">
          <span className="text-body font-bold text-neutral-800">시험 정보</span>
          <span className="ml-2 text-micro text-neutral-600 truncate">{examType}편입 · {subject === 'math' ? '수학' : '영어'} · {track} · {numQ}문항 · {choices}지선다</span>
          <ChevronRight size={15} className={`ml-auto shrink-0 text-primary-600 transition-transform ${infoOpen ? '-rotate-90' : 'rotate-90'}`} />
        </button>
        {infoOpen && (
          <div className="mt-3 space-y-2.5">
            <div className="flex gap-1.5">
              <input aria-label="학교" list="myexam-schools" value={school} onChange={e => setSchool(e.target.value)} placeholder="학교 (예: 경희대)" className={`${inCls} flex-1 min-w-0`} />
              <datalist id="myexam-schools">{SCHOOLS.map(s => <option key={s} value={s} />)}</datalist>
              <input aria-label="연도" value={year} onChange={e => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="연도" className={`${inCls} w-[76px]`} />
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {([['학사', '학사편입'], ['일반', '일반편입']] as [string, string][]).map(([v, l]) => <button key={v} onClick={() => setExamType(v)} className={chip(examType === v)}>{l}</button>)}
              {([['english', '영어'], ['math', '수학']] as ['english' | 'math', string][]).map(([s, l]) => <button key={s} onClick={() => setSubject(s)} className={chip(subject === s)}>{l}</button>)}
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {([['공통', '공통'], ['인문계', '인문(문과)'], ['자연계', '자연(이과)']] as [string, string][]).map(([v, l]) => <button key={v} onClick={() => setTrack(v)} className={chip(track === v)}>{l}</button>)}
            </div>
            <div className="flex items-center gap-3 text-caption font-bold text-neutral-600">
              <label>문항 <input value={numQ} onChange={e => setNum(parseInt(e.target.value.replace(/\D/g, ''), 10))} inputMode="numeric" className={`ml-1 w-[56px] ${inCls}`} /></label>
              <label>선택지 <select value={choices} onChange={e => setChoices(Number(e.target.value))} className={`ml-1 ${inCls}`}>{[4, 5].map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            </div>
          </div>
        )}
      </div>

      {useBank && bankKeys.length > 0 && (() => {
        const sm = bank ? srcMeta(bank.answer_source) : null;
        return (
        <div className="rounded-2xl bg-success-soft p-4">
          <p className="text-body font-bold text-success inline-flex items-center gap-1.5 flex-wrap">
            <Check size={16} /> {bank && bank.uploader_id && bank.uploader_id !== OFFICIAL_UPLOADER ? (bank.uploader_id === profile?.id ? '내가 등록한 정답이 있어요' : '같은 그룹에서 등록한 정답이 있어요') : '꼬집에 이 시험 정답이 있어요'}
            {sm && <span className={`px-2 py-0.5 rounded-full text-micro font-bold ${sm.ok ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{sm.label}</span>}
          </p>
          <p className="text-caption text-success mt-1 leading-relaxed">{bank ? `${bank.school} ${bank.year} ${bankLabel(bank)} · ${bank.answer_key.length}문항이에요. 정답은 따로 넣지 않아도 돼요. 내 답만 마킹하면 바로 채점해요.` : '같은 해에 시험지가 여러 개예요. 내가 푼 시험지를 골라 주세요.'}</p>
          {bank && sm && !sm.ok && (
            <p className="mt-2 rounded-control bg-warning-soft px-3 py-2 text-micro font-bold text-warning leading-relaxed">※ 이 정답은 공식 정답이 아니라 AI가 임시로 푼 거예요(검수 전). 채점은 참고용으로만 보고, 꼭 해설로 다시 확인해 주세요.</p>
          )}
          {bankKeys.length > 1 && (
            <div className="flex gap-1.5 flex-wrap mt-2.5">
              {bankKeys.map(b => { const m = srcMeta(b.answer_source); return (
                <button key={b.id} onClick={() => { setErr(''); setBankPick(b.id); }} className={chip(bankPick === b.id)}>
                  {bankLabel(b)} · {b.answer_key.length}문항{m && <span className={`ml-1 px-1.5 py-0.5 rounded-full text-micro ${m.ok ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{m.ok ? '공식' : '검수 전'}</span>}
                </button>
              ); })}
            </div>
          )}
          <button onClick={stopBank} className="mt-2.5 text-caption font-bold text-success underline underline-offset-2">내 시험지 정답이 달라요 · 정답지로 채점할게요</button>
        </div>
        );
      })()}
      {ewha && !bank && (
        <div className="rounded-card bg-paper p-card">
          <p className="text-body font-bold text-neutral-800">이화여대 41~50번은 텐블랭크예요</p>
          <p className="text-caption text-neutral-600 mt-1 leading-relaxed">{tenKeyed
            ? '텐블랭크 정답은 꼬집에 있어서 내 답만 고르면 돼요. 1~40번은 정답지나 해설지를 올리거나 정답 탭에서 마킹해 주세요. 정답이 없는 문항은 채점에서 빠져요.'
            : year ? `${year}년 텐블랭크 보기는 아직 꼬집에 없어요. 보기 번호로 내 답과 정답을 골라 주세요.` : '연도를 적으면 그해 텐블랭크 보기 20개를 불러와요.'}</p>
        </div>
      )}
      {!useBank && bankKeys.length > 0 && (
        <button onClick={() => setUseBank(true)} className="w-full text-left rounded-2xl bg-paper px-4 py-3 text-caption text-primary-800 font-bold">꼬집 정답으로 다시 채점하기</button>
      )}

      <div data-omr className="rounded-card bg-paper px-3 pb-4">
        <div className="flex flex-wrap items-center gap-1 pb-2 pt-4">
          <p className="text-body font-bold text-neutral-800">OMR 답안{bank ? ' · 내 답' : ''}</p>
          {!bank && <div className="ml-auto inline-flex gap-1 p-0.5 rounded-full bg-primary-100">
            {([['my', '내 답안'], ['key', `정답${keyCount ? ` ${keyCount}` : ''}`]] as ['my' | 'key', string][]).map(([t, l]) => (
              <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} className={`kk-chip ${tab === t ? 'bg-paper text-primary-700' : 'text-neutral-600'}`}>{l}</button>
            ))}
          </div>}
        </div>
        {tab === 'key' && <p className="text-micro text-primary-600 mb-1.5">정답지·해설지에서 읽은 정답이에요. 틀린 곳이 있으면 눌러서 고쳐 주세요.</p>}
        <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(var(--touch),1fr))] gap-1" aria-label="문항으로 이동">
          {Array.from({ length: numQ }, (_, i) => <button key={i} type="button"
            aria-label={`${i + 1}번 문항 · ${arr[i] ? `보기 ${arr[i]} 입력` : '미입력'}`}
            onClick={e => { const row = e.currentTarget.closest('[data-omr]')?.querySelector<HTMLElement>(`[data-q="${i}"]`); row?.scrollIntoView({ block: 'center' }); row?.focus({ preventScroll: true }); }}
            className={`min-h-touch rounded-pill text-caption font-bold tabular-nums ${arr[i] ? 'bg-primary-100 text-primary-900' : 'border border-line bg-paper text-neutral-700'}`}>{i + 1}</button>)}
        </div>
        <div className="divide-y divide-line">
          {Array.from({ length: numQ }).map((_, i) => isTenQ(school, i + 1) ? (
            <div key={i} data-q={i} tabIndex={-1}>
              {i + 1 === 41 && <p className="text-caption font-bold text-neutral-800 pt-3 pb-1.5">41~50번 텐블랭크 · 보기 20개 중에서 골라요{tab === 'key' && tenKeyed ? ' · 정답은 꼬집에 있어요' : ''}</p>}
              <div className="flex items-center gap-2 py-1">
                <span className="w-7 text-caption font-bold text-neutral-800 shrink-0">{i + 1}</span>
                {tab === 'key' && tenKeyed ? (
                  <span className="flex-1 text-caption text-success font-bold">꼬집 정답으로 채점해요</span>
                ) : (
                  <button onClick={() => setTenOpen(o => (o === i ? null : i))}
                    className={`flex-1 min-w-0 text-left rounded-control px-3.5 py-2.5 text-body font-bold truncate ${arr[i] ? 'bg-primary-100 text-primary-600' : 'bg-neutral-100 text-neutral-500'}`}>
                    {arr[i] ? tenWord(ten, arr[i]) : '보기 고르기'}
                  </button>
                )}
              </div>
              {tenOpen === i && !(tab === 'key' && tenKeyed) && (
                <div className="flex flex-wrap gap-1.5 pb-3 pl-9 pt-1">
                  {(ten?.box?.length ? ten.box : Array.from({ length: 20 }, (_, j) => ({ no: j + 1, w: `보기 ${j + 1}` }))).map(b => (
                    <button key={b.no} onClick={() => { mark(i, b.no); setTenOpen(i + 1 < Math.min(numQ, 50) ? i + 1 : null); }}
                      className={`px-3 py-1.5 rounded-full text-caption font-bold ${arr[i] === b.no ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-600'}`}>{b.w}</button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div key={i} data-q={i} tabIndex={-1} className="flex items-center gap-1 py-1">
              <span className="w-7 text-caption font-bold text-neutral-800 shrink-0">{i + 1}</span>
              <div className="flex min-w-0 flex-1 flex-wrap justify-between">
                {Array.from({ length: choices }).map((_, c) => {
                  const v = c + 1; const on = arr[i] === v;
                  const fill = tab === 'my' ? 'bg-primary-600 text-white border-transparent' : 'bg-primary-600 text-white border-transparent';
                  return (
                    <button key={c} onClick={() => mark(i, v)} aria-label={`${i + 1}번 ${v}`} aria-pressed={on}
                      className="grid size-touch place-items-center rounded-pill"><span className={`grid size-8 place-items-center rounded-pill border text-caption font-bold ${on ? fill : 'border-line bg-paper text-neutral-700'}`}>{v}</span></button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {!bank && <DropLabel accept="image/*,application/pdf" onFiles={pickImages} onReject={() => setAiErr('사진이나 PDF만 올릴 수 있어요.')} className="flex items-center gap-3 rounded-2xl bg-paper p-4">
        <span className="w-11 h-11 rounded-control bg-primary-100 text-primary-600 flex items-center justify-center shrink-0">{aiLoading || uploading ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}</span>
        <span className="min-w-0">
          <span className="block text-body font-bold text-neutral-800">정답지 사진 올리기</span>
          <span className="block text-micro text-neutral-600 mt-0.5">{aiLoading ? '정답을 읽는 중이에요… 해설지는 조금 더 걸려요' : uploading ? '올리는 중…' : keyCount && imgs.length ? `정답 ${keyCount}개를 읽었어요 · 파일 ${imgs.length}개` : '정답표를 찍어 올리면 자동으로 채점해요 · 해설지도 올릴 수 있어요'}</span>
        </span>
      </DropLabel>}
      {!bank && imgs.length > 0 && <p className="px-1 text-micro font-bold text-success">첨부됐어요 · {imgs.map(p => imgNames[p] || p.split('/').pop()).join(', ')}</p>}
      {!bank && imgs.length > 0 && (
        <div className="flex gap-1.5 flex-wrap px-1">
          {imgs.map((p, i) => (
            <div key={p} className="relative">
              {/\.pdf$/i.test(p)
                ? <span className="w-14 h-14 rounded-control bg-neutral-100 flex items-center justify-center text-micro font-black text-danger">PDF</span>
                : <SignedImg src={p} alt="" className="w-14 h-14 object-cover rounded-control" />}
              <button onClick={() => setImgs(a => a.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 bg-paper rounded-full p-0.5 text-danger" aria-label="사진 빼기"><X size={11} /></button>
            </div>
          ))}
          {!aiLoading && <button onClick={() => readAI(imgs)} className="self-center text-caption font-bold text-primary-600 ml-1">다시 읽기</button>}
        </div>
      )}
      {aiErr && <p className="text-micro text-danger px-1">{aiErr}</p>}
      {aiNote && !aiErr && <p className="text-micro text-primary-600 px-1 leading-relaxed">{aiNote}</p>}
      {err && <p className="text-caption text-danger px-1">{err}</p>}

      <ActionDock><AppButton onClick={toTime}>채점하기</AppButton></ActionDock>
    </div>
  );
}

// ── 채점한 시험지 상세: 문제별 오답노트 ──
interface ExamNote { id: string; source_page: string; problem_text: string; image_urls: string[] | null; one_line: string; area: string; fields?: Record<string, string> | null; causes?: string[] | null }

function ExamDetail({ ex, onBack, onDeleted, onAreaMap, initialQ, initialView }: { ex: MyExam; onBack: () => void; onDeleted: () => void; onAreaMap?: (tags: AreaTag[]) => void; initialQ?: number; initialView?: 'report' | 'school' }) {
  const [deleting, setDeleting] = useState(false);
  const [notes, setNotes] = useState<ExamNote[]>([]);
  const [q, setQ] = useState<number | null>(initialQ ?? null);
  const [view, setView] = useState<'report' | 'school'>(initialView || 'report');
  const targets = useMemo(() => reviewTargets(ex), [ex]);
  const files = parseFiles(ex.answer_file);

  // 문항별 영역(area_map) — 리포트 최초 진입 시 비었으면 1회 자동 분류해 채워요(lazy).
  const [areaMap, setAreaMap] = useState<AreaTag[]>(ex.area_map || []);
  useEffect(() => { setAreaMap(ex.area_map || []); }, [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    // 자동분류(rule/ai) 태그가 아직 없을 때만 실행 — 수동 태그만 있어도 보강해요.
    if (!(ex.area_map || []).some(t => t.src !== 'manual')) {
      ensureAreaMap(ex).then(res => { if (alive && res && res.length) { setAreaMap(res); onAreaMap?.(res); } }, () => {});
    }
    return () => { alive = false; };
  }, [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // 수동 보정: 한 문항의 영역을 바꿔요(manual로 저장, 자동분류보다 우선). area ''면 태그 제거.
  const setAreaTag = useCallback((qn: number, area: string) => {
    setAreaMap(prev => {
      const next = prev.filter(t => t.q !== qn);
      if (area) next.push({ q: qn, area, src: 'manual' });
      next.sort((a, b) => a.q - b.q);
      persistAreaMap(ex.id, next); onAreaMap?.(next);
      return next;
    });
  }, [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadNotes = useCallback(async () => {
    const { data } = await supabase.from('notes').select(QNOTE_COLS).eq('exam_id', ex.id);
    if (data) { setNotes(data as ExamNote[]); return; }
    // fields·causes 칼럼을 못 읽으면 기본 칼럼만
    const { data: d2 } = await supabase.from('notes').select('id, source_page, problem_text, image_urls, one_line, area').eq('exam_id', ex.id);
    setNotes((d2 || []) as ExamNote[]);
  }, [ex.id]);
  useEffect(() => { loadNotes(); }, [loadNotes]);

  // 학교 기출 프로파일(실데이터) — 리포트/학교 탭 공용 1회 조회
  const [tpRows, setTpRows] = useState<TypeRow[]>([]);
  const [styleRow, setStyleRow] = useState<{ profile: string; years: string } | null>(null);
  const [schoolLoading, setSchoolLoading] = useState(true);
  useEffect(() => {
    let alive = true; setSchoolLoading(true);
    (async () => {
      const [{ data: tp }, { data: sp }] = await Promise.all([
        supabase.from('exam_type_profiles').select('type_ratio, type_counts, track, year, total_questions, time_minutes, confidence').eq('subject', ex.subject).eq('school', ex.school).order('year', { ascending: false }),
        supabase.from('exam_style_profiles').select('profile, years').eq('subject', ex.subject).eq('school', ex.school).limit(1).maybeSingle(),
      ]);
      if (!alive) return;
      setTpRows((tp as TypeRow[]) || []); setStyleRow((sp as { profile: string; years: string } | null) || null); setSchoolLoading(false);
    })();
    return () => { alive = false; };
  }, [ex.school, ex.subject]);
  const school = useMemo(() => aggregateSchool(tpRows, styleRow, ex.track, ex.total), [tpRows, styleRow, ex.track, ex.total]);

  const qn = (sp: string) => parseInt(sp, 10) || 0;
  const noteByQ = (n: number) => notes.find(x => qn(x.source_page) === n) || null;
  const wrongSet = new Set(ex.wrong_q);
  const nQ = ex.num_q || Math.max(ex.wrong_q.length ? Math.max(...ex.wrong_q) : 0, notes.reduce((m, x) => Math.max(m, qn(x.source_page)), 0));
  // 리포트 지표 — 모두 실제 채점 데이터에서 계산(응시자 평균·풀이시간은 저장 안 해 표시 안 함)
  const pct = ex.total ? Math.round((ex.correct / ex.total) * 100) : 0;
  const answeredQ = (n: number) => (ex.my_answers[n - 1] || 0) > 0;
  const hasKey = (n: number) => (ex.answer_key[n - 1] || 0) > 0;
  const unanswered = Array.from({ length: nQ }, (_, i) => i + 1).filter(n => hasKey(n) && !answeredQ(n)).length;
  // 문항 결과: 맞힘 / 틀림 / 안 푼(정답표는 있는데 미마킹) / 미채점(정답표 비어있음)
  const qResult = (n: number): 'right' | 'wrong' | 'skip' | 'none' => {
    if (wrongSet.has(n)) return 'wrong';
    if (hasKey(n) && !answeredQ(n)) return 'skip';
    if (hasKey(n)) return 'right';
    return 'none';
  };

  if (q != null) return <QuestionNote key={q} ex={ex} q={q} note={noteByQ(q)} targets={targets} areaOf={(n) => areaMap.find(t => t.q === n)?.area || ''} onSetArea={setAreaTag} onBack={() => { setQ(null); loadNotes(); }} onGo={(n) => { loadNotes(); setQ(n); }} />;

  async function del() {
    if (!confirm('이 시험지 기록을 지울까요? 연결된 오답노트는 남아요.')) return;
    setDeleting(true);
    await supabase.from('my_exams').delete().eq('id', ex.id);
    setDeleting(false); onDeleted();
  }

  return (
    <div className="space-y-3">
      <SubHeader title="기출 맞춤 리포트" onBack={onBack} sub={`${examName(ex)} · ${new Date(ex.created_at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} 풀이 · 자동채점`} className="" />
      {/* 탭: 시험지 리포트 | 학교 리포트 (WF22/22b) */}
      <div className="flex gap-1 p-1 rounded-control bg-primary-100">
        <button onClick={() => setView('report')} className={`flex-1 py-2 rounded-control text-body font-bold ${view === 'report' ? 'bg-paper text-primary-600' : 'text-neutral-600'}`}>시험지 리포트</button>
        <button onClick={() => setView('school')} className={`flex-1 py-2 rounded-control text-body font-bold ${view === 'school' ? 'bg-paper text-primary-600' : 'text-neutral-600'}`}>{ex.school || '학교'} 리포트</button>
      </div>
      {view === 'school'
        ? <SchoolReportBody ex={ex} notes={notes} school={school} loading={schoolLoading} onOpenReport={() => setView('report')} />
        : <ReportTab ex={ex} notes={notes} nQ={nQ} qResult={qResult} noteByQ={noteByQ} pct={pct} unanswered={unanswered} files={files} school={school} targets={targets} areaMap={areaMap} onSetArea={setAreaTag} onPickQ={setQ} onOpenSchool={() => setView('school')} onDelete={del} deleting={deleting} />}
    </div>
  );
}

// ── 학교 기출 프로파일 집계 (실데이터: exam_type_profiles / exam_style_profiles) ──
// 영역 색 (프로토타입 보라 계열)
const AREA_COLORS: Record<string, string> = { 독해: '#7a5bb0', 논리: '#9a7bc8', 어휘: '#b49ad6', 문법: '#8a6fc0', 어법: '#8a6fc0', 빈칸: '#734db8', 기타: '#c3b4df' };
// 오답노트 영역(문법) ↔ 기출 프로파일 영역(어법) 매핑
const NOTE_TO_TYPE: Record<string, string> = { 문법: '어법' };
const DISP_AREA = (a: string) => (a === '어법' ? '문법' : a);

// ── 문항별 영역 자동 분류 (휴리스틱 먼저 → 애매하면 AI 엣지함수 폴백) ──
// 분류 소스는 꼬집이 보유한 재구성 원문(exam_question_crops.question_text). 학생 정답지엔 문항 내용이 없어요.
// 휴리스틱은 '확신하는 문항만' 라벨을 돌려줘요(과장 금지 — 애매하면 null → AI). 반환 영역은 ENG_AREAS와 동일.
function heuristicArea(textRaw: string): string | null {
  const t = (textRaw || '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // 어법/문법을 대놓고 묻는 문항
  if (/어법상|어법에\s*(맞|어긋|어울)|어법\s*상의|문법적으로\s*(틀린|옳|맞)|밑줄\s*친\s*부분\s*중[^?]*(어법|문법)/.test(t)) return '문법';
  // 글의 순서·문장 삽입·흐름·빈칸 → 논리 (독해보다 먼저 판단: '위 글의 단락을 순서대로 배열'은 독해 아님)
  if (/순서(대로|로)?\s*배열|논리적\s*흐름|글의\s*순서|주어진\s*문장[^?]*들어갈|문장[^?]*(삽입|넣|배열)|이어질\s*글|흐름상[^?]*(어색|무관|어울리지|적합하지\s*않|관계\s*없)|무관한\s*문장|빈\s*칸에?[^?]*들어가|괄호\s*안[^?]*들어가|연결어|접속어/.test(t)) return '논리';
  // 제목·주제·요지·목적·내용일치·추론·지칭 → 독해 ('위 글/윗글/다음 글을 읽고'로 시작하는 내용이해)
  if (/글의\s*(제목|주제|요지|요약|목적|분위기|어조|교훈|내용)|내용과?\s*(일치|부합|다른|같은)|추론할\s*수\s*(있는|없는)|위\s*글을?\s*통해|윗글의?\s*내용|다음\s*글을?\s*읽|밑줄\s*친[^?]*(가리키는|지칭|의미하는\s*바)/.test(t)) return '독해';
  // 동의어·유의어·밑줄 어휘 뜻 → 어휘
  if (/동의어|유의어|밑줄\s*친[^?]*(의미|뜻)[^?]*가장\s*(가까운|유사|비슷)|밑줄\s*친[^?]*바꿔\s*쓸|가장\s*가까운\s*(것|단어|어휘)/.test(t)) return '어휘';
  // 빈칸에 '단어/어휘'를 넣는 유형은 어휘 (흐름 빈칸은 위 논리에서 이미 처리)
  if (/빈\s*칸에?[^?]*(단어|어휘|낱말)|㉠/.test(t)) return '어휘';
  // 지문 없는 한 문장 + 단어형 선지(동의어 유형) → 어휘. (지시문 키워드 없이 짧고 ①~⑤ 선지가 단어)
  const choiceBlock = t.split(/①/)[1] || '';
  const opts = choiceBlock.split(/[②③④⑤]/).map(s => s.trim()).filter(Boolean);
  const shortOpts = opts.length >= 3 && opts.slice(0, 4).every(o => o.length > 0 && o.replace(/[^A-Za-z가-힣\- ]/g, '').split(/\s+/).filter(Boolean).length <= 2);
  if (t.length <= 240 && /[①②③④⑤]/.test(t) && !/다음|윗글|지문|글을?\s*읽/.test(t) && shortOpts) return '어휘';
  return null; // 애매 → AI에 맡김
}

// 학교명 변형(크롭 조회용) — QuestionNote와 같은 규칙
function schoolNameVariants(school: string): string[] {
  return [...new Set([school, school.replace(/^서울시립대$/, '시립대'), school.replace('한국외국어대', '한국외대'), school.replace(/여대$/, '여자대학교')])];
}

// 시험지의 area_map을 채워요: 이미 있으면 그대로, 비었고 크롭 원문이 있으면 (휴리스틱+AI) 1회 분류해 저장.
// 수동(manual) 태그는 절대 덮지 않아요. 분류할 원문이 없으면 빈 채로 둬 WF22가 '추정'으로 폴백해요.
async function ensureAreaMap(ex: MyExam): Promise<AreaTag[] | null> {
  const existing = ex.area_map || [];
  // 자동분류(rule/ai) 태그가 하나라도 있으면 이미 1회 돌린 것 — 재실행(AI 재호출) 안 함.
  if (existing.some(t => t.src !== 'manual')) return null;
  const manual = existing.filter(t => t.src === 'manual');
  const manualQ = new Set(manual.map(t => t.q));
  const nQ = ex.num_q || ex.answer_key.length;
  if (!nQ || !ex.school || !/^\d{4}$/.test(ex.year || '')) return null;
  // 채점된 문항(정답표 있음)만 대상. 이화 텐블랭크는 번호로 '텐블랭크'. 수동 보정한 문항은 건너뛰어요.
  const graded = Array.from({ length: nQ }, (_, i) => i + 1).filter(n => (ex.answer_key[n - 1] || 0) > 0);
  if (!graded.length) return null;
  const tags: AreaTag[] = [...manual];
  const needText = graded.filter(n => {
    if (manualQ.has(n)) return false;
    if (isTenQ(ex.school, n)) { tags.push({ q: n, area: '텐블랭크', src: 'rule' }); return false; }
    return true;
  });
  if (!needText.length) { if (tags.length > manual.length) { tags.sort((a, b) => a.q - b.q); await persistAreaMap(ex.id, tags); return tags; } return null; }

  // 크롭 재구성 원문 조회
  const names = schoolNameVariants(ex.school);
  const { data } = await supabase.from('exam_question_crops').select('no, question_text, track').in('school', names).eq('year', Number(ex.year)).eq('subject', ex.subject).in('no', needText);
  const tr = (ex.track || '').replace(/계$/, '');
  const byNo = new Map<number, string>();
  for (const r of ((data || []) as { no: number; question_text: string | null; track: string | null }[])) {
    const txt = (r.question_text || '').trim(); if (!txt) continue;
    // 트랙 맞는 걸 우선, 없으면 아무거나
    if (!byNo.has(r.no) || (r.track || '') === tr) byNo.set(r.no, txt);
  }
  // 원문 없음 → 텐블랭크만 있으면 그것만 저장, 아니면 빈 채로 둬 WF22 '추정' 폴백
  if (!byNo.size) { if (tags.length > manual.length) { tags.sort((a, b) => a.q - b.q); await persistAreaMap(ex.id, tags); return tags; } return null; }

  const forAI: { no: number; text: string }[] = [];
  for (const n of needText) {
    const txt = byNo.get(n); if (!txt) continue;
    const h = heuristicArea(txt);
    if (h) tags.push({ q: n, area: h, src: 'rule' });
    else forAI.push({ no: n, text: txt });
  }
  // 애매한 문항만 AI 1콜 배치
  if (forAI.length) {
    try {
      const { data: ai } = await supabase.functions.invoke('classify-exam-areas', { body: { questions: forAI } });
      const areas = (ai?.areas || {}) as Record<string, string>;
      for (const { no } of forAI) { const a = areas[String(no)]; if (a) tags.push({ q: no, area: a, src: 'ai' }); }
    } catch { /* AI 실패해도 규칙으로 잡은 것만 저장 */ }
  }
  if (tags.length <= manual.length) return null; // 새로 잡은 게 없으면 저장 안 함
  tags.sort((a, b) => a.q - b.q);
  await persistAreaMap(ex.id, tags);
  return tags;
}
async function persistAreaMap(id: string, tags: AreaTag[]): Promise<void> {
  await supabase.from('my_exams').update({ area_map: tags }).eq('id', id).then(() => {}, () => {});
}

type TypeRow = { type_ratio: Record<string, number> | null; type_counts: Record<string, number> | null; track: string | null; year: number | null; total_questions: number | null; time_minutes: number | null; confidence: string | null };
type SchoolAgg = {
  has: boolean;
  comp: { area: string; pct: number }[];
  years: number[];
  confidence: 'high' | 'low' | 'unknown';
  totalQ: number | null; timeMin: number | null; perQ: string | null;
  styleText: string | null;
  countsByYear: { year: number; counts: Record<string, number> }[];
};

function aggregateSchool(tps: TypeRow[], style: { profile: string; years: string } | null, track: string | null, examTotal: number): SchoolAgg {
  const matched = track ? tps.filter(p => p.track && p.track === track) : [];
  const rows = matched.length ? matched : tps;
  const years = [...new Set(rows.map(r => r.year).filter(Boolean) as number[])].sort((a, b) => b - a);
  const ratioAgg = new Map<string, { sum: number; n: number }>();
  const countsByYear: { year: number; counts: Record<string, number> }[] = [];
  for (const r of rows) {
    const counts = r.type_counts || null;
    if (counts && r.year) countsByYear.push({ year: r.year, counts });
    const ratio = r.type_ratio || (counts ? (() => { const tot = Object.values(counts).reduce((a, b) => a + b, 0) || 1; const o: Record<string, number> = {}; for (const [k, v] of Object.entries(counts)) o[k] = v / tot; return o; })() : null);
    if (!ratio) continue;
    for (const [k, v] of Object.entries(ratio)) { const c = ratioAgg.get(k) || { sum: 0, n: 0 }; c.sum += v; c.n += 1; ratioAgg.set(k, c); }
  }
  const comp = [...ratioAgg.entries()].map(([area, c]) => ({ area, pct: Math.round((c.sum / c.n) * 100) })).filter(x => x.pct > 0).sort((a, b) => b.pct - a.pct);
  const latest = rows.find(r => r.total_questions) || rows[0] || null;
  const confidence: SchoolAgg['confidence'] = rows.some(r => r.confidence === 'high') ? 'high' : rows.some(r => r.confidence === 'low') ? 'low' : 'unknown';
  const totalQ = latest?.total_questions ?? (examTotal || null);
  const timeMin = latest?.time_minutes ?? null;
  const perQ = totalQ && timeMin ? (timeMin / totalQ).toFixed(1).replace('.0', '') : null;
  countsByYear.sort((a, b) => a.year - b.year);
  return { has: rows.length > 0 || !!style, comp, years, confidence, totalQ, timeMin, perQ, styleText: style?.profile ?? null, countsByYear };
}

// 내 오답이 영역별로 몇 개인지(오답노트 area 기준, 문법→어법)
function wrongByArea(notes: ExamNote[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const n of notes) if (n.area) { const k = NOTE_TO_TYPE[n.area] || n.area; m.set(k, (m.get(k) || 0) + 1); }
  return m;
}

const sectionCls = 'rounded-card bg-paper p-card';
// 학교명 맞추기: '이화여자대학교'→'이화여대', '홍익대학교 경영학과'→'홍익대'
const canonSch = (s: string) => { const t = (s || '').replace(/\s/g, '').replace(/여자대학교/, '여대').replace(/대학교/, '대'); const mm = t.match(/^(.+?(여대|대))/); const camp = t.match(/[A-Za-z가-힣]+캠퍼스|\([^)]+\)/)?.[0] || ''; return mm ? mm[1] + camp : t; };

// ── WF22 시험지 리포트 (프로토타입 668:6135 반영) ──
function ReportTab({ ex, notes, nQ, qResult, noteByQ, pct, files, school, targets, areaMap, onSetArea, onPickQ, onOpenSchool, onDelete, deleting }: {
  ex: MyExam; notes: ExamNote[]; nQ: number;
  qResult: (n: number) => 'right' | 'wrong' | 'skip' | 'none'; noteByQ: (n: number) => ExamNote | null;
  pct: number; unanswered: number; files: string[]; school: SchoolAgg; targets: number[];
  areaMap: AreaTag[]; onSetArea: (q: number, area: string) => void;
  onPickQ: (n: number) => void; onOpenSchool: () => void; onDelete: () => void; deleting: boolean;
}) {
  const timeKey = `kkojib_exam_time_${ex.id}`;
  // 풀이 기록(SolveLog, my_exams.solve_*) — 학생이 직접 적은 값. 예전 기기 저장값(timeKey)도 읽어요.
  const [solveV, setSolveV] = useState<SolveLogValue>(() => {
    const sv = loadSolve(ex.id, ex) || EMPTY_SOLVE;
    if (sv.minutes == null) { try { const v = localStorage.getItem(timeKey); if (v) return { ...sv, minutes: Number(v) }; } catch { /* */ } }
    return sv;
  });
  const [editSolve, setEditSolve] = useState(false);
  const saveSolve = (v: SolveLogValue) => {
    setSolveV(v);
    saveSolveLocal(ex.id, v);
    try { if (v.minutes) localStorage.setItem(timeKey, String(v.minutes)); else localStorage.removeItem(timeKey); } catch { /* */ }
    supabase.from('my_exams').update({ solve_minutes: v.minutes, solve_order: v.order, skipped_q: v.skipped, guessed_q: v.guessed }).eq('id', ex.id).then(() => {}, () => {});
  };
  const solveMin = solveV.minutes;

  const missed = Math.max(0, 100 - pct);
  const unmarked = Array.from({ length: nQ }, (_, i) => i + 1).filter(n => qResult(n) === 'skip');
  const skipped = [...new Set([...unmarked, ...solveV.skipped])].sort((a, b) => a - b);
  const guessed = solveV.guessed;
  const flagged = new Set([...skipped, ...guessed]);
  const perMy = solveMin && nQ ? (solveMin * 60) / nQ : null;
  const perMyLabel = perMy ? `약 ${Math.floor(perMy / 60)}분 ${Math.round(perMy % 60)}초` : null;

  // 영역별 정답률(나) — area_map(문항별 영역)이 충분히 차 있으면 '실데이터'로, 비면 학교 출제구성 '추정'으로 폴백.
  //  숫자(내 답 vs 정답)는 실데이터이고, 영역 묶음만 자동분류예요(과장 금지 — 아래 표기·수동보정으로 투명하게).
  const graded = (n: number) => (ex.answer_key[n - 1] || 0) > 0;
  const isCorrect = (n: number) => graded(n) && (ex.my_answers[n - 1] || 0) === (ex.answer_key[n - 1] || 0);
  const tagByQ = new Map(areaMap.map(t => [t.q, t.area] as const));
  const gradedList = Array.from({ length: nQ }, (_, i) => i + 1).filter(graded);
  const taggedGraded = gradedList.filter(n => tagByQ.has(n));
  const coverage = gradedList.length ? taggedGraded.length / gradedList.length : 0;
  // 실데이터 전환 임계값: 채점 문항의 60% 이상 태그 + 최소 3문항
  const areaReal = taggedGraded.length >= 3 && coverage >= 0.6;
  const realRows = (() => {
    const m = new Map<string, { c: number; t: number }>();
    for (const n of taggedGraded) { const a = DISP_AREA(tagByQ.get(n)!); const e = m.get(a) || { c: 0, t: 0 }; e.t++; if (isCorrect(n)) e.c++; m.set(a, e); }
    return [...m.entries()].map(([area, { c, t }]) => ({ area, mine: Math.round((c / t) * 100), c, t })).sort((a, b) => a.mine - b.mine);
  })();
  const wa = wrongByArea(notes);
  const estRows = (school.comp.length && notes.some(n => n.area) ? school.comp : []).map(({ area, pct: apct }) => {
    const total = Math.max(1, Math.round((apct / 100) * (ex.total || 0)));
    const w = wa.get(area) || 0;
    const mine = Math.round((Math.max(0, total - w) / total) * 100);
    return { area: DISP_AREA(area), mine, c: 0, t: 0 };
  }).sort((a, b) => a.mine - b.mine);
  const useReal = areaReal && realRows.length > 0;
  const areaRows = useReal ? realRows : estRows;
  const weakest = areaRows[0]?.area;

  // 체크포인트 — 실제 채점·풀이 기록에서 생성
  const checks: string[] = [];
  if (skipped.length) checks.push(`${skipped.slice(0, 5).join('·')}번${skipped.length > 5 ? ' 등' : ''}은 못 풀고 넘어갔어요. 그 영역을 시작할 때 남은 시간을 먼저 확인해 보세요.`);
  if (guessed.length) checks.push(`${guessed.join('·')}번은 찍었다고 적었어요. 맞았어도 복기 목록에 넣어 뒀어요.`);
  if (solveMin && school.timeMin && solveMin > school.timeMin) checks.push(`제한 ${school.timeMin}분보다 ${solveMin - school.timeMin}분 더 걸렸어요. 풀이 순서를 바꿔 보는 것도 방법이에요.`);
  if (weakest) checks.push(`오답노트를 보면 ${weakest}에서 많이 틀렸어요. '${ex.school} 리포트'에서 그 영역 전략을 확인해 보세요.`);
  if (ex.wrong_q.length && !notes.length) checks.push(`틀린 ${ex.wrong_q.length}문항은 아래 '문항별 결과'에서 번호를 눌러 바로 오답노트를 쓸 수 있어요.`);
  if (!checks.length) checks.push('이번 회차는 큰 구멍이 없어요. 틀린 문항만 다시 보면 충분해요.');

  const sec = 'rounded-2xl bg-paper p-4';
  const remaining = targets.filter(n => !noteByQ(n));
  return (
    <div className="space-y-3">
      {/* 3 요약 타일 */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-paper px-3 py-3 text-center">
          <p className="text-screen font-bold text-primary-600 leading-none">{pct}<span className="text-micro">점</span></p>
          <p className="text-micro text-neutral-600 mt-1.5">{ex.correct} / {ex.total}</p>
        </div>
        <div className="rounded-2xl bg-paper px-3 py-3 text-center">
          <p className="text-screen font-bold text-danger leading-none">−{missed}<span className="text-micro">점</span></p>
          <p className="text-micro text-neutral-600 mt-1.5">오답 {ex.wrong_q.length}문항</p>
        </div>
        <button onClick={() => setEditSolve(true)} className="rounded-2xl bg-paper px-3 py-3 text-center">
          <p className="text-screen font-bold text-primary-600 leading-none">{solveMin ?? '—'}{solveMin ? <span className="text-micro">분</span> : null}</p>
          <p className="text-micro text-neutral-600 mt-1.5">{school.timeMin ? `제한 ${school.timeMin}분` : '풀이 시간 적기'}</p>
        </button>
      </div>

      {/* 영역별 정답률 · 이번 회차 — area_map이 차면 실데이터, 비면 '추정' 폴백 (응시자 평균은 실데이터가 없어 숨김) */}
      {areaRows.length > 0 && (
        <div className={sec}>
          <div className="flex items-center gap-1.5">
            <p className="text-section font-bold text-neutral-800">영역별 정답률 · 이번 회차</p>
            {!useReal && <span className="text-micro font-bold text-[#8b7ac0] bg-primary-100 rounded-full px-2 py-0.5">추정</span>}
          </div>
          <p className="text-micro text-neutral-600 mt-0.5 mb-3">{useReal
            ? `문항별 영역을 자동 분류해, 이번 회차 내 정답·오답으로 계산했어요 (${taggedGraded.length}문항 기준)`
            : `${ex.school} 출제 구성과 내 오답노트로 추정했어요`}</p>
          <div className="space-y-2.5">
            {areaRows.map(({ area, mine, c, t }, i) => (
              <div key={area}>
                <div className="flex text-caption items-baseline">
                  <span className="font-bold text-neutral-800">{area}</span>
                  {useReal && t > 0 && <span className="ml-1.5 text-micro text-neutral-500">{c}/{t}문항</span>}
                  <span className={`ml-auto font-bold ${i === 0 ? 'text-danger' : 'text-primary-600'}`}>{mine}%</span>
                </div>
                <div className="h-2 rounded-full bg-primary-100 mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${mine}%`, background: i === 0 ? '#d65454' : '#734db8' }} /></div>
              </div>
            ))}
          </div>
          {useReal
            ? <AreaFixer ex={ex} nQ={nQ} graded={graded} tagByQ={tagByQ} onSetArea={onSetArea} />
            : <p className="text-micro text-neutral-500 mt-2">오답노트에 적은 영역을 기준으로 추정한 값이에요. 문항별 영역이 쌓이면 실데이터로 바뀌어요.</p>}
        </div>
      )}

      {/* 문항별 결과 히트맵 */}
      {nQ > 0 && (
        <div className={sec}>
          <p className="text-section font-bold text-neutral-800">문항별 결과</p>
          <p className="text-micro text-neutral-600 mt-0.5 mb-2.5 leading-relaxed">{nQ}문항 중 {ex.wrong_q.length}문항을 틀렸어요.{guessed.length ? ` ${guessed.slice(0, 2).join('·')}번은 찍었다고 적었어요.` : ''}{skipped.length ? ` ${skipped.slice(0, 2).join('·')}번은 못 풀고 넘어갔어요.` : ''} 번호를 누르면 오답노트를 쓰거나 볼 수 있어요.</p>
          <div className="grid grid-cols-8 sm:grid-cols-10 gap-1.5">
            {Array.from({ length: nQ }).map((_, i) => {
              const n = i + 1; const has = !!noteByQ(n); const r = qResult(n);
              const cls = r === 'wrong' ? 'bg-danger text-white border-transparent'
                : flagged.has(n) ? 'bg-paper text-primary-600 border-primary-600 border-dashed'
                : r === 'right' ? 'bg-primary-100 text-primary-600 border-transparent'
                : 'bg-paper text-[#c9c2d8] border-transparent';
              return <button key={n} onClick={() => onPickQ(n)} className={`relative h-8 rounded-control border text-micro font-bold ${cls}`}>{n}{has && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-primary-800" />}</button>;
            })}
          </div>
          <div className="flex items-center gap-3 mt-2.5 text-micro text-neutral-600 flex-wrap">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-primary-100" />맞힘</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-danger" />틀림</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm border border-dashed border-primary-600" />못 풂 · 찍음</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-primary-800" />오답노트</span>
          </div>
        </div>
      )}

      {/* 내 풀이 분석 — 직접 적은 값 */}
      <div className={sec}>
        <div className="flex items-center">
          <p className="text-section font-bold text-neutral-800">내 풀이 분석</p>
          <button onClick={() => setEditSolve(v => !v)} className="ml-auto text-caption font-bold text-primary-600">{editSolve ? '닫기' : hasSolve(solveV) ? '고치기' : '적기'}</button>
        </div>
        <p className="text-micro text-neutral-600 mt-0.5">직접 적은 시간 기준이에요. 꼬집은 풀이 시간을 재지 않아요.</p>
        {editSolve ? (
          <div className="mt-3">
            <SolveLogForm value={solveV} onChange={saveSolve} numQ={nQ || ex.total} limitMin={school.timeMin ?? undefined}
              areas={ex.school.includes('이화') ? ['어휘', '문법', '논리', '독해', '텐블랭크 41~50'] : ['어휘', '문법', '논리', '독해']} />
          </div>
        ) : hasSolve(solveV) ? (
          <div className="mt-3 space-y-2 text-caption">
            {solveMin != null && (
              <>
                {school.timeMin && <div className="h-2.5 rounded-full bg-primary-100 overflow-hidden"><div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.min(100, Math.round((solveMin / school.timeMin) * 100))}%` }} /></div>}
                <p className="flex"><span className="font-bold text-primary-800">{solveMin}분 사용</span>{school.timeMin && <span className="ml-auto text-neutral-600">제한 {school.timeMin}분 · {school.timeMin - solveMin >= 0 ? `${school.timeMin - solveMin}분 남음` : `${solveMin - school.timeMin}분 초과`}</span>}</p>
              </>
            )}
            {perMyLabel && <p className="flex"><span className="text-neutral-600">문항당 평균</span><span className="ml-auto font-bold text-neutral-800">{perMyLabel}</span></p>}
            {(skipped.length > 0 || guessed.length > 0) && <p className="flex gap-3"><span className="text-neutral-600 shrink-0">못 풀거나 찍은 문항</span><span className="ml-auto text-right font-bold text-neutral-800">{[...guessed.map(n => `${n}번 (찍음)`), ...skipped.map(n => `${n}번 (못 풂)`)].join(', ')}</span></p>}
            {solveV.order.length > 0 && <p className="flex gap-3"><span className="text-neutral-600 shrink-0">풀이 순서</span><span className="ml-auto text-right font-bold text-neutral-800">{solveV.order.join(', ')} 순</span></p>}
          </div>
        ) : (
          <p className="mt-3 text-caption text-neutral-600">걸린 시간과 풀이 순서를 적으면 여기와 학교 풀이 전략에 반영돼요.</p>
        )}
        <button onClick={onOpenSchool} className="mt-3 w-full py-2.5 rounded-control bg-primary-100 text-primary-800 text-body font-bold inline-flex items-center justify-center gap-1">{ex.school} 리포트 보기 <ChevronRight size={14} /></button>
      </div>

      {/* 체크포인트 */}
      <div className="rounded-2xl bg-primary-50 p-4">
        <p className="text-section font-bold text-neutral-800 mb-2 inline-flex items-center gap-1.5"><Lightbulb size={15} className="text-primary-600" /> 이 시험지에서 체크해야 할 것</p>
        <ul className="space-y-1.5">
          {checks.map((c, i) => <li key={i} className="text-caption leading-relaxed text-neutral-900 pl-3 relative"><span className="absolute left-0 text-primary-600">·</span>{c}</li>)}
        </ul>
      </div>

      {files.length > 0 && (
        <div className="px-1">
          <p className="text-micro font-bold text-neutral-600 mb-1.5">정답지·해설지</p>
          <div className="flex gap-1.5 flex-wrap">{files.map(p => /\.pdf$/i.test(p)
            ? <span key={p} className="w-16 h-16 rounded-control bg-neutral-100 flex items-center justify-center text-micro font-black text-danger">PDF</span>
            : <SignedImg key={p} src={p} alt="" className="w-16 h-16 object-cover rounded-control" />)}</div>
        </div>
      )}

      <MarketSection school={ex.school} weakArea={weakest ? DISP_AREA(weakest) : null} />

      {remaining.length > 0 && <button onClick={() => onPickQ(remaining[0])} className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">틀린 {ex.wrong_q.length}문항 오답 복기 이어하기{remaining.length !== targets.length ? ` · 남은 ${remaining.length}문항` : ''}</button>}

      <button onClick={onDelete} disabled={deleting} className="w-full inline-flex items-center justify-center gap-1 text-caption font-bold text-danger disabled:opacity-50 pt-1"><Trash2 size={13} /> {deleting ? '지우는 중…' : '시험지 기록 지우기'}</button>
    </div>
  );
}

// 영역 자동분류 수동 보정 — 채점 문항을 눌러 영역을 직접 고쳐요(manual로 저장). 보라 테마(WF22c와 일관).
function AreaFixer({ ex, nQ, graded, tagByQ, onSetArea }: {
  ex: MyExam; nQ: number; graded: (n: number) => boolean; tagByQ: Map<number, string>; onSetArea: (q: number, area: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const list = Array.from({ length: nQ }, (_, i) => i + 1).filter(graded);
  const opts = isEwha(ex.school) ? [...ENG_AREAS, '텐블랭크'] : ENG_AREAS;
  const abbr = (a: string) => (a === '텐블랭크' ? '텐' : a.slice(0, 1));
  return (
    <div className="mt-2.5 pt-2.5 border-t border-line">
      <button onClick={() => { setOpen(o => !o); setPick(null); }} className="text-micro font-bold text-primary-600 inline-flex items-center gap-1">
        영역은 자동 분류예요 · {open ? '접기' : '눌러서 고치기'} <ChevronRight size={12} className={open ? 'rotate-90 transition' : 'transition'} />
      </button>
      {open && (
        <div className="mt-2">
          <div className="grid grid-cols-8 sm:grid-cols-10 gap-1.5">
            {list.map(n => {
              const a = tagByQ.get(n) || '';
              const on = pick === n;
              return (
                <button key={n} onClick={() => setPick(p => (p === n ? null : n))}
                  className={`h-9 rounded-control border text-micro font-bold leading-tight flex flex-col items-center justify-center ${on ? 'bg-primary-600 text-white border-transparent' : a ? 'bg-primary-100 text-primary-800 border-transparent' : 'bg-paper text-[#c9c2d8] border-transparent'}`}>
                  <span>{n}</span><span className="text-micro opacity-80">{a ? abbr(a) : '—'}</span>
                </button>
              );
            })}
          </div>
          {pick != null && (
            <div className="mt-2 rounded-control bg-neutral-50 p-2.5">
              <p className="text-micro text-neutral-600 mb-1.5">{pick}번 영역 고르기</p>
              <div className="flex gap-1.5 flex-wrap">
                {opts.map(a => (
                  <button key={a} onClick={() => { onSetArea(pick, a); setPick(null); }}
                    className={`text-micro font-bold px-2.5 py-1 rounded-full ${tagByQ.get(pick) === a ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>{a}</button>
                ))}
                {tagByQ.get(pick) && <button onClick={() => { onSetArea(pick, ''); setPick(null); }} className="text-micro font-bold px-2.5 py-1 rounded-full text-neutral-500">지우기</button>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// 추천 자료 — 합격자 마켓에서 이 학교 자료(판매 중). 자료가 없으면 섹션을 숨겨요.
function MarketSection({ school, weakArea }: { school: string; weakArea?: string | null }) {
  const [market, setMarket] = useState<{ id: string; title: string; price: number; category: string | null; school: string | null; description?: string | null; seller_id?: string | null }[]>([]);
  const [sellers, setSellers] = useState<Record<string, MentorCard>>({});
  useEffect(() => {
    let alive = true;
    supabase.from('market_items').select('id, title, price, category, school, description, seller_id').eq('status', 'on_sale').limit(200)
      .then(({ data }) => { if (alive) setMarket(((data || []) as { id: string; title: string; price: number; category: string | null; school: string | null; description?: string | null; seller_id?: string | null }[]).filter(r => r.school && canonSch(r.school) === canonSch(school)).slice(0, 3)); }, () => {});
    return () => { alive = false; };
  }, [school]);
  useEffect(() => {
    const ids = [...new Set(market.map(m => m.seller_id).filter(Boolean) as string[])];
    if (!ids.length) return;
    let alive = true;
    loadMentorCards(ids).then(list => { if (alive) setSellers(Object.fromEntries(list.map(m => [m.mentor_id, m]))); }, () => {});
    return () => { alive = false; };
  }, [market]);
  if (!market.length) return null;
  const go = () => window.dispatchEvent(new CustomEvent('kkojib:go', { detail: { to: 'market' } }));
  return (
    <div className={sectionCls}>
      <div className="flex items-center mb-2">
        <p className="text-caption font-bold text-neutral-800">추천 자료</p>
        <button onClick={go} className="ml-auto text-micro font-bold text-primary-600">더 보기</button>
      </div>
      <div className="divide-y divide-primary-50">
        {market.map(it => (
          <button key={it.id} onClick={go} className="w-full flex items-center gap-2.5 py-2.5 text-left">
            <span className="w-9 h-11 rounded-lg bg-primary-100 text-micro font-black text-primary-600 flex items-center justify-center shrink-0">PDF</span>
            <span className="flex-1 min-w-0"><span className="block text-caption font-bold text-neutral-800 truncate">{it.title}</span>{(() => { const m = it.seller_id ? sellers[it.seller_id] : undefined; const line = m ? `${m.name || '멘토'} 멘토${m.school ? ` · ${m.school.replace(/학교$/, '')} 합격` : ''}${m.avg_rating ? ` · ★${Number(m.avg_rating).toFixed(1)}` : ''}` : ''; return line ? <span className="block text-micro text-primary-600 truncate">{line}</span> : null; })()}<span className="block text-micro text-neutral-500 truncate">{it.description ? it.description.replace(/\s+/g, ' ').slice(0, 60) : [it.category, it.school].filter(Boolean).join(' · ')}</span></span>
            <span className={`shrink-0 text-micro font-bold ${it.price ? 'text-primary-800' : 'text-success'}`}>{it.price ? `${it.price.toLocaleString()}원` : '무료'}</span>
          </button>
        ))}
      </div>
      {weakArea && <p className="mt-2 text-micro text-neutral-600">내 약점({weakArea})과 {school.replace(/학교$/, '')} 출제 문항 수를 보고 골랐어요.</p>}
    </div>
  );
}

// ── WF22b 학교 리포트 (프로토타입 670:6276 반영, WF22c 영역별 더보기 포함) ──
function SchoolReportBody({ ex, notes, school, loading, onOpenReport }: { ex: MyExam; notes: ExamNote[]; school: SchoolAgg; loading: boolean; onOpenReport?: () => void }) {
  const [profOpen, setProfOpen] = useState(false);
  const [openArea, setOpenArea] = useState<string | null>(null);
  // 내 점수 추이(실데이터) — 같은 학교 my_exams
  const [history, setHistory] = useState<{ year: number | null; score: number }[]>([]);
  const { profile: me } = useAuth();
  // 지난 풀이 기록(내가 적은 풀이 시간·순서·못 푼 문항) — '내가 바꿀 점'의 근거
  const [last, setLast] = useState<{ minutes: number | null; order: string[]; skipped: number[]; guessed: number[]; score: number; total: number } | null>(null);
  const [histReady, setHistReady] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.from('my_exams').select('year, score, total_score, correct, total, solve_minutes, solve_order, skipped_q, guessed_q, created_at').eq('school', ex.school).eq('subject', ex.subject).order('created_at', { ascending: true })
      .then(({ data }) => {
        if (!alive) return;
        const rows = (data || []) as Array<{ year: number | null; score: number | null; total_score: number | null; correct: number | null; total: number | null; solve_minutes: number | null; solve_order: string[] | null; skipped_q: number[] | null; guessed_q: number[] | null }>;
        setHistory(rows.map(r => { const c = r.correct ?? r.score ?? 0; const t = r.total ?? r.total_score ?? 0; return { year: r.year, score: t > 0 ? Math.round((c / t) * 100) : 0 }; }).filter(r => r.score > 0));
        const withLog = [...rows].reverse().find(r => r.solve_minutes || (r.solve_order || []).length || (r.skipped_q || []).length);
        setLast(withLog ? { minutes: withLog.solve_minutes, order: withLog.solve_order || [], skipped: withLog.skipped_q || [], guessed: withLog.guessed_q || [], score: withLog.correct ?? 0, total: withLog.total ?? 0 } : null);
        setHistReady(true);
      }, () => setHistReady(true));
    return () => { alive = false; };
  }, [ex.school, ex.subject]);
  // 이렇게 풀어 보세요 + 내가 바꿀 점 (school-strategy) — 하루 1번 만들고 저장
  const [strat, setStrat] = useState<{ steps: { title: string; desc: string }[]; change: string | null } | null>(null);
  const [stratLoading, setStratLoading] = useState(false);
  useEffect(() => {
    if (!histReady || !school.has || !school.comp.length) return;
    let alive = true;
    const day = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const key = `kkojib_strat2_${me?.id || ''}_${ex.school}_${ex.subject}_${day}_${last ? 'L' + (last.minutes || 0) + last.skipped.length : 'N'}`;
    try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c?.steps?.length) { setStrat(c); return; } } catch { /* */ }
    setStratLoading(true);
    const weak = [...wrongByArea(notes).entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([area, wrong]) => ({ area: DISP_AREA(area), wrong }));
    // 아래 '추천 시간 배분' 막대와 같은 분 단위를 그대로 쓰게 같이 보내요
    const tb = school.timeMin || 100; const rv = Math.round(tb * 0.08);
    const alloc = school.comp.map(c => ({ area: DISP_AREA(c.area), min: Math.max(2, Math.round((tb - rv) * (c.pct / 100))) }));
    supabase.functions.invoke('school-strategy', { body: { school: ex.school, subject: ex.subject, profile: school.styleText || '', comp: school.comp.map(c => ({ area: DISP_AREA(c.area), pct: c.pct })), totalQ: school.totalQ, timeMin: school.timeMin, weak, last, alloc, review: rv } })
      .then(({ data }) => {
        if (!alive) return;
        setStratLoading(false);
        const d = data as { steps?: { title: string; desc: string }[]; change?: string | null } | null;
        if (d?.steps?.length) { const v = { steps: d.steps, change: d.change ?? null }; setStrat(v); try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* */ } }
      }, () => { if (alive) setStratLoading(false); });
    return () => { alive = false; };
  }, [histReady, school.has, school.comp.length, ex.school, ex.subject]); // eslint-disable-line react-hooks/exhaustive-deps
  if (openArea) return <AreaMore ex={ex} area={openArea} notes={notes} school={school} onBack={() => setOpenArea(null)} />;
  if (loading) return <div className="py-10 text-center text-micro text-neutral-600 inline-flex items-center gap-1.5 w-full justify-center"><Loader2 size={14} className="animate-spin" /> {ex.school} 기출 분석 불러오는 중…</div>;

  if (!school.has) {
    return (
      <div className="rounded-2xl bg-paper">
        <EmptyState title={`아직 ${ex.school || '이 학교'} 기출 분석이 없어요`} desc="기출 자료가 쌓인 학교만 출제 구성과 분석을 보여 드려요." />
      </div>
    );
  }

  const wa = wrongByArea(notes);
  const topWrong = [...wa.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const topWrongDisp = topWrong ? DISP_AREA(topWrong) : null;
  const total = school.totalQ || ex.total || 0;
  const maxQ = Math.max(1, ...school.comp.map(c => Math.round((c.pct / 100) * total)));
  const confLabel = school.confidence === 'high' ? '신뢰도 높음' : school.confidence === 'low' ? '표본 적음 · 참고용' : '참고용';

  // 추천 시간 배분(예시) — 시험 시간을 출제 비중에 비례 배분 + 검토 버퍼
  const timeBudget = school.timeMin || 100;
  const review = Math.round(timeBudget * 0.08);
  const alloc = school.comp.map(c => ({ area: DISP_AREA(c.area), min: Math.max(2, Math.round((timeBudget - review) * (c.pct / 100))) }));

  // 내 점수 추이(실데이터). 합격 예상선은 실데이터가 없어 숨김
  const scores = history.map(h => h.score);
  const chartMax = Math.max(90, ...scores) + 5;
  const chartMin = Math.min(70, ...(scores.length ? scores : [70])) - 5;
  const sx = (i: number) => history.length > 1 ? (i / (history.length - 1)) * 100 : 50;
  const sy = (v: number) => 100 - ((v - chartMin) / (chartMax - chartMin)) * 100;

  return (
    <div className="space-y-4">
      {/* 데이터 범위 */}
      <div className="flex flex-wrap items-center gap-1.5 text-micro">
        <span className="font-bold text-neutral-800">{ex.school} {ex.subject === 'math' ? '수학' : '영어'}</span>
        {school.years.length > 0 && <span className="px-2 py-1 rounded-lg bg-primary-100 text-primary-600 font-bold">{school.years.join('·')} · {school.years.length}개년 기출</span>}
        <span className="text-neutral-500">{confLabel}</span>
      </div>

      {/* 출제 분석 — 분석 원문을 [섹션]별로 나눠 요약 + 자세히 보기 */}
      {school.styleText && (() => {
        const secs = school.styleText.split(/\s*---\s*/).slice(1)
          .map(s => { const mm = s.match(/^\[([^\]]+)\]\s*([\s\S]*)$/); return mm ? { title: mm[1].trim(), body: mm[2].trim() } : { title: '', body: s.trim() }; })
          .filter(x => x.body);
        const sentences = (t: string) => t.split(/(?<=[.다요])\s+/).filter(Boolean);
        const sumM = school.styleText.match(/요약하면,?\s*([^]*?다\.)(\s*[^]*?다\.)?/);
        const summary = sumM ? (sumM[1] + (sumM[2] || '')).trim() : sentences(secs[0]?.body || school.styleText).slice(0, 2).join(' ');
        return (
          <div className={sectionCls}>
            <p className="text-body font-bold text-neutral-800 mb-1.5">{ex.school} 출제 분석</p>
            <p className="text-caption leading-relaxed text-neutral-800">{summary}</p>
            {secs.length > 0 && (
              <>
                {profOpen && (
                  <div className="mt-3 space-y-3">
                    {secs.map((s, i) => (
                      <div key={i}>
                        {s.title && <p className="text-caption font-bold text-primary-600 mb-0.5">{s.title}</p>}
                        <p className="text-micro leading-relaxed text-neutral-800">{s.body}</p>
                      </div>
                    ))}
                  </div>
                )}
                <button onClick={() => setProfOpen(o => !o)} className="mt-2 text-micro font-bold text-primary-600">{profOpen ? '접기' : `출제 분석 자세히 보기 · ${secs.map(s => s.title).filter(Boolean).slice(0, 3).join(' · ')}${secs.length > 3 ? ' 외' : ''}`}</button>
              </>
            )}
          </div>
        );
      })()}

      {/* 출제 구성 — 영역별 더보기(WF22c) */}
      {school.comp.length > 0 && (
        <div className={sectionCls}>
          <p className="text-body font-bold text-neutral-800">{ex.school} 출제 구성</p>
          <p className="text-micro text-neutral-500 mt-0.5 mb-3">{total}문항 · {school.years[0] ?? ''}학년도 기출 기준 (입시업체 분석)</p>
          <div className="space-y-3.5">
            {school.comp.map(({ area, pct }) => {
              const disp = DISP_AREA(area);
              const cnt = Math.round((pct / 100) * total);
              const mine = DISP_AREA(topWrong || '') === disp;
              return (
                <div key={area}>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setOpenArea(area)} className="inline-flex items-center gap-1.5">
                      <span className="text-body font-bold text-neutral-900">{disp}</span>
                      <span className="inline-flex items-center gap-0.5 text-micro font-bold text-primary-600">더보기 <ChevronRight size={12} /></span>
                      {mine && <span className="text-micro font-bold text-danger bg-danger-soft rounded-lg px-2 py-1">내 약점</span>}
                    </button>
                    <span className="ml-auto text-body font-bold text-neutral-900">{cnt}문항</span>
                  </div>
                  <div className="h-2 rounded-full bg-primary-200 overflow-hidden mt-1.5"><div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.round((cnt / maxQ) * 100)}%` }} /></div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 기출 데이터 — 점수 추이(실데이터) */}
      {scores.length > 0 && (
        <div className={sectionCls}>
          <p className="text-body font-bold text-neutral-800">기출 데이터</p>
          <p className="text-micro text-neutral-500 mt-0.5 mb-3">{history.length > 1 ? '이 학교 시험지로 채점한 내 점수 추이예요 (100점 환산)' : '이 학교 시험지로 채점한 내 점수예요 (100점 환산)'}</p>
          {history.length === 1 ? (
            <div className="flex items-baseline justify-between rounded-control bg-neutral-100 px-4 py-3">
              <span className="text-caption text-neutral-600">{history[0].year ? `${history[0].year}학년도 기출` : '채점 1회'}</span>
              <span className="text-screen font-bold text-primary-600">{history[0].score}<span className="text-caption ml-0.5">점</span></span>
            </div>
          ) : (<>
          <div className="relative h-32">
            <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox="0 0 100 100">
              {history.length > 1 && <polyline points={history.map((h, i) => `${sx(i)},${sy(h.score)}`).join(' ')} fill="none" stroke="#734db8" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
            </svg>
            {history.map((h, i) => (
              <div key={i} className="absolute flex flex-col items-center -translate-x-1/2 -translate-y-1/2" style={{ left: `${sx(i)}%`, top: `${sy(h.score)}%` }}>
                <span className="text-micro font-bold text-primary-600 mb-1 whitespace-nowrap">{h.score}점</span>
                <span className="w-2.5 h-2.5 rounded-full bg-primary-600 border-2 border-paper" />
              </div>
            ))}
          </div>
          <div className="flex justify-between mt-1 text-micro text-neutral-500">{history.map((h, i) => <span key={i}>{h.year ?? i + 1}</span>)}</div>
          </>)}
        </div>
      )}

      {/* 풀이 전략 */}
      <div className={sectionCls}>
        <p className="text-body font-bold text-neutral-800 inline-flex items-center gap-1.5">{ex.school} 풀이 전략</p>
        <p className="text-micro text-neutral-500 mt-0.5 mb-3">출제 구성과 내 약점{topWrongDisp ? `(${topWrongDisp})` : ''}을 보고 짠 추천이에요.</p>
        <p className="text-caption font-bold text-neutral-800 mb-3">{[school.totalQ ? `${school.totalQ}문항${school.timeMin ? ` · ${school.timeMin}분` : ''}` : '', school.perQ ? `문항당 약 ${school.perQ}분` : '', ...school.comp.slice(0, 2).map(c => `${DISP_AREA(c.area)} 비중 큼`)].filter(Boolean).join(' · ')}</p>
        {alloc.length > 0 && (
          <>
            <p className="text-caption font-bold text-neutral-800 mb-2">추천 시간 배분 · {timeBudget}분 <span className="text-micro font-medium text-neutral-500">(예시)</span></p>
            <div className="flex h-3 rounded-full overflow-hidden mb-2 bg-primary-200 gap-px">
              {alloc.map((a, i) => <div key={a.area} className="h-full" style={{ width: `${(a.min / timeBudget) * 100}%`, background: ['#4b2c83', '#734db8', '#9a7bc8', '#b9a3e8', '#d6c9ef', '#8b859b'][i % 6] }} title={`${a.area} ${a.min}분`} />)}
              <div className="h-full bg-primary-200" style={{ width: `${(review / timeBudget) * 100}%` }} title={`검토 ${review}분`} />
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-micro text-neutral-600">
              {alloc.map(a => <span key={a.area}>{a.area} {a.min}분</span>)}
              <span>검토 {review}분</span>
            </div>
          </>
        )}
        {stratLoading && <p className="mt-3 text-micro text-primary-600 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> {ex.school} 풀이 순서를 짜고 있어요…</p>}
        {strat && (
          <>
            <p className="text-body font-bold text-neutral-800 mt-5 mb-3">이렇게 풀어 보세요</p>
            <div className="space-y-3.5">
              {strat.steps.map((s, i) => (
                <div key={i} className="flex gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-primary-100 text-primary-600 text-micro font-bold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-body font-bold text-neutral-900">{s.title}</p>
                    {s.desc && <p className="text-caption text-neutral-600 leading-relaxed mt-0.5">{s.desc}</p>}
                  </div>
                </div>
              ))}
            </div>
            {strat.change && (
              <div className="mt-4 rounded-2xl bg-primary-100 px-4 py-3.5">
                <p className="text-caption font-bold text-primary-600">내가 바꿀 점</p>
                <p className="text-caption text-neutral-800 leading-relaxed mt-0.5">{strat.change}</p>
              </div>
            )}
          </>
        )}
        <p className="text-micro text-neutral-500 mt-4 leading-relaxed">※ {total}문항·{timeBudget}분과 대표 유형은 입시업체 기출 분석 기준이에요. 학교 공식 발표값이 아니라 시험 전 꼭 확인해요. 시간 배분은 추천 예시예요.</p>
      </div>

      <MarketSection school={ex.school} weakArea={topWrong ? DISP_AREA(topWrong) : null} />
      {topWrong && <button onClick={() => setOpenArea(topWrong)} className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">약한 영역 · {topWrongDisp} 오답 다시 보기</button>}
      {onOpenReport && <button onClick={onOpenReport} className="w-full min-h-action py-3.5 rounded-2xl bg-primary-100 text-primary-800 text-section font-bold inline-flex items-center justify-center gap-1.5"><TrendingUp size={16} /> 내 시험지 리포트 보기</button>}
    </div>
  );
}

// ── WF22c 영역 더보기 — 프로토타입 순서: 이런 특징 / 빈출 유형 / 내 오답 사례 / 자주 나오는 함정 / 점수 상승 전략 / 내 기록
//  특징·빈출 유형·함정·전략은 서버 함수(school-strategy, mode 'area')가 출제 분석 글로 만들어 줘요. 응답이 없거나 실패하면 그 섹션은 숨겨요.
//  연도별 문항 수·내 오답·내 기록은 실제 my_exams·notes 데이터예요.
interface AreaAI { features: string[]; top_types: { name: string; note?: string }[]; traps: string[]; strategies: string[] }
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => String(x ?? '').trim()).filter(Boolean) : []);
function parseAreaAI(d: unknown): AreaAI | null {
  const o = (d ?? {}) as Record<string, unknown>;
  const top = Array.isArray(o.top_types) ? (o.top_types as unknown[]).map(t => {
    const x = (t ?? {}) as { name?: unknown; note?: unknown };
    const name = String(x.name ?? '').trim(); const note = String(x.note ?? '').trim();
    return name ? { name, note: note || undefined } : null;
  }).filter((t): t is { name: string; note: string | undefined } => !!t) : [];
  const r: AreaAI = { features: strList(o.features), top_types: top, traps: strList(o.traps), strategies: strList(o.strategies) };
  return r.features.length || r.top_types.length || r.traps.length || r.strategies.length ? r : null;
}

function AreaMore({ ex, area, notes, school, onBack }: { ex: MyExam; area: string; notes: ExamNote[]; school: SchoolAgg; onBack: () => void }) {
  const { profile: me } = useAuth();
  const disp = DISP_AREA(area);
  const total = school.totalQ || ex.total || 0;
  const pct = school.comp.find(c => c.area === area)?.pct ?? 0;
  const cnt = Math.round((pct / 100) * total);
  const trend = school.countsByYear.map(y => ({ year: y.year, n: y.counts[area] ?? 0 }));
  const maxTrend = Math.max(1, ...trend.map(t => t.n));
  const mine = notes.filter(n => (NOTE_TO_TYPE[n.area] || n.area) === area).sort((a, b) => (parseInt(a.source_page, 10) || 0) - (parseInt(b.source_page, 10) || 0));
  const causeCount = new Map<string, number>();
  mine.forEach(n => (n.causes || []).forEach(c => causeCount.set(c, (causeCount.get(c) || 0) + 1)));
  const allCauses = [...causeCount.entries()].sort((a, b) => b[1] - a[1]);
  const topCauses = allCauses.slice(0, 3);
  const sec = 'rounded-card bg-paper p-card';

  // 서버 분석(특징·빈출 유형·함정·전략): 학교·과목·영역·날짜별로 localStorage에 저장해 하루 1번만 불러와요
  const [ai, setAi] = useState<AreaAI | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const causeSig = allCauses.map(([c, n]) => `${c}${n}`).join('|');
  useEffect(() => {
    if (!school.styleText && !trend.length) return;
    let alive = true;
    const day = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const key = `kkojib_areastrat_${ex.school}_${ex.subject}_${disp}_${day}`;
    try { const c = parseAreaAI(JSON.parse(localStorage.getItem(key) || 'null')); if (c) { setAi(c); return; } } catch { /* */ }
    setAiLoading(true);
    const counts = trend.map(t => ({ year: t.year, count: t.n }));
    const wrong = allCauses.map(([cause, count]) => ({ cause, count }));
    supabase.functions.invoke('school-strategy', { body: { mode: 'area', school: ex.school, subject: ex.subject, area: disp, profile: school.styleText || '', counts, wrong } })
      .then(({ data, error }) => {
        if (!alive) return;
        setAiLoading(false);
        const r = error ? null : parseAreaAI(data);
        if (r) { setAi(r); try { localStorage.setItem(key, JSON.stringify(r)); } catch { /* */ } }
      }, () => { if (alive) setAiLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ex.school, ex.subject, disp, causeSig]);

  // 내 기록: 이 학교 최근 3회 시험지에서 이 영역 정답률(문항 영역 데이터가 있는 회차만)
  const [recent, setRecent] = useState<{ id: string; year: string; at: string; c: number; t: number }[]>([]);
  useEffect(() => {
    if (!me?.id) return;
    let alive = true;
    supabase.from('my_exams').select('id, year, created_at, my_answers, answer_key, area_map').eq('school', ex.school).eq('subject', ex.subject).order('created_at', { ascending: false }).limit(12)
      .then(({ data }) => {
        if (!alive) return;
        const rows = ((data || []) as { id: string; year: string; created_at: string; my_answers: unknown; answer_key: unknown; area_map: unknown }[]).map(r => {
          const mine2 = toArr(r.my_answers); const key = toArr(r.answer_key);
          const qs = parseAreaMap(r.area_map).filter(t => DISP_AREA(t.area) === disp && (key[t.q - 1] || 0) > 0);
          const c = qs.filter(t => mine2[t.q - 1] === key[t.q - 1]).length;
          return { id: r.id, year: r.year, at: r.created_at, c, t: qs.length };
        }).filter(r => r.t > 0).slice(0, 3);
        setRecent(rows);
      }, () => {});
    return () => { alive = false; };
  }, [me?.id, ex.school, ex.subject, disp]);

  const recSum = recent.reduce((a, r) => ({ c: a.c + r.c, t: a.t + r.t }), { c: 0, t: 0 });
  const shortSch = ex.school.replace(/학교$/, '').replace(/대학교$/, '대');
  const hasMine = mine.length > 0 || recent.length > 0 || topCauses.length > 0;
  const aiCard = 'rounded-card bg-paper p-card';
  const goVocabPack = () => window.dispatchEvent(new CustomEvent('kkojib:go', { detail: { to: 'vocab-pack', school: ex.school } }));
  return createPortal(
    <div className="fixed inset-0 z-[25] overflow-y-auto bg-primary-50">
    <div className="max-w-[660px] mx-auto px-4 pt-4 pb-28 space-y-4">
      <SubHeader title={`${ex.school} · ${disp}`} onBack={onBack} sub={`${total}문항 중 ${cnt}문항 · 출제 특징과 내 기록`} className="" />

      {aiLoading && <p className="text-micro text-primary-600 px-1 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> {disp} 분석을 불러오는 중이에요…</p>}

      {ai && ai.features.length > 0 && (
        <div className={aiCard}>
          <p className="text-body font-bold text-neutral-800">이런 특징이 있어요</p>
          <ul className="mt-2 space-y-1.5">{ai.features.map((f, i) => <li key={i} className="text-body leading-relaxed text-neutral-800 pl-3 relative"><span className="absolute left-0 text-primary-600">·</span>{f}</li>)}</ul>
        </div>
      )}

      {ai && ai.top_types.length > 0 && (
        <div className={aiCard}>
          <div className="flex items-center">
            <p className="text-body font-bold text-neutral-800">빈출 유형</p>
            {disp === '어휘' && <button onClick={goVocabPack} className="ml-auto text-caption font-bold text-primary-600">{shortSch} 기출 어휘 보기</button>}
          </div>
          <div className="mt-2.5 space-y-2.5">
            {ai.top_types.map((t, i) => (
              <div key={i} className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-primary-100 text-primary-600 text-micro font-bold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                <div className="min-w-0"><p className="text-body font-bold text-neutral-900">{t.name}</p>{t.note && <p className="text-caption text-neutral-600 leading-relaxed mt-0.5">{t.note}</p>}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {disp === '어휘' && !(ai && ai.top_types.length > 0) && (
        <button onClick={goVocabPack} className="w-full rounded-card bg-paper px-4 py-4 text-left text-body font-bold text-primary-600">{shortSch} 기출 어휘 보기</button>
      )}

      <div className={sec}>
        <p className="text-body font-bold text-neutral-800">연도별 출제 문항 수</p>
        {trend.length > 0 ? (
          <div className="mt-3 space-y-2.5">
            {trend.map(t => (
              <div key={t.year} className="flex items-center gap-3">
                <span className="w-10 text-micro text-neutral-500">{t.year}</span>
                <div className="flex-1 h-2 rounded-full bg-primary-200 overflow-hidden"><div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.round((t.n / maxTrend) * 100)}%` }} /></div>
                <span className="w-12 text-right text-caption font-bold text-neutral-900">{t.n}문항</span>
              </div>
            ))}
          </div>
        ) : <p className="text-caption text-neutral-500 mt-2">연도별 데이터가 아직 없어요.</p>}
      </div>

      <div className={sec}>
        <p className="text-body font-bold text-neutral-800">{ex.id ? '이 시험지 내 오답' : `${ex.school} 기출 내 오답`}</p>
        {mine.length ? (
          <div className="mt-2 divide-y divide-line">
            {mine.map(n => {
              const t = n.one_line || (n.fields as Record<string, string> | null | undefined)?.thought || '';
              return (
                <div key={n.id} className="py-3 first:pt-1 last:pb-0">
                  <p className="text-micro font-bold text-primary-600">{ex.school}{(n as ExamNote & { year?: string }).year ? ` ${(n as ExamNote & { year?: string }).year}` : ex.year ? ` ${ex.year}` : ''} · {n.source_page}번 · 내 오답</p>
                  {t && <p className="text-body text-neutral-800 mt-1 leading-relaxed">{t}</p>}
                </div>
              );
            })}
          </div>
        ) : <p className="text-caption text-neutral-500 mt-2">이 영역으로 적은 오답노트가 아직 없어요.</p>}
      </div>

      {ai && ai.traps.length > 0 && (
        <div className={aiCard}>
          <p className="text-body font-bold text-neutral-800">자주 나오는 함정</p>
          <ul className="mt-2 space-y-1.5">{ai.traps.map((f, i) => <li key={i} className="text-body leading-relaxed text-neutral-800 pl-3 relative"><span className="absolute left-0 text-primary-600">·</span>{f}</li>)}</ul>
        </div>
      )}

      {ai && ai.strategies.length > 0 && (
        <div className="rounded-card bg-paper p-card">
          <p className="text-body font-bold text-neutral-800">점수 상승 전략</p>
          <div className="mt-2.5 space-y-2.5">
            {ai.strategies.map((f, i) => (
              <div key={i} className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-primary-100 text-primary-600 text-micro font-bold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                <p className="text-body leading-relaxed text-neutral-800">{f}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {hasMine && (recent.length > 0 || topCauses.length > 0) && (
        <div className={sec}>
          <p className="text-body font-bold text-neutral-800">내 기록{recent.length ? ` (최근 ${recent.length}회)` : ''}</p>
          {recent.length > 0 && recSum.t > 0 && <p className="mt-1.5 text-body font-bold text-neutral-900">최근 {recent.length}회 {recSum.t}문항 중 {recSum.c}개 맞힘 ({Math.round((recSum.c / recSum.t) * 100)}%)</p>}
          {recent.length > 0 && (
            <div className="mt-2.5 space-y-1.5">
              {recent.map(r => (
                <p key={r.id} className="flex text-body"><span className="text-neutral-800">{r.year ? `${r.year} ` : ''}{disp}</span><span className="ml-auto font-bold text-primary-600">{r.c}/{r.t}문항 · {Math.round((r.c / r.t) * 100)}%</span></p>
              ))}
            </div>
          )}
          {topCauses.length > 0 && (
            <div className={recent.length ? 'mt-3 pt-3 border-t border-line' : 'mt-2.5'}>
              <p className="text-caption font-bold text-neutral-600 mb-1.5">내가 자주 적은 원인</p>
              <div className="space-y-1.5">
                {topCauses.map(([c, n]) => <p key={c} className="flex text-body"><span className="text-neutral-800">{c}</span><span className="ml-auto font-bold text-primary-600">{n}번</span></p>)}
              </div>
              <p className="text-micro text-neutral-500 mt-2">같은 원인이 반복되면 오답노트의 교정 한 줄을 먼저 복습해 보세요.</p>
            </div>
          )}
        </div>
      )}
      <p className="text-micro text-neutral-500 px-1 leading-relaxed">※ 문항 수와 유형은 입시업체 기출 분석 기준이에요. 학교 공식 발표가 아니에요. 분석 기관·연도마다 영역 구분이 조금씩 달라요.{ai ? ' 특징·함정·전략은 출제 분석 글을 바탕으로 AI가 정리한 내용이라 참고용이에요.' : ''}</p>
    </div>
    </div>,
    document.body,
  );
}

// ── WF 21 오답노트 ①② (기출) — 한 문항 = 한 노트, exam_id + source_page(문제번호)로 묶임 ──
const ENG_AREAS = ['논리', '독해', '문법', '어휘'];
const QNOTE_COLS = 'id, source_page, problem_text, image_urls, one_line, area, fields, causes';
function QuestionNote({ ex, q, note, targets, areaOf, onSetArea, onBack, onGo }: { ex: MyExam; q: number; note: ExamNote | null; targets: number[]; areaOf: (n: number) => string; onSetArea: (q: number, area: string) => void; onBack: () => void; onGo: (n: number) => void }) {
  const { profile } = useAuth();
  const f0 = (note?.fields || {}) as Record<string, string>;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [prob, setProb] = useState(note?.problem_text || '');
  const [imgs, setImgs] = useState<string[]>(note?.image_urls || []);
  // 영역: 오답노트에 저장된 값 > 자동분류(area_map) > 빈값. 자동분류는 '텐블랭크' 대신 오답노트 영역칩(어휘)로 보여줘요.
  const autoArea = areaOf(q);
  const [area, setArea] = useState(note?.area || (ex.subject === 'english' ? (autoArea && autoArea !== '텐블랭크' ? autoArea : '') : ''));
  const [thought, setThought] = useState(f0.thought || '');
  const [causes, setCauses] = useState<string[]>(note?.causes || []);
  const [retryPick, setRetryPick] = useState(f0.retry_pick || ''); // 다시 골라본 답
  const [retryReason, setRetryReason] = useState(f0.retry_reason || ''); // 그 답을 고른 이유
  // 내가 본 단서: 지문에서 누른 단어 (notes.fields.clues)
  const [clues, setClues] = useState<string[]>(() => { const c = (note?.fields as unknown as { clues?: unknown } | null | undefined)?.clues; return Array.isArray(c) ? c.map(x => String(x)).filter(Boolean) : []; });
  const addClue = (w: string) => setClues(p => (p.includes(w) || p.length >= 20 ? p : [...p, w]));
  const [probOpen, setProbOpen] = useState(!!(note?.problem_text || note?.image_urls?.length));
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [noteId, setNoteId] = useState<string | null>(note?.id ?? null);
  const [summary, setSummary] = useState<SavedSummary | null>(null);

  const myAns = ex.my_answers[q - 1] || 0;
  const keyAns = ex.answer_key[q - 1] || 0;
  const wrong = ex.wrong_q.includes(q);
  // 이화여대 텐블랭크(41~50): 답을 단어로 보여 주고, 문장을 문제 칸에 미리 넣어 둬요
  const tenQ = isTenQ(ex.school, q);
  const ten = useTenSet(tenQ ? ex.school : '', ex.year);
  const ansText = (v: number) => (tenQ ? tenWord(ten, v) : circ(v));
  useEffect(() => {
    if (!tenQ || !ten || note) return;
    const it = (ten.items || []).find(x => x.no === q);
    if (it?.sentence) setProb(p => p || paperText(it.sentence || '', ten.box.map(b => b.w)));
    setArea(a => a || '어휘');
  }, [ten, tenQ, q, note]);
  // 다른 학교: 꼬집에 적재된 이 문항(exam_question_crops)의 재구성 텍스트를 불러와 맨 위 시험지에 띄워요. 텍스트가 없으면 문항 사진을 보여 줘요
  const [cropImg, setCropImg] = useState<string | null>(null);
  const [regFiles, setRegFiles] = useState<string[]>([]); // 학생이 직접 등록한 시험지(문제지) 파일
  useEffect(() => {
    if (tenQ || note?.problem_text || !ex.school || !/^\d{4}$/.test(ex.year || '')) return;
    let alive = true;
    const names = [...new Set([ex.school, ex.school.replace(/^서울시립대$/, '시립대'), ex.school.replace('한국외국어대', '한국외대'), ex.school.replace(/여대$/, '여자대학교')])];
    supabase.from('exam_question_crops').select('track, question_text, image_path').in('school', names).eq('year', Number(ex.year)).eq('subject', ex.subject).eq('no', q)
      .then(async ({ data }) => {
        if (!alive) return;
        const NOTICE = /바랍니다|답안지|필기구|수험생|수험번호|감독관|문제지|OMR|유의\s*사항|주의\s*사항|퇴실|문제\s*유형|종료령|본령/;
        const rows = ((data || []) as { track: string | null; question_text: string | null; image_path: string | null }[]).filter(r => !(q <= 12 && NOTICE.test(r.question_text || '')));
        const tr = (ex.track || '').replace(/계$/, '');
        const best = rows.find(r => r.question_text?.trim() && (r.track || '') === tr) || rows.find(r => r.question_text?.trim()) || rows[0];
        if (!best) {
          // 꼬집에 문항이 없으면 내가 등록한 시험지 파일을 위에 띄워요
          const { data: rb } = await supabase.from('exam_bank').select('image_urls, uploader_id').in('school', names).eq('year', ex.year).eq('subject', ex.subject);
          const files = ((rb || []) as { image_urls: string[] | null; uploader_id: string }[]).filter(r => r.uploader_id === profile?.id).flatMap(r => r.image_urls || []);
          if (alive) setRegFiles(files);
          return;
        }
        // 이화 1~10번(밑줄 친 단어)은 글로 옮기면 밑줄이 사라져요 → 시험지 이미지를 보여 줘요
        // 문항별로 못 자른 해(2015·2024)는 image_path가 시험지 페이지 통째라 텍스트를 먼저 써요
        const underline = isEwha(ex.school) && q <= 10 && !!best.image_path && !/\/page-\d+\.(png|jpe?g|webp)$/i.test(best.image_path);
        if (best.question_text?.trim() && !underline) setProb(p => p || best.question_text!.trim());
        else if (best.image_path) {
          const { data: u } = await supabase.storage.from('exam-files').createSignedUrl(best.image_path, 3600);
          if (alive && u?.signedUrl) setCropImg(u.signedUrl);
        }
      }, () => {});
    return () => { alive = false; };
  }, [tenQ, note?.problem_text, ex.school, ex.year, ex.subject, ex.track, q]);
  const idx = targets.indexOf(q);
  const next = idx >= 0 ? targets[idx + 1] : targets.find(n => n > q);
  const sub = `${ex.school}${ex.year ? ` ${ex.year}` : ''}${area ? ` · ${area}` : ''} ${q}번${idx >= 0 ? ` · ${wrong ? '틀린' : '찍은'} 문항 ${idx + 1} / ${targets.length}` : ''}`;

  async function pick(files: File[]) {
    if (!files.length || !profile?.id) return;
    setUploading(true);
    for (const f of files) { const { path } = await uploadNoteImage(f, profile.id); if (path) setImgs(p => [...p, path]); }
    setUploading(false);
  }
  async function submit() {
    if (!profile?.id) return;
    if (ex.subject === 'english' && !area) { setErr('영역을 골라 주세요.'); return; }
    // WriteTab과 같은 필수 항목: 풀 때 한 생각 · 다시 풀어보기 · 그 답을 고른 이유 (텐블랭크는 보기 20개라 다시 풀어보기 없이)
    const missing: string[] = [];
    if (!thought.trim()) missing.push('풀 때 한 생각');
    if (!tenQ && !retryPick) missing.push('다시 풀어보기');
    if (!tenQ && retryPick && !retryReason.trim()) missing.push('그 답을 고른 이유');
    if (missing.length) { setErr(`필수 항목을 적어 주세요: ${missing.join(', ')}`); return; }
    setBusy(true); setErr('');
    const fields: Record<string, string | string[]> = { thought: thought.trim() };
    if (clues.length) fields.clues = clues;
    if (myAns) fields.my_pick = String(myAns);
    if (keyAns) fields.answer_no = String(keyAns);
    if (!wrong) fields.guessed = '찍어서 맞힘';
    if (retryPick) fields.retry_pick = retryPick;
    if (retryReason.trim()) fields.retry_reason = retryReason.trim();
    // 생각을 그대로 두고 다시 누르면 이미 만든 교정을 다시 써요(AI 재호출 안 함)
    if (f0._explain && (f0.thought || '') === thought.trim()) fields._explain = f0._explain;
    const payload = {
      subject: ex.subject, area, source: (ex.title || `${ex.school} ${ex.year}`).trim(), source_page: `${q}번`,
      problem_text: prob.trim(), image_url: imgs[0] ?? null, image_urls: imgs, exam_id: ex.id, fields, causes,
    };
    let id = noteId;
    if (id) { const { error } = await supabase.from('notes').update(payload).eq('id', id); if (error) id = null; }
    else { const { data: ins } = await supabase.from('notes').insert({ ...payload, user_id: profile.id }).select('id').single(); id = ins?.id ?? null; }
    setBusy(false);
    if (!id) { setErr('오답노트를 저장하지 못했어요. 다시 시도해 주세요.'); return; }
    setNoteId(id); setStep(2);
  }
  async function del() {
    if (!noteId) { onBack(); return; }
    if (!confirm(`${q}번 오답노트를 지울까요?`)) return;
    await supabase.from('notes').delete().eq('id', noteId); onBack();
  }

  if (step === 3 && summary) {
    return (
      <SavedDone summary={summary}
        primary={next ? { label: `다음 문항 (${next}번) 오답노트`, onClick: () => onGo(next) } : { label: '리포트로 돌아가기', onClick: onBack }}
        secondary={next ? { label: '리포트로 돌아가기', onClick: onBack } : undefined} />
    );
  }

  return (
    <div className="space-y-3">
      <NoteHeader sub={sub} step={step === 1 ? 1 : 2} onBack={step === 2 ? () => setStep(1) : onBack}
        right={noteId && step === 1 ? <button onClick={del} className="text-neutral-500 hover:text-danger" aria-label="오답노트 지우기"><Trash2 size={17} /></button> : undefined} />

      {step === 1 && (
        <>
          {/* 문제를 맨 위에 시험지처럼 재구성해서 띄워 두고 보면서 써요 */}
          {!prob.trim() && !cropImg && regFiles.length > 0 && (
            <div className="rounded-2xl bg-paper p-3.5">
              <p className="text-micro font-bold text-primary-600 mb-2">내가 등록한 시험지 · {q}번을 찾아 보면서 써 주세요</p>
              <div className="flex gap-2 overflow-x-auto">
                {regFiles.map(p => /\.pdf$/i.test(p)
                  ? <button key={p} onClick={async () => { const u = await signedUrl(p); if (u) window.open(u, '_blank'); }} className="shrink-0 w-20 h-24 rounded-control bg-neutral-100 flex flex-col items-center justify-center text-micro font-black text-danger">PDF<span className="text-micro font-bold text-primary-600 mt-1">열기</span></button>
                  : <SignedImg key={p} src={p} alt="등록한 시험지" className="shrink-0 h-40 w-auto rounded-control" />)}
              </div>
            </div>
          )}
          {(prob.trim() || cropImg) && (
            <div className="sticky top-0 z-20 -mx-1 px-1 pt-1 pb-2 bg-primary-50">
              <p className="text-micro font-bold text-primary-600 mb-1 px-0.5">이 문제를 보면서 아래에 오답노트를 써 주세요</p>
              <div className="max-h-[42vh] overflow-y-auto overscroll-contain rounded-lg [-webkit-overflow-scrolling:touch]">
                {prob.trim()
                  ? <ExamPaper text={prob} no={q} label={`${ex.school}${ex.year ? ` ${ex.year}` : ''}${tenQ ? ' · 텐블랭크' : ''}`} onWord={addClue} marked={clues} />
                  : <img src={cropImg!} alt={`${q}번 문제`} className="w-full block rounded-control bg-paper" />}
              </div>
            </div>
          )}
          <div className="rounded-2xl bg-paper p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-full px-2.5 py-1">{area || '영역'} · {q}번</span>
              <span className="ml-auto text-micro text-neutral-500">{tenQ ? '텐블랭크 · 채점에서 자동으로 불러옴' : '채점에서 자동으로 불러옴'}</span>
            </div>
            {ex.subject === 'english' && (
              <div className="flex gap-1.5 flex-wrap">
                {ENG_AREAS.map(a => <button key={a} onClick={() => { setArea(a); setCauses([]); setErr(''); onSetArea(q, a); }} className={`text-caption font-bold px-3 py-1.5 rounded-full ${area === a ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>{a}</button>)}
              </div>
            )}
            <p className="text-body rounded-control bg-neutral-50 px-3 py-2.5">
              <span className="text-neutral-600">내 답 </span><span className="font-bold text-danger">{ansText(myAns)}</span>
              <span className="text-neutral-500 mx-2">·</span>
              <span className="text-neutral-600">정답 </span><span className="font-bold text-success">{ansText(keyAns)}</span>
              {!wrong && <span className="ml-2 text-micro font-bold text-primary-600">찍어서 맞힘</span>}
            </p>
            {probOpen ? (
              <div className="space-y-2">
                <textarea aria-label="지문과 보기" value={prob} onChange={e => setProb(e.target.value)} rows={4} placeholder="지문과 보기를 붙여 넣어 주세요 (사진만 올려도 돼요)"
                  className="w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 leading-relaxed outline-none focus:ring-1 focus:ring-primary-400 resize-y" />
                <div className="flex gap-1.5 flex-wrap items-center">
                  {imgs.map((p, i) => (
                    <div key={p} className="relative">
                      <SignedImg src={p} alt="" className="w-16 h-16 object-cover rounded-control" />
                      <button onClick={() => setImgs(a => a.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 bg-paper rounded-full p-0.5 text-danger" aria-label="사진 빼기"><X size={11} /></button>
                    </div>
                  ))}
                  <DropLabel accept="image/*" onFiles={pick} className="inline-flex items-center gap-1 text-caption font-bold rounded-full px-3 py-1.5 bg-primary-100 text-primary-800">
                    {uploading ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />} 문제 사진
                  </DropLabel>
                </div>
              </div>
            ) : (
              <button onClick={() => setProbOpen(true)} className="w-full rounded-control bg-primary-100 py-3 text-caption font-bold text-primary-800">{prob.trim() ? '위 문제 글 고치기 · 사진 붙이기' : '문제 지문·사진 붙이기 (선택 · 교정이 더 정확해져요)'}</button>
            )}
          </div>

          <ThoughtForm area={area || (ex.subject === 'math' ? '수학' : '독해')} thought={thought} onThought={v => { setThought(v); setErr(''); }} causes={causes} onCauses={setCauses}
            causeOptions={ex.subject === 'math' ? ['개념 몰라서', '계산 실수', '조건 놓침', '풀이 방향 못 잡음', '시간 부족'] : undefined}
            myPick={myAns ? String(myAns) : undefined}
            retryPick={retryPick} onRetryPick={tenQ ? undefined : setRetryPick} retryReason={retryReason} onRetryReason={tenQ ? undefined : setRetryReason}
            causesPosition="bottom"
            clues={clues} onClues={prob.trim() ? setClues : undefined}
            busy={busy} err={err} onSubmit={submit} />
        </>
      )}

      {step === 2 && noteId && (
        <CorrectionStep noteId={noteId} isMath={ex.subject === 'math'} thought={thought} causes={causes} initialOneLine={note?.one_line || ''} awardSource="mission_exam"
          saveLabel={next ? `저장하고 다음 틀린 문항${idx >= 0 ? ` (${idx + 2}/${targets.length})` : ''}` : '저장하기'}
          vocabExtra={async () => { const folderId = profile?.id ? await ensureExamVocabFolder(ex, profile.id) : null; return { exam_id: ex.id, ...(folderId ? { folder_id: folderId } : {}) }; }}
          onSaved={s => {
            // 저장하고 다음 틀린 문항으로 바로 이동 (마지막 문항이면 저장 완료 화면)
            if (next) { toast(`저장했어요 · 복습 카드 ${1 + s.words.length + s.sentences.length}개를 만들었어요. 다음 틀린 문항(${idx >= 0 ? `${idx + 2}/${targets.length}` : `${next}번`})으로 가요`); onGo(next); }
            else { setSummary(s); setStep(3); }
          }} />
      )}
    </div>
  );
}


// ── 학교 분석 탭(전체 분석) — 프로토타입 WF 22b: 출제 분석·구성·풀이 전략 + 내 기록 + 전형 정보(공식 일정·모집인원) + 꼬집 정답 보유 연도 ──
interface SchoolInfo {
  school: string; status: string | null; apply_period: string | null; written_exam: string | null; interview: string | null;
  stage1_result: string | null; final_result: string | null; quota_general: number | null; quota_bachelor: number | null;
  quota_general_text: string | null; quota_bachelor_text: string | null; guideline_url: string | null; last_check_label: string | null;
}
export const schoolAliases = (s: string) => [...new Set([s, s.replace(/학교$/, ''), s.replace('한국외국어대', '한국외대'), s.replace('한국외대', '한국외국어대'), s.replace(/^서울시립대$/, '시립대'), s.replace(/^시립대$/, '서울시립대'), s.replace(/여대$/, '여자대학교')].filter(Boolean))];
export function SchoolReport({ school, subject, onStart }: { school: string; subject: 'english' | 'math'; onStart?: (year: string) => void }) {
  const { profile } = useAuth();
  const [tpRows, setTpRows] = useState<TypeRow[]>([]);
  const [styleRow, setStyleRow] = useState<{ profile: string; years: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<(ExamNote & { year?: string })[]>([]);
  const [info, setInfo] = useState<SchoolInfo | null>(null);
  const [keys, setKeys] = useState<{ year: string; n: number; official: boolean }[]>([]);
  const [tenYears, setTenYears] = useState<number[]>([]);
  useEffect(() => {
    if (!school) return;
    let alive = true; setLoading(true);
    const names = schoolAliases(school);
    (async () => {
      const [tp, sp, ts, kb, ex] = await Promise.all([
        supabase.from('exam_type_profiles').select('type_ratio, type_counts, track, year, total_questions, time_minutes, confidence').eq('subject', subject).in('school', names).order('year', { ascending: false }),
        supabase.from('exam_style_profiles').select('profile, years').eq('subject', subject).in('school', names).limit(1).maybeSingle(),
        supabase.from('transfer_schools').select('school, status, apply_period, written_exam, interview, stage1_result, final_result, quota_general, quota_bachelor, quota_general_text, quota_bachelor_text, guideline_url, last_check_label'),
        supabase.from('exam_bank').select('year, uploader_id, answer_key').eq('subject', subject).in('school', names).not('answer_key', 'is', null),
        profile?.id ? supabase.from('my_exams').select('id, year').eq('subject', subject).in('school', names) : Promise.resolve({ data: [] as { id: string; year: string }[] }),
      ]);
      if (!alive) return;
      setTpRows((tp.data as TypeRow[]) || []); setStyleRow((sp.data as { profile: string; years: string } | null) || null);
      const nS = (s: string) => { const t = (s || '').replace(/\s/g, '').replace(/여자대학교/, '여대').replace(/대학교/, '대'); const mm = t.match(/^(.+?(여대|대))/); const camp = t.match(/[A-Za-z가-힣]+캠퍼스|\([^)]+\)/)?.[0] || ''; return mm ? mm[1] + camp : t; };
      const mine = ((ts.data || []) as SchoolInfo[]).find(r => nS(r.school) === nS(school)) || null;
      setInfo(mine);
      const ks = ((kb.data || []) as { year: string; uploader_id: string; answer_key: number[] | null }[])
        .filter(r => Array.isArray(r.answer_key) && r.answer_key.length > 0)
        .map(r => ({ year: r.year, n: (r.answer_key as number[]).length, official: r.uploader_id === '5d830c1b-8906-40f6-91d7-65d2454421c2' }));
      setKeys([...new Map(ks.sort((a, b) => Number(b.official) - Number(a.official)).map(k => [k.year, k])).values()].sort((a, b) => Number(b.year) - Number(a.year)));
      if (/이화/.test(school)) {
        const { data: tb } = await supabase.from('ewha_tenblank').select('year');
        if (alive) setTenYears(((tb || []) as { year: number }[]).map(r => r.year).sort((a, b) => b - a));
      } else setTenYears([]);
      const exams = (ex.data || []) as { id: string; year: string }[];
      if (exams.length) {
        const yearOf = new Map(exams.map(e => [e.id, e.year]));
        const { data: ns } = await supabase.from('notes').select(QNOTE_COLS + ', exam_id').in('exam_id', exams.map(e => e.id));
        if (alive) setNotes(((ns || []) as unknown as (ExamNote & { exam_id: string })[]).map(n => ({ ...n, year: yearOf.get(n.exam_id) || '' })));
      } else setNotes([]);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [school, subject, profile?.id]);
  const agg = useMemo(() => aggregateSchool(tpRows, styleRow, null, keys[0]?.n || 0), [tpRows, styleRow, keys]);
  const pseudo = { id: '', school, subject, year: '', total: agg.totalQ || keys[0]?.n || 0 } as unknown as MyExam;
  const sec = 'rounded-card bg-paper p-card';
  const row = (k: string, v: string | null | undefined) => (v ? <p className="flex gap-3 text-caption py-1"><span className="w-[72px] shrink-0 text-neutral-600">{k}</span><span className="text-neutral-800 min-w-0">{v}</span></p> : null);
  const quota = [info?.quota_general != null ? `일반 ${info.quota_general}명` : info?.quota_general_text ? `일반 ${info.quota_general_text}` : '', info?.quota_bachelor != null ? `학사 ${info.quota_bachelor}명` : info?.quota_bachelor_text ? `학사 ${info.quota_bachelor_text}` : ''].filter(Boolean).join(' · ');
  return (
    <div className="space-y-4">
      {/* 전형 정보 — 꼬집 편입 일정 트래커(입학처 공지 기준) */}
      {info && (
        <div className={sec}>
          <div className="flex items-center">
            <p className="text-body font-bold text-neutral-800">{school} 2027 전형 정보</p>
            {info.status && <span className="ml-auto text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{info.status}</span>}
          </div>
          <div className="mt-2 divide-y divide-line">
            {row('원서접수', info.apply_period)}
            {row('필기시험', info.written_exam)}
            {row('면접', info.interview)}
            {row('1단계 발표', info.stage1_result)}
            {row('최종 발표', info.final_result)}
            {row('모집인원', quota || null)}
          </div>
          <div className="flex items-center mt-2">
            {info.last_check_label && <p className="text-micro text-neutral-500">{info.last_check_label}</p>}
            {info.guideline_url && <a href={info.guideline_url} target="_blank" rel="noreferrer" className="ml-auto text-micro font-bold text-primary-600">모집요강 원문</a>}
          </div>
        </div>
      )}
      {/* 꼬집이 가진 기출 정답 — 바로 채점 */}
      {(keys.length > 0 || tenYears.length > 0) && (
        <div className={sec}>
          <p className="text-body font-bold text-neutral-800">꼬집 기출 정답</p>
          <p className="text-micro text-neutral-500 mt-0.5">{keys.length ? `정답이 있는 해는 내 답만 마킹하면 바로 채점돼요${keys[0] ? ` · ${keys[0].n}문항` : ''}` : ''}{tenYears.length ? `${keys.length ? ' · ' : ''}41~50번 텐블랭크 정답·보기 ${tenYears[tenYears.length - 1]}~${tenYears[0]}` : ''}</p>
          {keys.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {keys.map(k => <button key={k.year} onClick={() => onStart?.(k.year)} className="text-caption font-bold px-3 py-1.5 rounded-full bg-primary-100 text-primary-800">{k.year}{k.official ? '' : ' · 내 등록'} 채점</button>)}
            </div>
          )}
        </div>
      )}
      {/* 출제 분석·구성·풀이 전략·내 점수 추이 (WF 22b) */}
      {agg.has ? <SchoolReportBody ex={pseudo} notes={notes} school={agg} loading={loading} />
        : loading ? <LoadingCards />
        : (
          <div className={sec}>
            <p className="text-body font-bold text-neutral-800">{school} 출제 분석</p>
            <p className="text-caption text-neutral-600 mt-1 leading-relaxed">아직 {school} 출제 구성 분석은 없어요. 기출 자료가 쌓이면 영역별 출제 비중과 풀이 전략을 보여 드려요.{keys[0] ? ` 지금은 꼬집 정답표 기준 ${keys[0].n}문항이에요.` : ''}{tenYears.length ? ' 41~50번은 보기 20개에서 고르는 텐블랭크예요.' : ''}</p>
          </div>
        )}
    </div>
  );
}


// ── 기출 직접 등록: 꼬집에 없는 시험지를 학생이 올려요 (문제지 + 정답지/해설지 → 정답표) ──
// exam_bank 에 내 이름(uploader_id)으로 저장 → 채점할 때 정답 입력 없이 바로 쓰고, 문제지는 오답노트 쓸 때 위에 띄워요.
// 문제지·정답지 파일은 note-images(내 폴더, 비공개)에 저장해서 나만 열 수 있어요.
function RegisterExam({ initial, onBack, onDone }: { initial: { school: string; year: string } | null; onBack: () => void; onDone: (school: string, year: string) => void }) {
  const { profile } = useAuth();
  const [school, setSchool] = useState(initial?.school || '');
  const [year, setYear] = useState(initial?.year || '');
  const [subject, setSubject] = useState<'english' | 'math'>('english');
  const [track, setTrack] = useState('');
  const [numQ, setNumQ] = useState(40);
  const [choices, setChoices] = useState(5);
  const [paper, setPaper] = useState<string[]>([]);
  const [fileInfo, setFileInfo] = useState<Record<string, { name: string; size: number }>>({}); // 첨부한 파일 이름·크기 (확인 표시용)
  const [keyFiles, setKeyFiles] = useState<string[]>([]);
  const [key, setKey] = useState<number[]>(() => Array(40).fill(0));
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [tenOpen, setTenOpen] = useState<number | null>(null);
  const ewha = isEwha(school);
  const ten = useTenSet(school, year);
  const fit = (a: number[], n: number) => { const b = a.slice(0, n); while (b.length < n) b.push(0); return b; };
  const setN = (n: number) => { const nn = Math.max(1, Math.min(120, n || 1)); setNumQ(nn); setKey(k => fit(k, nn)); };
  useEffect(() => { if (ewha && numQ < 50) setN(50); }, [ewha]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!ten) return; setKey(k => { const b = [...k]; for (const it of ten.items || []) if (it.no <= b.length && it.answer > 0) b[it.no - 1] = Number(it.answer); return b; }); }, [ten, numQ]);
  const keyCount = key.slice(0, numQ).filter(v => v > 0).length;
  const inCls = 'rounded-control bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 outline-none focus:ring-1 focus:ring-primary-400';
  const chip = (on: boolean) => `text-caption font-bold px-3 py-1.5 rounded-full ${on ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-600'}`;

  async function upload(files: File[], kind: 'paper' | 'key') {
    if (!files.length || !profile?.id) return;
    setBusy(kind === 'paper' ? `문제지 ${files.length}개 올리는 중…` : `정답지 ${files.length}개 올리는 중…`); setErr('');
    const added: string[] = [];
    const nm: Record<string, { name: string; size: number }> = {};
    for (const f of files) { const { path } = await uploadNoteImage(f, profile.id); if (path) { added.push(path); nm[path] = { name: f.name, size: f.size }; } }
    setBusy('');
    setFileInfo(m => ({ ...m, ...nm }));
    if (added.length) toast(`${kind === 'paper' ? '문제지' : '정답지·해설지'} ${added.length}개를 첨부했어요`);
    if (added.length < files.length) setErr(`${files.length - added.length}개 파일은 올리지 못했어요. 다시 시도해 주세요.`);
    if (kind === 'paper') { setPaper(p => [...p, ...added]); return; }
    const all = [...keyFiles, ...added]; setKeyFiles(all);
    if (added.length) readKey(all);
  }
  async function readKey(paths: string[]) {
    setBusy('정답을 읽는 중이에요… 해설지는 조금 더 걸려요'); setAiNote('');
    const tenblank = ewha && numQ >= 41 ? { from: 41, to: Math.min(50, numQ), box: (ten?.box || []).map(b => b.w) } : undefined;
    const { data, error } = await supabase.functions.invoke('extract-answer-key', { body: { image_paths: paths, num_q: numQ, tenblank } });
    setBusy('');
    if (error || !Array.isArray(data?.answer_key)) { setErr('정답을 읽지 못했어요. 아래에서 직접 마킹해 주세요.'); return; }
    const read = fit((data.answer_key as number[]).map(Number), numQ);
    setKey(prev => read.map((v, i) => (isTenQ(school, i + 1) && ten && prev[i] > 0 ? prev[i] : v)));
    const unread = read.map((v, i) => (v > 0 ? 0 : i + 1)).filter(Boolean);
    setAiNote(unread.length ? `못 읽은 문항 ${unread.length}개(${unread.slice(0, 12).join(', ')}${unread.length > 12 ? ' …' : ''}) · 아래에서 직접 마킹해 주세요.` : `정답 ${read.filter(v => v > 0).length}개를 읽었어요. 틀린 곳이 있으면 눌러서 고쳐 주세요.`);
  }
  function mark(i: number, v: number) { setKey(k => { const b = [...k]; b[i] = b[i] === v ? 0 : v; return b; }); }

  async function save() {
    if (!profile?.id) return;
    if (!school.trim()) { setErr('학교를 적어 주세요.'); return; }
    if (!/^\d{4}$/.test(year)) { setErr('연도를 4자리로 적어 주세요. (예: 2025)'); return; }
    if (!paper.length && !keyCount) { setErr('문제지나 정답 중 하나는 있어야 해요.'); return; }
    setBusy('저장하는 중…'); setErr('');
    const row = {
      uploader_id: profile.id, school: school.trim(), year, subject, track: track.trim() || '공통', area: '',
      title: `${school.trim()} ${year}학년도 ${track.trim() ? track.trim() + ' ' : ''}${subject === 'math' ? '수학' : '영어'} (직접 등록)`,
      image_urls: [...paper, ...keyFiles], answer_key: keyCount ? key.slice(0, numQ) : null,
    };
    const { data: ex } = await supabase.from('exam_bank').select('id').eq('uploader_id', profile.id).eq('school', row.school).eq('year', year).eq('subject', subject).eq('track', row.track).limit(1).maybeSingle();
    const res = ex?.id ? await supabase.from('exam_bank').update(row).eq('id', (ex as { id: string }).id) : await supabase.from('exam_bank').insert(row);
    setBusy('');
    if (res.error) { setErr('저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    toast(keyCount ? '시험지를 등록했어요. 이제 내 답만 마킹하면 채점돼요.' : '시험지를 등록했어요. 채점할 때 정답을 넣어 주세요.');
    onDone(row.school, year);
  }

  return (
    <div className="space-y-3">
      <SubHeader title="기출 직접 등록" onBack={onBack} sub="꼬집에 없는 시험지를 올려 두면 채점과 오답노트에 바로 쓸 수 있어요" className="" />
      <div className="rounded-2xl bg-paper p-4 space-y-2.5">
        <p className="text-body font-bold text-neutral-800">시험 정보</p>
        <div className="flex gap-1.5">
          <input aria-label="학교" list="reg-schools" value={school} onChange={e => setSchool(e.target.value)} placeholder="학교 (예: 이화여대)" className={`${inCls} flex-1 min-w-0`} />
          <datalist id="reg-schools">{SCHOOLS.map(s => <option key={s} value={s} />)}</datalist>
          <input aria-label="연도" value={year} onChange={e => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="연도" className={`${inCls} w-[76px]`} />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {([['english', '영어'], ['math', '수학']] as ['english' | 'math', string][]).map(([s, l]) => <button key={s} onClick={() => setSubject(s)} className={chip(subject === s)}>{l}</button>)}
          <input aria-label="전형·유형" value={track} onChange={e => setTrack(e.target.value.slice(0, 20))} placeholder="전형·유형 (예: 인문, A형)" className={`${inCls} flex-1 min-w-[140px] py-1.5 text-caption`} />
        </div>
        <div className="flex items-center gap-3 text-caption font-bold text-neutral-600">
          <label>문항 <input value={numQ} onChange={e => setN(parseInt(e.target.value.replace(/\D/g, ''), 10))} inputMode="numeric" className={`ml-1 w-[56px] ${inCls} py-1.5`} /></label>
          <label>선택지 <select value={choices} onChange={e => setChoices(Number(e.target.value))} className={`ml-1 ${inCls} py-1.5`}>{[4, 5].map(c => <option key={c} value={c}>{c}</option>)}</select></label>
        </div>
      </div>

      <DropLabel accept="image/*,application/pdf" onFiles={(f) => upload(f, 'paper')} onReject={() => setErr('사진이나 PDF만 올릴 수 있어요.')} className="flex items-center gap-3 rounded-2xl bg-paper p-4">
        <span className="w-11 h-11 rounded-control bg-primary-100 text-primary-600 flex items-center justify-center shrink-0"><ImagePlus size={20} /></span>
        <span className="min-w-0">
          <span className="block text-body font-bold text-neutral-800">문제지 올리기</span>
          <span className="block text-micro text-neutral-600 mt-0.5">{paper.length ? `파일 ${paper.length}개 첨부됨 · 더 끌어다 놓으면 추가돼요` : 'PDF나 사진 여러 장 · 끌어다 놓아도 돼요 · 나만 볼 수 있어요'}</span>
        </span>
      </DropLabel>
      <AttachedFiles items={paper.map(p => ({ id: p, name: fileInfo[p]?.name || p.split('/').pop() || '파일', size: fileInfo[p]?.size }))} onRemove={id => setPaper(a => a.filter(x => x !== id))} />

      <DropLabel accept="image/*,application/pdf" onFiles={(f) => upload(f, 'key')} onReject={() => setErr('사진이나 PDF만 올릴 수 있어요.')} className="flex items-center gap-3 rounded-2xl bg-paper p-4">
        <span className="w-11 h-11 rounded-control bg-primary-100 text-primary-600 flex items-center justify-center shrink-0"><Camera size={20} /></span>
        <span className="min-w-0">
          <span className="block text-body font-bold text-neutral-800">정답지·해설지 올리기 <span className="text-micro font-medium text-neutral-500">(선택)</span></span>
          <span className="block text-micro text-neutral-600 mt-0.5">{keyFiles.length ? `파일 ${keyFiles.length}개 첨부됨 · 정답 ${keyCount}개 읽음` : '올리면 정답만 골라 읽어 정답표를 채워요 · 끌어다 놓아도 돼요'}</span>
        </span>
      </DropLabel>
      <AttachedFiles items={keyFiles.map(p => ({ id: p, name: fileInfo[p]?.name || p.split('/').pop() || '파일', size: fileInfo[p]?.size }))} onRemove={id => setKeyFiles(a => a.filter(x => x !== id))} />
      {busy && <p className="text-caption text-primary-600 px-1 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> {busy}</p>}
      {aiNote && <p className="text-micro text-primary-600 px-1 leading-relaxed">{aiNote}</p>}

      <div className="rounded-2xl bg-paper p-4">
        <p className="text-body font-bold text-neutral-800 mb-1">정답표 <span className="text-primary-600">{keyCount} / {numQ}</span></p>
        <p className="text-micro text-neutral-600 mb-2">정답을 몰라도 등록할 수 있어요. 나중에 채점할 때 넣어도 돼요.</p>
        <div className="-mx-1 px-1">
          {Array.from({ length: numQ }).map((_, i) => isTenQ(school, i + 1) ? (
            <div key={i}>
              {i + 1 === 41 && <p className="text-caption font-bold text-neutral-800 pt-3 pb-1.5">41~50번 텐블랭크 · 보기 20개{ten ? ' · 정답은 꼬집에 있어요' : ''}</p>}
              <div className="flex items-center gap-2 py-1">
                <span className="w-7 text-caption font-bold text-neutral-800 shrink-0">{i + 1}</span>
                <button onClick={() => setTenOpen(o => (o === i ? null : i))} className={`flex-1 min-w-0 text-left rounded-control px-3 py-2 text-body font-bold truncate ${key[i] ? 'bg-primary-100 text-primary-600' : 'bg-neutral-100 text-neutral-500'}`}>{key[i] ? tenWord(ten, key[i]) : '보기 고르기'}</button>
              </div>
              {tenOpen === i && (
                <div className="flex flex-wrap gap-1.5 pb-3 pl-9 pt-1">
                  {(ten?.box?.length ? ten.box : Array.from({ length: 20 }, (_, j) => ({ no: j + 1, w: `보기 ${j + 1}` }))).map(b => (
                    <button key={b.no} onClick={() => { mark(i, b.no); setTenOpen(i + 1 < Math.min(numQ, 50) ? i + 1 : null); }} className={`px-2.5 py-1.5 rounded-full text-caption font-bold ${key[i] === b.no ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-600'}`}>{b.w}</button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div key={i} className="flex items-center gap-1 py-1">
              <span className="w-7 text-caption font-bold text-neutral-800 shrink-0">{i + 1}</span>
              <div className="flex-1 flex justify-between">
                {Array.from({ length: choices }).map((_, c) => {
                  const v = c + 1; const on = key[i] === v;
                  return <button key={c} onClick={() => mark(i, v)} aria-label={`${i + 1}번 정답 ${v}`} className={`w-[30px] h-[30px] rounded-full border text-micro font-bold flex items-center justify-center ${on ? 'bg-primary-600 text-white border-transparent' : 'border-[#c9c2d8] text-neutral-500 bg-paper'}`}>{v}</button>;
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {err && <p className="text-caption text-danger px-1">{err}</p>}
      <button onClick={save} disabled={!!busy} className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold disabled:opacity-50">등록하고 채점하러 가기</button>
      <p className="text-micro text-neutral-500 text-center leading-relaxed">등록한 정답표는 나와 같은 그룹 친구의 채점에도 쓰일 수 있어요. 문제지 파일은 나만 볼 수 있어요.</p>
    </div>
  );
}
