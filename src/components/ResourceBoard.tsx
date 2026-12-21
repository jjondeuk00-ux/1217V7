import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { CommentThread } from '@/components/CommentThread';
import { Reactions } from '@/components/Reactions';
import {
  uploadBoardFile, boardFileUrl, removeBoardFile,
  isImage, sizeLabel, fileEmoji, MAX_FILE_BYTES,
  type BoardFile,
} from '@/lib/boardFiles';
import { toast } from '@/lib/toast';
import { LoadingCards } from '@/components/LoadingCards';
import {
  Search, PenLine, Paperclip, Trash2, X, Download,
  Eye, MessageSquare, FolderOpen, ChevronDown, ExternalLink,
} from 'lucide-react';

// 멘토가 올리는 학습 자료 게시판. 글 구조는 board_posts(board_type='resource') 를 쓰고,
// 댓글/답글은 CommentThread, 이모지 반응은 Reactions 를 그대로 재사용한다.
// 작성 권한은 화면에서 감추는 것과 별개로 RLS(board_posts_insert)에서도 멘토로 제한된다.

const CATEGORIES = ['기출', '요약정리', '단어장', '학습법', '일정', '기타'] as const;
type Category = (typeof CATEGORIES)[number];

interface Post {
  id: string;
  author_id: string;
  author_name: string;
  title: string;
  body: string;
  category: string;
  source_url: string;
  files: BoardFile[];
  view_count: number;
  created_at: string;
}

function fmt(ts: string) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const p = (n: number) => String(n).padStart(2, '0');
  // 네이버 카페처럼 오늘 글은 시간만, 지난 글은 날짜만 보여준다.
  return sameDay ? `${p(d.getHours())}:${p(d.getMinutes())}` : `${d.getMonth() + 1}.${d.getDate()}`;
}

/** 첨부 1개. 이미지는 미리보기까지, 그 외는 다운로드 버튼만. */
function Attachment({ file }: { file: BoardFile }) {
  const [url, setUrl] = useState<string | null>(null);
  const img = isImage(file);

  useEffect(() => {
    // 비공개 버킷이라 서명 URL이 필요하다. 이미지는 바로 그려야 하므로 미리 받아둔다.
    if (!img) return;
    let alive = true;
    boardFileUrl(file.path).then(u => { if (alive) setUrl(u); });
    return () => { alive = false; };
  }, [file.path, img]);

  async function download() {
    const u = url ?? (await boardFileUrl(file.path));
    if (!u) { toast('파일 주소를 가져오지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setUrl(u);
    window.open(u, '_blank', 'noopener,noreferrer');
  }

  if (img) {
    return (
      <div className="mt-2">
        {url
          ? <img src={url} alt={file.name} className="w-full max-h-[70vh] object-contain rounded-lg border border-line bg-paper" />
          : <div className="h-32 rounded-lg border border-line bg-primary-100 animate-pulse" />}
        <button onClick={download} className="mt-1 inline-flex items-center gap-1 text-micro font-semibold text-neutral-600 hover:text-primary-800">
          <Download size={11} /> {file.name} ({sizeLabel(file.size)})
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={download}
      className="w-full flex items-center gap-2 mt-1.5 px-3 py-2.5 rounded-xl border border-line bg-paper hover:border-primary-500 hover:bg-primary-100 transition-colors text-left"
    >
      <span className="text-body shrink-0">{fileEmoji(file)}</span>
      <span className="flex-1 min-w-0 text-caption font-semibold text-neutral-800 truncate">{file.name}</span>
      <span className="shrink-0 text-micro text-neutral-500">{sizeLabel(file.size)}</span>
      <Download size={14} className="shrink-0 text-neutral-500" />
    </button>
  );
}

export function ResourceBoard({ focusId }: { focusId?: string }) {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';

  const [posts, setPosts] = useState<Post[]>([]);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<Category | ''>('');
  const [openId, setOpenId] = useState<string | null>(null);
  // 본인 자료 수정(제목·본문·출처URL)
  const [editId, setEditId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('board_posts')
      .select('id, author_id, author_name, title, body, category, source_url, files, view_count, created_at')
      .eq('board_type', 'resource')
      .order('created_at', { ascending: false })
      .limit(200);
    const rows = (data || []) as Post[];
    setPosts(rows);
    setLoading(false);

    // 목록에 댓글 수를 같이 보여준다. 글마다 따로 세면 N+1 이라 한 번에 가져와 집계한다.
    if (rows.length) {
      const { data: cs } = await supabase
        .from('board_comments')
        .select('post_id')
        .in('post_id', rows.map(r => r.id));
      const tally: Record<string, number> = {};
      for (const c of (cs || []) as { post_id: string }[]) tally[c.post_id] = (tally[c.post_id] ?? 0) + 1;
      setCommentCounts(tally);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // 검색은 제목·본문·작성자를 한꺼번에 본다. 그룹 단위라 글 수가 적어 화면에서 거른다.
  // (글이 수천 건으로 늘면 ilike 서버 검색으로 옮겨야 한다.)
  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return posts.filter(p => {
      if (cat && p.category !== cat) return false;
      if (!kw) return true;
      return (
        p.title.toLowerCase().includes(kw) ||
        p.body.toLowerCase().includes(kw) ||
        p.author_name.toLowerCase().includes(kw) ||
        (p.files || []).some(f => f.name.toLowerCase().includes(kw))
      );
    });
  }, [posts, q, cat]);

  // 조회수는 글을 펼칠 때 한 번만 올린다. (같은 세션에서 접었다 펴도 중복 집계 안 함)
  const viewed = useRef<Set<string>>(new Set());
  function toggleOpen(id: string) {
    setOpenId(prev => {
      if (prev === id) return null;
      if (!viewed.current.has(id)) {
        viewed.current.add(id);
        supabase.rpc('bump_post_view', { p_post_id: id })
          .then(() => setPosts(ps => ps.map(p => (p.id === id ? { ...p, view_count: p.view_count + 1 } : p))));
      }
      return id;
    });
  }

  // 알림에서 넘어온 글: 펼치고 스크롤 + 잠깐 강조
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [flashId, setFlashId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusId || !posts.some(p => p.id === focusId)) return;
    setOpenId(focusId);
    setFlashId(focusId);
    cardRefs.current[focusId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = setTimeout(() => setFlashId(null), 2200);
    return () => clearTimeout(t);
  }, [focusId, posts]);

  // ── 작성 폼 (멘토 전용) ────────────────────────────────
  const [writing, setWriting] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [wcat, setWcat] = useState<Category>('기출');
  // F/기둥3: 학습법·요약정리 자료를 RAG(ai_methods)에 편입할 때 쓸 과목. 선택 시 AI 코치가 근거로 인용.
  const [wsubject, setWsubject] = useState<'' | 'english' | 'math'>('');
  const [srcUrl, setSrcUrl] = useState('');
  const [picked, setPicked] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  function addFiles(list: FileList | null) {
    if (!list) return;
    const arr = [...list];
    const tooBig = arr.filter(f => f.size > MAX_FILE_BYTES);
    if (tooBig.length) setMsg(`${tooBig.map(f => f.name).join(', ')} 은(는) 20MB를 넘어 제외했어.`);
    setPicked(prev => [...prev, ...arr.filter(f => f.size <= MAX_FILE_BYTES)]);
  }

  function resetForm() {
    setTitle(''); setBody(''); setPicked([]); setWcat('기출'); setWsubject(''); setSrcUrl(''); setMsg('');
  }

  async function submit() {
    if (!profile) return;
    if (!title.trim()) { setMsg('제목을 입력해 주세요.'); return; }
    if (!profile.group_code) { setMsg('소속 그룹이 없어서 올릴 수 없어.'); return; }
    // 기출은 "대학이 공개 배포한 것만 올린다"가 운영 방침이라 출처를 반드시 남긴다.
    // 나중에 문의가 들어와도 이 링크 하나로 근거를 댈 수 있다.
    const url = srcUrl.trim();
    if (wcat === '기출') {
      if (!url) { setMsg('기출 자료는 학교가 공개한 원출처 주소를 반드시 남겨줘.'); return; }
      if (!/^https?:\/\//i.test(url)) { setMsg('출처는 http:// 또는 https:// 로 시작하는 주소여야 해.'); return; }
    }
    setSaving(true); setMsg('');

    const uploaded: BoardFile[] = [];
    for (const f of picked) {
      const { meta, error } = await uploadBoardFile(f, profile.id);
      if (error || !meta) {
        // 중간에 실패하면 이미 올라간 파일이 버킷에 남아 떠돌게 되므로 되돌린다.
        await Promise.all(uploaded.map(u => removeBoardFile(u.path)));
        setSaving(false);
        setMsg(error ?? '파일 업로드에 실패했어.');
        return;
      }
      uploaded.push(meta);
    }

    const { error } = await supabase.from('board_posts').insert({
      group_code: profile.group_code,
      board_type: 'resource',
      author_name: profile.name,
      title: title.trim(),
      body: body.trim(),
      category: wcat,
      source_url: url,
      files: uploaded,
    });
    setSaving(false);
    if (error) {
      await Promise.all(uploaded.map(u => removeBoardFile(u.path)));
      setMsg(`등록에 실패했어: ${error.message}`);
      return;
    }
    // F/기둥3: 학습법·요약정리 자료는 과목 선택 시 RAG(ai_methods)에 편입 → AI 코치가 해설 근거로 인용.
    // 베스트에포트: 실패해도 자료 등록 자체는 성공으로 처리.
    if ((wcat === '학습법' || wcat === '요약정리') && wsubject && body.trim().length >= 40) {
      supabase.functions.invoke('save-method', {
        body: { subject: wsubject, area: wcat, title: title.trim(), content: body.trim() },
      }).then(() => {}, () => {});
    }
    resetForm(); setWriting(false); load();
  }

  async function remove(p: Post) {
    if (!confirm(`"${p.title}" 자료를 삭제할까? 첨부파일도 함께 지워져.`)) return;
    const { error } = await supabase.from('board_posts').delete().eq('id', p.id);
    if (error) { toast(`삭제하지 못했어요: ${error.message}`); return; }
    await Promise.all((p.files || []).map(f => removeBoardFile(f.path)));
    load();
  }

  function startEdit(p: Post) {
    setEditId(p.id); setEditTitle(p.title); setEditBody(p.body || ''); setEditUrl(p.source_url || '');
  }
  async function saveEdit(id: string) {
    const title = editTitle.trim();
    if (!title) { toast('제목을 입력해 주세요.'); return; }
    setSavingEdit(true);
    const { error } = await supabase.from('board_posts')
      .update({ title, body: editBody.trim(), source_url: editUrl.trim() }).eq('id', id);
    setSavingEdit(false);
    if (error) { toast(`수정하지 못했어요: ${error.message}`); return; }
    setEditId(null); load();
  }

  return (
    <div>
      {/* 헤더 + 검색 */}
      <div className="bg-paper border border-line rounded-2xl p-4 mt-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-caption font-bold text-neutral-800 flex items-center gap-1.5">
              <FolderOpen size={15} className="text-primary-800" /> 자료있어요
            </h2>
            <p className="text-micro text-neutral-500 mt-0.5">
              {isMentor ? '학생들이 받아볼 학습 자료를 올려줘.' : '멘토가 올린 학습 자료를 받아볼 수 있어.'}
            </p>
          </div>
          {isMentor && (
            <button
              onClick={() => setWriting(w => !w)}
              className="flex items-center gap-1 text-caption font-bold px-3 py-2 rounded-xl bg-primary-600 text-white hover:bg-primary-600 transition-colors shrink-0"
            >
              <PenLine size={15} /> 자료 올리기
            </button>
          )}
        </div>

        <div className="relative mt-3">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="제목 · 내용 · 작성자 · 파일명 검색"
            className="w-full border border-line rounded-xl pl-9 pr-8 py-2.5 text-caption text-neutral-800 outline-none focus:border-primary-500 bg-paper"
          />
          {q && (
            <button onClick={() => setQ('')} aria-label="검색어 지우기"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-600">
              <X size={15} />
            </button>
          )}
        </div>

        <div className="flex gap-1.5 flex-wrap mt-2.5">
          {([['', '전체'], ...CATEGORIES.map(c => [c, c] as [string, string])] as [string, string][]).map(([id, label]) => {
            const on = cat === id;
            return (
              <button
                key={id || 'all'}
                onClick={() => setCat(id as Category | '')}
                className={`text-micro font-bold px-2.5 py-1.5 rounded-full border transition-colors ${on ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}
              >{label}</button>
            );
          })}
        </div>

        {/* 작성 폼 */}
        {isMentor && writing && (
          <div className="border border-line bg-primary-100 rounded-xl p-3 mt-3">
            <div className="flex gap-1.5 flex-wrap mb-2.5">
              {CATEGORIES.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setWcat(c)}
                  className={`text-micro font-bold px-2.5 py-1.5 rounded-full border transition-colors ${wcat === c ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line'}`}
                >{c}</button>
              ))}
            </div>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="제목"
              className="w-full border border-line rounded-xl px-3 py-2.5 text-caption font-semibold text-neutral-800 outline-none focus:border-primary-500 bg-paper"
            />
            <textarea
              rows={4}
              value={body}
              onChange={e => setBody(e.target.value)}
              placeholder="자료 설명 (어떤 자료인지, 어떻게 쓰면 되는지)"
              className="w-full mt-2 border border-line rounded-xl px-3 py-2.5 text-caption text-neutral-800 outline-none focus:border-primary-500 resize-y bg-paper"
            />

            {/* 학습법·요약정리는 과목 선택 시 AI 코치가 해설 근거로 인용 (RAG 편입) */}
            {(wcat === '학습법' || wcat === '요약정리') && (
              <div className="mt-2 rounded-xl border border-primary-200 bg-neutral-50 p-2.5">
                <p className="text-micro font-bold text-primary-800 mb-1.5">AI 코치에 흘려보내기 <span className="font-normal text-neutral-600">(과목 선택 시, 이 자료가 학생 해설의 근거로 인용돼요)</span></p>
                <div className="flex gap-1.5">
                  {([['', '안 함'], ['english', '영어'], ['math', '수학']] as ['' | 'english' | 'math', string][]).map(([s, l]) => (
                    <button key={s} type="button" onClick={() => setWsubject(s)}
                      className={`text-micro font-bold px-2.5 py-1.5 rounded-full border transition-colors ${wsubject === s ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line'}`}>{l}</button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-2">
              <label className="block text-micro font-bold text-neutral-600 mb-1">
                원출처 주소 {wcat === '기출' ? <span className="text-danger">*필수</span> : <span className="text-neutral-500">(선택)</span>}
              </label>
              <input
                value={srcUrl}
                onChange={e => setSrcUrl(e.target.value)}
                placeholder="https://대학 입학처 공개 페이지 주소"
                className={`w-full border rounded-xl px-3 py-2.5 text-caption text-neutral-800 outline-none focus:border-primary-500 bg-paper ${wcat === '기출' && !srcUrl.trim() ? 'border-danger/30' : 'border-line'}`}
              />
              {wcat === '기출' && (
                <p className="text-micro text-neutral-500 mt-1 leading-relaxed">
                  대학이 입학처에 직접 공개한 자료만 올려줘. 그 페이지 주소를 남겨두면 나중에 근거가 된다.
                </p>
              )}
            </div>

            <label className="flex items-center justify-center gap-1.5 mt-2 py-2.5 rounded-xl border border-dashed border-primary-200 bg-paper text-caption font-bold text-primary-800 cursor-pointer hover:bg-primary-100 transition-colors">
              <Paperclip size={14} /> 파일 첨부 (최대 20MB)
              <input type="file" multiple className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
            </label>
            {picked.length > 0 && (
              <div className="mt-2 space-y-1">
                {picked.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-paper border border-line">
                    <span className="flex-1 min-w-0 text-micro text-neutral-800 truncate">{f.name}</span>
                    <span className="shrink-0 text-micro text-neutral-500">{sizeLabel(f.size)}</span>
                    <button onClick={() => setPicked(prev => prev.filter((_, idx) => idx !== i))}
                      className="shrink-0 text-neutral-500 hover:text-danger" aria-label={`${f.name} 제외`}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button onClick={submit} disabled={saving}
              className="w-full mt-3 py-3 rounded-xl bg-primary-600 hover:bg-primary-600 text-white text-section font-bold transition-colors disabled:opacity-60">
              {saving ? '올리는 중...' : '자료 등록'}
            </button>
            {msg && <p className="text-micro mt-2 text-danger">{msg}</p>}
            <p className="text-micro text-neutral-500 mt-2 leading-relaxed">
              자료있어요 운영 방침 — <b>대학이 공개 배포한 기출</b>과 <b>직접 만든 정리본</b>만 올린다.
              학원 교재나 유료 인강 자료는 올리지 않는다.
            </p>
          </div>
        )}
      </div>

      {/* 목록 */}
      {loading ? (
        <LoadingCards />
      ) : filtered.length === 0 ? (
        <p className="text-caption text-center text-neutral-500 py-8">
          {q || cat ? '조건에 맞는 자료가 없어.' : '아직 올라온 자료가 없어.'}
        </p>
      ) : (
        <div className="mt-2.5 space-y-1.5">
          {filtered.map(p => {
            const open = openId === p.id;
            const files = p.files || [];
            const mine = p.author_id === profile?.id;
            return (
              <div
                key={p.id}
                ref={el => { cardRefs.current[p.id] = el; }}
                className={`bg-paper border rounded-xl transition-colors ${flashId === p.id ? 'border-primary-600 ring-2 ring-primary-200' : 'border-line'}`}
              >
                <button onClick={() => toggleOpen(p.id)} className="w-full text-left px-3.5 py-3">
                  <div className="flex items-start gap-2">
                    <span className="shrink-0 mt-0.5 text-micro font-bold px-2 py-0.5 rounded-full bg-primary-100 text-primary-800">
                      {p.category || '기타'}
                    </span>
                    <span className="flex-1 min-w-0 text-body font-bold text-neutral-800 leading-snug">
                      {p.title}
                      {commentCounts[p.id] > 0 && (
                        <span className="ml-1 text-primary-700">[{commentCounts[p.id]}]</span>
                      )}
                    </span>
                    <ChevronDown size={15} className={`shrink-0 mt-0.5 text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </div>
                  <div className="flex items-center gap-2.5 mt-1.5 text-micro text-neutral-500 flex-wrap">
                    <span className="font-semibold text-neutral-600">{p.author_name || '익명'}</span>
                    <span>{fmt(p.created_at)}</span>
                    <span className="inline-flex items-center gap-0.5"><Eye size={11} /> {p.view_count}</span>
                    {commentCounts[p.id] > 0 && (
                      <span className="inline-flex items-center gap-0.5"><MessageSquare size={11} /> {commentCounts[p.id]}</span>
                    )}
                    {files.length > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-primary-800 font-semibold"><Paperclip size={11} /> {files.length}</span>
                    )}
                  </div>
                </button>

                {open && (
                  <div className="px-3.5 pb-3.5 border-t border-dashed border-line pt-3">
                    {editId === p.id ? (
                      <div className="space-y-2">
                        <input value={editTitle} onChange={e => setEditTitle(e.target.value)} placeholder="제목"
                          className="w-full border border-primary-500 rounded-lg px-2.5 py-1.5 text-caption outline-none bg-paper" />
                        <textarea value={editBody} onChange={e => setEditBody(e.target.value)} rows={4} placeholder="내용"
                          className="w-full border border-primary-500 rounded-lg px-2.5 py-1.5 text-caption outline-none resize-y bg-paper" />
                        <input value={editUrl} onChange={e => setEditUrl(e.target.value)} placeholder="원출처 URL (선택)"
                          className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper" />
                        <p className="text-micro text-neutral-500">※ 첨부파일·카테고리는 수정에서 제외돼(삭제 후 다시 올려줘).</p>
                        <div className="flex gap-2">
                          <button onClick={() => saveEdit(p.id)} disabled={savingEdit} className="text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 disabled:opacity-60">{savingEdit ? '저장 중…' : '저장'}</button>
                          <button onClick={() => setEditId(null)} className="text-micro text-neutral-500 px-2">취소</button>
                        </div>
                      </div>
                    ) : (
                      <>
                    {p.body && <p className="text-caption text-neutral-800 whitespace-pre-wrap leading-relaxed">{p.body}</p>}

                    {p.source_url && (
                      <a
                        href={p.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 mt-2 text-micro font-semibold text-primary-800 hover:underline break-all"
                      >
                        <ExternalLink size={12} className="shrink-0" /> 원출처 확인
                      </a>
                    )}

                    {files.length > 0 && (
                      <div className="mt-2.5">
                        <p className="text-micro font-bold text-neutral-600 mb-1">첨부 {files.length}개</p>
                        {files.map(f => <Attachment key={f.path} file={f} />)}
                      </div>
                    )}

                    <div className="mt-3 flex items-center gap-2">
                      <Reactions targetType="board_post" targetId={p.id} />
                      {mine && (
                        <div className="ml-auto flex items-center gap-2.5">
                          <button onClick={() => startEdit(p)} className="text-micro font-semibold text-neutral-500 hover:text-primary-800" aria-label="자료 수정">편집</button>
                          <button onClick={() => remove(p)} className="text-danger hover:text-danger" aria-label="자료 삭제">
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    <CommentThread postId={p.id} placeholder="자료에 대해 물어보기" />
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
