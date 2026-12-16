import { useEffect, useState, useMemo } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note, Profile, Area, Subject } from '@/types';
import { AREA_CONFIG, MATH_UNIT_NAMES } from '@/types';
import { MentorNoteCard } from '@/components/MentorNoteCard';
import { AreaBadge } from '@/components/AreaBadge';
import { Board } from '@/components/Board';
import { NoticeBoard } from '@/components/NoticeBoard';
import { MethodBoard } from '@/components/MethodBoard';
import { SubTabs } from '@/components/SubTabs';
import { ProfileModal } from '@/components/ProfileModal';
import { MyPage } from '@/components/MyPage';
import { NotificationBell } from '@/components/NotificationBell';
import { VocabTab } from '@/components/VocabTab';
import { FormulaBook } from '@/components/FormulaBook';
import { AiMethodsTab } from '@/components/AiMethodsTab';
import { MessagesTab } from '@/components/MessagesTab';
import { ExamCalendar } from '@/components/ExamCalendar';
import { GroupSwitcher } from '@/components/GroupSwitcher';
import { Users, BarChart3, ChevronRight, TrendingUp, MessageSquare, UserCircle2, Send, CalendarDays, Headphones, ChevronLeft } from 'lucide-react';
import { ConsultHub } from '@/components/ConsultHub';
import { LoadingCards } from '@/components/LoadingCards';

interface StudentRow {
  profile: Profile;
  noteCount: number;
  passCount: number;
  lastDate: string | null;
}

type View = 'list' | 'group' | 'student' | 'board' | 'message' | 'calendar' | 'consult';

const AREA_ORDER: Area[] = ['독해', '논리', '문법'];

function fmt(ts: string) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function MentorLanding() {
  const { profile } = useAuth();
  const [view, setView] = useState<View>('list');
  const [boardSub, setBoardSub] = useState<'notice' | 'qna' | 'method'>('notice');
  const [groupSub, setGroupSub] = useState<'stats' | 'vocab' | 'formula' | 'methods'>('stats');
  const [boardFocus, setBoardFocus] = useState<string | undefined>(undefined);

  async function openNoti(t: { type: string; postId: string | null }) {
    if (t.type === 'message') { setView('message'); return; }
    if (!t.postId || t.type === 'note_comment') return; // 멘토는 게시판 댓글 알림만 이동
    const { data } = await supabase
      .from('board_posts')
      .select('is_notice, board_type')
      .eq('id', t.postId)
      .maybeSingle();
    setBoardSub(data?.is_notice ? 'notice' : data?.board_type === 'method' ? 'method' : 'qna');
    setBoardFocus(t.postId);
    setView('board');
  }
  const [showProfile, setShowProfile] = useState(false);
  const [showMyPage, setShowMyPage] = useState(false);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<{ profile: Profile; notes: Note[] } | null>(null);

  // 지금 활성 그룹(GroupSwitcher로 고른 코드)의 학생만 보여줌
  async function loadStudents() {
    if (!profile?.id || !profile.group_code) {
      setStudents([]);
      setLoading(false);
      return;
    }
    setLoading(true);

    const { data: profs } = await supabase
      .from('profiles')
      .select('*')
      .eq('role', 'student')
      .eq('group_code', profile.group_code);

    const profList = (profs || []) as Profile[];
    const { data: notes } = profList.length
      ? await supabase.from('notes').select('*').in('user_id', profList.map(p => p.id))
      : { data: [] as Note[] };
    const noteList = (notes || []) as Note[];

    const rows: StudentRow[] = profList.map(p => {
      const own = noteList.filter(n => n.user_id === p.id);
      return {
        profile: p,
        noteCount: own.length,
        passCount: own.filter(n => n.pass).length,
        lastDate: own.length ? own.slice().sort((a, b) => b.created_at.localeCompare(a.created_at))[0].created_at : null,
      };
    });

    rows.sort((a, b) => b.noteCount - a.noteCount);
    setStudents(rows);
    setLoading(false);
  }

  useEffect(() => {
    loadStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, profile?.group_code]);

  async function openStudent(p: Profile) {
    const { data } = await supabase
      .from('notes')
      .select('*')
      .eq('user_id', p.id)
      .order('created_at', { ascending: false });
    setSelected({ profile: p, notes: (data || []) as Note[] });
    setView('student');
  }

  if (view === 'student' && selected) {
    return (
      <StudentDetail
        student={selected.profile}
        notes={selected.notes}
        onBack={() => { setView('list'); setSelected(null); }}
      />
    );
  }

  if (view === 'group') {
    return (
      <div className="max-w-[660px] mx-auto px-3 sm:px-4 pt-5 pb-24">
        <div className="flex items-center justify-between mb-3">
          <button
            onClick={() => setView('list')}
            className="inline-flex items-center gap-1.5 text-body font-bold text-neutral-900"
          >
            <ChevronLeft size={18} /> 대시보드
          </button>
          {/* 단어장·공식·AI학습자료는 전역(전체 그룹 공유)이라 활성그룹 스위처가 필요 없음. 통계에서만 그룹별 전환. */}
          {groupSub === 'stats' && <GroupSwitcher />}
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <SubTabs
            tabs={[{ id: 'stats', label: '통계' }, { id: 'vocab', label: '단어장' }, { id: 'formula', label: '공식암기장' }, { id: 'methods', label: 'AI 학습자료' }]}
            value={groupSub}
            onChange={setGroupSub}
          />
          <div className="flex-1 min-w-0">
            {groupSub === 'stats' ? (
              <GroupStats students={students} embedded />
            ) : groupSub === 'vocab' ? (
              <>
                <p className="text-micro text-neutral-500 mb-2">여기에 등록한 단어는 우리 그룹 학생 전원의 단어장에 공유돼요.</p>
                <VocabTab notes={[]} />
              </>
            ) : groupSub === 'formula' ? (
              <>
                <p className="text-micro text-neutral-500 mb-2">여기에 등록한 공식은 우리 그룹 학생 전원의 공식암기장에 공유돼요.</p>
                <FormulaBook />
              </>
            ) : (
              <AiMethodsTab />
            )}
          </div>
        </div>
      </div>
    );
  }

  if (view === 'board') {
    return (
      <div className="max-w-[660px] mx-auto px-4 pt-5 pb-24">
        <div className="flex items-center justify-between mb-3">
          <button
            onClick={() => setView('list')}
            className="inline-flex items-center gap-1.5 text-body font-bold text-neutral-900"
          >
            <ChevronLeft size={18} /> 대시보드
          </button>
          <GroupSwitcher />
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <SubTabs
            tabs={[{ id: 'notice', label: '공지사항' }, { id: 'qna', label: '문제질문' }, { id: 'method', label: '학습고민' }]}
            value={boardSub}
            onChange={setBoardSub}
          />
          <div className="flex-1 min-w-0">
            {boardSub === 'notice' ? <NoticeBoard focusId={boardFocus} />
              : boardSub === 'qna' ? <Board focusId={boardFocus} />
              : <MethodBoard focusId={boardFocus} />}
          </div>
        </div>
      </div>
    );
  }

  if (view === 'calendar') {
    return (
      <div className="max-w-[660px] mx-auto px-3 sm:px-4 pt-5 pb-24">
        <button
          onClick={() => setView('list')}
          className="inline-flex items-center gap-1.5 text-body font-bold text-neutral-900 mb-1"
        >
          <ChevronLeft size={18} /> 대시보드
        </button>
        <p className="text-micro text-neutral-500 mt-1">상단 '볼 캘린더'에서 멘티를 고르면 그 멘티 캘린더가 보이고, 그 상태로 과제를 낼 수 있어요.</p>
        <ExamCalendar />
      </div>
    );
  }

  if (view === 'message') {
    return (
      <div className="max-w-[660px] mx-auto px-3 sm:px-4 pt-5 pb-24">
        <button
          onClick={() => setView('list')}
          className="inline-flex items-center gap-1.5 text-body font-bold text-neutral-900 mb-1"
        >
          <ChevronLeft size={18} /> 대시보드
        </button>
        <MessagesTab onNavigate={openNoti} />
      </div>
    );
  }

  if (view === 'consult') {
    return (
      <div className="max-w-[660px] mx-auto px-3 sm:px-4 pt-5 pb-24">
        <button
          onClick={() => setView('list')}
          className="inline-flex items-center gap-1.5 text-body font-bold text-neutral-900 mb-3"
        >
          <ChevronLeft size={18} /> 대시보드
        </button>
        <ConsultHub />
      </div>
    );
  }

  return (
    <div className="max-w-[660px] mx-auto px-4 pt-5 pb-24">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-screen font-bold text-neutral-900">멘토</h1>
        <div className="flex items-center gap-2.5">
          <NotificationBell onNavigate={openNoti} />
          <button
            onClick={() => setShowMyPage(true)}
            className="flex items-center text-neutral-500 hover:text-primary-800 transition-colors"
            aria-label="마이페이지"
          >
            <UserCircle2 size={25} />
          </button>
        </div>
      </div>

      {showMyPage && <MyPage onClose={() => setShowMyPage(false)} onEdit={() => setShowProfile(true)} />}
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}

      <div className="bg-paper rounded-card p-5">
        <div className="flex items-center gap-2 mb-3">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-primary-100 text-primary-800">
            <Users size={18} />
          </div>
          <div>
            <h2 className="text-section font-bold text-neutral-800">{profile?.name} 멘토</h2>
            {profile?.school ? (
              <p className="text-micro font-bold text-primary-800">
                {[profile.school, profile.track, profile.department].filter(Boolean).join(' · ')}
              </p>
            ) : (
              <p className="text-micro font-bold text-primary-600">
                학교·학과 미등록 · 우측 상단 <span className="underline">내 정보</span>에서 입력해 주세요
              </p>
            )}
            <p className="text-micro text-neutral-500">학생들에게 아래 스터디그룹 코드를 전달하면 돼요.</p>
          </div>
        </div>
        {profile?.group_code ? (
          <div className="bg-primary-100 rounded-control px-4 py-3 flex items-center justify-between gap-2">
            <span className="text-micro text-neutral-500 shrink-0">스터디그룹 코드</span>
            <GroupSwitcher />
          </div>
        ) : (
          <button
            onClick={() => setShowProfile(true)}
            className="w-full flex items-center justify-between gap-2 rounded-control bg-primary-100 px-3.5 py-2.5 text-left"
          >
            <span className="text-micro font-bold text-primary-600">아직 활성화된 스터디그룹 코드가 없어요. 코드를 만들거나 입력해 주세요</span>
            <span className="text-micro font-bold text-primary-600 shrink-0">추가 →</span>
          </button>
        )}
      </div>

      <button
        onClick={() => setView('consult')}
        className="w-full mt-3 flex items-center justify-between gap-3 rounded-card p-4 text-left bg-primary-600 text-white"
      >
        <span className="min-w-0">
          <span className="block text-section font-bold">합격자 멘토 홈</span>
          <span className="block text-micro opacity-90 mt-0.5">합격자 인증 · 새 상담 요청 · 상담방 · 정산을 한곳에서 봐요</span>
        </span>
        <ChevronRight size={18} className="shrink-0" />
      </button>

      <div className="flex border-b border-line mt-4">
        <button
          onClick={() => setView('list')}
          className={`flex-1 text-center text-body font-bold py-2.5 border-b-[3px] -mb-[2px] transition-colors ${
            view === 'list' ? 'border-primary-600 text-primary-800' : 'border-transparent text-neutral-500 hover:text-neutral-600'
          }`}
        >
          <span className="inline-flex items-center gap-1"><Users size={15} /> 학생 관리</span>
        </button>
        <button
          onClick={() => setView('group')}
          className={`flex-1 text-center text-body font-bold py-2.5 border-b-[3px] -mb-[2px] transition-colors ${
            (view as View) === 'group' ? 'border-primary-600 text-primary-800' : 'border-transparent text-neutral-500 hover:text-neutral-600'
          }`}
        >
          <span className="inline-flex items-center gap-1"><BarChart3 size={15} /> 그룹</span>
        </button>
        <button
          onClick={() => setView('board')}
          className="flex-1 text-center text-body font-bold py-2.5 border-b-[3px] -mb-[2px] border-transparent text-neutral-500 hover:text-neutral-600 transition-colors"
        >
          <span className="inline-flex items-center gap-1"><MessageSquare size={15} /> 게시판</span>
        </button>
        <button
          onClick={() => setView('calendar')}
          className="flex-1 text-center text-body font-bold py-2.5 border-b-[3px] -mb-[2px] border-transparent text-neutral-500 hover:text-neutral-600 transition-colors"
        >
          <span className="inline-flex items-center gap-1"><CalendarDays size={15} /> 캘린더</span>
        </button>
        <button
          onClick={() => setView('message')}
          className="flex-1 text-center text-body font-bold py-2.5 border-b-[3px] -mb-[2px] border-transparent text-neutral-500 hover:text-neutral-600 transition-colors"
        >
          <span className="inline-flex items-center gap-1"><Send size={15} /> 채팅</span>
        </button>
        <button
          onClick={() => setView('consult')}
          className="flex-1 text-center text-body font-bold py-2.5 border-b-[3px] -mb-[2px] border-transparent text-neutral-500 hover:text-neutral-600 transition-colors"
        >
          <span className="inline-flex items-center gap-1"><Headphones size={15} /> 상담</span>
        </button>
      </div>

      <div className="flex items-center justify-between mt-4 mb-2">
        <p className="text-micro text-neutral-500">{loading ? '' : `총 ${students.length}명`}</p>
        <GroupSwitcher />
      </div>

      {loading ? (
        <LoadingCards />
      ) : students.length === 0 ? (
        <div className="bg-paper rounded-card p-8 text-center">
          <Users size={32} className="text-neutral-500 mx-auto mb-3" />
          <p className="text-body text-neutral-500 leading-relaxed">
            아직 연결된 학생이 없어요.<br />스터디그룹 코드를 학생에게 전달하면 학생이 가입할 때 코드를 입력해 들어와요.
          </p>
        </div>
      ) : (
        <div className="bg-paper rounded-card px-4 divide-y divide-line">
          {students.map(s => (
            <button
              key={s.profile.id}
              onClick={() => openStudent(s.profile)}
              className="w-full text-left py-4"
            >
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <p className="text-body font-bold text-neutral-800">{s.profile.name}</p>
                  <div className="flex items-center gap-3 mt-1 text-micro text-neutral-500">
                    <span>오답 {s.noteCount}개</span>
                    <span>PASS {s.passCount}{s.noteCount > 0 ? ` (${Math.round(s.passCount / s.noteCount * 100)}%)` : ''}</span>
                    {s.lastDate && <span>최근 {fmt(s.lastDate)}</span>}
                  </div>
                  {profileSummary(s.profile) && (
                    <div className="mt-1.5">
                      <span className="inline-block max-w-full truncate text-micro font-bold bg-primary-100 text-primary-800 rounded-lg px-2 py-[3px]">
                        {profileSummary(s.profile)}
                      </span>
                    </div>
                  )}
                </div>
                <ChevronRight size={18} className="text-neutral-500 shrink-0" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StudentDetail({
  student,
  notes: initialNotes,
  onBack,
}: {
  student: Profile;
  notes: Note[];
  onBack: () => void;
}) {
  const [notes, setNotes] = useState<Note[]>(initialNotes);
  const [subject, setSubject] = useState<Subject>('english');
  const [cat, setCat] = useState<string>('all');
  const [view, setView] = useState<'problem' | 'side'>('problem'); // 문제복습 / 단어장·공식암기장

  // 이 학생에게 메시지 보내기 (앱 알림 + 이메일)
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgText, setMsgText] = useState('');
  const [sending, setSending] = useState(false);
  const [msgResult, setMsgResult] = useState('');
  async function sendMessage() {
    const text = msgText.trim();
    if (!text || sending) return;
    setSending(true); setMsgResult('');
    const { data, error } = await supabase.functions.invoke('send-dm', {
      body: { to_id: student.id, message: text },
    });
    setSending(false);
    if (error || !data?.ok) {
      let m = '보내지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) m = j.error; } } catch { /* keep */ }
      setMsgResult(m);
      return;
    }
    setMsgText('');
    if (!data.email_enabled) {
      setMsgResult('앱 알림으로 보냈어요. (이메일 발송은 설정이 필요해요)');
    } else if (data.emailed > 0 && !(data.email_errors?.length)) {
      setMsgResult('보냈어요. 앱 알림과 이메일을 모두 보냈어요.');
    } else {
      const err = (data.email_errors && data.email_errors[0]) || (data.no_email ? '학생 계정에 이메일이 없어요.' : '알 수 없는 오류');
      setMsgResult(`앱 알림은 보냈어요. 이메일 실패: ${err}\n(발신주소 ${data.mail_from} · Resend에서 도메인 인증이 필요할 수 있어요)`);
    }
  }

  const subjectNotes = useMemo(
    () => notes.filter(n => (n.subject === 'math' ? 'math' : 'english') === subject),
    [notes, subject],
  );

  // 기출 오답 = 기출 시험지에 연결(exam_id)됐거나 출처가 '기출'인 노트
  const isExamNote = (n: Note) => !!n.exam_id || (n.source || '').includes('기출');
  const examCount = useMemo(() => subjectNotes.filter(isExamNote).length, [subjectNotes]);

  const filtered = useMemo(() => {
    if (cat === 'all') return subjectNotes;
    if (cat === 'pass') return subjectNotes.filter(n => n.pass);
    if (cat === 'todo') return subjectNotes.filter(n => !n.pass);
    if (cat === 'exam') return subjectNotes.filter(isExamNote);
    return subjectNotes.filter(n => n.area === cat);
  }, [subjectNotes, cat]);

  const examTab = { id: 'exam', label: `기출${examCount ? ` ${examCount}` : ''}` };
  const catTabs =
    subject === 'english'
      ? [{ id: 'all', label: '전체' }, examTab, { id: '독해', label: '독해' }, { id: '논리', label: '논리' }, { id: '문법', label: '문법' }, { id: 'todo', label: '복습 필요' }, { id: 'pass', label: 'PASS' }]
      : [{ id: 'all', label: '전체' }, examTab, ...MATH_UNIT_NAMES.map(u => ({ id: u, label: u })), { id: 'todo', label: '복습 필요' }, { id: 'pass', label: 'PASS' }];

  return (
    <div className="max-w-[660px] mx-auto px-4 pt-5 pb-24">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-body font-bold text-neutral-900 mb-3"
      >
        <ChevronLeft size={18} /> 학생 목록
      </button>

      {/* 이 학생에게 메시지 보내기 */}
      <div className="mb-3">
        {!msgOpen ? (
          <button onClick={() => { setMsgOpen(true); setMsgResult(''); }} className="inline-flex items-center gap-1.5 rounded-card bg-primary-600 text-white px-4 py-3 text-body font-bold ">
            <MessageSquare size={15} /> {student.name}에게 메시지 보내기
          </button>
        ) : (
          <div className="rounded-card bg-paper p-3">
            <p className="text-caption font-bold text-neutral-600 mb-2">{student.name}에게 메시지 (앱 알림 + 이메일)</p>
            <textarea
              value={msgText}
              onChange={e => setMsgText(e.target.value)}
              rows={3}
              placeholder="예: 이번 주 복습 3개 밀렸어요. 오늘 꼭 채워봐요!"
              className="w-full rounded-control px-3.5 py-3 text-body outline-none focus:border-primary-400 border border-transparent resize-y bg-neutral-100"
            />
            <div className="flex items-center gap-2 mt-1.5">
              <button onClick={sendMessage} disabled={sending || !msgText.trim()} className="rounded-card bg-primary-600 text-white px-4 py-3 text-body font-bold  disabled:opacity-50">
                {sending ? '보내는 중…' : '보내기'}
              </button>
              <button onClick={() => { setMsgOpen(false); setMsgText(''); }} disabled={sending} className="text-body text-neutral-500">닫기</button>
            </div>
            {msgResult && <p className="text-micro text-neutral-600 mt-1.5">{msgResult}</p>}
          </div>
        )}
      </div>

      <div className="bg-paper rounded-card p-4">
        <h2 className="text-section font-bold text-neutral-800">{student.name}</h2>
        <div className="flex items-center gap-3 mt-1 text-micro text-neutral-500">
          <span>총 오답 {notes.length}개</span>
          <span>PASS {notes.filter(n => n.pass).length}개</span>
          <span>복습 필요 {notes.filter(n => !n.pass).length}개</span>
        </div>

        {(student.prev_school || student.base_level || student.target_school || student.target_dept || student.residence) && (
          <div className="mt-3 pt-3 border-t border-line space-y-1">
            <InfoLine label="전적대" value={[student.prev_type, student.prev_region, student.prev_school, student.prev_dept].filter(Boolean).join(' · ')} />
            <InfoLine label="계열" value={student.track} />
            <InfoLine label="영어" value={student.base_level} />
            <InfoLine label="수학" value={student.math_grade ? `수능 ${student.math_grade}등급` : ''} />
            <InfoLine label="목표대학" value={student.target_school} />
            <InfoLine label="목표학과" value={student.target_dept} />
            <InfoLine label="거주지" value={student.residence} />
          </div>
        )}
      </div>

      <div className="flex gap-1 p-1 rounded-control bg-primary-200 mt-4">
        {([['english', '영어'], ['math', '수학']] as [Subject, string][]).map(([s, lbl]) => (
          <button
            key={s}
            onClick={() => { setSubject(s); setCat('all'); }}
            className={`flex-1 text-body font-bold py-2 rounded-[11px] transition-colors ${subject === s ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* 학생이 복습할 것 — 멘티와 동일하게 문제 / 단어장(영어)·공식암기장(수학) 분리 */}
      <div className="flex gap-1 p-1 rounded-control bg-primary-200 mt-3">
        {([['problem', '문제 복습'], ['side', subject === 'math' ? '공식암기장' : '단어장']] as ['problem' | 'side', string][]).map(([v, lbl]) => {
          return (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`flex-1 text-body font-bold py-2 rounded-[11px] transition-colors ${view === v ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      <p className="text-micro text-neutral-500 mt-2">읽기 전용 · 멘토는 수정할 수 없어요.</p>

      {view === 'problem' ? (
        <div className="flex flex-col sm:flex-row gap-3 mt-2">
          <SubTabs tabs={catTabs} value={cat} onChange={setCat} />
          <div className="flex-1 min-w-0">
            {filtered.length === 0 ? (
              <p className="text-body text-center text-neutral-500 py-6">해당하는 오답노트가 없어요.</p>
            ) : (
              filtered.map(n => (
                <MentorNoteCard
                  key={n.id}
                  note={n}
                  onDeleted={() => setNotes(ns => ns.filter(x => x.id !== n.id))}
                />
              ))
            )}
          </div>
        </div>
      ) : subject === 'english' ? (
        <VocabTab notes={[]} viewUserId={student.id} />
      ) : (
        <FormulaBook viewUserId={student.id} />
      )}
    </div>
  );
}

function GroupStats({ students, onBack, embedded }: { students: StudentRow[]; onBack?: () => void; embedded?: boolean }) {
  const [allNotes, setAllNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('notes').select('*');
      setAllNotes((data || []) as Note[]);
      setLoading(false);
    })();
  }, []);

  const areaCounts = useMemo(() => {
    const counts: Record<Area, number> = { 독해: 0, 논리: 0, 문법: 0 };
    allNotes.forEach(n => { if (n.subject !== 'math' && counts[n.area as Area] !== undefined) counts[n.area as Area]++; });
    return counts;
  }, [allNotes]);

  const mathCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    MATH_UNIT_NAMES.forEach(u => { counts[u] = 0; });
    allNotes.forEach(n => { if (n.subject === 'math' && counts[n.area] !== undefined) counts[n.area]++; });
    return counts;
  }, [allNotes]);

  const totalNotes = allNotes.length;
  const mathTotal = MATH_UNIT_NAMES.reduce((s, u) => s + mathCounts[u], 0);
  const maxArea = Math.max(1, ...AREA_ORDER.map(a => areaCounts[a]));
  const maxMath = Math.max(1, ...MATH_UNIT_NAMES.map(u => mathCounts[u]));

  const causeCounts = useMemo(() => {
    const m = new Map<string, number>();
    allNotes.forEach(n => n.causes.forEach(c => m.set(c, (m.get(c) || 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [allNotes]);

  const maxCause = causeCounts.length ? causeCounts[0][1] : 1;
  const totalPass = allNotes.filter(n => n.pass).length;

  return (
    <div className={embedded ? '' : 'max-w-[660px] mx-auto px-4 pt-5 pb-24'}>
      {!embedded && (
        <>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-body font-bold text-neutral-900 mb-3"
          >
            <ChevronLeft size={18} /> 학생 목록
          </button>
          <h2 className="text-section font-bold mb-4">그룹 통계</h2>
        </>
      )}

      {loading ? (
        <LoadingCards />
      ) : totalNotes === 0 ? (
        <div className="bg-paper rounded-card p-8 text-center">
          <BarChart3 size={32} className="text-neutral-500 mx-auto mb-3" />
          <p className="text-body text-neutral-500">아직 그룹에 오답노트가 없어요.</p>
        </div>
      ) : (
        <>
          <div className="bg-paper rounded-card p-4">
            <h3 className="text-body font-bold text-neutral-800 mb-3">영어 영역별 오답 수</h3>
            <div className="space-y-2.5">
              {AREA_ORDER.map(a => (
                <div key={a}>
                  <div className="flex items-center justify-between mb-1">
                    <AreaBadge area={a} />
                    <span className="text-micro font-bold text-neutral-600">{areaCounts[a]}개</span>
                  </div>
                  <div className="h-2.5 bg-[#f0f3ee] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary-600 rounded-full transition-all"
                      style={{ width: `${(areaCounts[a] / maxArea) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {mathTotal > 0 && (
            <div className="bg-paper rounded-card p-4 mt-4">
              <h3 className="text-body font-bold text-neutral-800 mb-3">수학 단원별 오답 수</h3>
              <div className="space-y-2.5">
                {MATH_UNIT_NAMES.map(u => (
                  <div key={u}>
                    <div className="flex items-center justify-between mb-1">
                      <AreaBadge area={u} subject="math" />
                      <span className="text-micro font-bold text-neutral-600">{mathCounts[u]}개</span>
                    </div>
                    <div className="h-2.5 bg-[#f3f0f8] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary-600 rounded-full transition-all"
                        style={{ width: `${(mathCounts[u] / maxMath) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-paper rounded-card p-4 mt-4">
            <div className="flex items-center gap-1.5 mb-3">
              <TrendingUp size={16} className="text-primary-800" />
              <h3 className="text-body font-bold text-neutral-800">오답 원인 Top</h3>
            </div>
            {causeCounts.length === 0 ? (
              <p className="text-micro text-neutral-500">원인 태그가 기록된 오답이 없어요.</p>
            ) : (
              <div className="space-y-2">
                {causeCounts.map(([cause, count], i) => (
                  <div key={cause} className="flex items-center gap-2">
                    <span className="text-micro font-bold text-neutral-500 w-4">{i + 1}</span>
                    <span className="text-micro font-bold text-neutral-600 flex-1 truncate">{cause}</span>
                    <div className="w-24 h-2 bg-[#f0f3ee] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary-600 rounded-full"
                        style={{ width: `${(count / maxCause) * 100}%` }}
                      />
                    </div>
                    <span className="text-micro font-bold text-neutral-600 w-7 text-right">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5 mt-4">
            <StatBox label="총 학생" value={students.length} />
            <StatBox label="총 오답" value={totalNotes} />
            <StatBox label="PASS" value={totalPass} />
          </div>
        </>
      )}
    </div>
  );
}

// "전적대학교 전적대학과 → 목표대학 목표학과" 형태 요약 (예: 서울여대 식공 → 서성한 경영)
function profileSummary(p: Profile): string {
  const lineShort = (v: string) => v.split('(')[0].trim();
  const joinShort = (s: string, fn: (x: string) => string) =>
    s ? [...new Set(s.split(',').map(x => fn(x.trim())).filter(Boolean))].join('/') : '';
  const left = [p.prev_school, p.prev_dept].filter(Boolean).join(' ');
  const right = [joinShort(p.target_school, lineShort), joinShort(p.target_dept, x => x)].filter(Boolean).join(' ');
  if (!left && !right) return '';
  return left && right ? `${left} → ${right}` : left || right;
}

function InfoLine({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="flex gap-2 text-micro">
      <span className="w-14 shrink-0 font-bold text-neutral-600">{label}</span>
      <span className="text-neutral-600">{value}</span>
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-paper rounded-card p-3.5 text-center">
      <p className="text-display font-bold text-neutral-900">{value}</p>
      <p className="text-micro text-neutral-500 mt-0.5">{label}</p>
    </div>
  );
}
