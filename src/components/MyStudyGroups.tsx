import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Copy, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import { ScreenHeader } from '@/components/ConsultShared';
import { LearnStatus } from '@/components/LearnStatus';
import { NoteDetail } from '@/components/NoteCollect';

// 이 학생의 학습현황을 볼 수 있는지 (운영진 · 같은 스터디그룹 코드의 멘토). member_learning_status 가 null 이면 못 봐요.
export function useCanSeeLearning(userId: string | null | undefined) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    supabase.rpc('member_learning_status', { p_user: userId }).then(({ data, error }: { data: unknown; error: unknown }) => { if (alive) setOk(!error && !!data); });
    return () => { alive = false; };
  }, [userId]);
  return ok;
}
import type { Note } from '@/types';

// 멘토가 운영하는 스터디그룹 (피그마 M10 멘토 탭 카드 · M11 내 스터디그룹 · M12 스터디그룹 상세)
// 데이터: RPC my_study_groups() — 내가 속한 스터디그룹 코드의 멤버(학생)와 이번 주 오답노트 수·마지막 활동.

export interface GroupMember { id: string; name: string; target: string; weekNotes: number; lastAt: string | null }
export interface StudyGroup { code: string; members: GroupMember[]; weekNotes: number; activeMembers: number }

type Row = { group_code: string; member_id: string | null; name: string | null; target_school: string | null; week_notes: number | null; last_note_at: string | null };

const firstTarget = (s: string | null) => (s || '').split(/,\s*/)[0].replace(/\s*\(.*\)$/, '').replace(/대학교$/, '대').trim();

export function useMyStudyGroups(enabled = true) {
  const [groups, setGroups] = useState<StudyGroup[] | null>(null);
  const load = useCallback(async () => {
    if (!enabled) return;
    const { data, error } = await supabase.rpc('my_study_groups');
    if (error) { setGroups([]); return; }
    const map = new Map<string, StudyGroup>();
    for (const r of (data || []) as Row[]) {
      const g = map.get(r.group_code) ?? { code: r.group_code, members: [], weekNotes: 0, activeMembers: 0 };
      if (r.member_id) {
        const wk = r.week_notes || 0;
        g.members.push({ id: r.member_id, name: r.name || '이름 없음', target: firstTarget(r.target_school), weekNotes: wk, lastAt: r.last_note_at });
        g.weekNotes += wk;
        if (wk > 0) g.activeMembers += 1;
      }
      map.set(r.group_code, g);
    }
    for (const g of map.values()) g.members.sort((a, b) => b.weekNotes - a.weekNotes || (b.lastAt || '').localeCompare(a.lastAt || ''));
    setGroups([...map.values()]);
  }, [enabled]);
  useEffect(() => { void load(); }, [load]);
  return { groups, reload: load };
}

function ago(ts: string | null) {
  if (!ts) return '기록 없음';
  const d = Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
  return d <= 0 ? '오늘' : d === 1 ? '어제' : d < 30 ? `${d}일 전` : `${Math.floor(d / 30)}달 전`;
}

async function copyCode(code: string) {
  try { await navigator.clipboard.writeText(code); toast(`스터디그룹 코드 ${code}를 복사했어요`); } catch { toast(`스터디그룹 코드: ${code}`); }
}

const openProfile = () => window.dispatchEvent(new CustomEvent('kkojib:go', { detail: { to: 'profile' } }));

const CARD = 'rounded-card bg-paper p-4';
const DIV = 'divide-y divide-line';
const BTN = 'w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold inline-flex items-center justify-center gap-1.5';
const BTN2 = 'w-full min-h-action py-3.5 rounded-card bg-primary-100 text-primary-800 text-section font-bold inline-flex items-center justify-center gap-1.5';
const Loading = () => <p className="text-caption text-neutral-600 px-1 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> 불러오는 중</p>;
const Stat = ({ v, l }: { v: string; l: string }) => <div className="min-w-0"><p className="text-display font-bold leading-tight text-neutral-900">{v}</p><p className="text-micro text-neutral-600 mt-0.5">{l}</p></div>;

// 멘토 탭(멘토 홈) 안 카드 — 피그마 M10
export function MyStudyGroupsCard({ groups, onOpen, all }: { groups: StudyGroup[] | null; onOpen: (code?: string) => void; all?: boolean }) {
  return (
    <div className={CARD}>
      <div className="flex items-center mb-1">
        <p className="text-section font-bold text-neutral-900">{all ? '스터디그룹 전체' : '내가 운영하는 스터디그룹'}</p>{all && <span className="ml-2 text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">운영진</span>}
        {!!groups?.length && <button onClick={() => onOpen()} className="ml-auto text-caption font-bold text-primary-600">전체 보기</button>}
      </div>
      {groups === null ? (
        <p className="text-caption text-neutral-600 inline-flex items-center gap-1.5 pt-2"><Loader2 size={13} className="animate-spin" /> 불러오는 중</p>
      ) : groups.length === 0 ? (
        <>
          <p className="text-caption text-neutral-600 pt-1">아직 운영하는 스터디그룹이 없어요. 내 정보에서 스터디그룹 코드를 추가하고 학생에게 알려 주면, 학생이 그 코드로 들어와요.</p>
          <button onClick={openProfile} className="mt-3 text-caption font-bold text-primary-600">스터디그룹 코드 추가하기</button>
        </>
      ) : (
        <>
          <div className={DIV}>
            {groups.map(g => (
              <button key={g.code} onClick={() => onOpen(g.code)} className="w-full flex items-center gap-2 py-3.5 text-left">
                <span className="flex-1 min-w-0 text-body font-bold text-neutral-900 truncate">{g.code} · 멤버 {g.members.length}명 · 이번 주 오답노트 {g.weekNotes}개</span>
                <ChevronRight size={16} className="text-neutral-500 shrink-0" />
              </button>
            ))}
          </div>
          <p className="text-micro text-neutral-500 pt-1">그룹을 누르면 멤버와 이번 주 활동을 볼 수 있어요.</p>
        </>
      )}
    </div>
  );
}

// 피그마 M11 내 스터디그룹 → M12 스터디그룹 상세 → 멤버 오답노트
export function MyStudyGroupsScreen({ groups, initialCode, onBack, all }: { groups: StudyGroup[] | null; initialCode?: string; onBack: () => void; all?: boolean }) {
  const [code, setCode] = useState<string | undefined>(initialCode);
  const [member, setMember] = useState<GroupMember | null>(null);
  const group = groups?.find(g => g.code === code);

  if (member && group) return <MemberLearningStatus member={member} code={group.code} onBack={() => setMember(null)} />;

  if (group) {
    return (
      <div className="space-y-4 pb-4">
        <ScreenHeader title={group.code} sub={`멤버 ${group.members.length}명`} onBack={() => (initialCode ? onBack() : setCode(undefined))} />
        <div className={CARD}>
          <p className="text-body font-bold text-neutral-800 mb-3">이번 주 활동</p>
          <div className="grid grid-cols-2 gap-3">
            <Stat v={`${group.weekNotes}개`} l="오답노트" />
            <Stat v={`${group.activeMembers}명`} l="활동한 멤버" />
          </div>
        </div>
        <div className={CARD}>
          <div className="flex items-center gap-2 mb-1">
            <p className="text-body font-bold text-neutral-800">멤버</p>
            <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{group.members.length}명</span>
          </div>
          {group.members.length === 0 ? (
            <p className="text-caption text-neutral-600 pt-1">아직 들어온 학생이 없어요. 아래 코드를 학생에게 알려 주세요.</p>
          ) : (
            <>
              <div className={DIV}>
                {group.members.map(m => (
                  <button key={m.id} onClick={() => setMember(m)} className="w-full flex items-center gap-3 py-3.5 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block text-section font-bold text-neutral-900 truncate">{m.name}</span>
                      <span className="block text-caption text-neutral-600 truncate">{m.target ? `목표 ${m.target} · ` : ''}이번 주 오답노트 {m.weekNotes}개</span>
                    </span>
                    <span className="shrink-0 flex flex-col items-end gap-1.5">
                      <span className="text-micro text-neutral-500">{ago(m.lastAt)}</span>
                      <span className="px-3 py-1.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">학습현황</span>
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-micro text-neutral-500 pt-1">멤버를 누르면 이번 주 활동과 학습현황을 볼 수 있어요.</p>
            </>
          )}
        </div>
        <button onClick={() => void copyCode(group.code)} className={BTN2}><Copy size={15} /> 스터디그룹 코드 복사하기</button>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-4">
      <ScreenHeader title={all ? '스터디그룹 전체' : '내 스터디그룹'} sub={all ? '운영진은 모든 스터디그룹을 볼 수 있어요' : '내가 운영하는 스터디그룹이에요'} onBack={onBack} />
      {groups === null ? <Loading />
        : groups.map(g => (
          <div key={g.code} className={CARD}>
            <div className="flex items-center mb-3">
              <p className="text-section font-bold text-neutral-900">{g.code}</p>
              <button onClick={() => void copyCode(g.code)} className="ml-auto inline-flex items-center gap-1 text-caption font-bold text-primary-600"><Copy size={13} /> 코드 복사</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Stat v={`${g.members.length}명`} l="멤버" />
              <Stat v={`${g.weekNotes}개`} l="이번 주 오답노트" />
            </div>
            <button onClick={() => setCode(g.code)} className="mt-3 pt-3 border-t border-line w-full flex items-center text-body font-bold text-primary-600">멤버 보기<ChevronRight size={16} className="ml-auto text-neutral-500" /></button>
          </div>
        ))}
      <div className={CARD}>
        <p className="text-section font-bold text-neutral-900">스터디그룹 코드 알려 주기</p>
        <p className="text-caption text-neutral-600 mt-1">학생은 가입할 때나 내 정보에서 스터디그룹 코드를 입력하면 들어와요.</p>
      </div>
      <button onClick={openProfile} className={BTN}>스터디그룹 코드 추가하기</button>
    </div>
  );
}

type MStat = { vocab_learned: number; vocab_total: number; exam_count: number; grammar_learned: number; notes: number; week_notes: number; reviewed: number; week_minutes: number; last_at: string | null;
  recent_exams: { school: string; year: string; subject: string; correct: number | null; total: number | null; created_at: string }[] };
type NoteRow = Note;
type ExamRow = { id: string; school: string | null; year: string | number | null; subject: string | null; track: string | null; title: string | null; correct: number | null; total: number | null; score: number | null; total_score: number | null; wrong_q: unknown; created_at: string; solve_minutes: number | null; area_map: unknown };
type WordRow = { id: string; en: string; ko: string | null; learned: boolean | null; wrong_count: number | null; created_at: string };
type GramRow = { id: string; title: string | null; topic: string | null; unit: string | null; learned: boolean | null; created_at: string };
type MTab = 'sum' | 'notes' | 'exams' | 'words' | 'grammar';

const toNums = (v: unknown): number[] => { try { const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a.map(Number).filter((n) => !isNaN(n)) : []; } catch { return []; } };
const md2 = (ts: string) => new Date(ts).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
const noteLine = (n: NoteRow) => ((n.problem_text || '').trim() || (n.exam_sheet?.question || '').trim() || (n.one_line || '').trim() || '사진으로 올린 문제예요').replace(/\s+/g, ' ');

// 멤버 학습현황 (피그마 M12b): 요약 · 오답노트(눌러서 전체 노트) · 기출 채점 · 단어 · 문법
// 볼 수 있는 사람: 운영진(전체) · 같은 스터디그룹 코드의 멘토(is_mentor_of) — DB RLS 기준 그대로
// focus: 리포트의 '최근 오답'을 눌러 들어오면 그 노트(한 줄 정리·영역이 같은 것)를 바로 열어요
export function MemberLearningStatus({ member, code, onBack, initialTab = 'sum', focus }: { member: { id: string; name: string; target?: string }; code?: string; onBack: () => void; initialTab?: 'sum' | 'notes' | 'exams' | 'words' | 'grammar'; focus?: { area?: string; oneLine?: string } | null }) {
  const [st, setSt] = useState<MStat | null | undefined>(undefined);
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [words, setWords] = useState<WordRow[]>([]);
  const [grams, setGrams] = useState<GramRow[]>([]);
  const [tab, setTab] = useState<MTab>(initialTab);
  const [area, setArea] = useState('전체');
  const [noteLimit, setNoteLimit] = useState(30);
  const [openNote, setOpenNote] = useState<NoteRow | null>(null);
  const [openExam, setOpenExam] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const [s, n, e, w, g] = await Promise.all([
        supabase.rpc('member_learning_status', { p_user: member.id }),
        supabase.from('notes').select('*').eq('user_id', member.id).order('created_at', { ascending: false }).limit(500),
        supabase.from('my_exams').select('id, school, year, subject, track, title, correct, total, score, total_score, wrong_q, created_at, solve_minutes, area_map').eq('user_id', member.id).order('created_at', { ascending: false }).limit(60),
        supabase.from('vocabulary').select('id, en, ko, learned, wrong_count, created_at').eq('user_id', member.id).order('created_at', { ascending: false }).limit(200),
        supabase.from('grammar_points').select('id, title, topic, unit, learned, created_at').eq('user_id', member.id).order('created_at', { ascending: false }).limit(100),
      ]);
      if (!alive) return;
      setSt(s.error ? null : (s.data as MStat | null));
      setNotes(((n.data || []) as NoteRow[]).filter((x) => !x.user_id || x.user_id === member.id));
      setExams(((e.data || []) as (ExamRow & { user_id?: string })[]).filter((x) => !x.user_id || x.user_id === member.id));
      setWords(((w.data || []) as (WordRow & { user_id?: string })[]).filter((x) => !x.user_id || x.user_id === member.id));
      setGrams(((g.data || []) as (GramRow & { user_id?: string })[]).filter((x) => !x.user_id || x.user_id === member.id));
      const key = (focus?.oneLine || '').trim().slice(0, 60);
      if (key) {
        const hit = ((n.data || []) as (NoteRow & { one_line?: string | null })[]).find((x) => String(x.one_line || '').trim().startsWith(key) && (!focus?.area || !x.area || x.area === focus.area));
        if (hit) setOpenNote(hit);
      }
    })();
    return () => { alive = false; };
  }, [member.id]);
  const counts = useMemo(() => (st ? { vocab: st.vocab_learned, exam: st.exam_count, grammar: st.grammar_learned } : undefined), [st]);
  const rate = st && st.notes ? Math.round((st.reviewed / st.notes) * 100) : null;
  const areas = useMemo(() => { const m = new Map<string, number>(); for (const n of notes) if (n.area) m.set(n.area, (m.get(n.area) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [notes]);
  const shownNotes = useMemo(() => notes.filter((n) => area === '전체' || n.area === area), [notes, area]);

  if (openNote) return <NoteDetail note={openNote} readOnly ownerName={member.name} onBack={() => setOpenNote(null)} />;

  const noteRows = (list: NoteRow[]) => (
    <div className={DIV}>
      {list.map((n) => (
        <button key={n.id} onClick={() => setOpenNote(n)} className="w-full flex items-center gap-3 py-3 text-left min-h-touch">
          <span className="min-w-0 flex-1">
            <span className="block text-micro font-bold text-primary-600">{[n.area, n.source, md2(n.created_at)].filter(Boolean).join(' · ')}</span>
            <span className="block text-body text-neutral-900 mt-0.5 line-clamp-2">{noteLine(n)}</span>
            <span className="block text-micro text-neutral-500 mt-0.5">{[n.causes && n.causes.length ? `틀린 이유 ${n.causes.slice(0, 2).join(', ')}` : '', `복습 ${n.review_count || 0}회`, (n as NoteRow & { understood_at?: string | null }).understood_at ? '이해 완료' : ''].filter(Boolean).join(' · ')}</span>
          </span>
          <ChevronRight size={16} className="text-neutral-500 shrink-0" />
        </button>
      ))}
    </div>
  );
  const examRows = (list: ExamRow[]) => (
    <div className={DIV}>
      {list.map((e) => {
        const wrong = toNums(e.wrong_q); const open = openExam === e.id;
        return (
          <div key={e.id}>
            <button onClick={() => setOpenExam(open ? null : e.id)} aria-expanded={open} className="w-full flex items-center gap-3 py-3.5 text-left min-h-touch">
              <span className="min-w-0 flex-1">
                <span className="block text-section font-bold text-neutral-900 truncate">{e.title || `${e.school || ''} ${e.year || ''} ${e.subject === 'math' ? '수학' : '영어'}`.trim()}</span>
                <span className="block text-caption text-neutral-600">{e.correct != null && e.total ? `정답 ${e.correct}/${e.total}` : '채점 전'}{e.total_score || e.score ? ` · ${e.total_score || e.score}점` : ''} · {ago(e.created_at)}</span>
              </span>
              <ChevronRight size={16} className={`text-neutral-500 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
            </button>
            {open && (
              <div className="pb-3.5 -mt-1 space-y-2">
                {e.solve_minutes ? <p className="text-caption text-neutral-600">푼 시간 {e.solve_minutes}분</p> : null}
                <p className="text-caption font-bold text-neutral-800">틀린 문항 {wrong.length}개</p>
                {wrong.length ? <div className="flex flex-wrap gap-1.5">{wrong.map((q) => <span key={q} className="min-w-[32px] text-center text-micro font-bold text-danger bg-danger-soft rounded-lg px-2 py-1">{q}번</span>)}</div>
                  : <p className="text-caption text-neutral-600">틀린 문항이 없어요.</p>}
                {(() => { const ns = notes.filter((n) => n.source && e.school && n.source.includes(String(e.school)) && (!e.year || n.source.includes(String(e.year)))); return ns.length ? <p className="text-micro text-neutral-500">이 기출로 쓴 오답노트 {ns.length}개 · 오답노트 탭에서 볼 수 있어요</p> : null; })()}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
  const TABS: [MTab, string, number | null][] = [['sum', '요약', null], ['notes', '오답노트', notes.length], ['exams', '기출', exams.length], ['words', '단어', words.length], ['grammar', '문법', grams.length]];

  return (
    <div className="space-y-4 pb-4">
      <ScreenHeader title={`${member.name} 학습현황`} sub={[code, member.target ? `목표 ${member.target}` : ''].filter(Boolean).join(' · ') || undefined} onBack={onBack} />
      {st === undefined ? <Loading />
        : st === null ? <div className={CARD}><p className="text-caption text-neutral-600">이 학생의 학습현황을 볼 수 없어요. 운영진이거나, 학생이 내 스터디그룹 코드를 입력했을 때 볼 수 있어요.</p></div>
        : (
          <>
            <div role="tablist" aria-label="학습현황 보기" className="flex gap-1 overflow-x-auto -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {TABS.map(([k, l, n]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`shrink-0 h-9 px-2.5 rounded-full text-caption font-bold ${tab === k ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-700'}`}>{l}{n != null ? ` ${n}` : ''}</button>
              ))}
            </div>

            {tab === 'sum' && (
              <>
                <div className={CARD}>
                  <p className="text-body font-bold text-neutral-800 mb-3">이번 주</p>
                  <div className="grid grid-cols-3 gap-2">
                    <Stat v={`${st.week_notes}개`} l="오답노트" />
                    <Stat v={st.week_minutes >= 60 ? `${Math.floor(st.week_minutes / 60)}시간${st.week_minutes % 60 ? ` ${st.week_minutes % 60}분` : ''}` : `${st.week_minutes}분`} l="공부 시간" />
                    <Stat v={rate == null ? '–' : `${rate}%`} l="복습 완료율" />
                  </div>
                  <p className="text-micro text-neutral-500 mt-3">마지막 활동 {ago(st.last_at)} · 공부 시간은 앱 집중 타이머 기록이에요</p>
                </div>
                <LearnStatus notes={notes} counts={counts} heading="누적 학습" sub={`단어 ${st.vocab_total}개 중 ${st.vocab_learned}개 암기 · 오답노트 ${st.notes}개`} />
                <div className={CARD}>
                  <div className="flex items-center mb-1">
                    <p className="flex-1 text-body font-bold text-neutral-800">최근 오답노트</p>
                    {notes.length > 3 && <button onClick={() => setTab('notes')} className="min-h-touch px-1 text-caption font-bold text-primary-600">전체 {notes.length}개 보기</button>}
                  </div>
                  {notes.length === 0 ? <p className="text-caption text-neutral-600 pt-1">아직 오답노트가 없어요.</p> : noteRows(notes.slice(0, 3))}
                </div>
                <div className={CARD}>
                  <div className="flex items-center mb-1">
                    <p className="flex-1 text-body font-bold text-neutral-800">최근 채점</p>
                    {exams.length > 3 && <button onClick={() => setTab('exams')} className="min-h-touch px-1 text-caption font-bold text-primary-600">전체 {exams.length}개 보기</button>}
                  </div>
                  {exams.length === 0 ? <p className="text-caption text-neutral-600 pt-1">아직 채점한 기출이 없어요.</p> : examRows(exams.slice(0, 3))}
                </div>
              </>
            )}

            {tab === 'notes' && (
              <>
                {areas.length > 1 && (
                  <div className="flex gap-1.5 overflow-x-auto -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {[['전체', notes.length] as [string, number], ...areas].map(([a, c]) => (
                      <button key={a} onClick={() => { setArea(a); setNoteLimit(30); }} aria-pressed={area === a} className={`shrink-0 h-8 px-3 rounded-full text-micro font-bold ${area === a ? 'bg-primary-100 text-primary-800' : 'bg-paper text-neutral-600'}`}>{a} {c}</button>
                    ))}
                  </div>
                )}
                <div className={CARD}>
                  {shownNotes.length === 0 ? <p className="text-caption text-neutral-600">아직 오답노트가 없어요.</p> : noteRows(shownNotes.slice(0, noteLimit))}
                  {shownNotes.length > noteLimit && <button onClick={() => setNoteLimit((v) => v + 30)} className="mt-2 w-full py-2.5 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">더 보기 ({shownNotes.length - noteLimit}개 남음)</button>}
                </div>
                <p className="text-micro text-neutral-500 px-1">눌러서 문제·멘티가 적은 생각·교정까지 전체 노트를 보고 코멘트를 남길 수 있어요.</p>
              </>
            )}

            {tab === 'exams' && (
              <div className={CARD}>{exams.length === 0 ? <p className="text-caption text-neutral-600">아직 채점한 기출이 없어요.</p> : examRows(exams)}</div>
            )}

            {tab === 'words' && (
              <div className={CARD}>
                <p className="text-body font-bold text-neutral-800">단어 {st.vocab_total}개 · 암기 {st.vocab_learned}개</p>
                <p className="text-micro text-neutral-500 mt-0.5 mb-1">최근에 넣은 단어부터 {Math.min(words.length, 200)}개까지 보여 드려요</p>
                {words.length === 0 ? <p className="text-caption text-neutral-600 pt-1">아직 단어가 없어요.</p> : (
                  <div className={DIV}>
                    {words.map((w) => (
                      <div key={w.id} className="flex items-center gap-3 py-2.5">
                        <span className="min-w-0 flex-1"><span className="block text-body font-bold text-neutral-900 truncate">{w.en}</span><span className="block text-caption text-neutral-600 truncate">{w.ko || '-'}</span></span>
                        {w.wrong_count ? <span className="shrink-0 text-micro text-danger">틀림 {w.wrong_count}</span> : null}
                        <span className={`shrink-0 text-micro font-bold rounded-lg px-2 py-1 ${w.learned ? 'bg-success-soft text-success' : 'bg-neutral-100 text-neutral-600'}`}>{w.learned ? '암기' : '학습 중'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'grammar' && (
              <div className={CARD}>
                <p className="text-body font-bold text-neutral-800 mb-1">문법 {grams.length}개 · 익힘 {grams.filter((g) => g.learned).length}개</p>
                {grams.length === 0 ? <p className="text-caption text-neutral-600 pt-1">아직 정리한 문법이 없어요.</p> : (
                  <div className={DIV}>
                    {grams.map((g) => (
                      <div key={g.id} className="flex items-center gap-3 py-2.5">
                        <span className="min-w-0 flex-1"><span className="block text-body font-bold text-neutral-900 truncate">{g.title || '문법 포인트'}</span><span className="block text-micro text-neutral-500 truncate">{[g.unit, g.topic, md2(g.created_at)].filter(Boolean).join(' · ')}</span></span>
                        <span className={`shrink-0 text-micro font-bold rounded-lg px-2 py-1 ${g.learned ? 'bg-success-soft text-success' : 'bg-neutral-100 text-neutral-600'}`}>{g.learned ? '익힘' : '복습 중'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
    </div>
  );
}
