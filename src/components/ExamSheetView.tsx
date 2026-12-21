import { useState, useCallback, useMemo, useRef } from 'react';
import type { ReactNode, TouchEvent as RTouchEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { uploadNoteImage } from '@/lib/storage';
import type { Note, ExamSheet } from '@/types';
import { MathText } from '@/components/MathText';
import { ImageGallery, ZoomableImage } from '@/components/ImageViewer';
import { AnnotateOverlay, type AnnotateHandle } from '@/components/AnnotateOverlay';
import { DrawCanvas } from '@/components/DrawCanvas';
import { Loader2, RotateCw, Image as ImageIcon, FileText, ChevronLeft, ChevronRight, Pencil, Eraser, Undo2, Trash2, PenLine } from 'lucide-react';

const PEN_COLORS = ['#111111', '#e02424', '#2563eb'];

// 학생이 올린 문제(사진/타이핑)를 '시험지처럼' 재구성해 보여준다. 사진은 원본 토글로만.
const EXAM_FONT = "'Times New Roman', 'Noto Serif', 'Noto Serif KR', 'Nanum Myeongjo', serif";

export function ExamSheetView({ note, hidePhoto = false }: { note: Note; hidePhoto?: boolean }) {
  const isMath = note.subject === 'math';
  const [sheet, setSheet] = useState<ExamSheet | null>(note.exam_sheet ?? null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [showOriginal, setShowOriginal] = useState(false);
  const images = note.image_urls?.length ? note.image_urls : note.image_url ? [note.image_url] : [];

  const [cnt, setCnt] = useState<number>(note.exam_sheet?.questions?.length || 1);
  const [req, setReq] = useState(''); // 수정 요청사항
  const [selected, setSelected] = useState<string[]>(note.exam_sheet?.selected ?? []); // 오답으로 고른 문항
  const qKey = (q: { number?: string }, i: number) => q.number || String(i + 1);
  const build = useCallback(async (force = false, count?: number, hint?: string) => {
    setLoading(true); setErr('');
    const { data, error } = await supabase.functions.invoke('reconstruct-problem', { body: { note_id: note.id, force, count, hint } });
    setLoading(false);
    if (error || !data?.exam_sheet) {
      let msg = '시험지를 다시 만들지 못했어요. 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setErr(msg); return;
    }
    setSheet(data.exam_sheet as ExamSheet); setShowOriginal(false); setReq('');
    setSelected((data.exam_sheet as ExamSheet).selected ?? []); // 새로 인식하면 선택 초기화
  }, [note.id]);

  // 오답 문항 선택 저장 (소유자·같은 그룹 멘토 모두 — 엣지함수가 권한 검증 후 저장)
  const saveSelected = useCallback((next: string[]) => {
    setSelected(next);
    setSheet(s => (s ? { ...s, selected: next } : s));
    supabase.functions.invoke('reconstruct-problem', { body: { note_id: note.id, selected: next } }).then(() => {});
  }, [note.id]);
  const toggleSelected = useCallback((key: string) => {
    saveSelected(selected.includes(key) ? selected.filter(k => k !== key) : [...selected, key]);
  }, [selected, saveSelected]);

  const T = (t: string, cls = '') => (isMath ? <MathText text={t} className={cls} /> : <span className={`whitespace-pre-wrap ${cls}`}>{t}</span>);

  // ── 멘토(또는 소유자) 필기 해설 ──
  const { profile } = useAuth();
  const isOwner = profile?.id === note.user_id;
  const canSolve = !isOwner && profile?.role === 'mentor'; // 같은 그룹 멘토가 멘티 문제 위에 해설 필기
  const [solutions, setSolutions] = useState<string[]>(note.mentor_solution_urls ?? []);
  const [showDraw, setShowDraw] = useState(false);
  const [solBusy, setSolBusy] = useState(false);
  const [solErr, setSolErr] = useState('');
  async function addSolution(file: File) {
    if (!profile?.id) return;
    setShowDraw(false); setSolBusy(true); setSolErr('');
    const { path, error } = await uploadNoteImage(file, profile.id);
    if (error || !path) { setSolBusy(false); setSolErr('올리지 못했어요. 다시 시도해 주세요.'); return; }
    const { data, error: e2 } = await supabase.functions.invoke('save-mentor-solution', { body: { note_id: note.id, add: path } });
    setSolBusy(false);
    if (e2 || !data?.mentor_solution_urls) { setSolErr('해설을 저장하지 못했어요. 권한을 확인해 주세요.'); return; }
    setSolutions(data.mentor_solution_urls as string[]);
  }
  async function removeSolution(path: string) {
    if (!confirm('이 해설을 지울까요?')) return;
    const { data } = await supabase.functions.invoke('save-mentor-solution', { body: { note_id: note.id, remove: path } });
    if (data?.mentor_solution_urls) setSolutions(data.mentor_solution_urls as string[]);
  }
  const solutionArea = (
    <div className="mt-2">
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        <span className="text-micro font-bold text-[#7c6aa6]">멘토 해설</span>
        {canSolve && (
          <button onClick={() => setShowDraw(true)} disabled={solBusy} className="inline-flex items-center gap-1 text-micro font-bold text-[#7c6aa6] bg-paper border border-primary-200 rounded-md px-2 py-1 hover:bg-primary-50 disabled:opacity-50">
            {solBusy ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />} 그림판 해설(선택)
          </button>
        )}
        {solErr && <span className="text-micro text-danger">{solErr}</span>}
      </div>
      {canSolve && (
        <p className="text-micro text-[#a094bd] mb-1.5">
          {sheet ? "위 ‘해설하기’를 누르면 지문·문제를 넘겨가며 문제 위에 직접 필기해 해설할 수 있어요(멘티에게 바로 보여요)." : "‘시험지 제공하기’로 시험지를 먼저 만들면, 지문·문제 위에 직접 필기해 해설할 수 있어요."}
        </p>
      )}
      {solutions.length > 0 && (
        <div className="space-y-2">
          {solutions.map((p, i) => (
            <div key={i} className="relative">
              <ZoomableImage src={p} alt="멘토 해설" className="w-full max-h-[70vh] object-contain rounded-lg border border-neutral-300 bg-paper" />
              <button onClick={() => removeSolution(p)} className="absolute top-1 right-1 bg-paper/85 border border-neutral-300 rounded-md w-6 h-6 flex items-center justify-center text-danger hover:text-danger" aria-label="해설 삭제"><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      )}
      {showDraw && <DrawCanvas onDone={addSolution} onClose={() => setShowDraw(false)} />}
    </div>
  );

  // 시험지를 한 화면에 맞게 여러 '페이지'로 쪼갠다: 지문 문단들(길면 묶어서) → 마지막에 발문+선지
  const pages = useMemo<ReactNode[]>(() => {
    if (!sheet) return [];
    const ps: ReactNode[] = [];
    if (sheet.passage?.trim()) {
      const paras = sheet.passage.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
      let buf: string[] = [];
      let len = 0;
      const flush = () => { if (buf.length) { const txt = buf.join('\n\n'); ps.push(<div className="whitespace-pre-wrap break-words">{T(txt)}</div>); buf = []; len = 0; } };
      for (const p of paras) {
        if (len > 0 && len + p.length > 480) flush();
        buf.push(p); len += p.length;
      }
      flush();
    }
    // 발문 + 선지 페이지 (한 지문에 여러 문항이면 문항마다 한 페이지)
    const all = sheet.questions?.length ? sheet.questions : [{ number: '', question: sheet.question, choices: sheet.choices, hasChoices: sheet.hasChoices }];
    // 오답으로 고른 문항이 있으면 그것만, 없으면 전부
    const qlist = selected.length ? all.filter((q, i) => selected.includes(qKey(q, i))) : all;
    (qlist.length ? qlist : all).forEach((q, qi) => {
      ps.push(
        <div>
          {(qlist.length ? qlist : all).length > 1 || q.number ? <div className="font-sans text-micro font-extrabold text-primary-800 mb-1.5">{q.number ? `${q.number}번` : `문항 ${qi + 1}`}</div> : null}
          <div className="font-semibold mb-2 break-words">{T(q.question)}</div>
          {q.hasChoices && q.choices && q.choices.length > 0 && (
            <ol className="space-y-1.5">
              {q.choices.map((c, i) => (
                <li key={i} className="flex items-start gap-1.5 break-words">
                  <span className="font-bold shrink-0">{c.label}</span>
                  <span className="flex-1">{T(c.text)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>,
      );
    });
    return ps;
  }, [sheet, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const [page, setPage] = useState(0);
  const pageIdx = Math.min(page, Math.max(0, pages.length - 1));
  const touchX = useRef<number | null>(null);
  // 필기(굿노트식) 모드 — annot: 소유자 개인 필기 / solAnnot: 멘토 해설 필기(공유)
  const [annot, setAnnot] = useState(false);
  const [solAnnot, setSolAnnot] = useState(false);
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [erase, setErase] = useState(false);
  const [penWidth, setPenWidth] = useState(3.5);
  const annotRef = useRef<AnnotateHandle>(null);
  const solAnnotRef = useRef<AnnotateHandle>(null);
  const inking = annot || solAnnot;              // 현재 필기 중인지
  const inkRef = solAnnot ? solAnnotRef : annotRef; // 활성 필기 레이어
  const onTouchStart = (e: RTouchEvent) => { if (inking) return; touchX.current = e.touches[0].clientX; };
  const onTouchEnd = (e: RTouchEvent) => {
    if (inking || touchX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) < 40) return;
    if (dx < 0) setPage(p => Math.min(pages.length - 1, p + 1)); // 왼쪽으로 밀면 다음
    else setPage(p => Math.max(0, p - 1));
  };

  // 아직 시험지로 재구성 전 → 원본(사진/텍스트) + '시험지로 보기' 버튼
  if (!sheet && !loading) {
    return (
      <div className="mt-2">
        {!hidePhoto && images.length > 0 && (
          <ImageGallery urls={images} alt="문제" className="w-full max-h-[60vh] object-contain rounded-lg border border-line bg-paper" />
        )}
        {note.problem_text && <p className="text-caption text-[#444] mt-2 whitespace-pre-wrap leading-relaxed">{note.problem_text.slice(0, 200)}{note.problem_text.length > 200 ? '…' : ''}</p>}
        {err && <p className="text-micro text-danger mt-1">{err}</p>}
        {/* 시험지로 만들기 전에 '지문당 문항 수'를 먼저 받는다. 2개 이상이면 만든 뒤 오답 문항을 고른다. */}
        <div className="mt-2 flex items-center gap-1.5 flex-wrap">
          <span className="text-micro text-neutral-500 font-semibold">지문당 문항 수</span>
          <select aria-label="지문당 문항 수" value={cnt} onChange={e => setCnt(Number(e.target.value))} className="rounded-lg px-2 py-1 bg-neutral-100 text-neutral-600 font-bold text-micro outline-none">
            {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}개</option>)}
          </select>
          <button onClick={() => build(false, cnt > 1 ? cnt : undefined)} className="inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600">
            <FileText size={13} /> {isOwner ? '시험지로 보기' : '시험지 제공하기'}
          </button>
          {cnt > 1 && <span className="text-micro text-neutral-500">만든 뒤 오답 문항을 고를 수 있어요</span>}
        </div>
        {solutionArea}
      </div>
    );
  }

  return (
    <div className="mt-2">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="inline-flex items-center gap-1 text-micro font-bold text-primary-800"><FileText size={12} /> 시험지</span>
        <div className="ml-auto flex items-center gap-2">
          {sheet && !loading && !showOriginal && !canSolve && (
            <button onClick={() => { setAnnot(v => !v); setSolAnnot(false); setErase(false); }} className={`inline-flex items-center gap-1 text-micro font-bold rounded-md px-1.5 py-0.5 ${annot ? 'bg-primary-600 text-white' : 'text-neutral-500 hover:text-primary-800'}`}>
              <Pencil size={12} /> 필기
            </button>
          )}
          {sheet && !loading && !showOriginal && canSolve && (
            <button onClick={() => { setSolAnnot(v => !v); setAnnot(false); setErase(false); }} className={`inline-flex items-center gap-1 text-micro font-bold rounded-md px-1.5 py-0.5 ${solAnnot ? 'bg-[#7c6aa6] text-white' : 'text-[#7c6aa6] hover:text-[#6a5992]'}`}>
              <PenLine size={12} /> {solAnnot ? '해설 필기중' : '해설하기'}
            </button>
          )}
          {!hidePhoto && images.length > 0 && (
            <button onClick={() => { setShowOriginal(v => !v); setAnnot(false); }} className="inline-flex items-center gap-1 text-micro font-semibold text-neutral-500 hover:text-neutral-600">
              <ImageIcon size={12} /> {showOriginal ? '시험지로' : '원본 사진'}
            </button>
          )}
          {sheet && !loading && (
            <button onClick={() => build(true, cnt > 1 ? cnt : undefined)} className="inline-flex items-center gap-1 text-micro font-semibold text-neutral-500 hover:text-primary-800">
              <RotateCw size={12} /> 다시 재구성
            </button>
          )}
        </div>
      </div>

      {/* 잘못 만들어졌을 때 — ①지문당 문항 수 인식 → ②오답 문항 체크 → ③(선택) 요청사항 */}
      {sheet && !loading && !showOriginal && (
        <div className="mb-3 rounded-card bg-paper p-3.5 space-y-3">
          <div className="flex items-center gap-1.5 text-micro flex-wrap">
            <span className="text-neutral-500 font-semibold">지문당 문항 수</span>
            <select aria-label="지문당 문항 수" value={cnt} onChange={e => setCnt(Number(e.target.value))} className="rounded-lg px-2 py-1 bg-neutral-100 text-neutral-600 font-bold outline-none">
              {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}개</option>)}
            </select>
            <button onClick={() => build(true, cnt)} className="inline-flex items-center gap-1 font-bold text-white bg-primary-600 rounded-md px-2 py-1 hover:bg-primary-600">문항 인식</button>
          </div>

          {/* 인식된 문항이 여러 개면 오답 문항을 체크로 선택 */}
          {(sheet.questions?.length ?? 0) > 1 && (
            <div className="flex items-center gap-2 text-micro flex-wrap">
              <span className="text-neutral-500 font-semibold">오답한 문항 선택</span>
              {sheet.questions!.map((q, i) => {
                const k = qKey(q, i);
                const on = selected.includes(k);
                return (
                  <label key={k} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border cursor-pointer ${on ? 'border-transparent bg-primary-600 text-white font-bold' : 'border-transparent bg-neutral-100 text-neutral-600'}`}>
                    <input type="checkbox" checked={on} onChange={() => toggleSelected(k)} className="accent-primary-600" />
                    {q.number ? `${q.number}번` : `문항 ${i + 1}`}
                  </label>
                );
              })}
              {selected.length > 0 && <button onClick={() => saveSelected([])} className="text-neutral-500 hover:text-neutral-600">전체 보기</button>}
            </div>
          )}

          {/* 자유 요청사항 (선지 누락 등 세부 수정) */}
          <div className="flex items-center gap-1.5">
            <input aria-label="요청사항"
              value={req}
              onChange={e => setReq(e.target.value)}
              onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) && req.trim()) build(true, undefined, req.trim()); }}
              placeholder="요청사항 (예: 선지 ⑤가 빠졌어요 · 22번 발문이 잘렸어요)"
              className="flex-1 min-w-0 rounded-control px-3 py-2 text-micro bg-neutral-100 outline-none focus:ring-1 focus:ring-primary-400"
            />
            <button
              onClick={() => build(true, undefined, req.trim())}
              disabled={!req.trim()}
              className="shrink-0 text-micro font-bold text-white bg-primary-600 rounded-md px-2.5 py-1.5 hover:bg-primary-600 disabled:opacity-40"
            >요청대로 다시</button>
          </div>
        </div>
      )}

      {/* 필기 툴바 (개인 필기 · 멘토 해설 공용) */}
      {inking && sheet && !loading && !showOriginal && (
        <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
          {PEN_COLORS.map(c => (
            <button key={c} onClick={() => { setPenColor(c); setErase(false); }} aria-label="펜 색"
              className={`w-6 h-6 rounded-full border-2 ${!erase && penColor === c ? 'border-primary-600 scale-110' : 'border-paper'} shadow`} style={{ background: c }} />
          ))}
          {/* 펜 굵기 */}
          <div className="inline-flex items-center gap-1 mx-0.5">
            {[2, 3.5, 6].map(w => (
              <button key={w} onClick={() => { setPenWidth(w); setErase(false); }} aria-label="펜 굵기"
                className={`w-6 h-6 rounded-lg border flex items-center justify-center ${!erase && penWidth === w ? 'border-primary-600 bg-primary-100' : 'border-line bg-paper'}`}>
                <span className="rounded-full bg-[#333]" style={{ width: w + 1, height: w + 1 }} />
              </button>
            ))}
          </div>
          <button onClick={() => setErase(e => !e)} className={`inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 border ${erase ? 'bg-primary-100 border-primary-400 text-primary-800' : 'bg-paper border-line text-neutral-600'}`}>
            <Eraser size={13} /> 지우개
          </button>
          <button onClick={() => inkRef.current?.undo()} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-line text-neutral-600"><Undo2 size={13} /> 실행취소</button>
          <button onClick={() => { if (confirm('이 페이지 필기를 지울까요?')) inkRef.current?.clear(); }} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-danger-soft text-danger"><Trash2 size={13} /> 전체지우기</button>
          <span className="text-micro text-neutral-500">{solAnnot ? '지문·문제를 넘겨가며 문제 위에 바로 해설을 필기하세요. 자동 저장돼 멘티에게 보여요.' : '애플펜슬·손가락으로 시험지 위에 바로 필기'}</span>
        </div>
      )}

      {showOriginal && images.length > 0 ? (
        <ImageGallery urls={images} alt="원본 문제" className="w-full max-h-[60vh] object-contain rounded-lg border border-line bg-paper" />
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-neutral-500 rounded-card bg-paper">
          <Loader2 size={15} className="animate-spin" /> <span className="text-caption">시험지로 정리하는 중…</span>
        </div>
      ) : err ? (
        <div className="rounded-card bg-paper p-4 text-center">
          <p className="text-caption text-danger mb-2">{err}</p>
          <button onClick={() => build(false)} className="text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5">다시 시도</button>
          {images.length > 0 && <button onClick={() => setShowOriginal(true)} className="ml-2 text-micro font-bold text-neutral-600">원본 사진 보기</button>}
        </div>
      ) : sheet ? (
        <div className="rounded-card bg-paper overflow-hidden">
          {sheet.directions && pageIdx === 0 && (
            <p className="text-caption font-sans font-semibold text-neutral-600 px-4 pt-3">{sheet.directions}</p>
          )}
          {/* 고정 높이 페이지 — 좌우로 스와이프하거나 화살표로 넘김. 필기 모드면 위에 캔버스 오버레이 */}
          <div
            onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}
            className={`relative px-4 py-3.5 text-neutral-900 ${inking ? 'overflow-hidden' : 'overflow-y-auto'}`}
            style={{ fontFamily: "'Noto Sans KR', sans-serif", fontSize: 16, lineHeight: 1.9, letterSpacing: '0.01em', height: '44vh' }}
          >
            {pages[pageIdx]}
            {/* 멘토 해설(공유): solAnnot면 편집, 아니면 읽기전용으로 멘티에게도 그대로 보임 */}
            <AnnotateOverlay ref={solAnnotRef} table="note_solution_strokes" idField="note_id" idValue={note.id} shared page={pageIdx} active={solAnnot} color={penColor} erase={erase} penWidth={penWidth} />
            {/* 소유자(멘티) 개인 필기 — 소유자만 편집 */}
            {isOwner && <AnnotateOverlay ref={annotRef} table="note_annotations" idField="note_id" idValue={note.id} page={pageIdx} active={annot} color={penColor} erase={erase} penWidth={penWidth} />}
          </div>
          {/* 페이지 네비 */}
          {pages.length > 1 && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-line bg-paper">
              <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={pageIdx === 0}
                className="inline-flex items-center justify-center w-8 h-8 rounded-control bg-primary-100 text-primary-600 disabled:opacity-30">
                <ChevronLeft size={16} />
              </button>
              <div className="flex items-center gap-1.5">
                {pages.map((_, i) => (
                  <button key={i} onClick={() => setPage(i)} className={`rounded-full transition-all ${i === pageIdx ? 'w-4 h-2 bg-primary-600' : 'w-2 h-2 bg-primary-200'}`} aria-label={`${i + 1}쪽`} />
                ))}
                <span className="ml-1 text-micro font-bold text-neutral-500">{pageIdx + 1}/{pages.length}</span>
              </div>
              <button onClick={() => setPage(p => Math.min(pages.length - 1, p + 1))} disabled={pageIdx >= pages.length - 1}
                className="inline-flex items-center justify-center w-8 h-8 rounded-control bg-primary-100 text-primary-600 disabled:opacity-30">
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      ) : (
        <p className="text-micro text-neutral-500 py-2">재구성할 문제 내용이 없어요.</p>
      )}

      {!showOriginal && solutionArea}
    </div>
  );
}
