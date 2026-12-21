import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { uploadNoteImage } from '@/lib/storage';
import { CameraCapture } from '@/components/CameraCapture';
import { DrawingPad } from '@/components/DrawingPad';
import { PhotoPickButton } from '@/components/PhotoPickButton';
import { ZoomableImage, PreviewThumb } from '@/components/ImageViewer';
import { MathText } from '@/components/MathText';
import { Reactions } from '@/components/Reactions';
import { enhancePhoto } from '@/lib/imageProcess';
import { MessageSquare, Send, Sparkles, Loader2, Camera, PenLine, X, BookmarkPlus, BookmarkCheck, CornerDownRight } from 'lucide-react';

interface CommentRow {
  id: string;
  author_id: string;
  author_name: string;
  author_role: string;
  body: string;
  image_url: string | null;
  ai_generated: boolean;
  created_at: string;
  parent_id: string | null;
}

const MATH_SYMBOLS = ['√', '∫', '∑', 'π', 'θ', '≤', '≥', '≠', '≈', '∞', '±', '×', '÷', '²', '³', '^', '→', '∂', '∇', '∈', '∴'];

function fmt(ts: string) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// reviewer: 멘토·운영진이 멘티 노트를 볼 때 (본인용 AI 진단 버튼 숨김, 코멘트 남기기 문구)
export function NoteComments({ noteId, subject, reviewer }: { noteId: string; subject?: string; reviewer?: boolean }) {
  const { profile } = useAuth();
  const isMath = subject === 'math';
  // 과목별 색: 영어=초록, 수학=보라
  const acc = {
    t6: isMath ? 'text-primary-600' : 'text-primary-800',
    t7: isMath ? 'text-primary-600' : 'text-primary-800',
    t5: isMath ? 'text-primary-600' : 'text-primary-800',
    th8: isMath ? 'hover:text-primary-600' : 'hover:text-primary-800',
    b2: isMath ? 'border-primary-100' : 'border-primary-200',
    bg50: isMath ? 'bg-primary-100' : 'bg-primary-100',
    bh100: isMath ? 'hover:bg-primary-100' : 'hover:bg-success-soft',
    s: isMath ? 'bg-primary-600' : 'bg-primary-600',
    sh: isMath ? 'hover:bg-primary-600' : 'hover:bg-primary-600',
    f4: isMath ? 'focus:border-primary-200' : 'focus:border-primary-500',
    panel: isMath ? 'bg-primary-100' : 'bg-primary-100',
    draw: isMath ? 'bg-primary-100 text-primary-600 border border-primary-200 hover:bg-primary-100' : 'bg-primary-100 text-primary-800 border border-primary-200 hover:bg-primary-100',
  };
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [body, setBody] = useState('');
  const [img, setImg] = useState<{ file: File; preview: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState('');
  const [isAiDraft, setIsAiDraft] = useState(false);

  async function load() {
    const { data } = await supabase
      .from('comments')
      .select('id, author_id, author_name, author_role, body, image_url, ai_generated, created_at, parent_id')
      .eq('note_id', noteId)
      .order('created_at', { ascending: true });
    setComments((data || []) as CommentRow[]);
    setLoaded(true);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  function applyImage(file: File) {
    const reader = new FileReader();
    reader.onload = () => setImg({ file, preview: reader.result as string });
    reader.readAsDataURL(file);
  }
  async function attachPhoto(file: File) {
    applyImage(await enhancePhoto(file));
  }

  async function generateAI() {
    if (generating) return;
    setAiError('');
    setGenerating(true);
    const { data, error } = await supabase.functions.invoke('ai-mentor-comment', {
      body: { note_id: noteId },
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
      } catch {
        // ignore parse errors — keep generic message
      }
      setAiError(msg);
      return;
    }
    if (!data?.text) {
      setAiError('AI 답변이 비어 있어요. 다시 시도해 주세요.');
      return;
    }
    setBody(data.text);
    setIsAiDraft(true);
  }

  // ── AI 진단 (diagnose-error): 학생이 쓴 자가진단(체크 원인·정답근거·교정) 검증 + 사고/지식 판정 ──
  const [diag, setDiag] = useState<{ answer?: string; verdict?: string; subtype?: string; confidence?: number; cause_check?: { ok?: boolean; say?: string }; evidence_check?: { ok?: boolean; say?: string }; correction_check?: { ok?: boolean; say?: string }; solution?: string } | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagErr, setDiagErr] = useState('');
  const [diagEventId, setDiagEventId] = useState<string | null>(null);
  const [diagConfirmed, setDiagConfirmed] = useState<boolean | null>(null);

  async function runDiagnose() {
    if (diagLoading) return;
    setDiagErr(''); setDiagLoading(true); setDiag(null); setDiagConfirmed(null); setDiagEventId(null);
    const { data, error } = await supabase.functions.invoke('diagnose-error', { body: { note_id: noteId } });
    setDiagLoading(false);
    if (error || !data?.diagnosis) {
      let msg = 'AI 진단을 하지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep generic */ }
      setDiagErr(msg); return;
    }
    setDiag(data.diagnosis);
    const { data: ev } = await supabase.from('error_events').select('id').eq('note_id', noteId).order('created_at', { ascending: false }).limit(1).maybeSingle();
    setDiagEventId((ev as { id?: string } | null)?.id ?? null);
  }
  async function confirmDiag(agree: boolean) {
    setDiagConfirmed(agree);
    if (diagEventId) await supabase.from('error_events').update({ corrected: true }).eq('id', diagEventId);
  }

  async function send() {
    const text = body.trim();
    if ((!text && !img) || sending) return;
    setSending(true);

    let imagePath: string | null = null;
    if (img && profile) {
      const { path, error: upErr } = await uploadNoteImage(img.file, profile.id);
      if (upErr) { setSending(false); setAiError('사진을 올리지 못했어요. 다시 시도해 주세요.'); return; }
      imagePath = path;
    }

    const { error } = await supabase.from('comments').insert({
      note_id: noteId,
      body: text,
      image_url: imagePath,
      author_name: profile?.name || '',
      author_role: profile?.role || '',
      ai_generated: isAiDraft,
    });
    setSending(false);
    if (!error) {
      // 멘토가 코멘트를 달면 학생에게 이메일 알림 (앱 알림은 DB 트리거로 자동)
      if (profile?.role === 'mentor') {
        supabase.functions.invoke('notify-comment-email', { body: { note_id: noteId, body: text } }).catch(() => {});
      }
      setBody('');
      setImg(null);
      setIsAiDraft(false);
      load();
    }
  }

  // 답글: 해당 댓글(parentId) 밑에 달림 (텍스트 전용 간단 입력)
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  async function sendReply(parentId: string) {
    const text = replyText.trim();
    if (!text || replySending || !profile) return;
    setReplySending(true);
    const { error } = await supabase.from('comments').insert({
      note_id: noteId,
      parent_id: parentId,
      body: text,
      author_name: profile.name || '',
      author_role: profile.role || '',
    });
    setReplySending(false);
    if (!error) {
      if (profile.role === 'mentor') {
        supabase.functions.invoke('notify-comment-email', { body: { note_id: noteId, body: text } }).catch(() => {});
      }
      setReplyTo(null); setReplyText(''); load();
    }
  }

  async function remove(id: string) {
    await supabase.from('comments').delete().eq('id', id);
    load();
  }

  const isMentor = profile?.role === 'mentor';
  const asReviewer = isMentor || !!reviewer;
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  // 멘토: 부적절한 AI 답변을 지시(프롬프트) 입력해 다시 생성
  const [fixId, setFixId] = useState<string | null>(null);
  const [fixText, setFixText] = useState('');
  const [fixing, setFixing] = useState(false);
  const [fixErr, setFixErr] = useState('');
  async function regenerate(commentId: string) {
    const instruction = fixText.trim();
    if (!instruction || fixing) return;
    setFixing(true); setFixErr('');
    const { data, error } = await supabase.functions.invoke('ai-mentor-comment', {
      body: { note_id: noteId, instruction },
    });
    if (error || !data?.text) {
      let msg = 'AI 답변을 다시 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setFixing(false); setFixErr(msg);
      return;
    }
    await supabase.from('comments').update({ body: data.text, ai_generated: true }).eq('id', commentId);
    setFixing(false); setFixId(null); setFixText('');
    load();
  }

  async function saveEdit(id: string) {
    const t = editText.trim();
    if (!t) return;
    await supabase.from('comments').update({ body: t }).eq('id', id);
    setEditId(null); setEditText(''); load();
  }

  // 멘토: 검증된 답변을 편입영어/편입수학 AI 지식베이스에 저장 (RAG)
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [knowErrId, setKnowErrId] = useState<string | null>(null);
  const [knowErrMsg, setKnowErrMsg] = useState('');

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
    // 교정본을 편집창에 넣어 멘토가 검토 후 저장하게
    setEditId(c.id); setEditText(data.text);
  }
  async function saveToKnowledge(c: CommentRow) {
    if (savingId) return;
    setSavingId(c.id); setKnowErrId(null); setKnowErrMsg('');
    const { data, error } = await supabase.functions.invoke('save-knowledge', {
      body: { source_type: 'note', source_id: noteId, solution_text: c.body },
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

  const childrenOf = (id: string) => comments.filter(c => c.parent_id === id);
  const topLevel = comments.filter(c => !c.parent_id);

  function renderComment(c: CommentRow, depth: number) {
    const kids = childrenOf(c.id);
    return (
      <div key={c.id} className={depth > 0 ? 'mt-1.5 pl-3.5 border-l-2 border-line' : ''}>
        <div
          className={`rounded-lg px-3 py-2 text-caption ${
            c.author_role === 'mentor' ? 'bg-neutral-100 border border-info-soft' : 'bg-primary-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-micro font-bold text-neutral-600">
              {c.author_name || '익명'}
              {c.author_role === 'mentor' && <span className="ml-1 text-primary-800">· 멘토</span>}
              {c.ai_generated && (
                <span className={`ml-1 inline-flex items-center gap-0.5 ${acc.t6}`}>
                  <Sparkles size={10} /> AI
                </span>
              )}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-micro text-neutral-500">{fmt(c.created_at)}</span>
              {(c.author_id === profile?.id || isMentor) && editId !== c.id && fixId !== c.id && (
                <>
                  {isMentor && c.ai_generated && (
                    <button onClick={() => { setFixId(c.id); setFixText(''); setFixErr(''); }} className={`text-micro font-semibold ${acc.t6} ${acc.th8}`}>AI로 고치기</button>
                  )}
                  {isMentor && c.body && (
                    <button
                      onClick={() => proofread(c)}
                      disabled={proofId === c.id}
                      className={`flex items-center gap-0.5 text-micro font-semibold disabled:opacity-50 ${acc.t6} ${acc.th8}`}
                    >
                      {proofId === c.id ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                      AI 교정
                    </button>
                  )}
                  {isMentor && c.body && (
                    savedIds.has(c.id) ? (
                      <span className="flex items-center gap-0.5 text-micro font-semibold text-primary-800"><BookmarkCheck size={11} /> 저장됨</span>
                    ) : (
                      <button
                        onClick={() => saveToKnowledge(c)}
                        disabled={savingId === c.id}
                        className={`flex items-center gap-0.5 text-micro font-semibold ${acc.t6} ${acc.th8} disabled:opacity-50`}
                      >
                        {savingId === c.id ? <Loader2 size={11} className="animate-spin" /> : <BookmarkPlus size={11} />}
                        지식베이스 저장
                      </button>
                    )
                  )}
                  <button onClick={() => { setEditId(c.id); setEditText(c.body); }} className="text-micro text-neutral-500 hover:text-primary-800">편집</button>
                  {isMentor && (
                    <button onClick={() => remove(c.id)} className="text-micro text-danger hover:text-danger">삭제</button>
                  )}
                </>
              )}
            </div>
          </div>
          {editId === c.id ? (
            <div className="mt-1">
              <textarea aria-label="코멘트 수정" value={editText} onChange={e => setEditText(e.target.value)} rows={3} className="w-full border border-primary-500 rounded-lg px-2 py-1 text-caption outline-none resize-y bg-paper" />
              <div className="flex gap-2 mt-1">
                <button onClick={() => saveEdit(c.id)} className="text-micro font-bold text-primary-800">저장</button>
                <button onClick={() => { setEditId(null); setEditText(''); }} className="text-micro text-neutral-500">취소</button>
              </div>
            </div>
          ) : (
            <>
              {c.body && <MathText text={c.body} className={`text-neutral-800 mt-0.5 ${c.ai_generated ? '' : ''}`} />}
              {c.image_url && (
                <div className="mt-1.5">
                  <ZoomableImage src={c.image_url} alt="첨부" className="max-h-[70vh] rounded-lg border border-line bg-primary-100" />
                </div>
              )}
              {knowErrId === c.id && <p className="mt-1 text-micro text-danger">{knowErrMsg}</p>}
              {proofErrId === c.id && <p className="mt-1 text-micro text-danger">{proofErrMsg}</p>}
              {/* 멘토: 이 AI 답변이 부적절하면 지시를 입력해 다시 생성 */}
              {fixId === c.id && (
                <div className={`mt-2 rounded-lg border ${acc.b2} ${acc.panel} p-2`}>
                  <p className={`text-micro font-bold ${acc.t7} mb-1`}>AI에게 줄 지시 — 이대로 다시 첨삭해요</p>
                  <textarea aria-label="AI에게 줄 지시"
                    value={fixText}
                    onChange={e => setFixText(e.target.value)}
                    rows={2}
                    placeholder="예: 정답은 ②가 맞아요. 밑줄의 that of를 근거로 비교 대상의 단·복수를 다시 설명해 주세요."
                    className={`w-full border ${acc.b2} rounded-lg px-2 py-1.5 text-caption outline-none ${acc.f4} resize-y bg-paper`}
                  />
                  <div className="flex gap-2 mt-1.5">
                    <button onClick={() => regenerate(c.id)} disabled={fixing || !fixText.trim()} className={`flex items-center gap-1 text-micro font-bold text-white ${acc.s} rounded-lg px-3 py-1.5 ${acc.sh} transition-colors disabled:opacity-50`}>
                      {fixing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                      {fixing ? '다시 생성 중…' : '이 지시로 다시 생성'}
                    </button>
                    <button onClick={() => { setFixId(null); setFixText(''); setFixErr(''); }} disabled={fixing} className="text-micro font-bold text-neutral-500 px-2 py-1.5">취소</button>
                  </div>
                  {fixErr && <p className="text-micro text-danger mt-1">{fixErr}</p>}
                  <p className="text-micro text-neutral-500 mt-1">생성되면 이 답변이 새 내용으로 교체돼요. (이후 '편집'으로 더 다듬을 수 있어요)</p>
                </div>
              )}
            </>
          )}

          {editId !== c.id && (
            <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
              <Reactions targetType="note_comment" targetId={c.id} accent={isMath ? 'violet' : 'green'} />
              <button
                onClick={() => { setReplyTo(v => v === c.id ? null : c.id); setReplyText(''); }}
                className="inline-flex items-center gap-0.5 text-micro font-semibold text-neutral-500 hover:text-primary-800 ml-auto"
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
              className={`flex-1 border border-line rounded-xl px-3 py-1.5 text-caption text-neutral-800 outline-none resize-y bg-paper ${acc.f4}`}
            />
            <button
              onClick={() => sendReply(c.id)}
              disabled={replySending || !replyText.trim()}
              className={`shrink-0 flex items-center justify-center w-8 h-8 rounded-xl text-white transition-colors disabled:opacity-50 ${acc.s} ${acc.sh}`}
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
    <div className="mt-3 pt-2.5 border-t border-dashed border-line">
      {/* AI 진단 — 내가 쓴 분석(원인·정답근거·교정)을 AI가 검증하고 사고/지식 판정 (멘티 본인만) */}
      <div className={reviewer ? 'hidden' : 'mb-3'}>
        <button
          onClick={runDiagnose}
          disabled={diagLoading}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-micro font-bold text-white transition-colors disabled:opacity-50 ${acc.s} ${acc.sh}`}
        >
          {diagLoading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
          {diagLoading ? 'AI가 네 분석 검증 중…' : '🔎 AI 진단 (내 분석 검증)'}
        </button>
        {diagErr && <p className="mt-1 text-micro text-danger">{diagErr}</p>}

        {diag && (
          <div className={`mt-2 rounded-xl border ${acc.b2} ${acc.panel} p-3 space-y-2`}>
            <div className="flex items-center gap-1.5 flex-wrap">
              {diag.subtype && <span className="text-micro font-black px-2 py-0.5 rounded-full bg-primary-100 text-primary-800">{diag.subtype}</span>}
              {typeof diag.confidence === 'number' && <span className="text-micro text-neutral-500">확신 {Math.round(diag.confidence * 100)}%</span>}
            </div>
            {diag.answer && <p className="text-caption text-neutral-800"><span className="font-bold">🎯 정답</span> {diag.answer}</p>}
            {diag.cause_check?.say && (
              <p className="text-caption text-neutral-800"><span className="font-bold">{diag.cause_check.ok ? '✅' : '❌'} 체크한 원인</span> {diag.cause_check.say}</p>
            )}
            {diag.evidence_check?.say && (
              <p className="text-caption text-neutral-800"><span className="font-bold">{diag.evidence_check.ok ? '✅' : '📝'} 정답근거</span> {diag.evidence_check.say}</p>
            )}
            {diag.correction_check?.say && (
              <p className="text-caption text-neutral-800"><span className="font-bold">{diag.correction_check.ok ? '✅' : '🔧'} 네 교정</span> {diag.correction_check.say}</p>
            )}
            {diag.solution && <p className="text-caption text-primary-800 font-semibold"><span className="font-bold">💡 </span>{diag.solution}</p>}

            {diagConfirmed === null ? (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-micro font-bold text-neutral-600">이 진단 맞아?</span>
                <button onClick={() => confirmDiag(true)} className="text-micro font-bold px-2.5 py-1 rounded-lg bg-primary-100 text-primary-800 border border-primary-200">⭕ 맞아</button>
                <button onClick={() => confirmDiag(false)} className="text-micro font-bold px-2.5 py-1 rounded-lg bg-paper text-neutral-500 border border-line">❌ 아니야</button>
              </div>
            ) : (
              <p className="text-micro text-primary-800 font-semibold pt-1">{diagConfirmed ? '좋아요. 같은 유형을 또 틀리는지 복습 때 확인할게요.' : '알겠어요. 내 생각을 아래 코멘트로 남겨 주세요. 다시 봐 드릴게요.'}</p>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 text-micro font-bold text-neutral-600 mb-2">
        <MessageSquare size={13} /> 멘토 코멘트{comments.length > 0 ? ` (${comments.length})` : ''}
      </div>

      {loaded && comments.length === 0 && (
        <p className="text-micro text-neutral-500 mb-2">
          {reviewer || isMentor ? '아직 코멘트가 없어요. 첫 피드백을 남겨 주세요.' : '아직 멘토 코멘트가 없어요.'}
        </p>
      )}

      <div className="space-y-1.5">
        {topLevel.map(c => renderComment(c, 0))}
      </div>

      {/* 멘토 전용: AI 자동답변 초안 생성 */}
      {isMentor && (
        <div className="mt-2.5">
          <button
            onClick={generateAI}
            disabled={generating}
            className={`inline-flex items-center gap-1.5 rounded-xl border ${acc.b2} ${acc.bg50} px-3 py-1.5 text-micro font-bold ${acc.t7} ${acc.bh100} transition-colors disabled:opacity-50`}
          >
            {generating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            {generating ? 'AI가 오답 분석 중…' : 'AI 자동답변 생성'}
          </button>
          {isAiDraft && !generating && (
            <p className={`mt-1 text-micro ${acc.t5}`}>
              AI 초안이에요. 검토하고 고친 뒤 등록해 주세요. 등록하면 코멘트에 AI 표시가 붙어요.
            </p>
          )}
          {aiError && <p className="mt-1 text-micro text-danger">{aiError}</p>}
        </div>
      )}

      {/* 입력칸: 타이핑 + (수학이면 기호 팔레트) + 손글씨/카메라/사진이 한 박스 안에 */}
      <div className="mt-2 border border-line rounded-xl bg-paper overflow-hidden focus-within:border-primary-500 transition-colors">
        {isMath && (
          <div className="flex flex-wrap gap-1 px-2 pt-2">
            {MATH_SYMBOLS.map(s => (
              <button
                key={s}
                type="button"
                onClick={() => setBody(b => b + s)}
                className={`w-7 h-7 text-caption rounded-md border border-line bg-neutral-50 text-[#5b4b7a] hover:border-primary-200 hover:${acc.bg50} transition-colors`}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <textarea aria-label={isMentor ? '학생에게 코멘트 남기기' : '코멘트 남기기'}
          rows={isAiDraft ? 6 : 2}
          value={body}
          onChange={e => {
            setBody(e.target.value);
            if (!e.target.value.trim()) setIsAiDraft(false);
          }}
          placeholder={asReviewer ? '멘티에게 코멘트 남기기' : '멘토에게 질문·답글'}
          className="w-full px-3 py-2 text-caption text-neutral-800 outline-none resize-y bg-transparent border-0"
        />
        {body.includes('$') && (
          <div className="px-3 py-2 border-t border-dashed border-line bg-primary-100">
            <p className="text-micro font-bold text-neutral-500 mb-1">미리보기</p>
            <MathText text={body} className="text-caption text-neutral-800" />
          </div>
        )}
        {img && (
          <div className="px-2 pb-2 relative inline-block">
            <PreviewThumb src={img.preview} alt="첨부한 손글씨/사진" className="max-h-56 rounded-lg border border-line bg-primary-100" />
            <button
              type="button"
              onClick={() => setImg(null)}
              className="absolute top-1 right-3 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/70"
              aria-label="첨부 제거"
            >
              <X size={13} />
            </button>
          </div>
        )}
        <div className="flex items-center gap-2 flex-wrap px-2 py-2 border-t border-primary-100 bg-neutral-50">
          <button type="button" onClick={() => setDrawOpen(true)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary-100 ${acc.t7} border border-primary-200 text-micro font-bold hover:bg-primary-100 transition-colors`}>
            <PenLine size={13} /> 손글씨
          </button>
          <button type="button" onClick={() => setCameraOpen(true)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-paper text-neutral-600 border border-line text-micro font-bold hover:border-primary-500 transition-colors">
            <Camera size={13} /> 카메라
          </button>
          <PhotoPickButton onPick={attachPhoto} />
          <button
            onClick={send}
            disabled={sending || (!body.trim() && !img)}
            className="ml-auto shrink-0 flex items-center justify-center gap-1 px-3.5 h-9 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 transition-colors disabled:opacity-50"
          >
            <Send size={15} /> 등록
          </button>
        </div>
      </div>

      {cameraOpen && (
        <CameraCapture onCapture={f => { setCameraOpen(false); attachPhoto(f); }} onClose={() => setCameraOpen(false)} />
      )}
      {drawOpen && (
        <DrawingPad
          targets={[{ key: 'comment', label: '코멘트' }]}
          initialTarget="comment"
          onCapture={f => { setDrawOpen(false); applyImage(f); }}
          onClose={() => setDrawOpen(false)}
        />
      )}
    </div>
  );
}
