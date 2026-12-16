import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Copy, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import { ScreenHeader } from '@/components/ConsultShared';
import { LearnStatus } from '@/components/LearnStatus';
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
const BTN = 'w-full py-[15px] rounded-card bg-primary-600 text-white text-section font-bold inline-flex items-center justify-center gap-1.5';
const BTN2 = 'w-full py-[15px] rounded-card bg-primary-100 text-primary-800 text-section font-bold inline-flex items-center justify-center gap-1.5';
const Loading = () => <p className="text-caption text-neutral-600 px-1 inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> 불러오는 중</p>;
const Stat = ({ v, l }: { v: string; l: string }) => <div className="min-w-0"><p className="text-display font-bold leading-tight text-neutral-900">{v}</p><p className="text-micro text-neutral-600 mt-0.5">{l}</p></div>;

// 멘토 탭(멘토 홈) 안 카드 — 피그마 M10
export function MyStudyGroupsCard({ groups, onOpen, all }: { groups: StudyGroup[] | null; onOpen: (code?: string) => void; all?: boolean }) {
  return (
    <div className={CARD}>
      <div className="flex items-center mb-1">
        <p className="text-section font-bold text-neutral-900">{all ? '스터디그룹 전체' : '내가 운영하는 스터디그룹'}</p>{all && <span className="ml-2 text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-[3px]">운영진</span>}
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

  if (member && group) return <MemberStatus member={member} code={group.code} onBack={() => setMember(null)} />;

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
            <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-[3px]">{group.members.length}명</span>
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

// 멤버 학습현황 (피그마 M12b): 이번 주 활동 · 누적 학습(단어·기출·오답노트·문법) · 최근 채점 · 주로 틀리는 유형 · 자주 하는 실수 · 최근 오답노트
function MemberStatus({ member, code, onBack }: { member: GroupMember; code: string; onBack: () => void }) {
  const [st, setSt] = useState<MStat | null | undefined>(undefined);
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [showNotes, setShowNotes] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      const [s, n] = await Promise.all([
        supabase.rpc('member_learning_status', { p_user: member.id }),
        supabase.from('notes').select('*').eq('user_id', member.id).order('created_at', { ascending: false }).limit(300),
      ]);
      if (!alive) return;
      setSt(s.error ? null : (s.data as MStat | null));
      setNotes((n.data || []) as NoteRow[]);
    })();
    return () => { alive = false; };
  }, [member.id]);
  const counts = useMemo(() => (st ? { vocab: st.vocab_learned, exam: st.exam_count, grammar: st.grammar_learned } : undefined), [st]);
  const rate = st && st.notes ? Math.round((st.reviewed / st.notes) * 100) : null;
  return (
    <div className="space-y-4 pb-4">
      <ScreenHeader title={`${member.name} 학습현황`} sub={`${code}${member.target ? ` · 목표 ${member.target}` : ''}`} onBack={onBack} />
      {st === undefined ? <Loading />
        : st === null ? <div className={CARD}><p className="text-caption text-neutral-600">이 멤버의 학습현황을 볼 수 없어요. 같은 스터디그룹 학생만 볼 수 있어요.</p></div>
        : (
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
              <p className="text-body font-bold text-neutral-800 mb-1">최근 채점</p>
              {st.recent_exams.length === 0 ? <p className="text-caption text-neutral-600 pt-1">아직 채점한 기출이 없어요.</p> : (
                <div className={DIV}>
                  {st.recent_exams.map((e, i) => (
                    <div key={i} className="flex items-center py-3.5">
                      <span className="min-w-0">
                        <span className="block text-section font-bold text-neutral-900">{e.school} {e.year} {e.subject === 'math' ? '수학' : '영어'}</span>
                        <span className="block text-caption text-neutral-600">{e.correct != null && e.total ? `정답 ${e.correct}/${e.total}` : '–'}</span>
                      </span>
                      <span className="ml-auto text-micro text-neutral-500 text-right">{ago(e.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className={CARD}>
              <button onClick={() => setShowNotes(v => !v)} className="w-full flex items-center">
                <span className="text-body font-bold text-neutral-800">{showNotes ? '최근 오답노트' : '최근 오답노트 보기'}</span>
                <span className="ml-auto text-caption font-bold text-primary-600">{showNotes ? '접기' : `${Math.min(notes.length, 20)}개`}</span>
              </button>
              {showNotes && (
                <div className={`${DIV} mt-1`}>
                  {notes.slice(0, 20).map(n => (
                    <div key={n.id} className="py-3">
                      <p className="text-micro font-bold text-primary-600">{[n.area, new Date(n.created_at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })].filter(Boolean).join(' · ')}</p>
                      <p className="text-body text-neutral-900 mt-0.5 line-clamp-2">{(n.one_line || n.problem_text || '내용 없음').trim()}</p>
                    </div>
                  ))}
                  {notes.length === 0 && <p className="text-caption text-neutral-600 pt-2">아직 오답노트가 없어요.</p>}
                </div>
              )}
            </div>
          </>
        )}
    </div>
  );
}
