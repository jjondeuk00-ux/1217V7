import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { uploadNoteImage } from '@/lib/storage';
import { CameraCapture } from '@/components/CameraCapture';
import { CommentThread } from '@/components/CommentThread';
import { Reactions } from '@/components/Reactions';
import { ImageGallery } from '@/components/ImageViewer';
import { MultiPhotoAttach, type PhotoItem } from '@/components/MultiPhotoAttach';
import { Trash2, PenLine, Megaphone, MessageSquare } from 'lucide-react';
import { Pager, PAGE_SIZE } from '@/components/Pager';
import { LoadingCards } from '@/components/LoadingCards';

interface Notice {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  image_url: string | null;
  image_urls?: string[];
  created_at: string;
}

function fmt(ts: string) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function NoticeBoard({ focusId }: { focusId?: string }) {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);

  // 공지 작성 폼 (멘토 전용)
  const [writing, setWriting] = useState(false);
  const [body, setBody] = useState('');
  const [images, setImages] = useState<PhotoItem[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  // 내가 관리하는 그룹 목록 (여러 개면 동시 게시용 다중 선택)
  const [myGroups, setMyGroups] = useState<string[]>([]);
  const [targetGroups, setTargetGroups] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!isMentor || !profile?.id) return;
    supabase.from('group_memberships').select('group_code').eq('user_id', profile.id)
      .then(({ data }) => {
        const codes = [...new Set((data || []).map(r => r.group_code as string))];
        setMyGroups(codes);
        setTargetGroups(new Set(profile.group_code ? [profile.group_code] : codes.slice(0, 1)));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMentor, profile?.id]);
  function toggleTargetGroup(code: string) {
    setTargetGroups(prev => { const n = new Set(prev); n.has(code) ? n.delete(code) : n.add(code); return n; });
  }

  async function load() {
    const { data } = await supabase
      .from('board_posts')
      .select('id, author_id, author_name, body, image_url, image_urls, created_at')
      .eq('is_notice', true)
      .order('created_at', { ascending: false }); // 최신이 맨 위
    // 여러 그룹에 '동시 게시'하면 그룹마다 별도 행이 생김 → 두 그룹에 다 속한 사람은 중복으로 봄.
    // 같은 공지(작성자+내용+게시시각)는 하나로 합쳐서 보여준다.
    const rows = (data || []) as Notice[];
    const seen = new Set<string>();
    const deduped = rows.filter(n => {
      const k = `${n.author_id}|${n.body}|${n.image_url ?? ''}|${n.created_at}`;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
    setNotices(deduped);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function addImages(files: File[]) {
    const processed = await Promise.all(files.map(async f => {
      const preview: string = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsDataURL(f);
      });
      return { file: f, preview };
    }));
    setImages(prev => [...prev, ...processed]);
  }
  function removeImage(i: number) {
    setImages(prev => prev.filter((_, idx) => idx !== i));
  }

  function resetForm() {
    setBody(''); setImages([]);
  }

  async function submit() {
    if (!body.trim() && images.length === 0) { setMsg('공지 내용을 쓰거나 사진을 올려 주세요.'); return; }
    if (!profile) return;
    const groups = targetGroups.size ? [...targetGroups] : (profile.group_code ? [profile.group_code] : []);
    if (!groups.length) { setMsg('게시할 그룹을 하나 이상 골라 주세요.'); return; }
    setSaving(true); setMsg('');

    const imagePaths: string[] = [];
    for (const it of images) {
      const { path, error } = await uploadNoteImage(it.file, profile.id);
      if (error) { setSaving(false); setMsg('사진을 올리지 못했어요. 다시 시도해 주세요.'); return; }
      if (path) imagePaths.push(path);
    }

    // 선택한 그룹 전부에 동시 게시 (그룹마다 별도 글로)
    const { error } = await supabase.from('board_posts').insert(
      groups.map(code => ({
        group_code: code,
        area: '독해', // 공지는 유형이 없지만 컬럼 기본값 채움
        body: body.trim(),
        image_url: imagePaths[0] ?? null,
        image_urls: imagePaths,
        author_name: profile.name,
        is_notice: true,
      })),
    );
    setSaving(false);
    if (error) { setMsg(`공지를 등록하지 못했어요: ${error.message}`); return; }
    resetForm();
    setWriting(false);
    load();
  }

  async function remove(id: string) {
    if (!confirm('이 공지를 삭제할까요?')) return;
    await supabase.from('board_posts').delete().eq('id', id);
    load();
  }

  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [openC, setOpenC] = useState<Set<string>>(new Set());
  function toggleC(id: string) {
    setOpenC(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s; });
  }
  // 알림에서 넘어온 공지: 댓글 펼치고 스크롤+강조
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [flashId, setFlashId] = useState<string | null>(null);

  // 페이지네이션(10개씩)
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(notices.length / PAGE_SIZE));
  const paged = notices.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    if (!focusId) return;
    const idx = notices.findIndex(n => n.id === focusId);
    if (idx < 0) return;
    // 딥링크된 공지가 있는 페이지로 먼저 이동한 뒤 스크롤
    setPage(Math.floor(idx / PAGE_SIZE) + 1);
    setOpenC(prev => new Set(prev).add(focusId));
    setFlashId(focusId);
    const t = setTimeout(() => cardRefs.current[focusId]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    const t2 = setTimeout(() => setFlashId(null), 2260);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [focusId, notices]);
  async function saveEdit(id: string) {
    const t = editText.trim();
    if (!t) return;
    await supabase.from('board_posts').update({ body: t }).eq('id', id);
    setEditId(null); setEditText(''); load();
  }

  return (
    <div>
      <div className="bg-paper border border-primary-100 rounded-2xl p-4 mt-4 ">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-caption font-bold text-neutral-900">{profile?.group_code} 공지사항</h2>
            <p className="text-micro text-neutral-600">
              {isMentor ? '학생들에게 전달할 공지를 올려 주세요.' : '멘토가 올린 공지를 확인해 보세요.'}
            </p>
          </div>
          {isMentor && (
            <button
              onClick={() => setWriting(w => !w)}
              className="flex items-center gap-1 text-caption font-bold px-3 py-2 rounded-xl bg-primary-600 text-white hover:bg-primary-800 transition-colors shrink-0"
            >
              <PenLine size={15} /> 공지 작성
            </button>
          )}
        </div>

        {isMentor && writing && (
          <div className="border border-primary-100 bg-primary-50 rounded-xl p-3 mt-3">
            {myGroups.length > 1 && (
              <div className="mb-2.5">
                <label className="block text-micro font-bold text-neutral-600 mb-1.5">게시할 그룹 (동시 업로드)</label>
                <div className="flex gap-1.5 flex-wrap">
                  {myGroups.map(code => {
                    const on = targetGroups.has(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => toggleTargetGroup(code)}
                        className={`text-micro font-bold px-2.5 py-1.5 rounded-full border transition-colors ${on ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-primary-100'}`}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <textarea aria-label="공지 내용"
              rows={3}
              value={body}
              onChange={e => setBody(e.target.value)}
              placeholder="공지 내용을 입력해 주세요 (사진만 올려도 돼요)"
              className="w-full border border-primary-100 rounded-xl px-3 py-2.5 text-caption text-neutral-900 outline-none focus:border-primary-400 resize-y bg-paper"
            />
            <MultiPhotoAttach items={images} onAdd={addImages} onRemove={removeImage} onCameraClick={() => setCameraOpen(true)} disabled={saving} />
            <button onClick={submit} disabled={saving}
              className="w-full mt-3 py-3 rounded-xl bg-primary-600 hover:bg-primary-800 text-white text-section font-bold transition-colors disabled:opacity-60">
              {saving ? '올리는 중이에요' : '공지 올리기'}
            </button>
            {msg && <p className="text-micro mt-2 text-danger">{msg}</p>}
          </div>
        )}
      </div>

      {loading ? (
        <LoadingCards />
      ) : notices.length === 0 ? (
        <p className="text-caption text-center text-neutral-500 py-6">아직 올라온 공지가 없어요.</p>
      ) : (
        <>
        {paged.map(n => (
          <div key={n.id} ref={el => { cardRefs.current[n.id] = el; }} className={`border bg-paper rounded-xl p-3.5 mt-2.5 transition-colors ${flashId === n.id ? 'border-primary-400 ring-2 ring-primary-200' : 'border-primary-100'}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 shrink-0 text-micro font-bold px-2 py-0.5 rounded-full bg-primary-600 text-white">
                  <Megaphone size={11} /> 공지
                </span>
                <span className="text-caption font-bold text-neutral-900 truncate">{n.author_name || '익명'}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-micro text-neutral-600">{fmt(n.created_at)}</span>
                {n.author_id === profile?.id && editId !== n.id && (
                  <>
                    <button onClick={() => { setEditId(n.id); setEditText(n.body); }} className="text-micro font-semibold text-neutral-600 hover:text-primary-600" aria-label="공지 편집">편집</button>
                    {isMentor && (
                      <button onClick={() => remove(n.id)} className="text-danger" aria-label="공지 삭제"><Trash2 size={14} /></button>
                    )}
                  </>
                )}
              </div>
            </div>

            {(n.image_urls?.length ? n.image_urls : n.image_url ? [n.image_url] : []).length > 0 && (
              <div className="mt-2">
                <ImageGallery urls={n.image_urls?.length ? n.image_urls : [n.image_url!]} alt="공지 이미지" className="w-full max-h-[80vh] object-contain rounded-lg border border-primary-100 bg-paper" />
              </div>
            )}

            {editId === n.id ? (
              <div className="mt-2">
                <textarea aria-label="공지 수정" value={editText} onChange={e => setEditText(e.target.value)} rows={3} className="w-full border border-primary-400 rounded-xl px-3 py-2 text-caption outline-none resize-y bg-paper" />
                <div className="flex gap-2 mt-1">
                  <button onClick={() => saveEdit(n.id)} className="text-micro font-bold text-primary-600">저장</button>
                  <button onClick={() => { setEditId(null); setEditText(''); }} className="text-micro text-neutral-600">취소</button>
                </div>
              </div>
            ) : (
              n.body && <p className="text-caption text-neutral-900 mt-2 whitespace-pre-wrap leading-relaxed">{n.body}</p>
            )}

            <div className="mt-2.5">
              <Reactions targetType="board_post" targetId={n.id} />
            </div>

            <button onClick={() => toggleC(n.id)} className="mt-2.5 inline-flex items-center gap-1 text-micro font-bold text-neutral-600 hover:text-primary-600">
              <MessageSquare size={13} /> {openC.has(n.id) ? '댓글 숨기기' : '댓글 보기'}
            </button>
            {openC.has(n.id) && <CommentThread postId={n.id} />}
          </div>
        ))}
        <Pager page={page} totalPages={totalPages} onChange={setPage} />
        </>
      )}

      {cameraOpen && (
        <CameraCapture onCapture={f => { setCameraOpen(false); addImages([f]); }} onClose={() => setCameraOpen(false)} />
      )}
    </div>
  );
}
