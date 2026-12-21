import { scrollAppTop } from '@/lib/appViewport';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import { myBookmarkIds, setBookmark, bookmarkCounts } from '@/lib/bookmarks';
import { Bookmark, ChevronLeft, MoreHorizontal, MessageCircle, Heart, PenLine, Lock, Check, Trash2 } from 'lucide-react';
import { CommentThread } from '@/components/CommentThread';
import { Reactions } from '@/components/Reactions';
import { ReportSheet } from '@/components/ReportSheet';
import { ActionDock, AppButton } from '@/components/CommonControls';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { MentorStudy } from '@/components/MentorStudy';
import { blockedIds, syncBlocks } from '@/lib/moderation';
import { SubHeader } from '@/components/SubHeader';
import { LoadingCards } from '@/components/LoadingCards';
import { MentorApply } from '@/components/MentorMode';
import { useVerifiedBadge } from '@/components/ConsultShared';

// 피그마 v2 · 멘토 탭 > 커뮤니티 (props 없음, ConsultHub 의 '커뮤니티' 세그먼트에서 열려요)
//  - 멘티 커뮤니티(함께): 준비생 + 합격 선배가 같이 쓰는 게시판. 목표 학교·학과 기준으로 나뉘어요(멘토도 목표 학교로 골라 들어가요).
//      WF 커뮤니티 입장(662:3297) → WF 커뮤니티 · 함께(646:1896) → WF 게시글 상세(662:1960)
//  - 멘토 커뮤니티(합격자 라운지): profiles.role = 'mentor'(가입 때 합격 학교·학과 인증)만. 준비생은 잠금 화면.
//      WF 커뮤니티 · 합격자 라운지(668:5864) / WF 합격자 라운지 · 잠금(668:6003)
// 저장: 기존 board_posts 재사용
//   board_type = 'community'(함께) | 'lounge'(라운지), topic = 말머리, source = 학교(함께) 또는 작성자 학교·학과(라운지),
//   area = 작성자 구분('합격 선배' | '준비생'), body = 제목 + 줄바꿈 + 본문. 공지는 is_notice 대신 topic='공지사항'(운영진만).
// 다른 그룹 사람끼리 보려면 supabase/migrations/20261206000000_community_boards.sql 적용이 필요해요.
// 적용 전에는 기존 그룹 RLS 그대로라 같은 그룹 글만 보이고, 오류가 나면 빈 화면으로 처리해요.

const TOGETHER_CATS = ['합격후기', '면접', 'Q&A', '스터디', '오프라인 모임'] as const;
const LOUNGE_CATS = ['상담 노하우', '자료 판매', '편입 선배', '공지사항'] as const;
const SAVED = '저장한 글';
const ENTRY_KEY = 'kkojib_community_entry_v1';
const RULES = ['기출 원문·유료 자료 무단 공유 금지', '학교·개인 비방 금지', '선배 연락처 요청은 상담으로'];

type Kind = 'together' | 'lounge';
type Entry = { school: string; dept: string; interests: string[] };
interface CPost {
  id: string; author_id: string; author_name: string; topic: string; area: string;
  source: string; body: string; created_at: string; recruit_status?: 'open' | 'closed' | null;
}
type Stat = { comments: number; likes: number };

// '한양대학교' / '한양대 ' → '한양대' (멘토 가입 학교 목록과 같은 표기로 맞춰요)
function normalizeSchool(s: string) {
  return (s || '').replace(/\s+/g, '').replace(/대학교$/, '대').replace(/학교$/, '');
}
function splitList(s?: string | null) {
  return (s || '').split(/[,/·]/).map(x => x.trim()).filter(Boolean);
}
function readEntry(uid?: string): Entry | null {
  try { const raw = localStorage.getItem(`${ENTRY_KEY}:${uid || ''}`); return raw ? JSON.parse(raw) as Entry : null; } catch { return null; }
}
function saveEntry(uid: string | undefined, e: Entry) {
  try { localStorage.setItem(`${ENTRY_KEY}:${uid || ''}`, JSON.stringify(e)); } catch { /* ignore */ }
}
function splitBody(body: string) {
  const [first, ...rest] = (body || '').split('\n');
  return { title: first.trim() || '(제목 없음)', content: rest.join('\n').trim() };
}
function ago(ts: string) {
  const diff = (Date.now() - new Date(ts).getTime()) / 1000;
  if (diff < 60) return '방금';
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  const days = Math.floor(diff / 86400);
  if (days === 1) return '어제';
  if (days < 7) return `${days}일 전`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
const CAT_CLS: Record<string, string> = {
  '합격후기': 'bg-primary-100 text-primary-600',
  '면접': 'bg-primary-100 text-primary-600',
  'Q&A': 'bg-primary-100 text-primary-600',
};
const catCls = (c: string) => CAT_CLS[c] || 'bg-primary-100 text-primary-600';
const chipCls = (on: boolean) => `shrink-0 text-caption font-bold px-3.5 py-1.5 rounded-full ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`;
const fieldCls = 'w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 outline-none border border-transparent focus:border-primary-400';
const mainBtn = 'w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold';

function BackBar({ label, onBack, right }: { label: string; onBack: () => void; right?: ReactNode }) {
  return <SubHeader title={label} onBack={onBack} right={right} className="mt-1 mb-3" />;
}

function Segment({ value, onChange }: { value: Kind; onChange: (k: Kind) => void }) {
  return (
    <div className="flex rounded-control bg-primary-200 p-1 mb-3">
      {([['together', '멘티 커뮤니티'], ['lounge', '멘토 커뮤니티']] as [Kind, string][]).map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`flex-1 py-2 rounded-control text-body font-bold ${value === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
      ))}
    </div>
  );
}

// 글 목록 + 댓글 수 + 공감 수를 한 번에 불러와요 (테이블·정책이 없거나 오류면 빈 목록)
function useCommunityPosts(kind: Kind, school: string, enabled: boolean) {
  const [posts, setPosts] = useState<CPost[]>([]);
  const [stats, setStats] = useState<Record<string, Stat>>({});
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!enabled) { setPosts([]); setLoading(false); return; }
    setLoading(true);
    let q = supabase.from('board_posts')
      .select('id, author_id, author_name, topic, area, source, body, created_at, recruit_status')
      .eq('board_type', kind === 'together' ? 'community' : 'lounge')
      .order('created_at', { ascending: false })
      .limit(100);
    if (kind === 'together' && school) q = q.eq('source', school); // 학교가 비어 있으면(멘토 '전체 학교') 모든 학교 글
    const { data, error } = await q;
    const rows = error ? [] : ((data || []) as CPost[]);
    setPosts(rows);
    setLoading(false);
    const ids = rows.map(r => r.id);
    if (!ids.length) { setStats({}); return; }
    const [{ data: cs }, { data: rs }] = await Promise.all([
      supabase.from('board_comments').select('post_id').in('post_id', ids),
      supabase.from('reactions').select('target_id').eq('target_type', 'board_post').in('target_id', ids),
    ]);
    const st: Record<string, Stat> = {};
    for (const id of ids) st[id] = { comments: 0, likes: 0 };
    for (const c of (cs || []) as { post_id: string }[]) if (st[c.post_id]) st[c.post_id].comments++;
    for (const r of (rs || []) as { target_id: string }[]) if (st[r.target_id]) st[r.target_id].likes++;
    setStats(st);
  }, [kind, school, enabled]);
  useEffect(() => { load(); }, [load]);
  return { posts, stats, loading, reload: load };
}

function useMemberCount(kind: Kind, school: string) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.resolve(supabase.rpc('community_member_count', { p_kind: kind, p_school: kind === 'together' ? school : null }))
      .then(({ data, error }) => { if (alive) setN(error || typeof data !== 'number' ? null : data); }, () => { if (alive) setN(null); });
    return () => { alive = false; };
  }, [kind, school]);
  return n;
}

function RecruitBadge({ status }: { status?: 'open' | 'closed' | null }) {
  if (!status) return null;
  return <span className={`inline-block text-micro font-bold px-2 py-1 rounded-lg ${status === 'open' ? 'bg-success-soft text-success' : 'bg-neutral-200 text-neutral-500'}`}>{status === 'open' ? '모집 중' : '모집 마감'}</span>;
}

export function Community({ open }: { open?: { kind: Kind; nonce: number } | null } = {}) {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  const uid = profile?.id;
  const [seg, setSeg] = useState<Kind>(open?.kind ?? 'together');
  useEffect(() => { if (open) { setSeg(open.kind); setOpenId(null); setWriting(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [entry, setEntry] = useState<Entry | null>(() => readEntry(uid));
  const [editEntry, setEditEntry] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [isOperator, setIsOperator] = useState(false);
  const [, setBlockTick] = useState(0);
  useEffect(() => { setEntry(readEntry(uid)); }, [uid]);
  useEffect(() => { syncBlocks().then(() => setBlockTick(t => t + 1)); }, []);
  useEffect(() => {
    if (!uid) return;
    supabase.from('profiles').select('is_operator').eq('id', uid).maybeSingle()
      .then(({ data }) => setIsOperator(!!(data as { is_operator?: boolean } | null)?.is_operator), () => {});
  }, [uid]);
  useEffect(() => { scrollAppTop(); }, [openId, writing, seg]);

  // 멘토(합격자)는 입장 화면 없이 바로 들어가요. 합격 학교가 있으면 그 학교, 없으면 전체 학교 글을 보여 줘요.
  const mentorEntry = useMemo<Entry | null>(() => (isMentor ? { school: normalizeSchool(profile?.school || ''), dept: '', interests: [] } : null), [isMentor, profile?.school]);
  const cur = entry ?? mentorEntry;
  const school = cur ? normalizeSchool(cur.school) : '';
  const allSchools = isMentor && !!cur && !school;
  const canLounge = isMentor || isOperator; // 멘토 커뮤니티: 멘토 + 운영진
  const enabled = seg === 'together' ? (!!school || allSchools) : canLounge;
  const { posts, stats, loading, reload } = useCommunityPosts(seg, school, enabled);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  useEffect(() => { if (uid && !openId) myBookmarkIds(uid, 'post').then(ids => setSavedIds(new Set(ids))); }, [uid, openId]);
  const blocked = blockedIds();
  const visible = posts.filter(p => !blocked.has(p.author_id));
  const switchSeg = (k: Kind) => { setSeg(k); setOpenId(null); setWriting(false); };

  // ── 게시글 상세 ──
  const opened = openId ? visible.find(p => p.id === openId) : null;
  if (opened) {
    return <PostDetail kind={seg} post={opened} schoolLabel={seg === 'together' ? (school || opened.source) : ''} commentCount={stats[opened.id]?.comments ?? 0}
      onBack={() => { setOpenId(null); reload(); }} onRemoved={() => { setOpenId(null); reload(); }} />;
  }
  // ── 글쓰기 ──
  if (writing) {
    return <WriteForm kind={seg} school={school} isOperator={isOperator}
      onCancel={() => setWriting(false)} onDone={() => { setWriting(false); reload(); }} />;
  }

  return (
    <div>
      <Segment value={seg} onChange={switchSeg} />
      {seg === 'together' ? (
        !cur || editEntry ? (
          <EntryForm initial={cur} onDone={(e) => { saveEntry(uid, e); setEntry(e); setEditEntry(false); }} onCancel={cur ? () => setEditEntry(false) : undefined} />
        ) : (
          <TogetherList school={school} dept={cur.dept} interests={cur.interests} allSchools={allSchools} posts={visible} stats={stats} loading={loading} savedIds={savedIds}
            onOpen={setOpenId} onWrite={() => setWriting(true)} onChangeSchool={() => setEditEntry(true)} />
        )
      ) : canLounge ? (
        <LoungeList posts={visible} stats={stats} loading={loading} savedIds={savedIds} onOpen={setOpenId} onWrite={() => setWriting(true)} />
      ) : (
        <LoungeLocked onGoTogether={() => switchSeg('together')} />
      )}
    </div>
  );
}

// WF 커뮤니티 입장 (함께): 목표 학교 · 관심 글 · 커뮤니티 약속. 고른 값은 이 기기에 저장해요.
function EntryForm({ initial, onDone, onCancel }: { initial: Entry | null; onDone: (e: Entry) => void; onCancel?: () => void }) {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  // 멘티 커뮤니티는 목표 학교·학과 기준이에요 (멘토도 같아요). 멘토는 합격 학교를 골라 들어갈 수 있게 칩으로만 보여 줘요.
  const targets = useMemo(() => [...new Set(splitList(profile?.target_school).map(normalizeSchool).filter(Boolean))], [profile?.target_school]);
  const suggestions = useMemo(() => {
    const extra = isMentor && profile?.school ? [normalizeSchool(profile.school)] : [];
    return [...new Set([...targets, ...extra].filter(Boolean))];
  }, [targets, isMentor, profile?.school]);
  const [school, setSchool] = useState(initial ? initial.school : (targets[0] || ''));
  const [dept, setDept] = useState(initial?.dept || splitList(profile?.target_dept)[0] || '');
  const [interests, setInterests] = useState<string[]>(initial?.interests || []);
  const [agreed, setAgreed] = useState(!!initial || isMentor);
  const toggle = (c: string) => setInterests(v => v.includes(c) ? v.filter(x => x !== c) : [...v, c]);
  // 멘토는 학교를 비워 두면 전체 학교 글을 봐요. 약속 체크도 따로 받지 않아요(합격 인증 회원).
  const ok = isMentor || (!!normalizeSchool(school) && agreed);
  return (
    <div className="pb-4">
      {onCancel && <BackBar label="커뮤니티" onBack={onCancel} />}
      <p className="text-caption font-bold text-neutral-600 mt-2 mb-2">{isMentor ? '볼 학교 · 학과' : '목표 학교 · 학과'}</p>
      {(isMentor || suggestions.length > (school ? 1 : 0)) && (
        <div className="flex gap-1.5 flex-wrap mb-2">
          {isMentor && <button onClick={() => setSchool('')} className={chipCls(!normalizeSchool(school))}>전체 학교</button>}
          {suggestions.map(s => <button key={s} onClick={() => setSchool(s)} className={chipCls(normalizeSchool(school) === s)}>{s}</button>)}
        </div>
      )}
      <input aria-label={isMentor ? '볼 학교' : '목표 학교'} value={school} onChange={e => setSchool(e.target.value)} placeholder={isMentor ? '학교 (비워 두면 전체 학교)' : '학교 (예: 한양대)'} className={fieldCls} />
      <input aria-label="목표 학과" value={dept} onChange={e => setDept(e.target.value)} placeholder="학과 (선택)" className={`${fieldCls} mt-2`} />

      <p className="text-section font-bold text-neutral-900 mt-5 mb-2">관심 있는 글</p>
      <div className="flex gap-2 flex-wrap">
        {TOGETHER_CATS.map(c => (
          <button key={c} onClick={() => toggle(c)}
            className={`text-caption font-bold px-3.5 py-1.5 rounded-full ${interests.includes(c) ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{c}</button>
        ))}
      </div>

      <div className="rounded-card bg-paper p-4 mt-5">
        <p className="text-body font-bold text-neutral-800">커뮤니티 약속</p>
        {RULES.map(r => <p key={r} className="text-caption text-neutral-600 mt-1">· {r}</p>)}
      </div>
      {!isMentor && (
        <button onClick={() => setAgreed(v => !v)} className="w-full mt-3 flex items-center gap-2.5 rounded-card bg-paper px-4 py-3.5 text-left">
          <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${agreed ? 'bg-primary-600' : 'border-[1.6px] border-primary-200'}`}>{agreed && <Check size={14} className="text-white" strokeWidth={3} />}</span>
          <span className="text-body font-bold text-neutral-800">약속을 지킬게요</span>
        </button>
      )}
      <button disabled={!ok} onClick={() => onDone({ school: normalizeSchool(school), dept: dept.trim(), interests })} className={`${mainBtn} mt-5 disabled:opacity-40`}>
        커뮤니티 입장하기
      </button>
    </div>
  );
}

function Meta({ p, s }: { p: CPost; s?: Stat }) {
  return (
    <p className="flex items-center gap-2 text-micro text-neutral-600 mt-1.5">
      <span className="truncate">{p.author_name || '탈퇴한 회원'}{p.area ? ` · ${p.area}` : ''}</span>
      <span className="inline-flex items-center gap-0.5 shrink-0"><MessageCircle size={12} /> {s?.comments ?? 0}</span>
      {p.topic === '스터디' && <RecruitBadge status={p.recruit_status} />}
      {(s?.likes ?? 0) > 0 && <span className="inline-flex items-center gap-0.5 shrink-0"><Heart size={12} /> {s?.likes}</span>}
      <span className="shrink-0 ml-auto text-neutral-500">{ago(p.created_at)}</span>
    </p>
  );
}

function WriteBtn({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="shrink-0 inline-flex items-center gap-1 text-caption font-bold px-3 py-1.5 rounded-control bg-primary-600 text-white">
      <PenLine size={14} /> 글쓰기
    </button>
  );
}

// WF 커뮤니티 · 함께 (준비생 + 합격자)
function TogetherList({ school, dept, interests, allSchools, posts, stats, loading, savedIds, onOpen, onWrite, onChangeSchool }: {
  school: string; dept: string; interests: string[]; allSchools?: boolean; posts: CPost[]; stats: Record<string, Stat>; loading: boolean; savedIds: Set<string>;
  onOpen: (id: string) => void; onWrite: () => void; onChangeSchool: () => void;
}) {
  const [cat, setCat] = useState<string>('all');
  // 입장할 때 고른 '관심 있는 글'을 앞쪽에 보여줘요
  const cats = [...TOGETHER_CATS].sort((a, b) => Number(interests.includes(b)) - Number(interests.includes(a)));
  const list = cat === 'all' ? posts : cat === SAVED ? posts.filter(p => savedIds.has(p.id)) : posts.filter(p => p.topic === cat);
  const memberN = useMemberCount('together', school);
  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-1 py-1">
        <div className="min-w-0">
          <p className="text-body font-bold text-neutral-800 truncate">{allSchools ? '전체 학교' : `${school}${dept ? ` ${dept}` : ''}`} · 멘티 커뮤니티</p>
          {!allSchools && memberN !== null && <p className="text-micro text-neutral-500 mt-0.5">멤버 {memberN.toLocaleString()}명</p>}
        </div>
        <button onClick={onChangeSchool} className="shrink-0 text-caption font-bold text-primary-600 py-2">{allSchools ? '학교 고르기' : '학교 바꾸기'}</button>
      </div>
      <div className="flex items-center gap-2 mt-3">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 flex-1 min-w-0">
          {(['all', ...cats, SAVED] as string[]).map(c => <button key={c} onClick={() => setCat(c)} className={chipCls(cat === c)}>{c === 'all' ? '전체' : c}</button>)}
        </div>
        <WriteBtn onClick={onWrite} />
      </div>
      {loading ? (
        <LoadingCards />
      ) : list.length === 0 ? (
        <EmptyState title={cat === SAVED ? '저장한 글이 없어요' : '아직 올라온 글이 없어요'} desc={cat === SAVED ? '글에서 저장을 누르면 여기에 모여요.' : `${allSchools ? '' : `${school} `}준비생과 합격 선배가 함께 쓰는 곳이에요. 첫 글을 올려 보세요.`} />
      ) : (
        <div className="rounded-card bg-paper mt-3 overflow-hidden">
          {list.map((p, i) => (
            <button key={p.id} onClick={() => onOpen(p.id)} className={`block w-full text-left px-4 py-4 ${i < list.length - 1 ? 'border-b border-line' : ''}`}>
              <span className={`inline-block text-micro font-bold px-2 py-1 rounded-lg ${catCls(p.topic)}`}>{p.topic || '자유'}</span>
              {allSchools && p.source && <span className="ml-1.5 text-micro font-bold text-neutral-500">{p.source}</span>}
              <p className="text-section font-bold text-neutral-900 mt-2 leading-snug line-clamp-2">{splitBody(p.body).title}</p>
              <Meta p={p} s={stats[p.id]} />
            </button>
          ))}
        </div>
      )}
      {/* 스터디 말머리에서는 기존 스터디 모집(study_proposals)도 같이 보여줘요 */}
      {cat === '스터디' && (
        <div className="rounded-card bg-paper p-4 mt-4">
          <MentorStudy />
        </div>
      )}
    </div>
  );
}

// WF 커뮤니티 · 합격자 라운지 (멘토 전용)
function LoungeList({ posts, stats, loading, savedIds, onOpen, onWrite }: {
  posts: CPost[]; stats: Record<string, Stat>; loading: boolean; savedIds: Set<string>; onOpen: (id: string) => void; onWrite: () => void;
}) {
  const [cat, setCat] = useState<string>('all');
  const notices = posts.filter(p => p.topic === '공지사항');
  const rest = posts.filter(p => p.topic !== '공지사항');
  const memberN = useMemberCount('lounge', '');
  const list = cat === 'all' ? [...notices, ...rest] : cat === SAVED ? posts.filter(p => savedIds.has(p.id)) : posts.filter(p => p.topic === cat);
  return (
    <div>
      <div className="px-1 py-1">
        <p className="text-body font-bold text-neutral-800">멘토 커뮤니티</p>
        <p className="text-micro text-neutral-500 mt-0.5">합격·재학 인증 회원만{memberN !== null ? ` · 멤버 ${memberN.toLocaleString()}명` : ''}</p>
      </div>
      <div className="flex items-start gap-2 mt-3">
        <div className="flex gap-1.5 flex-wrap flex-1">
          {(['all', ...LOUNGE_CATS, SAVED] as string[]).map(c => <button key={c} onClick={() => setCat(c)} className={chipCls(cat === c)}>{c === 'all' ? '전체' : c}</button>)}
        </div>
        <WriteBtn onClick={onWrite} />
      </div>
      {loading ? (
        <LoadingCards />
      ) : list.length === 0 ? (
        <EmptyState title={cat === SAVED ? '저장한 글이 없어요' : '아직 올라온 글이 없어요'} desc={cat === SAVED ? '글에서 저장을 누르면 여기에 모여요.' : '상담 노하우, 자료 만들기, 학교 생활 이야기를 나눠 보세요.'} />
      ) : (
        <div className="rounded-card bg-paper mt-3 divide-y divide-line overflow-hidden">
          {list.map(p => {
            const { title } = splitBody(p.body);
            const s = stats[p.id];
            const notice = p.topic === '공지사항';
            const meta = [notice ? '' : p.topic, `${p.author_name || '탈퇴한 회원'}${p.source ? ` (${p.source})` : ''}`, s?.likes ? `좋아요 ${s.likes}` : '', s?.comments ? `댓글 ${s.comments}` : '', ago(p.created_at)];
            return (
              <button key={p.id} onClick={() => onOpen(p.id)} className="flex items-start gap-2 w-full text-left px-4 py-3.5">
                <span className="flex-1 min-w-0">
                  <span className="block text-section font-bold text-neutral-900 truncate">{notice ? `[공지] ${title}` : title}</span>
                  <span className="block text-caption text-neutral-600 mt-0.5 truncate">{meta.filter(Boolean).join(' · ')}</span>
                </span>
                {notice && <span className="shrink-0 text-micro font-bold px-2 py-1 rounded-lg bg-primary-100 text-primary-600">공지</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// WF 합격자 라운지 · 잠금 (준비생). '인증하러 가기'는 합격자 멘토 인증(MentorApply) 화면으로 연결해요.
function LoungeLocked({ onGoTogether }: { onGoTogether: () => void }) {
  const [apply, setApply] = useState(false);
  return (
    <div>
      <div className="rounded-card bg-paper px-4 py-10">
        <span className="w-10 h-10 rounded-control bg-primary-100 text-primary-600 flex items-center justify-center"><Lock size={20} strokeWidth={1.8} /></span>
        <p className="text-section font-bold text-neutral-900 mt-3">합격·재학 인증 회원만 들어갈 수 있어요</p>
        <p className="text-caption text-neutral-600 mt-1">합격자들끼리 상담 노하우·자료 제작·학교 생활을 나누는 곳이에요.</p>
      </div>
      <div className="rounded-card bg-paper p-4 mt-3">
        <p className="text-body font-bold text-neutral-900">준비생은 멘티 커뮤니티를 이용해 주세요.</p>
        <p className="text-caption text-neutral-600 mt-1 leading-relaxed">목표 학교 합격 선배들에게 질문하고, 합격후기·면접 정보를 볼 수 있어요.</p>
      </div>
      <button onClick={() => setApply(true)} className={`${mainBtn} mt-3`}>인증하러 가기</button>
      <button onClick={onGoTogether} className="w-full mt-2 py-2.5 text-body font-bold text-neutral-600">멘티 커뮤니티로 가기</button>
      {apply && <MentorApply onClose={() => setApply(false)} />}
    </div>
  );
}

// 글쓰기 (함께 / 라운지 공용). 라운지 '공지사항'은 운영진(profiles.is_operator)만 고를 수 있어요.
function WriteForm({ kind, school, isOperator, onCancel, onDone }: { kind: Kind; school: string; isOperator: boolean; onCancel: () => void; onDone: () => void }) {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  const cats: string[] = kind === 'together' ? [...TOGETHER_CATS] : LOUNGE_CATS.filter(c => c !== '공지사항' || isOperator);
  const [topic, setTopic] = useState<string>(cats[0]);
  // 멘토가 전체 학교에서 글을 쓰면 올릴 학교를 여기서 적어요
  const [sch, setSch] = useState(school || normalizeSchool(profile?.school || ''));
  const target = kind === 'together' ? (school || normalizeSchool(sch)) : '';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  async function submit() {
    if (!profile || saving) return;
    if (kind === 'together' && !target) { setMsg('어느 학교 커뮤니티에 올릴지 적어 주세요.'); return; }
    if (!title.trim()) { setMsg('제목을 입력해 주세요.'); return; }
    if (!body.trim()) { setMsg('내용을 입력해 주세요.'); return; }
    setSaving(true); setMsg('');
    const { error } = await supabase.from('board_posts').insert({
      group_code: profile.group_code || '',
      board_type: kind === 'together' ? 'community' : 'lounge',
      topic,
      area: isMentor ? '합격 선배' : '준비생',
      source: kind === 'together' ? target : [profile.school, profile.department].filter(Boolean).join(' '),
      body: `${title.trim().replace(/\n/g, ' ')}\n${body.trim()}`,
      author_name: profile.name,
    });
    setSaving(false);
    if (error) { setMsg('글을 올리지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    onDone();
  }
  return (
    <div>
      <BackBar label="글쓰기" onBack={onCancel} />
      <p className="text-caption text-neutral-600 -mt-1 mb-3">{kind === 'together' ? (target ? `${target} 멘티 커뮤니티에 올라가요` : '올릴 학교를 적어 주세요') : '멘토 커뮤니티에 올라가요'}</p>
      {kind === 'together' && !school && (
        <input value={sch} onChange={e => setSch(e.target.value)} placeholder="학교 (예: 한양대)" aria-label="올릴 학교" className={`${fieldCls} mb-4`} />
      )}
      <p className="text-caption font-bold text-neutral-600 mb-2">말머리</p>
      <div className="flex gap-2 flex-wrap mb-4">
        {cats.map(c => <button key={c} onClick={() => setTopic(c)} className={chipCls(topic === c)}>{c}</button>)}
      </div>
      <input aria-label="제목" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="제목" className={fieldCls} />
      <textarea aria-label="내용" value={body} onChange={e => setBody(e.target.value)} rows={8} placeholder="내용을 적어 주세요" className={`${fieldCls} mt-2 resize-y`} />
      <div className="rounded-card bg-paper p-4 mt-3">
        {RULES.map(r => <p key={r} className="text-caption text-neutral-600">· {r}</p>)}
      </div>
      <ActionDock><AppButton onClick={submit} busy={saving}>{saving ? '올리는 중이에요' : '올리기'}</AppButton></ActionDock>
      {msg && <p className="text-caption text-danger mt-2">{msg}</p>}
    </div>
  );
}

type MarketItem = { id: string; title: string; category: string; school: string | null; price: number; sales_count: number; rating_sum: number; rating_count: number };

// WF 게시글 상세: 본문 · 공감 · 댓글(신고·차단 포함) · 이 선배의 마켓 자료(판매 중인 것만)
function PostDetail({ kind, post, schoolLabel, commentCount, onBack, onRemoved }: {
  kind: Kind; post: CPost; schoolLabel: string; commentCount: number; onBack: () => void; onRemoved: () => void;
}) {
  const { profile } = useAuth();
  const mine = post.author_id === profile?.id;
  const parsed = splitBody(post.body);
  const [shown, setShown] = useState(parsed);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [editing, setEditing] = useState(false);
  const [eTitle, setETitle] = useState(parsed.title);
  const [eBody, setEBody] = useState(parsed.content);
  const [items, setItems] = useState<MarketItem[]>([]);
  const [recruit, setRecruit] = useState<'open' | 'closed' | null>(post.recruit_status ?? null);
  const [saved, setSaved] = useState(false);
  const [saveN, setSaveN] = useState(0);
  useEffect(() => {
    let alive = true;
    bookmarkCounts('post', [post.id]).then(r => { if (alive) setSaveN(r[post.id] ?? 0); });
    if (profile?.id) myBookmarkIds(profile.id, 'post').then(ids => { if (alive) setSaved(ids.includes(post.id)); });
    return () => { alive = false; };
  }, [post.id, profile?.id]);
  async function toggleSave() {
    if (!profile?.id) return;
    const next = !saved;
    setSaved(next); setSaveN(n => Math.max(0, n + (next ? 1 : -1)));
    const ok = await setBookmark(profile.id, 'post', post.id, next);
    if (!ok) { setSaved(!next); setSaveN(n => Math.max(0, n + (next ? -1 : 1))); toast('저장을 바꾸지 못했어요. 잠시 후 다시 해 주세요.', 'error'); }
  }
  const senior = post.area === '합격 선배';
  const verified = useVerifiedBadge(senior ? post.author_id : null);
  const canAskSenior = senior && !mine && profile?.role !== 'mentor';
  useEffect(() => {
    if (!senior) return;
    supabase.from('market_items').select('id, title, category, school, price, sales_count, rating_sum, rating_count')
      .eq('seller_id', post.author_id).eq('status', 'on_sale').order('sales_count', { ascending: false }).limit(3)
      .then(({ data }) => setItems((data as MarketItem[] | null) || []), () => {});
  }, [senior, post.author_id]);
  async function remove() {
    setConfirmDel(false);
    const { error } = await supabase.from('board_posts').delete().eq('id', post.id);
    if (!error) onRemoved();
  }
  async function setRecruitStatus(next: 'open' | 'closed') {
    const prev = recruit;
    setRecruit(next);
    const { error } = await supabase.from('board_posts').update({ recruit_status: next }).eq('id', post.id);
    if (error) { setRecruit(prev); toast('모집 상태를 바꾸지 못했어요. 잠시 후 다시 해 주세요.', 'error'); }
  }
  async function saveEdit() {
    if (!eTitle.trim() || !eBody.trim()) return;
    const { error } = await supabase.from('board_posts').update({ body: `${eTitle.trim().replace(/\n/g, ' ')}\n${eBody.trim()}` }).eq('id', post.id);
    if (!error) { setShown({ title: eTitle.trim(), content: eBody.trim() }); setEditing(false); }
  }
  const editCls = 'w-full rounded-control bg-neutral-100 px-3 py-2.5 text-body text-neutral-900 outline-none border border-transparent focus:border-primary-400';
  return (
    <div className={canAskSenior ? 'pb-24' : 'pb-4'}>
      <BackBar label={post.topic || '커뮤니티'} onBack={onBack} right={
        <div className="relative">
          <button onClick={() => (mine ? setMenu(v => !v) : setReporting(true))} className="text-neutral-600 hover:text-primary-600" aria-label={mine ? '글 메뉴' : '신고·차단'}><MoreHorizontal size={22} /></button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className="absolute right-0 top-8 z-20 w-28 rounded-control bg-paper py-1 border border-line">
                <button onClick={() => { setMenu(false); setEditing(true); }} className="block w-full text-left px-3 py-2 text-body text-neutral-800">수정</button>
                <button onClick={() => { setMenu(false); setConfirmDel(true); }} className="flex items-center gap-1 w-full text-left px-3 py-2 text-body text-danger"><Trash2 size={13} /> 삭제</button>
              </div>
            </>
          )}
        </div>
      } />
      <div className="rounded-card bg-paper p-4">
        <p className="text-caption font-bold text-primary-600">{[post.topic, kind === 'together' ? schoolLabel : '멘토 커뮤니티'].filter(Boolean).join(' · ')}</p>
        {editing ? (
          <div className="mt-2">
            <input aria-label="제목 수정" value={eTitle} onChange={e => setETitle(e.target.value)} maxLength={80} className={editCls} />
            <textarea aria-label="내용 수정" value={eBody} onChange={e => setEBody(e.target.value)} rows={6} className={`${editCls} mt-2 resize-y`} />
            <div className="flex gap-3 mt-1.5">
              <button onClick={saveEdit} className="text-caption font-bold text-primary-600">저장</button>
              <button onClick={() => setEditing(false)} className="text-caption text-neutral-600">취소</button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-screen font-bold text-neutral-900 mt-1.5 leading-snug">{shown.title}</p>
            <p className="text-caption text-neutral-600 mt-1.5">{post.author_name || '탈퇴한 회원'}{post.area ? ` · ${post.area}` : ''}{verified ? ' · 합격자 인증' : ''}{post.source && kind === 'lounge' ? ` · ${post.source}` : ''} · {ago(post.created_at)}</p>
            {shown.content && <p className="text-body text-neutral-800 mt-3 leading-relaxed whitespace-pre-wrap break-words">{shown.content}</p>}
          </>
        )}
        <div className="flex items-center gap-3 mt-3">
          <Reactions targetType="board_post" targetId={post.id} />
          <button onClick={toggleSave} aria-pressed={saved} className={`inline-flex items-center gap-1 text-caption font-bold ${saved ? 'text-primary-600' : 'text-neutral-600'}`}>
            <Bookmark size={16} className={saved ? 'fill-primary-600' : ''} /> 저장 {saveN}
          </button>
          <span className="text-micro text-neutral-600">댓글 {commentCount}</span>
          {post.topic === '스터디' && <RecruitBadge status={recruit} />}
          {post.topic === '스터디' && mine && (
            <button onClick={() => setRecruitStatus(recruit === 'open' ? 'closed' : 'open')} className="text-micro font-bold text-primary-600">
              {recruit === 'open' ? '모집 마감하기' : recruit === 'closed' ? '다시 모집하기' : '모집 중으로 표시'}
            </button>
          )}
        </div>
      </div>

      <div className="rounded-card bg-paper px-4 pb-4 pt-1 mt-3">
        <CommentThread postId={post.id} />
      </div>

      {items.length > 0 && (
        <div className="mt-5">
          <p className="text-body font-bold text-neutral-800 px-0.5">이 선배의 노하우가 궁금하다면?</p>
          {items.map(it => (
            <button key={it.id} type="button" onClick={() => { try { sessionStorage.setItem('kkojib:openItem', it.id); } catch { /* ignore */ } window.dispatchEvent(new CustomEvent('kkojib:go', { detail: { to: 'market', itemId: it.id } })); }} className="w-full text-left flex items-center gap-3 rounded-card bg-paper p-3.5 mt-2.5">
              <span className="w-10 h-10 rounded-control bg-primary-100 flex items-center justify-center text-micro font-bold text-primary-600 shrink-0">자료</span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-bold text-neutral-900 truncate">{it.title}</span>
                <span className="block text-micro text-neutral-600 truncate">{[it.category, it.school].filter(Boolean).join(' · ')}</span>
                <span className="block text-micro text-neutral-600 mt-0.5">
                  <b className="text-primary-600">{it.price === 0 ? '무료' : `${it.price.toLocaleString()}원`}</b>
                  {it.sales_count > 0 ? ` · 판매 ${it.sales_count}` : ''}
                  {it.rating_count > 0 ? ` · 별점 ${(it.rating_sum / it.rating_count).toFixed(1)}` : ''}
                </span>
              </span>
            </button>
          ))}
          
        </div>
      )}

      {canAskSenior && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-paper/95 border-t border-primary-200 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
          <div className="max-w-[480px] mx-auto">
            <button onClick={() => window.dispatchEvent(new CustomEvent('kkojib:go', { detail: { to: 'consult' } }))} className={mainBtn}>이 선배에게 상담 요청하기</button>
          </div>
        </div>
      )}
      {reporting && <ReportSheet target={{ kind: 'post', id: post.id, authorId: post.author_id, authorName: post.author_name }} onClose={() => setReporting(false)} onBlocked={onRemoved} />}
      {confirmDel && <ConfirmDialog title="이 글을 삭제할까요?" desc="삭제하면 댓글도 함께 볼 수 없어요." okLabel="삭제" danger onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </div>
  );
}
