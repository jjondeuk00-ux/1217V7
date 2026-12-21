import { scrollAppTop } from '@/lib/appViewport';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { uploadNoteImage, signedUrl } from '@/lib/storage';
import { enhancePhoto } from '@/lib/imageProcess';
import { MathText } from '@/components/MathText';
import { CameraCapture } from '@/components/CameraCapture';
import { Reactions, type Rx } from '@/components/Reactions';
import { ImageGallery } from '@/components/ImageViewer';
import { ActionDock, AppButton } from '@/components/CommonControls';
import { MultiPhotoAttach, type PhotoItem } from '@/components/MultiPhotoAttach';
import { useGroupMembers, memberBadge } from '@/lib/useGroupMembers';
import type { Subject } from '@/types';
import { MATH_UNIT_NAMES } from '@/types';
import { X, MessageSquare, Send, Trash2, MoreHorizontal, PenLine, Sparkles, Loader2, Smile, CornerDownRight, BookmarkPlus, BookmarkCheck, Search, Paperclip, FileText, Bold, Underline, Highlighter, ChevronLeft, Camera, ThumbsUp } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { ReportSheet } from '@/components/ReportSheet';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { blockedIds, syncBlocks } from '@/lib/moderation';
import { Pager, PAGE_SIZE } from '@/components/Pager';
import { SubHeader } from '@/components/SubHeader';
import { LoadingCards } from '@/components/LoadingCards';

// 피그마 v2 · WF 30 질문게시판 / WF 45 질문 상세 / WF 46 질문 작성 / WF 49 내 질문.
// 한 컴포넌트 안에서 목록 → 상세 → 작성 → 내 질문 화면을 오가요. 학습 탭에서 <Board focusId /> 로 열려요.
// 영어 유형: 독해·문법·논리·어휘·구문 (area 칼럼에 그대로 저장, 수학은 단원명)
const AREAS = ['독해', '문법', '논리', '어휘', '구문'] as const;
const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '🙏'];
const HELPFUL = '👍'; // '도움됐어요' = 댓글 👍 반응

interface Post {
  id: string;
  author_id: string;
  author_name: string;
  area: string;
  subject: Subject;
  source: string;
  source_page: string;
  body: string;
  image_url: string | null;
  image_urls?: string[];
  created_at: string;
  is_notice: boolean;
}

interface CommentRow {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: string;
  parent_id: string | null;
  ai_generated: boolean;
}

interface Reaction {
  id: string;
  comment_id: string;
  user_id: string;
  emoji: string;
}

// 글별 답변 현황 (목록 카드의 'AI 답변' 칩·답변 수, 내 질문의 상태 표시용)
type CMeta = { count: number; ai: boolean; helpful?: number };

function fmt(ts: string) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
// '방금 / N분 전 / N시간 전 / 어제 / N일 전 / M/D'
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
const isAiComment = (c: { ai_generated?: boolean; author_name?: string }) => !!c.ai_generated || (c.author_name || '').includes('AI 멘토');

function BackBar({ label, onBack, right }: { label: string; onBack: () => void; right?: ReactNode }) {
  return <SubHeader title={label} onBack={onBack} right={right} className="mt-1 mb-3" />;
}

function AreaChip({ area }: { area: string; subject?: Subject }) {
  return <span className="text-micro text-neutral-500 shrink-0">{area}</span>;
}
const BADGE = 'inline-flex items-center gap-1 text-micro font-bold px-2 py-1 rounded-lg bg-primary-100 text-primary-600 shrink-0';
function AiChip({ done = false }: { done?: boolean }) {
  return <span className={BADGE}><Sparkles size={10} /> {done ? 'AI 답변 완료' : 'AI 답변'}</span>;
}

function BoardComments({ postId, reloadKey, subject, postAuthorId }: { postId: string; reloadKey?: number; subject?: Subject; postAuthorId?: string }) {
  const { profile } = useAuth();
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState('');
  const [isAiDraft, setIsAiDraft] = useState(false);
  const isMentor = profile?.role === 'mentor';

  async function generateAI() {
    if (generating) return;
    setAiError('');
    setGenerating(true);
    const { data, error } = await supabase.functions.invoke('ai-board-answer', {
      body: { post_id: postId, draft: true },
    });
    setGenerating(false);
    if (error) {
      let msg = 'AI 답변을 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
      try {
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') {
          const j = await ctx.json();
          if (j?.error) msg = j.error;
        }
      } catch { /* keep generic */ }
      setAiError(msg);
      return;
    }
    if (!data?.text) { setAiError('AI 답변이 비어 있어요. 다시 시도해 주세요.'); return; }
    setBody(data.text);
    setIsAiDraft(true);
  }

  async function load() {
    const { data } = await supabase
      .from('board_comments')
      .select('id, author_id, author_name, body, created_at, parent_id, ai_generated')
      .eq('post_id', postId)
      .order('created_at', { ascending: true });
    const rows = (data || []) as CommentRow[];
    setComments(rows);
    if (rows.length) {
      const { data: rx } = await supabase
        .from('board_comment_reactions')
        .select('id, comment_id, user_id, emoji')
        .in('comment_id', rows.map(r => r.id));
      setReactions((rx || []) as Reaction[]);
    } else {
      setReactions([]);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, reloadKey]);

  // 학생이 새 댓글/답글을 쓰면: 그게 AI 댓글에 대한 답글이면 AI가 자동으로 이어서 답변
  async function maybeContinueAi(newCommentId: string, parentId: string | null) {
    if (profile?.role !== 'student' || !parentId) return;
    const parent = comments.find(c => c.id === parentId);
    if (!parent?.ai_generated) return;
    supabase.functions.invoke('ai-board-answer', { body: { post_id: postId, reply_id: newCommentId } })
      .then(() => load()).catch(() => {});
  }

  async function send() {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    const { data: inserted, error } = await supabase.from('board_comments')
      .insert({ post_id: postId, body: text, author_name: profile?.name || '' })
      .select('id').single();
    setSending(false);
    if (!error && inserted) {
      if (profile?.role === 'mentor') {
        supabase.functions.invoke('notify-comment-email', { body: { post_id: postId, body: text } }).catch(() => {});
      }
      setBody(''); setIsAiDraft(false); load();
    }
  }

  // 답글 작성 (특정 댓글 밑에)
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  async function sendReply(parentId: string) {
    const text = replyText.trim();
    if (!text || replySending) return;
    setReplySending(true);
    const { data: inserted, error } = await supabase.from('board_comments')
      .insert({ post_id: postId, body: text, author_name: profile?.name || '', parent_id: parentId })
      .select('id').single();
    setReplySending(false);
    if (!error && inserted) {
      if (profile?.role === 'mentor') {
        supabase.functions.invoke('notify-comment-email', { body: { post_id: postId, body: text } }).catch(() => {});
      }
      setReplyText(''); setReplyTo(null);
      await load();
      maybeContinueAi(inserted.id, parentId);
    }
  }

  // 이모지 반응 토글
  async function toggleReaction(commentId: string, emoji: string) {
    if (!profile?.id) return;
    const mine = reactions.find(r => r.comment_id === commentId && r.user_id === profile.id && r.emoji === emoji);
    if (mine) {
      await supabase.from('board_comment_reactions').delete().eq('id', mine.id);
    } else {
      await supabase.from('board_comment_reactions').insert({ comment_id: commentId, user_id: profile.id, emoji });
    }
    load();
  }
  const [pickerFor, setPickerFor] = useState<string | null>(null);

  async function remove(id: string) {
    await supabase.from('board_comments').delete().eq('id', id);
    load();
  }

  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  async function saveEdit(id: string) {
    const t = editText.trim();
    if (!t) return;
    await supabase.from('board_comments').update({ body: t }).eq('id', id);
    setEditId(null); setEditText(''); load();
  }

  // 멘토: 검증된 답변을 편입영어/편입수학 AI 지식베이스에 저장 (RAG)
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [knowErrId, setKnowErrId] = useState<string | null>(null);
  const [knowErrMsg, setKnowErrMsg] = useState('');
  async function saveToKnowledge(c: CommentRow) {
    if (savingId) return;
    setSavingId(c.id); setKnowErrId(null); setKnowErrMsg('');
    const { data, error } = await supabase.functions.invoke('save-knowledge', {
      body: { source_type: 'board_post', source_id: postId, solution_text: c.body },
    });
    setSavingId(null);
    if (error || !data?.ok) {
      let msg = '지식베이스에 저장하지 못했어요.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setKnowErrId(c.id); setKnowErrMsg(msg);
      return;
    }
    setSavedIds(prev => new Set(prev).add(c.id));
  }

  // 멘토: 기존 답변을 AI가 첨삭(교정) → 편집창에 결과를 넣어 검토 후 저장
  const [proofId, setProofId] = useState<string | null>(null);
  const [proofErrId, setProofErrId] = useState<string | null>(null);
  const [proofErrMsg, setProofErrMsg] = useState('');
  async function proofread(c: CommentRow) {
    if (proofId) return;
    setProofId(c.id); setProofErrId(null); setProofErrMsg('');
    const { data, error } = await supabase.functions.invoke('ai-proofread', {
      body: { text: c.body, subject },
    });
    setProofId(null);
    if (error || !data?.text) {
      let msg = 'AI 교정을 하지 못했어요. 잠시 후 다시 시도해 주세요.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setProofErrId(c.id); setProofErrMsg(msg);
      return;
    }
    setEditId(c.id); setEditText(data.text);
  }

  const childrenOf = (id: string) => comments.filter(c => c.parent_id === id);
  const topLevel = comments.filter(c => !c.parent_id);
  const blocked = blockedIds();
  const [reportC, setReportC] = useState<CommentRow | null>(null);

  function renderComment(c: CommentRow, depth: number) {
    if (blocked.has(c.author_id)) return null;
    const isAI = isAiComment(c);
    const rx = reactions.filter(r => r.comment_id === c.id);
    const helpful = rx.filter(r => r.emoji === HELPFUL);
    const helpfulMine = helpful.some(r => r.user_id === profile?.id);
    const rxGrouped = REACTION_EMOJIS.filter(e => e !== HELPFUL)
      .map(e => ({ emoji: e, count: rx.filter(r => r.emoji === e).length, mine: rx.some(r => r.emoji === e && r.user_id === profile?.id) }))
      .filter(g => g.count > 0);
    const kids = childrenOf(c.id);
    const mine = c.author_id === profile?.id;
    return (
      <div key={c.id} className={depth > 0 ? 'mt-2 pl-3' : 'mt-2.5'}>
        <div className="rounded-card p-4 bg-paper">
          <div className="flex items-center justify-between gap-2">
            {isAI ? (
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-primary-100 flex items-center justify-center shrink-0"><Sparkles size={16} className="text-primary-600" /></span>
                <span className="text-body font-bold text-neutral-900">꼬집 AI 해설</span>
                <span className="text-micro font-bold px-2 py-1 rounded-lg bg-primary-100 text-primary-600">AI</span>
              </span>
            ) : (
              <span className="text-caption font-bold text-neutral-800 truncate">{c.author_name || '탈퇴한 회원'}{c.author_id === postAuthorId ? <span className="text-micro font-semibold text-neutral-600"> (작성자)</span> : null}</span>
            )}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-micro text-neutral-500">{fmt(c.created_at)}</span>
              {!mine && !isAI && (
                <button onClick={() => setReportC(c)} className="text-primary-400 hover:text-primary-600" aria-label="댓글 신고·차단"><MoreHorizontal size={16} /></button>
              )}
            </div>
          </div>
          {editId === c.id ? (
            <div className="mt-2">
              <textarea aria-label="댓글 수정" value={editText} onChange={e => setEditText(e.target.value)} rows={3} className="w-full rounded-control px-3 py-2 text-body outline-none resize-y bg-neutral-100" />
              <div className="flex gap-3 mt-1">
                <button onClick={() => saveEdit(c.id)} className="text-micro font-bold text-primary-600">저장</button>
                <button onClick={() => { setEditId(null); setEditText(''); }} className="text-micro text-neutral-600">취소</button>
              </div>
            </div>
          ) : (
            <MathText text={c.body} className={`text-body text-neutral-900 leading-relaxed mt-2 ${isAI ? '' : ''}`} />
          )}
          {knowErrId === c.id && <p className="mt-1 text-micro text-danger">{knowErrMsg}</p>}
          {proofErrId === c.id && <p className="mt-1 text-micro text-danger">{proofErrMsg}</p>}

          {/* 도움됐어요(👍) · 이모지 반응 · 답글 */}
          {editId !== c.id && (
            <div className="flex items-center gap-2 flex-wrap mt-2.5">
              <button onClick={() => toggleReaction(c.id, HELPFUL)}
                className={`inline-flex items-center gap-1 text-micro font-semibold ${helpfulMine ? 'text-primary-600' : 'text-neutral-600 hover:text-primary-600'}`}>
                <ThumbsUp size={13} /> 도움됐어요{helpful.length ? ` ${helpful.length}` : ''}
              </button>
              {rxGrouped.map(g => (
                <button key={g.emoji} onClick={() => toggleReaction(c.id, g.emoji)}
                  className={`text-micro rounded-full px-2 py-0.5 ${g.mine ? 'bg-primary-100 text-primary-600' : 'bg-neutral-100 text-neutral-600'}`}>
                  {g.emoji} {g.count}
                </button>
              ))}
              <button onClick={() => setPickerFor(v => v === c.id ? null : c.id)} className="text-neutral-500 hover:text-primary-600" aria-label="반응 추가"><Smile size={14} /></button>
              {pickerFor === c.id && (
                <div className="flex items-center gap-1 bg-neutral-100 rounded-full px-1.5 py-0.5">
                  {REACTION_EMOJIS.filter(e => e !== HELPFUL).map(e => (
                    <button key={e} onClick={() => { toggleReaction(c.id, e); setPickerFor(null); }} className="text-caption px-0.5">{e}</button>
                  ))}
                </div>
              )}
              <button onClick={() => { setReplyTo(v => v === c.id ? null : c.id); setReplyText(''); }}
                className="inline-flex items-center gap-0.5 text-micro font-semibold text-neutral-600 hover:text-primary-600 ml-auto">
                <CornerDownRight size={12} /> 답글
              </button>
            </div>
          )}

          {/* 작성자·멘토 도구 */}
          {(mine || isMentor) && editId !== c.id && (
            <div className="flex items-center gap-3 flex-wrap mt-2 pt-2 border-t border-line">
              {isMentor && c.body && (
                <button onClick={() => proofread(c)} disabled={proofId === c.id} className="inline-flex items-center gap-0.5 text-micro font-semibold text-primary-600 disabled:opacity-50">
                  {proofId === c.id ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />} AI 교정
                </button>
              )}
              {isMentor && c.body && (savedIds.has(c.id)
                ? <span className="inline-flex items-center gap-0.5 text-micro font-semibold text-success"><BookmarkCheck size={11} /> 저장됨</span>
                : <button onClick={() => saveToKnowledge(c)} disabled={savingId === c.id} className="inline-flex items-center gap-0.5 text-micro font-semibold text-primary-600 disabled:opacity-50">
                    {savingId === c.id ? <Loader2 size={11} className="animate-spin" /> : <BookmarkPlus size={11} />} 지식베이스 저장
                  </button>)}
              <button onClick={() => { setEditId(c.id); setEditText(c.body); }} className="text-micro font-semibold text-neutral-600 hover:text-primary-600">편집</button>
              {isMentor && <button onClick={() => remove(c.id)} className="text-micro font-semibold text-danger">삭제</button>}
            </div>
          )}
        </div>

        {replyTo === c.id && (
          <div className="flex items-end gap-1.5 mt-1.5 pl-1">
            <textarea aria-label="답글" rows={1} autoFocus value={replyText} onChange={e => setReplyText(e.target.value)} placeholder="답글 달기"
              className="flex-1 rounded-control px-3 py-2 text-body text-neutral-900 outline-none border border-transparent focus:border-primary-400 resize-y bg-paper" />
            <button onClick={() => sendReply(c.id)} disabled={replySending || !replyText.trim()}
              className="shrink-0 flex items-center justify-center w-9 h-9 rounded-control bg-primary-600 text-white disabled:opacity-50" aria-label="답글 등록">
              <Send size={14} />
            </button>
          </div>
        )}

        {kids.map(k => renderComment(k, Math.min(depth + 1, 3)))}
      </div>
    );
  }

  const hasAi = comments.some(isAiComment);
  return (
    <div className="mt-5">
      <p className="text-body font-bold text-neutral-800 px-0.5">
        {hasAi && comments.length === comments.filter(isAiComment).length ? 'AI 답변' : `답변${comments.length ? ` ${comments.length}` : ''}`}
      </p>
      {topLevel.length === 0 && (
        <div className="mt-2.5 rounded-card bg-paper p-4 text-caption text-neutral-600">아직 답변이 없어요. 멘토와 AI가 곧 답해 드려요.</div>
      )}
      {topLevel.map(c => renderComment(c, 0))}

      {/* 멘토 전용: AI 자동답변 초안 생성 */}
      {isMentor && (
        <div className="mt-3">
          <button onClick={generateAI} disabled={generating}
            className="inline-flex items-center gap-1.5 rounded-control bg-primary-100 px-3 py-2 text-caption font-bold text-primary-600 disabled:opacity-50">
            {generating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            {generating ? 'AI가 문제를 푸는 중이에요' : 'AI 자동답변 생성'}
          </button>
          {isAiDraft && !generating && <p className="mt-1 text-micro text-primary-600">AI 초안이에요. 검토하고 고친 뒤 등록해 주세요.</p>}
          {aiError && <p className="mt-1 text-micro text-danger">{aiError}</p>}
        </div>
      )}

      <div className="flex items-end gap-1.5 mt-3">
        <textarea aria-label={isMentor ? '답변' : '댓글'} rows={isAiDraft ? 6 : 1} value={body}
          onChange={e => { setBody(e.target.value); if (!e.target.value.trim()) setIsAiDraft(false); }}
          placeholder={isMentor ? '답변 달기' : '댓글 달기'}
          className="flex-1 rounded-control px-3 py-2.5 text-body text-neutral-900 outline-none border border-transparent focus:border-primary-400 resize-y bg-paper" />
        <button onClick={send} disabled={sending || !body.trim()}
          className="shrink-0 flex items-center justify-center w-10 h-10 rounded-control bg-primary-600 text-white disabled:opacity-50" aria-label="댓글 등록">
          <Send size={15} />
        </button>
      </div>
      {body.includes('$') && (
        <div className="mt-1.5 rounded-control bg-paper px-3 py-2">
          <p className="text-micro font-bold text-neutral-500 mb-1">미리보기</p>
          <MathText text={body} className="text-caption text-neutral-900" />
        </div>
      )}
      {reportC && <ReportSheet target={{ kind: 'comment', id: reportC.id, authorId: reportC.author_id, authorName: reportC.author_name }} onClose={() => setReportC(null)} onBlocked={() => load()} />}
    </div>
  );
}

// image_urls 안에 사진과 파일(PDF/문서 등)이 섞여 저장된다. 확장자로 구분.
const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp']);
function isImagePath(p: string): boolean {
  const ext = p.split('?')[0].split('.').pop()?.toLowerCase() || '';
  return IMG_EXT.has(ext);
}
function attachments(post: Post) {
  const all = post.image_urls?.length ? post.image_urls : post.image_url ? [post.image_url] : [];
  return { imgs: all.filter(isImagePath), files: all.filter(u => !isImagePath(u)) };
}
function BoardFileChip({ path }: { path: string }) {
  const ext = path.split('?')[0].split('.').pop()?.toLowerCase() || 'file';
  return (
    <button onClick={async () => { const u = await signedUrl(path); if (u) window.open(u, '_blank'); }}
      className="flex items-center gap-2 px-3 py-2 rounded-control bg-neutral-100 text-neutral-900">
      <FileText size={15} className="shrink-0 text-primary-600" />
      <span className="text-caption truncate max-w-[180px]">첨부파일.{ext}</span>
    </button>
  );
}

// 지문/출처 인셋 (목록·상세 공용)
function SourceInset({ post, compact }: { post: Post; compact?: boolean }) {
  const { imgs, files } = attachments(post);
  const extra = [imgs.length ? `사진 ${imgs.length}장` : '', files.length ? `파일 ${files.length}개` : ''].filter(Boolean).join(' · ');
  if (!post.source && !extra) return null;
  return (
    <p className={`mt-2 text-caption text-neutral-600 leading-relaxed break-words ${compact ? 'line-clamp-2' : ''}`}>
      {post.source}{post.source_page ? ` · ${post.source_page}` : ''}{compact && extra ? `${post.source ? ' · ' : ''}${extra}` : ''}
    </p>
  );
}

// WF 30 목록 카드
function PostListCard({ post, meta, rx, authorBadge, onOpen }: { post: Post; meta?: CMeta; rx?: Rx[]; authorBadge?: string; onOpen: () => void }) {
  return (
    <div className="rounded-card bg-paper p-4 mt-3">
      <button onClick={onOpen} className="block w-full text-left">
        <div className="flex items-center gap-1.5">
          <AreaChip area={post.area} subject={post.subject} />
          {meta?.ai && <AiChip />}
        </div>
        {post.body
          ? <MathText text={post.body.includes('\n') ? post.body.split('\n')[0] : post.body} rich className="text-section font-bold text-neutral-900 mt-2 leading-snug line-clamp-2" />
          : <p className="text-section font-bold text-neutral-900 mt-2">사진으로 올린 질문</p>}
        {post.body.includes('\n') && post.body.split('\n').slice(1).join(' ').trim() && (
          <p className="text-caption text-neutral-500 mt-1 truncate">{post.body.split('\n').slice(1).join(' ').replace(/\$/g, '').replace(/\s+/g, ' ').trim()}</p>
        )}
        <SourceInset post={post} compact />
      </button>
      <div className="flex items-center gap-3 mt-3">
        <button onClick={onOpen} className="inline-flex items-center gap-1 text-caption text-neutral-600">
          <MessageSquare size={13} /> 답변 {meta?.count ?? 0}
        </button>
        <Reactions targetType="board_post" targetId={post.id} initialRows={rx} />
        <span className="ml-auto text-micro text-neutral-500 truncate max-w-[50%]">{post.author_name || '탈퇴한 회원'}{authorBadge ? ` · ${authorBadge}` : ''} · {ago(post.created_at)}</span>
      </div>
    </div>
  );
}

// WF 45 질문 상세
function PostDetail({ post, onBack, onDeleted, reloadKey, authorBadge }: { post: Post; onBack: () => void; onDeleted: () => void; reloadKey?: number; authorBadge?: string }) {
  const { profile } = useAuth();
  const mine = post.author_id === profile?.id;
  const [bodyText, setBodyText] = useState(post.body);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [reporting, setReporting] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => { scrollAppTop(); }, [post.id]);
  async function remove() {
    setConfirmDel(false);
    const { error } = await supabase.from('board_posts').delete().eq('id', post.id);
    if (!error) onDeleted();
  }
  async function saveEdit() {
    const t = editText.trim();
    if (!t) return;
    const { error } = await supabase.from('board_posts').update({ body: t }).eq('id', post.id);
    if (!error) { setBodyText(t); setEditing(false); }
  }
  const { imgs, files } = attachments(post);
  return (
    <div>
      <BackBar label="질문" onBack={onBack} right={!mine ? (
        <button onClick={() => setReporting(true)} className="text-neutral-600 hover:text-primary-600" aria-label="신고·차단"><MoreHorizontal size={22} /></button>
      ) : undefined} />
      <div className="rounded-card bg-paper p-4">
        <div className="flex items-center gap-1.5">
          <AreaChip area={post.area} subject={post.subject} />
          {mine && !editing && (
            <span className="ml-auto flex items-center gap-3">
              <button onClick={() => { setEditing(true); setEditText(bodyText); }} className="text-micro font-semibold text-neutral-600 hover:text-primary-600">편집</button>
              <button onClick={() => setConfirmDel(true)} className="text-primary-400 hover:text-danger" aria-label="글 삭제"><Trash2 size={15} /></button>
            </span>
          )}
        </div>
        {editing ? (
          <div className="mt-2">
            <textarea aria-label="질문 수정" value={editText} onChange={e => setEditText(e.target.value)} rows={3} className="w-full rounded-control px-3 py-2 text-body outline-none resize-y bg-neutral-100" />
            <div className="flex gap-3 mt-1">
              <button onClick={saveEdit} className="text-micro font-bold text-primary-600">저장</button>
              <button onClick={() => setEditing(false)} className="text-micro text-neutral-600">취소</button>
            </div>
          </div>
        ) : (
          bodyText && <MathText text={bodyText} rich className="text-section font-bold text-neutral-900 mt-2 leading-snug" />
        )}
        {post.source && <SourceInset post={post} />}
        {imgs.length > 0 && (
          <div className="mt-2.5">
            <ImageGallery urls={imgs} alt="문제" className="w-full max-h-[80vh] object-contain rounded-xl bg-neutral-100" />
          </div>
        )}
        {files.length > 0 && <div className="mt-2.5 flex flex-wrap gap-2">{files.map((f, i) => <BoardFileChip key={i} path={f} />)}</div>}
        <div className="flex items-center gap-3 mt-3">
          <span className="text-micro text-neutral-600">공감</span>
          <Reactions targetType="board_post" targetId={post.id} />
          <span className="ml-auto text-micro text-neutral-500 truncate max-w-[55%]">{post.author_name || '탈퇴한 회원'}{authorBadge ? ` · ${authorBadge}` : ''} · {ago(post.created_at)}</span>
        </div>
      </div>
      <BoardComments postId={post.id} reloadKey={reloadKey} subject={post.subject} postAuthorId={post.author_id} />
      {reporting && <ReportSheet target={{ kind: 'post', id: post.id, authorId: post.author_id, authorName: post.author_name }} onClose={() => setReporting(false)} onBlocked={onDeleted} />}
      {confirmDel && <ConfirmDialog title="이 질문을 삭제할까요?" desc="삭제하면 달린 답변도 함께 볼 수 없어요." okLabel="삭제" danger onOk={remove} onCancel={() => setConfirmDel(false)} />}
    </div>
  );
}

// WF 49 내 질문 (영역별 묶음)
function MyQuestions({ posts, meta, rxMap, onOpen, onBack }: { posts: Post[]; meta: Record<string, CMeta>; rxMap: Record<string, Rx[]>; onOpen: (id: string) => void; onBack: () => void }) {
  const answered = posts.filter(p => (meta[p.id]?.count ?? 0) > 0).length;
  const waiting = posts.length - answered;
  const groups: [string, Post[]][] = [];
  for (const p of posts) {
    const g = groups.find(x => x[0] === p.area);
    if (g) g[1].push(p); else groups.push([p.area, [p]]);
  }
  return (
    <div>
      <BackBar label="내 질문" onBack={onBack} />
      <p className="text-caption text-neutral-600 -mt-2 mb-3 px-0.5">내가 올린 질문을 영역별로 모았어요</p>
      <div className="flex gap-2 flex-wrap">
        <span className="text-caption font-bold px-3.5 py-1.5 rounded-full bg-primary-600 text-white">질문 {posts.length}개</span>
        <span className="text-caption font-bold px-3.5 py-1.5 rounded-full bg-paper text-neutral-600">확인 완료 {answered}</span>
        <span className="text-caption font-bold px-3.5 py-1.5 rounded-full bg-paper text-neutral-600">대기 {waiting}</span>
      </div>
      {posts.length === 0 ? (
        <EmptyState title="아직 올린 질문이 없어요" desc="모르는 문제를 올리면 AI와 멘토가 답해 드려요." />
      ) : groups.map(([area, list]) => (
        <div key={area} className="mt-5">
          <p className="flex items-center gap-1.5 text-body font-bold text-neutral-800 px-0.5">{area} <span className="text-neutral-500">{list.length}</span></p>
          <div className="mt-2.5 rounded-card bg-paper overflow-hidden">
            {list.map((p, i) => {
              const m = meta[p.id];
              const status = m?.ai ? 'ai' : (m?.count ?? 0) > 0 ? 'done' : 'wait';
              return (
                <button key={p.id} onClick={() => onOpen(p.id)} className={`block w-full text-left p-4 ${i > 0 ? 'border-t border-line' : ''}`}>
                  <div className="flex items-start gap-2">
                    {p.body
                      ? <MathText text={p.body} rich className="flex-1 min-w-0 text-section font-bold text-neutral-900 leading-snug line-clamp-2" />
                      : <p className="flex-1 min-w-0 text-section font-bold text-neutral-900">사진으로 올린 질문</p>}
                    {status === 'ai' ? <AiChip done />
                      : status === 'done' ? <span className={BADGE}>답변 완료</span>
                      : <span className={BADGE}>답변 대기</span>}
                  </div>
                  {p.source && <p className="mt-1 text-caption text-neutral-600 truncate">{p.source}{p.source_page ? ` · ${p.source_page}` : ''}</p>}
                  <p className="text-micro text-neutral-500 mt-1.5">{ago(p.created_at)} · {status === 'wait' ? '답변 기다리는 중' : `답변 ${m?.count ?? 0}`} · 공감 {rxMap[p.id]?.length ?? 0} · 도움됐어요 {m?.helpful ?? 0}</p>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

type View = { k: 'list' } | { k: 'write' } | { k: 'mine' } | { k: 'detail'; id: string; from: 'list' | 'mine' };

export function Board({ focusId }: { focusId?: string }) {
  const { profile } = useAuth();
  const members = useGroupMembers();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState<Subject>('english');
  const [cat, setCat] = useState<string>('all');
  const [view, setView] = useState<View>({ k: 'list' });

  // 글쓰기 폼
  const [area, setArea] = useState<string>('독해');
  const [mathUnit, setMathUnit] = useState<string>(MATH_UNIT_NAMES[0]);
  const [source, setSource] = useState('');
  const [sourcePage, setSourcePage] = useState('');
  const [body, setBody] = useState('');
  const [images, setImages] = useState<PhotoItem[]>([]);
  const [docFiles, setDocFiles] = useState<{ file: File; name: string }[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [aiMsg, setAiMsg] = useState('');
  const [commentsNonce, setCommentsNonce] = useState(0);
  // 질문 하루 2개 제한 + 포도알(질문 1개 = 포도알 7개 = 포도 1송이 소모). 포도알은 투데이 미션 완료로 적립.
  const DAILY_Q_LIMIT = 2;
  const GRAPES_PER_BUNCH = 7;
  const [todayCount, setTodayCount] = useState(0);
  const [points, setPoints] = useState<number | null>(null);
  const isStudent = profile?.role === 'student';
  useEffect(() => {
    if (!profile?.id) return;
    const kstToday = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const dayStart = new Date(kstToday + 'T00:00:00+09:00').toISOString();
    (async () => {
      const { count } = await supabase.from('board_posts').select('id', { count: 'exact', head: true })
        .eq('author_id', profile.id).eq('board_type', 'question').gte('created_at', dayStart);
      setTodayCount(count || 0);
      const { data } = await supabase.from('user_points').select('points').eq('user_id', profile.id).maybeSingle();
      setPoints((data as { points?: number } | null)?.points ?? 0);
    })();
  }, [profile?.id]);

  async function load() {
    const { data } = await supabase
      .from('board_posts')
      .select('*')
      .eq('is_notice', false)
      .eq('board_type', 'question')
      .order('created_at', { ascending: false });
    setPosts((data || []) as Post[]);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  // 알림에서 넘어온 글은 바로 상세로 열고, 목록 필터도 그 글에 맞춰요
  const focusDone = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || focusDone.current === focusId) return;
    const p = posts.find(x => x.id === focusId);
    if (p) { focusDone.current = focusId; setSubject(p.subject === 'math' ? 'math' : 'english'); setCat('all'); setView({ k: 'detail', id: p.id, from: 'list' }); }
  }, [focusId, posts]);

  async function addImages(files: File[]) {
    // 멘티 질문 사진: 문제 부분만 자동 크롭 + 선명화
    const processed = await Promise.all(files.map(async f => {
      const out = await enhancePhoto(f);
      const preview: string = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsDataURL(out);
      });
      return { file: out, preview };
    }));
    setImages(prev => [...prev, ...processed]);
  }
  function removeImage(i: number) { setImages(prev => prev.filter((_, idx) => idx !== i)); }
  function addDocs(files: File[]) { setDocFiles(prev => [...prev, ...files.map(f => ({ file: f, name: f.name }))]); }
  function removeDoc(i: number) { setDocFiles(prev => prev.filter((_, idx) => idx !== i)); }

  // 선택 영역을 서식 마커로 감싼다 (**굵게** __밑줄__ ==형광펜== !!빨강!!)
  function wrapSelection(mark: string) {
    const el = bodyRef.current;
    if (!el) return;
    const s = el.selectionStart ?? body.length;
    const e = el.selectionEnd ?? body.length;
    const sel = body.slice(s, e) || '텍스트';
    const next = body.slice(0, s) + mark + sel + mark + body.slice(e);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + mark.length, s + mark.length + sel.length); });
  }

  function resetForm() {
    setArea('독해'); setSource(''); setSourcePage(''); setBody(''); setImages([]); setDocFiles([]); setAttachOpen(false); setMsg('');
  }

  async function submit() {
    if (!source.trim()) { setMsg('문제 출처를 입력해 주세요.'); return; }
    if (!body.trim() && images.length === 0) { setMsg('질문 내용을 쓰거나 사진을 올려 주세요.'); return; }
    if (!profile) return;
    if (isStudent) {
      if (todayCount >= DAILY_Q_LIMIT) { setMsg(`질문은 하루 ${DAILY_Q_LIMIT}개까지 올릴 수 있어요. 내일 다시 올려 주세요.`); return; }
      if (points !== null && points < GRAPES_PER_BUNCH) { setMsg(`질문에는 포도알 ${GRAPES_PER_BUNCH}개(포도 1송이)가 필요해요. 투데이 미션을 완료해서 포도알을 모아 보세요.`); return; }
    }
    setSaving(true); setMsg('');

    const imagePaths: string[] = [];
    for (const it of images) {
      const { path, error } = await uploadNoteImage(it.file, profile.id);
      if (error) { setSaving(false); setMsg('사진을 올리지 못했어요. 다시 시도해 주세요.'); return; }
      if (path) imagePaths.push(path);
    }
    // 파일(PDF/문서 등)도 같은 버킷에 올려 image_urls 에 함께 저장 (확장자로 사진과 구분)
    for (const d of docFiles) {
      if (d.file.size > 15 * 1024 * 1024) { setSaving(false); setMsg(`'${d.name}' 파일이 15MB를 넘어요. 더 작은 파일로 올려 주세요.`); return; }
      const { path, error } = await uploadNoteImage(d.file, profile.id);
      if (error) { setSaving(false); setMsg('파일을 올리지 못했어요. 다시 시도해 주세요.'); return; }
      if (path) imagePaths.push(path);
    }

    const { data: inserted, error } = await supabase.from('board_posts').insert({
      group_code: profile.group_code,
      subject,
      area: subject === 'math' ? mathUnit : area,
      source: source.trim(),
      source_page: sourcePage.trim(),
      body: body.trim(),
      image_url: imagePaths[0] ?? null,
      image_urls: imagePaths,
      author_name: profile.name,
    }).select('id').single();
    setSaving(false);
    if (error || !inserted) { setMsg('질문을 등록하지 못했어요. 다시 시도해 주세요.'); return; }
    resetForm();
    setCat('all');
    setView({ k: 'list' });
    load();

    // 질문 1개 = 포도 1송이(포도알 7개) 소모 + 하루 카운트 증가 (학생만)
    if (isStudent) {
      setTodayCount(c => c + 1);
      setPoints(p => (p !== null ? Math.max(0, p - GRAPES_PER_BUNCH) : p));
      // spend_points RPC로 실제 차감(잔액 반환). RPC 미적용 환경이면 조용히 무시(하루 2개 하드캡은 유지).
      supabase.rpc('spend_points', { p_amount: GRAPES_PER_BUNCH, p_source: 'board_question' }).then(
        ({ data }) => { if (typeof data === 'number' && data >= 0) setPoints(data); },
        () => {},
      );
    }

    // 멘티(학생)가 올린 질문은 AI 멘토가 자동으로 답변을 달아줌
    if (profile.role === 'student') {
      setAiMsg('AI가 답변을 다는 중이에요. 몇 초 걸려요.');
      supabase.functions
        .invoke('ai-board-answer', { body: { post_id: inserted.id } })
        .then(({ error: aiErr }) => {
          setAiMsg(aiErr ? 'AI 답변은 실패했지만 질문은 올라갔어요. 멘토가 답해 드릴 거예요.' : 'AI 답변이 달렸어요. 질문을 눌러 확인해 보세요.');
          load();
          setCommentsNonce(n => n + 1);
        })
        .catch(() => setAiMsg('AI 답변은 실패했지만 질문은 올라갔어요. 멘토가 답해 드릴 거예요.'));
    }
  }

  const [, setBlockTick] = useState(0);
  useEffect(() => { syncBlocks().then(() => setBlockTick(t => t + 1)); }, []);
  const sources = [...new Set(posts.map(p => p.source).filter(Boolean))].sort();
  const blocked = blockedIds();
  const visible = posts.filter(p => !blocked.has(p.author_id));
  const subjectPosts = visible.filter(p => (p.subject === 'math' ? 'math' : 'english') === subject);
  const q = query.trim().toLowerCase();
  const filtered = (cat === 'all' ? subjectPosts : subjectPosts.filter(p => p.area === cat))
    .filter(p => !q || [p.body, p.source, p.source_page, p.author_name, p.area].some(v => (v || '').toLowerCase().includes(q)));
  const catTabs: string[] = subject === 'english' ? ['all', ...AREAS] : ['all', ...MATH_UNIT_NAMES];
  const myPosts = useMemo(() => posts.filter(p => p.author_id === profile?.id), [posts, profile?.id]);

  // 페이지네이션(10개씩). 필터/검색이 바뀌면 1페이지로.
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => { setPage(1); }, [subject, cat, q]);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // 보이는 글(현재 페이지 + 내 질문)의 답변 현황·공감을 한 번에 불러와요
  const [meta, setMeta] = useState<Record<string, CMeta>>({});
  const [rxMap, setRxMap] = useState<Record<string, Rx[]>>({});
  const metaIds = useMemo(() => [...new Set([...paged, ...(view.k === 'mine' ? myPosts : [])].map(p => p.id))].slice(0, 120), [paged, myPosts, view.k]);
  const metaKey = metaIds.join(',');
  useEffect(() => {
    if (!metaIds.length) return;
    let off = false;
    (async () => {
      const [{ data: cs }, { data: rs }] = await Promise.all([
        supabase.from('board_comments').select('id, post_id, ai_generated, author_name').in('post_id', metaIds),
        supabase.from('reactions').select('id, user_id, emoji, target_id').eq('target_type', 'board_post').in('target_id', metaIds),
      ]);
      if (off) return;
      const cPost: Record<string, string> = {};
      for (const c of (cs || []) as { id: string; post_id: string }[]) cPost[c.id] = c.post_id;
      const cIds = Object.keys(cPost);
      const { data: hr } = cIds.length ? await supabase.from('board_comment_reactions').select('comment_id').eq('emoji', HELPFUL).in('comment_id', cIds) : { data: [] as { comment_id: string }[] };
      if (off) return;
      const m: Record<string, CMeta> = {};
      for (const id of metaIds) m[id] = { count: 0, ai: false, helpful: 0 };
      for (const h of (hr || []) as { comment_id: string }[]) { const x = m[cPost[h.comment_id]]; if (x) x.helpful = (x.helpful || 0) + 1; }
      for (const c of (cs || []) as { post_id: string; ai_generated: boolean; author_name: string }[]) {
        const x = m[c.post_id]; if (!x) continue;
        x.count++; if (isAiComment(c)) x.ai = true;
      }
      setMeta(prev => ({ ...prev, ...m }));
      if (rs) {
        const r: Record<string, Rx[]> = {};
        for (const id of metaIds) r[id] = [];
        for (const x of rs as (Rx & { target_id: string })[]) r[x.target_id]?.push({ id: x.id, user_id: x.user_id, emoji: x.emoji });
        setRxMap(prev => ({ ...prev, ...r }));
      }
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaKey, commentsNonce]);

  const remaining = Math.max(0, DAILY_Q_LIMIT - todayCount);
  const openWrite = () => { resetForm(); setView({ k: 'write' }); scrollAppTop(); };

  // ── 상세 ──
  if (view.k === 'detail') {
    const p = posts.find(x => x.id === view.id);
    if (p) {
      const back = () => setView(view.from === 'mine' ? { k: 'mine' } : { k: 'list' });
      return <PostDetail key={p.id} post={p} onBack={back} onDeleted={() => { back(); load(); }} reloadKey={commentsNonce} authorBadge={memberBadge(members[p.author_id])} />;
    }
  }

  // ── 내 질문 ──
  if (view.k === 'mine') {
    return <MyQuestions posts={myPosts} meta={meta} rxMap={rxMap} onOpen={id => setView({ k: 'detail', id, from: 'mine' })} onBack={() => setView({ k: 'list' })} />;
  }

  // ── 질문 작성 (WF 46) ──
  if (view.k === 'write') {
    const chip = (on: boolean) => `text-body font-bold px-4 py-2 rounded-full transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-600'}`;
    const input = 'w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 outline-none border border-transparent focus:border-primary-400';
    return (
      <div className="pb-28">
        <BackBar label="질문하기" onBack={() => setView({ k: 'list' })} />
        <div className="rounded-card bg-paper p-4">

        <p className="text-caption font-bold text-neutral-600 mb-2">과목</p>
        <div className="flex rounded-control bg-primary-200 p-1 mb-4">
          {([['english', '영어'], ['math', '수학']] as [Subject, string][]).map(([s, l]) => (
            <button key={s} onClick={() => setSubject(s)} className={`flex-1 text-body py-2 rounded-control ${subject === s ? 'bg-paper text-primary-800 font-bold' : 'text-neutral-600 font-medium'}`}>{l}</button>
          ))}
        </div>

        <p className="text-caption font-bold text-neutral-600 mb-2">유형</p>
        <div className="flex gap-2 flex-wrap mb-4">
          {subject === 'english'
            ? AREAS.map(a => <button key={a} onClick={() => setArea(a)} className={chip(area === a)}>{a}</button>)
            : MATH_UNIT_NAMES.map(u => <button key={u} onClick={() => setMathUnit(u)} className={chip(mathUnit === u)}>{u}</button>)}
        </div>

        <p className="text-caption font-bold text-neutral-600 mb-2">문제 출처 <span className="text-danger">*</span></p>
        <input aria-label="출처" type="text" list="board-source-list" value={source} onChange={e => setSource(e.target.value)} placeholder="예: 김영편입 문법 / 2024 가천대 기출" className={`${input} mb-2`} />
        <datalist id="board-source-list">{sources.map(s => <option key={s} value={s} />)}</datalist>
        <input aria-label="페이지·번호" type="text" value={sourcePage} onChange={e => setSourcePage(e.target.value)} placeholder="페이지 / 번호 (예: p.42 · 12번)" className={`${input} mb-4`} />

        <p className="text-caption font-bold text-neutral-600 mb-2">문제 첨부</p>
        <div className="flex gap-2">
          <button onClick={() => setAttachOpen(v => !v)} className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-control text-body font-bold ${attachOpen ? 'bg-primary-200 text-primary-800' : 'bg-primary-100 text-primary-800'}`}>
            <Camera size={16} /> 사진
          </button>
          <button onClick={() => docRef.current?.click()} disabled={saving} className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-control bg-primary-100 text-body font-bold text-primary-800 disabled:opacity-50">
            <Paperclip size={16} /> 파일
          </button>
        </div>
        <input ref={docRef} type="file" className="hidden" multiple onChange={e => { addDocs(Array.from(e.target.files || [])); e.target.value = ''; }} />
        {(attachOpen || images.length > 0) && (
          <div className="mt-2">
            <MultiPhotoAttach items={images} onAdd={addImages} onRemove={removeImage} onCameraClick={() => setCameraOpen(true)} disabled={saving} />
          </div>
        )}
        {docFiles.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {docFiles.map((d, i) => (
              <span key={i} className="flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 rounded-control bg-neutral-100 text-micro text-neutral-900">
                <FileText size={13} className="text-primary-600" />
                <span className="truncate max-w-[140px]">{d.name}</span>
                <button type="button" onClick={() => removeDoc(i)} className="text-neutral-500 hover:text-danger" aria-label="파일 빼기"><X size={13} /></button>
              </span>
            ))}
          </div>
        )}

        <p className="text-caption font-bold text-neutral-600 mt-4 mb-2">질문 내용</p>
        <div className="flex items-center gap-1 mb-1.5">
          <button type="button" onClick={() => wrapSelection('**')} className="w-8 h-8 flex items-center justify-center rounded-lg bg-neutral-100 text-neutral-800" title="굵게"><Bold size={15} /></button>
          <button type="button" onClick={() => wrapSelection('__')} className="w-8 h-8 flex items-center justify-center rounded-lg bg-neutral-100 text-neutral-800" title="밑줄"><Underline size={15} /></button>
          <button type="button" onClick={() => wrapSelection('==')} className="w-8 h-8 flex items-center justify-center rounded-lg bg-neutral-100 text-neutral-800" title="형광펜"><Highlighter size={15} /></button>
          <button type="button" onClick={() => wrapSelection('!!')} className="w-8 h-8 flex items-center justify-center rounded-lg bg-neutral-100 text-danger font-bold" title="빨강 글자">A</button>
        </div>
        <textarea aria-label="질문 내용" ref={bodyRef} rows={4} value={body} onChange={e => setBody(e.target.value)}
          placeholder="막힌 부분을 자세히 적을수록 답이 정확해져요" className={`${input} resize-y`} />
        {body.trim() && (
          <div className="mt-1.5 rounded-control bg-neutral-100 px-3 py-2">
            <p className="text-micro font-bold text-neutral-500 mb-0.5">미리보기</p>
            <MathText text={body} rich className="text-body text-neutral-900" />
          </div>
        )}
        </div>

        {isStudent && (
          <p className="flex items-center justify-center gap-1.5 text-micro text-neutral-600 mt-4">
            <span className="w-3 h-3 rounded-full bg-primary-600" />
            질문 1개에 포도알 {GRAPES_PER_BUNCH}개(포도 1송이)가 들어요 · 오늘 {remaining}개 남았어요
          </p>
        )}
        {msg && <p className="text-caption mt-2 text-danger">{msg}</p>}
        <ActionDock><AppButton onClick={submit} busy={saving}>{saving ? '올리는 중이에요' : '질문 등록'}</AppButton></ActionDock>
        {cameraOpen && <CameraCapture onCapture={f => { setCameraOpen(false); addImages([f]); }} onClose={() => setCameraOpen(false)} />}
      </div>
    );
  }

  // ── 목록 (WF 30) ──
  return (
    <div>
      <div className="flex items-start justify-between gap-3 mt-3">
        <p className="min-w-0 text-caption font-medium text-primary-600 self-center">모르는 문제는 바로 물어보세요</p>
        <button onClick={openWrite} className="shrink-0 inline-flex items-center gap-1.5 text-body font-bold px-4 py-2.5 rounded-control bg-primary-600 text-white">
          <PenLine size={16} /> 질문하기
        </button>
      </div>

      <div className="flex items-center gap-2 mt-3 flex-wrap">
        {isStudent && <span className="text-caption font-semibold px-3 py-1.5 rounded-full bg-primary-100 text-primary-600">오늘 질문 {todayCount}/{DAILY_Q_LIMIT}</span>}
        {isStudent && points !== null && (
          <span className="inline-flex items-center gap-1.5 text-caption font-semibold px-3 py-1.5 rounded-full bg-paper text-neutral-800">
            <span className="w-3 h-3 rounded-full bg-primary-600" /> 포도알 {points}개
          </span>
        )}
        {profile && (
          <button onClick={() => setView({ k: 'mine' })} className="text-caption font-semibold px-3 py-1.5 rounded-full bg-paper text-primary-600">내 질문 {myPosts.length}</button>
        )}
        <button onClick={() => { setSearchOpen(v => !v); if (searchOpen) setQuery(''); }} className={`ml-auto w-8 h-8 flex items-center justify-center rounded-full ${searchOpen ? 'bg-primary-600 text-white' : 'bg-paper text-primary-600'}`} aria-label="검색">
          <Search size={15} />
        </button>
      </div>

      {searchOpen && (
        <div className="relative mt-2.5">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none" />
          <input aria-label="질문 검색" type="text" autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="내용·출처·작성자·유형으로 검색"
            className="w-full rounded-control bg-paper pl-9 pr-9 py-2.5 text-body text-neutral-900 outline-none border border-transparent focus:border-primary-400" />
          {query && <button onClick={() => setQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500" aria-label="검색어 지우기"><X size={15} /></button>}
        </div>
      )}

      {aiMsg && (
        <div className="mt-3 flex items-start gap-1.5 rounded-control bg-primary-100 px-3 py-2.5 text-caption font-semibold text-primary-800">
          <Sparkles size={13} className="mt-0.5 shrink-0" /> <span className="flex-1">{aiMsg}</span>
          <button onClick={() => setAiMsg('')} className="text-neutral-500" aria-label="닫기"><X size={13} /></button>
        </div>
      )}

      {/* 과목 + 유형 필터 */}
      <div className="flex gap-1.5 mt-3 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
        <div className="inline-flex shrink-0 rounded-control bg-primary-200 p-1 mr-1">
          {([['english', '영어'], ['math', '수학']] as [Subject, string][]).map(([s, l]) => (
            <button key={s} onClick={() => { setSubject(s); setCat('all'); }}
              className={`text-caption px-3 py-1.5 rounded-control ${subject === s ? 'bg-paper text-primary-800 font-bold' : 'text-neutral-600 font-medium'}`}>{l}</button>
          ))}
        </div>
        {catTabs.map(v => (
          <button key={v} onClick={() => setCat(v)}
            className={`shrink-0 text-caption font-bold px-3.5 py-1.5 rounded-full ${cat === v ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>
            {v === 'all' ? '전체' : v}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingCards />
      ) : filtered.length === 0 ? (
        q
          ? <EmptyState title="검색 결과가 없어요" desc={`'${query.trim()}'에 맞는 질문을 찾지 못했어요. 다른 단어로 검색해 보세요.`} />
          : <EmptyState title="아직 올라온 질문이 없어요" desc="모르는 문제를 올리면 AI와 멘토가 답해 드려요. 첫 질문을 올려 보세요."
              action={<button onClick={openWrite} className="px-5 py-2.5 rounded-control bg-primary-600 text-white text-body font-bold">질문하기</button>} />
      ) : (
        <>
          {paged.map(p => (
            <PostListCard key={p.id} post={p} meta={meta[p.id]} rx={rxMap[p.id]} authorBadge={memberBadge(members[p.author_id])}
              onOpen={() => setView({ k: 'detail', id: p.id, from: 'list' })} />
          ))}
          <Pager page={page} totalPages={totalPages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
