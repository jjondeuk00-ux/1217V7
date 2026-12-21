import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { MessageSquare, Send, CornerDownRight, Sparkles, Loader2, BookmarkPlus, BookmarkCheck, MoreHorizontal } from 'lucide-react';
import { MathText } from '@/components/MathText';
import { Reactions } from '@/components/Reactions';
import { ReportSheet } from '@/components/ReportSheet';
import { blockedIds } from '@/lib/moderation';

interface CommentRow {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: string;
  parent_id: string | null;
}

function fmt(ts: string) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// board_posts 의 한 글(post_id)에 대한 댓글 스레드 (그룹 RLS 적용). 댓글에 대한 답글은 그 댓글 밑에 달림.
// 멘토는 기존 답변을 AI 교정하거나 지식베이스에 저장할 수 있다.
export function CommentThread({ postId, subject = '', placeholder = '댓글 달기' }: { postId: string; subject?: string; placeholder?: string }) {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);

  // 멘토: 기존 답변 AI 첨삭(교정) → 편집창에 결과를 넣어 검토 후 저장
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

  // 멘토: 검증된 답변을 AI 지식베이스에 저장 (RAG)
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

  async function load() {
    const { data } = await supabase
      .from('board_comments')
      .select('id, author_id, author_name, body, created_at, parent_id')
      .eq('post_id', postId)
      .order('created_at', { ascending: true });
    setComments((data || []) as CommentRow[]);
  }
  useEffect(() => { load(); }, [postId]);

  async function insertComment(text: string, parentId: string | null) {
    const { error } = await supabase.from('board_comments').insert({
      post_id: postId,
      body: text,
      author_name: profile?.name || '',
      parent_id: parentId,
    });
    if (!error && profile?.role === 'mentor') {
      supabase.functions.invoke('notify-comment-email', { body: { post_id: postId, body: text } }).catch(() => {});
    }
    return !error;
  }

  async function send() {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    const ok = await insertComment(text, null);
    setSending(false);
    if (ok) { setBody(''); load(); }
  }

  async function sendReply(parentId: string) {
    const text = replyText.trim();
    if (!text || replySending) return;
    setReplySending(true);
    const ok = await insertComment(text, parentId);
    setReplySending(false);
    if (ok) { setReplyText(''); setReplyTo(null); load(); }
  }

  async function remove(id: string) {
    await supabase.from('board_comments').delete().eq('id', id);
    load();
  }
  async function saveEdit(id: string) {
    const t = editText.trim();
    if (!t) return;
    await supabase.from('board_comments').update({ body: t }).eq('id', id);
    setEditId(null); setEditText(''); load();
  }

  const [reportC, setReportC] = useState<CommentRow | null>(null);
  const blocked = blockedIds();
  const childrenOf = (id: string) => comments.filter(c => c.parent_id === id);
  const topLevel = comments.filter(c => !c.parent_id);

  function renderComment(c: CommentRow, depth: number) {
    const mine = c.author_id === profile?.id;
    if (blocked.has(c.author_id)) return null;
    const editing = editId === c.id;
    const kids = childrenOf(c.id);
    return (
      <div key={c.id} className={depth > 0 ? 'mt-1.5 pl-3.5 border-l-2 border-primary-100' : ''}>
        <div className="rounded-xl px-3 py-2.5 text-caption bg-primary-50">
          <div className="flex items-center justify-between gap-2">
            <span className="text-micro font-bold text-neutral-800">{c.author_name || '익명'}</span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-micro text-neutral-500">{fmt(c.created_at)}</span>
              {!mine && <button onClick={() => setReportC(c)} className="text-primary-400 hover:text-primary-600" aria-label="댓글 신고·차단"><MoreHorizontal size={14} /></button>}
              {(mine || isMentor) && !editing && (
                <>
                  {isMentor && c.body && (
                    <button
                      onClick={() => proofread(c)}
                      disabled={proofId === c.id}
                      className="flex items-center gap-0.5 text-micro font-semibold text-primary-600 hover:text-primary-800 disabled:opacity-50"
                    >
                      {proofId === c.id ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                      AI 교정
                    </button>
                  )}
                  {isMentor && c.body && (
                    savedIds.has(c.id) ? (
                      <span className="flex items-center gap-0.5 text-micro font-semibold text-primary-600"><BookmarkCheck size={11} /> 저장됨</span>
                    ) : (
                      <button
                        onClick={() => saveToKnowledge(c)}
                        disabled={savingId === c.id}
                        className="flex items-center gap-0.5 text-micro font-semibold text-primary-600 hover:text-primary-800 disabled:opacity-50"
                      >
                        {savingId === c.id ? <Loader2 size={11} className="animate-spin" /> : <BookmarkPlus size={11} />}
                        지식베이스 저장
                      </button>
                    )
                  )}
                  <button onClick={() => { setEditId(c.id); setEditText(c.body); }} className="text-micro text-neutral-600 hover:text-primary-600">편집</button>
                  <button onClick={() => remove(c.id)} className="text-micro text-danger">삭제</button>
                </>
              )}
            </div>
          </div>
          {editing ? (
            <div className="mt-1">
              <textarea aria-label="댓글 수정" value={editText} onChange={e => setEditText(e.target.value)} rows={2} className="w-full border border-primary-400 rounded-lg px-2 py-1 text-caption outline-none resize-y bg-paper" />
              <div className="flex gap-2 mt-1">
                <button onClick={() => saveEdit(c.id)} className="text-micro font-bold text-primary-600">저장</button>
                <button onClick={() => { setEditId(null); setEditText(''); }} className="text-micro text-neutral-600">취소</button>
              </div>
            </div>
          ) : (
            <MathText text={c.body} className={`text-neutral-900 mt-0.5 ${(c.author_name || '').includes('AI 멘토') ? '' : ''}`} />
          )}
          {knowErrId === c.id && <p className="mt-1 text-micro text-danger">{knowErrMsg}</p>}
          {proofErrId === c.id && <p className="mt-1 text-micro text-danger">{proofErrMsg}</p>}
          {!editing && (
            <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
              <Reactions targetType="board_comment" targetId={c.id} />
              <button
                onClick={() => { setReplyTo(v => v === c.id ? null : c.id); setReplyText(''); }}
                className="inline-flex items-center gap-0.5 text-micro font-semibold text-neutral-600 hover:text-primary-600 ml-auto"
              >
                <CornerDownRight size={12} /> 답글
              </button>
            </div>
          )}
        </div>

        {replyTo === c.id && (
          <div className="flex items-end gap-1.5 mt-1.5 pl-1">
            <textarea aria-label="답글"
              rows={1}
              autoFocus
              value={replyText}
              onChange={e => setReplyText(e.target.value)}
              placeholder="답글 달기"
              className="flex-1 border border-primary-100 rounded-xl px-3 py-1.5 text-caption text-neutral-900 outline-none focus:border-primary-400 resize-y bg-paper"
            />
            <button
              onClick={() => sendReply(c.id)}
              disabled={replySending || !replyText.trim()}
              className="shrink-0 flex items-center justify-center w-8 h-8 rounded-xl bg-primary-600 text-white transition-colors disabled:opacity-50"
              aria-label="답글 등록"
            >
              <Send size={13} />
            </button>
          </div>
        )}

        {kids.map(k => renderComment(k, Math.min(depth + 1, 3)))}
      </div>
    );
  }

  return (
    <div className="mt-3 pt-2.5 border-t border-dashed border-primary-100">
      <div className="flex items-center gap-1 text-micro font-bold text-neutral-600 mb-2">
        <MessageSquare size={13} /> 댓글{comments.length > 0 ? ` ${comments.length}` : ''}
      </div>
      <div className="space-y-1.5">
        {topLevel.map(c => renderComment(c, 0))}
      </div>

      <div className="flex items-end gap-1.5 mt-2">
        <textarea aria-label={placeholder}
          rows={1}
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder={placeholder}
          className="flex-1 border border-primary-100 rounded-xl px-3 py-2 text-caption text-neutral-900 outline-none focus:border-primary-400 resize-y bg-paper"
        />
        <button
          onClick={send}
          disabled={sending || !body.trim()}
          className="shrink-0 flex items-center justify-center w-9 h-9 rounded-xl bg-primary-600 text-white transition-colors disabled:opacity-50"
          aria-label="댓글 등록"
        >
          <Send size={15} />
        </button>
      </div>
      {reportC && <ReportSheet target={{ kind: 'comment', id: reportC.id, authorId: reportC.author_id, authorName: reportC.author_name }} onClose={() => setReportC(null)} onBlocked={() => load()} />}
    </div>
  );
}
