import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { CommentThread } from '@/components/CommentThread';
import { Reactions } from '@/components/Reactions';
import { useGroupMembers, memberBadge } from '@/lib/useGroupMembers';
import { PenLine, Trash2, MessageSquare, MoreHorizontal } from 'lucide-react';
import { ReportSheet } from '@/components/ReportSheet';
import { blockedIds, syncBlocks } from '@/lib/moderation';
import { Pager, PAGE_SIZE } from '@/components/Pager';
import { LoadingCards } from '@/components/LoadingCards';

// 방법게시판 질문 주제 키워드
const TOPICS = ['학습법', '단어', '인강', '생활', '준비과정', '기타'] as const;
type Topic = typeof TOPICS[number];

interface MethodPost {
  id: string;
  author_id: string;
  author_name: string;
  topic: string;
  body: string;
  created_at: string;
}

function fmt(ts: string) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function PostCard({ post, onDeleted, authorBadge, focus }: { post: MethodPost; onDeleted: () => void; authorBadge?: string; focus?: boolean }) {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  const mine = post.author_id === profile?.id;
  const [bodyText, setBodyText] = useState(post.body);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [showC, setShowC] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [cNonce, setCNonce] = useState(0);
  const [aiDraft, setAiDraft] = useState('');
  const [genLoading, setGenLoading] = useState(false);
  const [draftError, setDraftError] = useState('');
  const cardRef = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!focus) return;
    setShowC(true);
    setFlash(true);
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = setTimeout(() => setFlash(false), 2200);
    return () => clearTimeout(t);
  }, [focus]);
  async function remove() {
    if (!confirm('이 글을 삭제할까요?')) return;
    const { error } = await supabase.from('board_posts').delete().eq('id', post.id);
    if (!error) onDeleted();
  }
  // 멘토 승인식: AI가 초안만 생성 → 멘토가 검토·수정 후 게시
  async function genDraft() {
    setGenLoading(true); setDraftError('');
    const { data, error } = await supabase.functions.invoke('ai-method-answer', { body: { post_id: post.id, draft: true } });
    setGenLoading(false);
    if (error || !data?.text) { setDraftError('AI 초안을 만들지 못했어요. 다시 시도해 주세요.'); return; }
    setAiDraft(data.text);
  }
  async function postDraft() {
    const t = aiDraft.trim();
    if (!t) return;
    await supabase.from('board_comments').insert({ post_id: post.id, body: t, author_name: 'AI 멘토' });
    setAiDraft(''); setCNonce(n => n + 1);
  }
  async function saveEdit() {
    const t = editText.trim();
    if (!t) return;
    await supabase.from('board_posts').update({ body: t }).eq('id', post.id);
    setBodyText(t); setEditing(false);
  }
  return (
    <div ref={cardRef} className={`border rounded-xl p-3.5 mt-2.5 bg-paper transition-colors ${flash ? 'border-primary-400 ring-2 ring-primary-200' : 'border-primary-100'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center shrink-0 text-micro font-bold px-2 py-0.5 rounded-full bg-primary-100 text-primary-600">
            {post.topic || '기타'}
          </span>
          <span className="text-caption font-bold text-neutral-900 truncate">{post.author_name || '익명'}</span>
          {authorBadge && <span className="text-micro text-neutral-600 shrink-0">{authorBadge}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-micro text-neutral-600">{fmt(post.created_at)}</span>
          {mine && !editing && (
            <>
              <button onClick={() => { setEditing(true); setEditText(bodyText); }} className="text-micro font-semibold text-neutral-600 hover:text-primary-600" aria-label="글 편집">편집</button>
              <button onClick={remove} className="text-danger" aria-label="글 삭제"><Trash2 size={14} /></button>
            </>
          )}
          {!mine && <button onClick={() => setReporting(true)} className="text-primary-400 hover:text-primary-600" aria-label="신고·차단"><MoreHorizontal size={16} /></button>}
          {reporting && <ReportSheet target={{ kind: 'post', id: post.id, authorId: post.author_id, authorName: post.author_name }} onClose={() => setReporting(false)} onBlocked={onDeleted} />}
        </div>
      </div>

      {editing ? (
        <div className="mt-2">
          <textarea aria-label="글 수정" value={editText} onChange={e => setEditText(e.target.value)} rows={3} className="w-full border border-primary-400 rounded-xl px-3 py-2 text-caption outline-none resize-y bg-paper" />
          <div className="flex gap-2 mt-1">
            <button onClick={saveEdit} className="text-micro font-bold text-primary-600">저장</button>
            <button onClick={() => setEditing(false)} className="text-micro text-neutral-600">취소</button>
          </div>
        </div>
      ) : (
        bodyText && <p className="text-caption text-neutral-900 mt-2 whitespace-pre-wrap leading-relaxed">{bodyText}</p>
      )}

      <div className="mt-2.5">
        <Reactions targetType="board_post" targetId={post.id} />
      </div>

      <button onClick={() => setShowC(v => !v)} className="mt-2.5 inline-flex items-center gap-1 text-micro font-bold text-neutral-600 hover:text-primary-600">
        <MessageSquare size={13} /> {showC ? '댓글 숨기기' : '댓글 보기'}
      </button>
      {showC && (
        <>
          {isMentor && (
            <div className="mt-2 rounded-xl border border-primary-200 bg-primary-50 p-2.5">
              {!aiDraft ? (
                <button onClick={genDraft} disabled={genLoading} className="inline-flex items-center gap-1.5 text-micro font-bold text-primary-600 disabled:opacity-50">
                  {genLoading ? 'AI 초안을 만드는 중이에요' : 'AI 초안 생성 (검토 후 게시)'}
                </button>
              ) : (
                <div>
                  <p className="text-micro text-primary-600 mb-1">AI 초안이에요. 검토하고 고친 뒤 게시해 주세요. 게시하면 'AI 멘토' 이름으로 댓글이 달려요.</p>
                  <textarea aria-label="AI 초안" value={aiDraft} onChange={e => setAiDraft(e.target.value)} rows={6} className="w-full border border-primary-200 rounded-lg px-2 py-1.5 text-caption outline-none resize-y bg-paper" />
                  <div className="flex gap-2 mt-1.5">
                    <button onClick={postDraft} className="text-micro font-bold text-white bg-primary-600 rounded-control px-3 py-1.5">이대로 게시</button>
                    <button onClick={() => setAiDraft('')} className="text-micro text-neutral-600">취소</button>
                  </div>
                </div>
              )}
              {draftError && <p className="text-micro text-danger mt-1">{draftError}</p>}
            </div>
          )}
          <CommentThread key={`${post.id}-${cNonce}`} postId={post.id} />
        </>
      )}
    </div>
  );
}

export function MethodBoard({ focusId }: { focusId?: string }) {
  const { profile } = useAuth();
  const members = useGroupMembers();
  const [posts, setPosts] = useState<MethodPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | Topic>('all');

  // 알림에서 넘어온 글이 필터에 가려지지 않게 '전체'로
  useEffect(() => { if (focusId && posts.some(p => p.id === focusId)) setFilter('all'); }, [focusId, posts]);

  const [writing, setWriting] = useState(false);
  const [topic, setTopic] = useState<Topic>('학습법');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  async function load() {
    const { data } = await supabase
      .from('board_posts')
      .select('id, author_id, author_name, topic, body, created_at')
      .eq('board_type', 'method')
      .order('created_at', { ascending: false });
    setPosts((data || []) as MethodPost[]);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function submit() {
    if (!body.trim()) { setMsg('내용을 입력해 주세요.'); return; }
    if (!profile) return;
    setSaving(true); setMsg('');
    const { data: inserted, error } = await supabase.from('board_posts').insert({
      group_code: profile.group_code,
      area: '독해', // 방법게시판은 영역 무관 — 컬럼 기본값 채움
      board_type: 'method',
      topic,
      body: body.trim(),
      author_name: profile.name,
    }).select('id').single();
    setSaving(false);
    if (error || !inserted) { setMsg('글을 등록하지 못했어요.'); return; }
    setTopic('학습법'); setBody(''); setWriting(false);
    load();
    // 학습고민은 멘토 승인식 — 자동 AI 답변 없음. 멘토가 각 글에서 'AI 초안 생성' 후 검토·게시함.
  }

  const [, setBlockTick] = useState(0);
  useEffect(() => { syncBlocks().then(() => setBlockTick(t => t + 1)); }, []);
  const blocked = blockedIds();
  const filtered = (filter === 'all' ? posts : posts.filter(p => p.topic === filter)).filter(p => !blocked.has(p.author_id));

  // 페이지네이션(10개씩). 필터가 바뀌면 1페이지로, 알림 딥링크면 해당 글 페이지로.
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    if (focusId) {
      const idx = filtered.findIndex(p => p.id === focusId);
      if (idx >= 0) { setPage(Math.floor(idx / PAGE_SIZE) + 1); return; }
    }
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, focusId, posts]);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div>
      <div className="bg-paper border border-primary-100 rounded-2xl p-4 mt-4 ">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-caption font-bold text-neutral-900">학습고민</h2>
            <p className="text-micro text-neutral-600">학습법·단어·인강·생활 등 고민을 털어놓아 보세요.</p>
          </div>
          <button
            onClick={() => setWriting(w => !w)}
            className="flex items-center gap-1 text-caption font-bold px-3 py-2 rounded-xl bg-primary-600 text-white hover:bg-primary-800 transition-colors shrink-0"
          >
            <PenLine size={15} /> 글쓰기
          </button>
        </div>

        {writing && (
          <div className="border border-primary-100 rounded-xl p-3 mt-3 bg-primary-50">
            <label className="block text-micro font-bold text-neutral-600 mb-1.5">질문 주제</label>
            <div className="flex gap-2 flex-wrap mb-3">
              {TOPICS.map(t => (
                <button
                  key={t}
                  onClick={() => setTopic(t)}
                  className={`text-caption font-semibold px-4 py-2 rounded-full border transition-colors ${
                    topic === t ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-primary-100 hover:border-primary-400'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <textarea aria-label="질문 내용"
              rows={4}
              value={body}
              onChange={e => setBody(e.target.value)}
              placeholder="궁금한 점이나 공유할 방법을 적어 주세요"
              className="w-full border border-primary-100 rounded-xl px-3 py-2.5 text-caption text-neutral-900 outline-none focus:border-primary-400 resize-y bg-paper"
            />
            <button onClick={submit} disabled={saving}
              className="w-full mt-3 py-3 rounded-xl bg-primary-600 hover:bg-primary-800 text-white text-section font-bold transition-colors disabled:opacity-60">
              {saving ? '올리는 중이에요' : '글 올리기'}
            </button>
            {msg && <p className="text-micro mt-2 text-danger">{msg}</p>}
          </div>
        )}

        <div className="flex gap-1.5 flex-wrap mt-3">
          {(['all', ...TOPICS] as const).map(v => (
            <button
              key={v}
              onClick={() => setFilter(v)}
              className={`text-caption font-semibold px-3.5 py-2 rounded-full border transition-colors ${
                filter === v ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-primary-100 hover:border-primary-400'
              }`}
            >
              {v === 'all' ? '전체' : v}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <LoadingCards />
      ) : filtered.length === 0 ? (
        <p className="text-caption text-center text-neutral-500 py-6">아직 올라온 글이 없어요. 첫 글을 올려 보세요.</p>
      ) : (
        <>
          {paged.map(p => <PostCard key={p.id} post={p} onDeleted={load} authorBadge={memberBadge(members[p.author_id])} focus={p.id === focusId} />)}
          <Pager page={page} totalPages={totalPages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
