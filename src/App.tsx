import { useEffect, useLayoutEffect, useState, useCallback } from 'react';
import { onSubHeaderChange, anySubHeaderVisible } from '@/lib/topbar';
import type { CSSProperties } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import type { Note } from '@/types';
import { supabase } from '@/lib/supabase';
import { AuthScreen } from '@/components/AuthScreen';
import { LandingPage } from '@/components/LandingPage';
import { LogoMark } from '@/components/AuthUi';
import { PageTitle } from '@/components/PageTitle';
import { GuestMarket } from '@/components/GuestMarket';
import { recordSourceOnce, captureDeepItem, takeDeepItem, takeGoIntent, captureEntry, arrivedViaLink, trackVisit } from '@/lib/track';

// ?item=<마켓 자료 id> 링크는 첫 로드에 저장(로그인 화면을 거쳐도 유지)
captureEntry();
captureDeepItem();
import { CompleteProfileScreen } from '@/components/CompleteProfileScreen';
import { OnboardingWizard } from '@/components/OnboardingWizard';
import { WriteTab } from '@/components/WriteTab';
import { NoteCollect } from '@/components/NoteCollect';
import { CustomLearnTab } from '@/components/CustomLearnTab';
import { CoachTab } from '@/components/CoachTab';
import { CoreReview } from '@/components/CoreReview';
import { VocabHub } from '@/components/VocabHub';
import { StudySessionBar } from '@/components/StudySessionBar';
import { FormulaBook } from '@/components/FormulaBook';
import { GrammarBook } from '@/components/GrammarBook';
import { SentenceBook } from '@/components/SentenceBook';
import { AdmissionsView } from '@/components/AdmissionsView';
import { ExamCalendar } from '@/components/ExamCalendar';
import { Board } from '@/components/Board';
import { NoticeBoard } from '@/components/NoticeBoard';
import { MethodBoard } from '@/components/MethodBoard';
import { SubTabs } from '@/components/SubTabs';
import { MessagesTab } from '@/components/MessagesTab';
import { ConsultHub } from '@/components/ConsultHub';
import type { NotiTarget } from '@/components/MessagesTab';
import { ProfileModal } from '@/components/ProfileModal';
import { MyPage } from '@/components/MyPage';
import { GroupSwitcher } from '@/components/GroupSwitcher';
import { NotificationBell } from '@/components/NotificationBell';
import { AdsController } from '@/components/AdsController';
import { OfflineGate } from '@/components/OfflineScreen';
import { Toaster } from '@/components/Toaster';
import { LoadingCards } from '@/components/LoadingCards';
import { HomeTab } from '@/components/HomeTab';
import { LearnHub } from '@/components/LearnHub';
import type { LearnView } from '@/components/LearnHub';
import { PlanTab } from '@/components/PlanTab';
import { TransferCalendar } from '@/components/TransferCalendar';
import { Home, BookOpen, CalendarDays, MessageCircle, ChevronLeft } from 'lucide-react';
import { ProfilePage, type ProfileGo } from '@/components/ProfilePage';
import { ReviewNote } from '@/components/ReviewNote';
import { MentorApply } from '@/components/MentorMode';
import { GrapePoints, GrapeToast } from '@/components/GrapePoints';
import { scrollAppTop } from '@/lib/appViewport';
import { onGrape, type GrapeEvent } from '@/lib/grapeEvents';
import { LearnStatus } from '@/components/LearnStatus';
import { OperatorTools, type OpsView } from '@/components/Market';

type Section = 'home' | 'learn' | 'plan' | 'consult';
type BoardSub = 'notice' | 'board' | 'qna' | 'method' | 'study' | 'consult' | 'materials' | 'resource' | 'chat';

// 피그마 v2: 하단 탭 4개(홈·학습·플랜·멘토). 오답노트는 학습 허브 안으로.
const TABS: { id: Section; label: string; icon: typeof Home }[] = [
  { id: 'home', label: '홈', icon: Home },
  { id: 'learn', label: '학습', icon: BookOpen },
  { id: 'plan', label: '플랜', icon: CalendarDays },
  { id: 'consult', label: '멘토', icon: MessageCircle },
];
const LEARN_TITLE: Partial<Record<LearnView, string>> = { exam: '기출분석', note: '오답노트', review: '복습노트', word: '단어장', formula: '공식', board: '질문게시판', syntax: '구문', grammar: '문법', status: '맞춤 학습 리포트' };

// 문제복습(영어·수학 공용): 🎯 핵심복습(핵심만 빠르게) / 💬 다시풀기(코치와 대화) 코너로 나뉨
function ProblemReviewHub({ notes, subject }: { notes: Note[]; subject: 'english' | 'math' }) {
  const [corner, setCorner] = useState<'core' | 'redo'>('redo');
  const [redoTarget, setRedoTarget] = useState<Note | null>(null);
  const onCls = subject === 'math' ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-primary-100 text-primary-800 border-primary-200';
  return (
    <div>
      <div className="flex gap-2 mb-3">
        {([['core', '🎯 핵심복습'], ['redo', '💬 다시풀기']] as ['core' | 'redo', string][]).map(([c, l]) => (
          <button
            key={c}
            onClick={() => setCorner(c)}
            className={`flex-1 text-caption font-bold py-2 rounded-xl border transition-colors ${
              corner === c ? onCls : 'bg-paper text-neutral-600 border-line'
            }`}
          >
            {l}
          </button>
        ))}
      </div>
      {corner === 'core'
        ? <CoreReview notes={notes} subject={subject} onGoRedo={(n) => { setRedoTarget(n); setCorner('redo'); }} />
        : <CoachTab notes={notes} subject={subject} initialNote={redoTarget} onConsumeInitial={() => setRedoTarget(null)} />}
    </div>
  );
}

// 과목(영어/수학) 토글 공통 UI
function SubjectToggle({ subject, onChange, mathLabel = '📐 수학', engLabel = '📘 영어' }: {
  subject: 'english' | 'math'; onChange: (s: 'english' | 'math') => void; mathLabel?: string; engLabel?: string;
}) {
  return (
    <div className="inline-flex gap-1 mb-3 p-0.5 rounded-lg bg-primary-100 border border-line">
      {([['english', engLabel], ['math', mathLabel]] as ['english' | 'math', string][]).map(([s, l]) => (
        <button
          key={s}
          onClick={() => onChange(s)}
          className={`text-caption font-bold px-3.5 py-1 rounded-md transition-colors ${
            subject === s
              ? (s === 'math' ? 'bg-paper text-primary-600 shadow-sm' : 'bg-paper text-primary-800 shadow-sm')
              : 'text-neutral-500 hover:text-neutral-600'
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

// 복습노트(피그마): 단어 · 구문 · 문법 3탭 · 시험지별 폴더 · SRS 복습
export function MemoHub({ notes }: { notes: Note[] }) {
  const [kind, setKind] = useState<'vocab' | 'syntax' | 'grammar'>('vocab');
  const TABS: { id: 'vocab' | 'syntax' | 'grammar'; label: string }[] = [
    { id: 'vocab', label: '단어' },
    { id: 'syntax', label: '구문' },
    { id: 'grammar', label: '문법' },
  ];
  return (
    <div className="mt-4">
      <div className="inline-flex bg-primary-100 rounded-xl p-1 mb-3 w-full">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setKind(t.id)}
            className={`flex-1 text-body font-bold px-3 py-2 rounded-lg transition-colors ${kind === t.id ? 'bg-paper text-primary-800 shadow-sm' : 'text-neutral-500'}`}
          >{t.label}</button>
        ))}
      </div>
      <StudySessionBar key={kind} activity={`복습노트 · ${TABS.find(t => t.id === kind)?.label ?? ''}`} mode={kind === 'syntax' ? 'stopwatch' : 'pomodoro'} />
      {kind === 'vocab' ? <VocabHub notes={notes} /> : kind === 'syntax' ? <SentenceBook /> : <GrammarBook />}
    </div>
  );
}

// 모아보기: 피그마 WF 03b/03c (NoteCollect)
function CollectView({ notes, onRefresh, focusId }: { notes: Note[]; onRefresh: () => void; focusId?: string }) {
  return <NoteCollect notes={notes} onRefresh={onRefresh} focusId={focusId} />;
}

// 오답노트 탭: 하위탭(작성하기 / 모아보기)
function NoteHub({ active, userId, notes, onRefresh, focusId, collectNonce, onGoReview, onFinished }: { active: boolean; userId: string; notes: Note[]; onRefresh: () => void; focusId?: string; collectNonce?: number; onGoReview?: () => void; onFinished?: () => void }) {
  const [sub, setSub] = useState<'write' | 'collect'>(focusId ? 'collect' : 'write');
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (focusId) setSub('collect'); }, [focusId]);
  useEffect(() => { if (collectNonce) setSub('collect'); }, [collectNonce]);
  return (
    <div className="mt-4">
      <div className="flex flex-col sm:flex-row gap-3">
        {!(focus && sub === 'write') && <div className="kk-hubtabs"><SubTabs
          tabs={[{ id: 'write', label: '작성하기' }, { id: 'collect', label: '모아보기' }]}
          value={sub}
          onChange={setSub}
        /></div>}
        <div className="flex-1 min-w-0">
          {sub === 'write' && (active || focus) && <WriteTab userId={userId} notes={notes} onSaved={onRefresh} onGoReview={onGoReview} onFinished={onFinished} onFocusChange={setFocus} />}
          {sub === 'collect' && <CollectView notes={notes} onRefresh={onRefresh} focusId={focusId} />}
        </div>
      </div>
    </div>
  );
}

// 커뮤니티 탭: 세로 서브탭(공지사항 / 게시판[문제질문·학습고민] / 멘토스터디 / 랭킹 / 자료 / 채팅)
// 공지사항 = 공지사항 / 모집요강 / 캘린더 / 편입 Q&A 4탭
function NoticeHub({ focusId }: { focusId?: string }) {
  const [tab, setTab] = useState<'notice' | 'schedule'>('notice');
  const [sched, setSched] = useState<'official' | 'calendar' | 'admissions'>('official');
  return (
    <div>
      <div className="inline-flex bg-primary-100 rounded-xl p-1 mb-3 flex-wrap">
        {([['notice', '공지사항'], ['schedule', '일정']] as ['notice' | 'schedule', string][]).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)}
            className={`text-caption font-bold px-3 py-1.5 rounded-lg transition-colors ${tab === id ? 'bg-paper text-neutral-800 shadow-sm' : 'text-neutral-500'}`}>{label}</button>
        ))}
      </div>
      {tab === 'notice' ? <NoticeBoard focusId={focusId} /> : (
        <div>
          {/* 일정 = 편입달력(공식 원서·필기) + 시험일정(토익·내 일정) + 모집요강 */}
          <div className="inline-flex bg-primary-100 rounded-xl p-1 mb-3 flex-wrap">
            {([['official', '편입달력'], ['calendar', '시험일정'], ['admissions', '모집요강']] as ['official' | 'calendar' | 'admissions', string][]).map(([id, label]) => (
              <button key={id} onClick={() => setSched(id)}
                className={`text-micro font-bold px-3 py-1.5 rounded-lg transition-colors ${sched === id ? 'bg-paper text-primary-800 shadow-sm' : 'text-neutral-500'}`}>{label}</button>
            ))}
          </div>
          {sched === 'official' ? <TransferCalendar /> : sched === 'calendar' ? <ExamCalendar /> : <AdmissionsView />}
        </div>
      )}
    </div>
  );
}

function BoardHub({ focus, onNavigate, initialSub = 'notice' }: { focus?: { id: string; sub: BoardSub } | null; onNavigate: (t: NotiTarget) => void; initialSub?: BoardSub }) {
  const [sub, setSub] = useState<BoardSub>(initialSub);
  const [boardInner, setBoardInner] = useState<'qna' | 'method' | 'resource'>('qna');
  useEffect(() => {
    if (!focus?.sub) return;
    if (focus.sub === 'qna' || focus.sub === 'method' || focus.sub === 'resource') { setSub('board'); setBoardInner(focus.sub); }
    else setSub(focus.sub);
  }, [focus?.sub, focus?.id]);
  const fid = (s: BoardSub) => (focus && focus.sub === s ? focus.id : undefined);
  return (
    <div className="mt-4">
      {sub !== 'chat' && (
        <div className="flex justify-end mb-2">
          <GroupSwitcher />
        </div>
      )}
      <div className="flex flex-col sm:flex-row gap-3">
      <SubTabs
        collapsible
        tabs={[{ id: 'notice', label: '공지사항' }, { id: 'board', label: '게시판' }, { id: 'consult', label: '멘토 상담' }, { id: 'chat', label: '채팅' }]}
        value={sub}
        onChange={setSub}
      />
      <div className="flex-1 min-w-0">
        {sub === 'notice' ? <NoticeHub focusId={fid('notice')} />
          : sub === 'board' ? (
            <div>
              <div className="inline-flex bg-primary-100 rounded-xl p-1 mb-3">
                {([['qna', '질문있어요'], ['method', '고민있어요']] as ['qna' | 'method' | 'resource', string][]).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setBoardInner(id)}
                    className={`text-caption font-bold px-3 py-1.5 rounded-lg transition-colors ${boardInner === id ? 'bg-paper text-neutral-800 shadow-sm' : 'text-neutral-500'}`}
                  >{label}</button>
                ))}
              </div>
              {boardInner === 'qna' ? <Board focusId={fid('qna')} />
                : <MethodBoard focusId={fid('method')} />}
            </div>
          )
          : sub === 'consult' ? <ConsultHub />
          : sub === 'chat' ? <MessagesTab onNavigate={onNavigate} />
          : <NoticeHub focusId={fid('notice')} />}
      </div>
      </div>
    </div>
  );
}

function StudentApp() {
  const { session, profile } = useAuth();
  const [tab, setTab] = useState<Section>('home');
  const [learnView, setLearnView] = useState<LearnView>('hub');
  const [showProfile, setShowProfile] = useState(false);
  const [showMyPage, setShowMyPage] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [noteFocusId, setNoteFocusId] = useState<string | undefined>(undefined);
  const [noteCollectNonce, setNoteCollectNonce] = useState(0);
  const [boardFocusId, setBoardFocusId] = useState<string | undefined>(undefined);
  const [consultChatNonce, setConsultChatNonce] = useState(0);
  const [marketNonce, setMarketNonce] = useState(0);
  const [deepItem, setDeepItem] = useState<{ id: string; nonce: number } | null>(null);
  // 로그인 후 첫 화면: 링크로 온 마켓 자료가 있으면 마켓 > 자료 상세로 바로 이동
  // 비회원 자료 화면에서 '기출분석·단어장·합격자 상담·더 많은 자료'를 누르고 들어왔으면 그 화면이 먼저
  const [goIntent] = useState(() => takeGoIntent());
  useEffect(() => { const id = takeDeepItem(); if (id && !goIntent) { setDeepItem({ id, nonce: Date.now() }); setTab('consult'); } }, [goIntent]);
  const [showGrapes, setShowGrapes] = useState(false);
  const [opsOpen, setOpsOpen] = useState<OpsView | null>(null); // 운영진 알림(입금·검수·상담료·인증)을 누르면 운영진 도구의 그 화면으로
  const [vocabNav, setVocabNav] = useState(0);
  // 하위 화면이 자기 머리(SubHeader)를 그리면 상단 바를 숨겨 뒤로가기를 한 겹으로 (UX 개선 12.06)
  const [subTick, setSubTick] = useState(0);
  const [subHeaderShown, setSubHeaderShown] = useState(false);
  useEffect(() => onSubHeaderChange(() => setSubTick((t) => t + 1)), []);
  useLayoutEffect(() => { setSubHeaderShown(anySubHeaderVisible()); }, [subTick, tab, learnView]);
  const [grapeToast, setGrapeToast] = useState<GrapeEvent | null>(null);
  useEffect(() => onGrape(setGrapeToast), []);
  const [consultOpen, setConsultOpen] = useState<{ seg: 'consult' | 'market' | 'community'; library?: boolean; sales?: boolean; nonce: number } | null>(null);
  // 다른 화면에서 '마켓 보기' 등으로 이동 요청 (예: 학교 분석의 추천 자료)
  useEffect(() => { const h = (e: Event) => { const to = (e as CustomEvent<{ to?: string }>).detail?.to; if (to === 'market') { setConsultOpen({ seg: 'market', nonce: Date.now() }); setTab('consult'); } if (to === 'sales') { setConsultOpen({ seg: 'market', sales: true, nonce: Date.now() }); setTab('consult'); } if (to === 'consult') { setConsultOpen({ seg: 'consult', nonce: Date.now() }); setTab('consult'); } if (to === 'profile') setShowProfile(true); if (to === 'vocab-pack') { setVocabNav(n => n + 1); goLearn('word'); } }; window.addEventListener('kkojib:go', h); return () => window.removeEventListener('kkojib:go', h); }, []);
  // 방문한 학습 뷰·상담은 언마운트하지 않고 숨김만 → AI 생성(문제/단어 등)이 이동해도 계속 진행/보존됨
  const [learnMounted, setLearnMounted] = useState<Set<LearnView>>(() => new Set<LearnView>());
  const [consultMounted, setConsultMounted] = useState(false);
  useEffect(() => { if (tab === 'learn' && learnView !== 'hub') setLearnMounted(m => (m.has(learnView) ? m : new Set(m).add(learnView))); }, [tab, learnView]);
  useEffect(() => { if (tab === 'consult') setConsultMounted(true); }, [tab]);
  const lShow = (v: LearnView): CSSProperties => (tab === 'learn' && learnView === v ? {} : { display: 'none' });
  const [examStart, setExamStart] = useState<{ school: string; year: string; nonce: number } | null>(null);
  const goLearn = useCallback((v: LearnView) => { setLearnView(v); setTab('learn'); }, []);
  useEffect(() => {
    if (!goIntent) return;
    if (goIntent === 'exam' || goIntent === 'word') { goLearn(goIntent); return; }
    setConsultOpen({ seg: goIntent === 'consult' ? 'consult' : 'market', nonce: Date.now() }); setTab('consult');
  }, [goIntent, goLearn]);
  const [reviewReq, setReviewReq] = useState(0);
  const [targetReq, setTargetReq] = useState(0);
  const openReview = useCallback(() => { setReviewReq(Date.now()); setTab('home'); }, []);
  const onGoHome = useCallback((t: 'write' | 'notes' | 'list' | 'memo' | 'board' | 'plan' | 'profile' | 'target') => {
    if (t === 'target') { setTargetReq(n => n + 1); setTab('plan'); return; }
    if (t === 'plan') { setTab('plan'); return; }
    if (t === 'profile') { setShowProfile(true); return; }
    if (t === 'write') { goLearn('note'); return; }
    if (t === 'notes') { setNoteCollectNonce(n => n + 1); goLearn('note'); return; }
    goLearn(t === 'list' ? 'exam' : t === 'memo' ? 'word' : 'board');
  }, [goLearn]);

  const openNoti = useCallback(async (t: NotiTarget) => {
    if (t.type === 'message') { setConsultChatNonce(n => n + 1); setTab('consult'); return; }
    if (t.type === 'market_transfer') { setOpsOpen('transfers'); return; }
    if (t.type === 'market_review') { setOpsOpen('review'); return; }
    if (t.type === 'consult_transfer') { setOpsOpen('consult'); return; }
    if (t.type === 'mentor_verify' && (t.message || '').startsWith('[합격자 인증 요청]')) { setOpsOpen('verify'); return; }
    if (t.type.startsWith('market')) { setMarketNonce(n => n + 1); setTab('consult'); return; }
    if (t.type === 'review_remind') { openReview(); return; }
    if (t.type.startsWith('mentor') || t.type.startsWith('consult')) { setConsultOpen({ seg: 'consult', nonce: Date.now() }); setTab('consult'); return; }
    if (!t.postId) return;
    if (t.type === 'note_comment') {
      setNoteFocusId(t.postId);
      setLearnView('note'); setTab('learn');
      return;
    }
    // 게시판(질문) 댓글 알림 → 학습 질문게시판으로 이동
    setBoardFocusId(t.postId);
    setLearnView('board');
    setTab('learn');
  }, [openReview]);

  const onProfileGo = useCallback((g: ProfileGo) => {
    if (g === 'report') { goLearn('status'); return; }
    if (g === 'learn') { setLearnView('hub'); setTab('learn'); return; }
    if (g === 'plan') { setTab('plan'); return; }
    setConsultOpen({ seg: g === 'consult' ? 'consult' : g === 'community' ? 'community' : 'market', library: g === 'library', nonce: Date.now() });
    setTab('consult');
  }, [goLearn]);

  const loadNotes = useCallback(async () => {
    if (!session) return;
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false });
    if (!error && data) setNotes(data as Note[]);
    setLoading(false);
  }, [session]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const initial = (profile?.name || '?').trim().slice(0, 1);
  const avatar = (
    <button onClick={() => setShowMyPage(true)} aria-label="프로필"
      className="size-touch rounded-full bg-primary-600 text-white text-section font-bold flex items-center justify-center shrink-0">{initial}</button>
  );
  const homeRight = (<div className="flex items-center gap-2 shrink-0"><NotificationBell onNavigate={openNoti} />{avatar}</div>);
  const inLearnSub = tab === 'learn' && learnView !== 'hub';
  const showTopBar = tab !== 'home' && !subHeaderShown;
  useEffect(() => { scrollAppTop(); }, [tab, learnView]);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = document.querySelector('.kk-app-content');
    const motion = el?.animate?.([{ opacity: .8 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    return () => motion?.cancel();
  }, [tab]);
  return (
    <div className={`kk-app-content ${tab !== 'home' && !showTopBar ? 'pt-4' : 'pt-0'}`}>
      {/* 상단 바 (피그마 v2): 홈은 인사말 옆에 알림·프로필, 다른 탭은 큰 제목 + 프로필, 학습 하위 화면은 ‹ 뒤로 */}
      {showTopBar && (
        <header className="kk-header mb-3">
          {inLearnSub ? (
            <button onClick={() => setLearnView('hub')} className="inline-flex min-h-touch min-w-0 items-center gap-1 text-neutral-900">
              <ChevronLeft size={24} className="shrink-0" /><span className="kk-header-title">{LEARN_TITLE[learnView] || '학습'}</span>
            </button>
          ) : (
            <h1 className="kk-header-title">{TABS.find((t) => t.id === tab)?.label}</h1>
          )}
          <span className="ml-auto">{avatar}</span>
        </header>
      )}

      {showMyPage && <ProfilePage notes={notes} onClose={() => setShowMyPage(false)} onEdit={() => setShowProfile(true)} onGo={onProfileGo} onOpenPoints={() => { setShowMyPage(false); setShowGrapes(true); }} />}
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
      {showGrapes && <GrapePoints onClose={() => setShowGrapes(false)} />}
      {opsOpen && <OperatorTools initial={opsOpen} onClose={() => setOpsOpen(null)} />}
      {grapeToast && <GrapeToast total={grapeToast.total} reason={grapeToast.reason} onClose={() => setGrapeToast(null)} onHistory={() => { setGrapeToast(null); setShowGrapes(true); }} />}

      {!profile?.group_code && (
        <button
          onClick={() => setShowProfile(true)}
          className="w-full flex items-center justify-between gap-2 rounded-card bg-paper px-4 py-3 mb-3 text-left"
        >
          <span className="text-micro font-medium text-neutral-600">아직 연결된 스터디그룹이 없어요. 그룹장에게 받은 스터디그룹 코드를 입력해 주세요</span>
          <span className="text-micro font-bold text-primary-600 shrink-0">추가</span>
        </button>
      )}

      {tab === 'home' && <HomeTab onGo={onGoHome} notes={notes} right={homeRight} onOpenPoints={() => setShowGrapes(true)} openReview={reviewReq} />}

      {tab === 'plan' && <PlanTab targetReq={targetReq} onTargetOpened={() => setTargetReq(0)} notes={notes} onOpenReview={openReview} onOpenExam={(title) => { const m = (title || '').match(/^(.+?)\s+(\d{4})\s+기출/); if (m) setExamStart({ school: m[1], year: m[2], nonce: Date.now() }); goLearn('exam'); }} />}

      {/* 학습 섹션 — 단어·구문·문법·기출·질문 (방문 뷰는 숨김 유지로 AI 생성 보존) */}
      {tab === 'learn' && learnView === 'hub' && <LearnHub onOpen={goLearn} notes={notes} />}
      {loading && tab === 'learn' && learnView !== 'hub' && <LoadingCards />}
      {!loading && session && learnMounted.has('note') && (
        <div style={lShow('note')}><NoteHub active={tab === 'learn' && learnView === 'note'} onGoReview={() => goLearn('review')} onFinished={() => setLearnView('hub')} userId={session.user.id} notes={notes} onRefresh={loadNotes} focusId={tab === 'learn' && learnView === 'note' ? noteFocusId : undefined} collectNonce={noteCollectNonce} /></div>
      )}
      {!loading && learnMounted.has('review') && (
        <div style={lShow('review')}><ReviewNote notes={notes} onRefresh={loadNotes} /></div>
      )}
      {learnMounted.has('formula') && (
        <div style={lShow('formula')}><FormulaBook /></div>
      )}
      {tab === 'learn' && learnView === 'status' && <LearnStatus notes={notes} />}
      {!loading && learnMounted.has('word') && (
        <div style={lShow('word')}><VocabHub notes={notes} onGoWrite={() => goLearn('note')} initialView={vocabNav ? 'pack' : 'mine'} navNonce={vocabNav} /></div>
      )}
      {learnMounted.has('syntax') && (
        <div style={lShow('syntax')}><SentenceBook /></div>
      )}
      {learnMounted.has('grammar') && (
        <div style={lShow('grammar')}><GrammarBook /></div>
      )}
      {!loading && learnMounted.has('exam') && (
        <div style={lShow('exam')}><CustomLearnTab startWith={examStart} /></div>
      )}
      {learnMounted.has('board') && (
        <div style={lShow('board')}><Board focusId={learnView === 'board' ? boardFocusId : undefined} /></div>
      )}

      {/* 상담 섹션 — 멘토 상담 + 채팅 상담(채팅상담 신청 시 대화) */}
      {consultMounted && (
        <div style={{ display: tab === 'consult' ? undefined : 'none' }}>
          <ConsultHub chatNonce={consultChatNonce} marketNonce={marketNonce} open={consultOpen} openItem={deepItem} />
        </div>
      )}

      {/* 하단 탭바 — 진짜 앱 느낌의 아이콘 내비게이션 */}
      <nav className="kk-tabbar" aria-label="하단 메뉴">
        <div className="max-w-[660px] mx-auto px-2 flex">
          {TABS.map(t => {
            const on = tab === t.id;
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => { if (on && t.id === 'learn') setLearnView('hub'); if (on) scrollAppTop(); setTab(t.id); }} className="kk-tab" aria-label={t.label} aria-current={on ? 'page' : undefined}>
                <span className="kk-tab-mark">
                  <Icon size={20} strokeWidth={on ? 2.4 : 1.8} />
                </span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function ProfileRetry() {
  const { session, refreshProfile, signOut } = useAuth();
  return (
    <div className="min-h-screen bg-primary-100 flex items-center justify-center px-5">
      <div className="text-center max-w-sm">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-primary-100 text-primary-800 text-screen font-bold mb-3">
          !
        </div>
        <h2 className="text-body font-bold text-neutral-800 mb-1">프로필을 불러오지 못했어요</h2>
        <p className="text-caption text-neutral-600 mb-4 leading-relaxed">
          가입 처리가 아직 끝나지 않았을 수 있어요. 잠시 후 다시 시도해 주세요.
        </p>
        <div className="flex gap-2">
          <button
            onClick={refreshProfile}
            className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 transition-colors"
          >
            다시 시도
          </button>
          <button
            onClick={signOut}
            className="flex-1 py-2.5 rounded-xl bg-paper text-neutral-600 border border-line text-caption font-bold hover:bg-primary-100 transition-colors"
          >
            다시 로그인
          </button>
        </div>
        <p className="text-micro text-neutral-500 mt-3 break-all">{session?.user?.email}</p>
      </div>
    </div>
  );
}

function Shell() {
  const { session, profile, loading, profileMissing, needsCompletion } = useAuth();
  // 비로그인 마켓: ?item=·?order= 는 바로 그 자료 화면, ?market 은 자료 목록 둘러보기(로그인 없이 무료 받기·계좌이체 구매)
  const [guestLink] = useState(() => { try { const q = new URLSearchParams(window.location.search); return !!(q.get('item') || (q.get('order') && q.get('code')) || q.has('market')); } catch { return false; } });
  const [showAuth, setShowAuth] = useState(false);
  const [authInitial, setAuthInitial] = useState<'login' | 'signup'>('login');
  const [mentorIntent, setMentorIntent] = useState<boolean>(() => { try { return (JSON.parse(sessionStorage.getItem('oauth_pending_profile') || 'null') as { role?: string } | null)?.role === 'mentor'; } catch { return false; } });
  const [onbDone, setOnbDone] = useState<boolean>(() => { try { return localStorage.getItem('kkojib_onb_done') === '1'; } catch { return false; } });
  useEffect(() => { if (session && profile) { recordSourceOnce(); if (arrivedViaLink()) trackVisit(); } }, [session, profile]);

  if (loading) {
    return (
      <div className="min-h-dvh bg-primary-50 flex flex-col items-center justify-center gap-4" role="status" aria-live="polite">
        <span className="animate-pulse"><LogoMark size={62} /></span>
        <p className="text-caption text-neutral-600">불러오는 중…</p>
      </div>
    );
  }

  if (!session) {
    if (showAuth) return <AuthScreen initial={authInitial} onBack={() => setShowAuth(false)} />;
    if (guestLink) return <GuestMarket onLogin={() => { setAuthInitial('login'); setShowAuth(true); }} onSignup={() => { setAuthInitial('signup'); setShowAuth(true); }} />;
    // 로그인 전 입구 = 피그마 WF39 온보딩 환영(LandingPage). 레벨테스트 미끼 없음.
    return <LandingPage
      onStart={() => { setAuthInitial('signup'); setShowAuth(true); }}
      onLogin={() => { setAuthInitial('login'); setShowAuth(true); }} />;
  }
  if (needsCompletion) return <CompleteProfileScreen />;
  if (!profile) {
    if (profileMissing) return <ProfileRetry />;
    return (
      <div className="min-h-screen bg-primary-100 flex items-center justify-center">
        <p className="text-caption text-neutral-500">프로필 불러오는 중...</p>
      </div>
    );
  }
  // 구글로 가입하면서 '합격자'를 골랐는데 준비생 계정으로 만들어진 경우 → 합격자 인증부터 (승인되면 멘토 계정으로 바뀌어요)
  if (profile.role !== 'mentor' && mentorIntent) {
    const done = () => { try { sessionStorage.removeItem('oauth_pending_profile'); } catch { /* ignore */ } setMentorIntent(false); };
    return <MentorApply onClose={done} />;
  }
  // 학생 첫 진입 온보딩(피그마 WF40~42) — 학습형태 미설정 & 아직 안 끝냈을 때만 1회.
  if (profile.role !== 'mentor' && !onbDone && !(profile as unknown as { study_mode?: string | null }).study_mode) {
    const finish = () => { try { localStorage.setItem('kkojib_onb_done', '1'); } catch { /* ignore */ } setOnbDone(true); };
    return <OnboardingWizard onDone={finish} />;
  }
  // 합격자 멘토도 멘티와 같은 화면(홈·학습·플랜·멘토)을 써요. 다른 점은 멘토 탭: 상담 = 멘토 홈(내 스터디그룹 포함), 커뮤니티 = 멘토 커뮤니티 열림 (피그마 M10~M12)
  return (
    <div className="min-h-screen bg-canvas">
      <StudentApp />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AdsController />
      <Shell />
      <OfflineGate />
      <Toaster />
    </AuthProvider>
  );
}
