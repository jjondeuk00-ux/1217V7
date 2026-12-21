import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Note, Subject } from '@/types';
import { getNoteConfig, MATH_UNIT_NAMES } from '@/types';
import { AreaBadge, FieldLabel } from '@/components/AreaBadge';
import { EmptyState } from '@/components/EmptyState';
import { ReviewDots } from '@/components/ReviewDots';
import { NoteComments } from '@/components/NoteComments';
import { ZoomableImage, ImageGallery } from '@/components/ImageViewer';
import { MathText } from '@/components/MathText';
import { supabase } from '@/lib/supabase';
import { ChevronRight, ChevronDown, Pencil } from 'lucide-react';

// WF04 유형 칩 (영어 영역별). 작성자 편집에서 유형을 바꿀 때 쓴다. (WriteTab 과 동일 목록)
const QTYPES: Record<string, string[]> = {
  독해: ['주제·요지', '빈칸추론', '문장삭제', '순서배열', '문장삽입', '지칭추론', '내용일치', '어휘'],
  논리: ['빈칸추론', '연결사', '문장삽입', '논리흐름'],
  문법: ['어법', '영작', '어휘', '구조분석'],
};

// 기출 시험지 연결 옵션(크롭 적재된 시험지) — 편집 폼 드롭다운용. 1회만 로드해 공유.
type ExamOpt = { id: string; label: string };
let _examOptsCache: ExamOpt[] | null = null;
let _examOptsPromise: Promise<ExamOpt[]> | null = null;
function loadExamOptions(): Promise<ExamOpt[]> {
  if (_examOptsCache) return Promise.resolve(_examOptsCache);
  if (!_examOptsPromise) _examOptsPromise = (async () => {
    const m = new Map<string, ExamOpt>();
    const PAGE = 1000; // PostgREST 기본 1000행 상한 → 끊어 받아 집계
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('exam_question_crops').select('exam_id, school, year, track').range(from, from + PAGE - 1);
      if (error || !data) break;
      for (const r of data as { exam_id: string | null; school: string; year: number; track: string | null }[]) {
        if (!r.exam_id || m.has(r.exam_id)) continue;
        const tr = (r.track ?? '').trim();
        m.set(r.exam_id, { id: r.exam_id, label: `${r.school} ${r.year}학년도${tr ? ' · ' + tr : ''}` });
      }
      if (data.length < PAGE) break;
    }
    _examOptsCache = [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'ko'));
    return _examOptsCache;
  })();
  return _examOptsPromise;
}

// 핵심복습 자동생성 동시 호출 제한(최대 2) — 노트가 많아도 AI 호출이 한꺼번에 터지지 않게
let _crActive = 0; const _crQueue: (() => void)[] = [];
function crGate<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => { _crActive++; fn().then(resolve, reject).finally(() => { _crActive--; _crQueue.shift()?.(); }); };
    if (_crActive < 2) run(); else _crQueue.push(run);
  });
}

// 핵심복습 AI 결과(정답 근거 하이라이트 + 올바른 사고과정)
interface CoreReview { highlights: string[]; steps: { title: string; detail: string }[]; }
function parseReview(fields: Record<string, string> | null | undefined): CoreReview | null {
  const raw = fields?._review;
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    return { highlights: Array.isArray(p.highlights) ? p.highlights : [], steps: Array.isArray(p.steps) ? p.steps : [] };
  } catch { return null; }
}

// 정답 근거 구절을 본문에서 찾아 하이라이트(verbatim 매칭, 긴 구절 우선)
function markHighlights(text: string, phrases: string[]): ReactNode {
  const uniq = [...new Set((phrases || []).map(p => p.trim()).filter(p => p.length >= 2))].sort((a, b) => b.length - a.length);
  if (!uniq.length) return text;
  const esc = uniq.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${esc.join('|')})`, 'gi');
  const out: ReactNode[] = [];
  let last = 0; let m: RegExpExecArray | null; let n = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<mark key={`h${n++}`} className="bg-primary-100 text-primary-900 rounded px-0.5 box-decoration-clone">{m[0]}</mark>);
    last = m.index + m[0].length;
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// 핵심복습용 '읽기전용 시험지' — 타이핑한 문제를 시험지 폰트로, 정답 근거는 하이라이트.
const EXAM_FONT = "'Times New Roman', 'Noto Serif', 'Noto Serif KR', 'Nanum Myeongjo', serif";

function ExamPaper({ note, highlights = [] }: { note: Note; highlights?: string[] }) {
  const isMath = note.subject === 'math';
  const images = note.image_urls?.length ? note.image_urls : note.image_url ? [note.image_url] : [];
  const sheet = note.exam_sheet ?? null;
  const T = (t: string) => (isMath ? <MathText text={t} /> : <span className="whitespace-pre-wrap">{markHighlights(t, highlights)}</span>);

  const legacyQ = sheet ? [{ number: '', question: sheet.question || '', choices: sheet.choices, hasChoices: sheet.hasChoices }] : [];
  const all = sheet ? (sheet.questions?.length ? sheet.questions : legacyQ) : [];
  const qs = sheet && sheet.selected?.length
    ? all.filter((q, i) => sheet.selected!.includes(q.number || String(i + 1)))
    : all;
  const qlist = qs.length ? qs : all;

  const hasText = !!(sheet?.passage?.trim() || qlist.some(q => q.question?.trim()) || note.problem_text?.trim());

  // 타이핑한 문제가 없으면 원본 사진만(그마저 없으면 생략)
  if (!hasText) {
    if (!images.length) return null;
    return <div className="mt-2"><ImageGallery urls={images} alt="문제" className="w-full max-h-[60vh] object-contain rounded-xl border border-line bg-paper" /></div>;
  }

  return (
    <div className="mt-2 rounded-xl border border-primary-100 bg-neutral-50 px-4 py-3.5 text-[#20242b] break-words"
      style={{ fontFamily: "'Noto Sans KR', sans-serif", fontSize: 16, lineHeight: 1.85, letterSpacing: '0.01em' }}>
      {sheet ? (
        <>
          {sheet.directions && <p className="font-sans text-micro font-semibold text-neutral-600 mb-2">{sheet.directions}</p>}
          {sheet.passage?.trim() && <div className="whitespace-pre-wrap mb-3">{T(sheet.passage)}</div>}
          {qlist.map((q, qi) => (
            <div key={qi} className={qi > 0 ? 'mt-3 pt-3 border-t border-primary-100' : ''}>
              {(qlist.length > 1 || q.number) && <div className="font-sans text-micro font-extrabold text-primary-800 mb-1">{q.number ? `${q.number}번` : `문항 ${qi + 1}`}</div>}
              {q.question && <div className="font-semibold mb-1.5">{T(q.question)}</div>}
              {q.hasChoices && q.choices && q.choices.length > 0 && (
                <ol className="space-y-1">
                  {q.choices.map((c, i) => (
                    <li key={i} className="flex items-start gap-1.5"><span className="font-bold shrink-0">{c.label}</span><span className="flex-1">{T(c.text)}</span></li>
                  ))}
                </ol>
              )}
            </div>
          ))}
        </>
      ) : (
        <div className="whitespace-pre-wrap">{T(note.problem_text || '')}</div>
      )}
    </div>
  );
}

interface ListTabProps {
  notes: Note[];
  onRefresh: () => void;
  focusNoteId?: string;
}

function fmt(ts: string) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function NoteCard({ note, onRefresh, focus }: { note: Note; onRefresh: () => void; focus?: boolean }) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!focus) return;
    setOpen(true);
    setFlash(true);
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = setTimeout(() => setFlash(false), 2200);
    return () => clearTimeout(t);
  }, [focus]);

  async function togglePass() {
    await supabase.from('notes').update({ pass: !note.pass }).eq('id', note.id);
    onRefresh();
  }

  // 핵심복습 '교정완료' 체크 토글 — 복습 끝내면 ✅도장(corrected_at), 다시 누르면 해제
  async function toggleCorrected() {
    await supabase.from('notes').update({ corrected_at: note.corrected_at ? null : new Date().toISOString() }).eq('id', note.id);
    onRefresh();
  }

  // 핵심복습: 정답 근거 하이라이트 + 올바른 사고과정 (fields._review 캐시, 없으면 AI로 1회 생성)
  const [review, setReview] = useState<CoreReview | null>(() => parseReview(note.fields));
  const [genning, setGenning] = useState(false);
  const [genErr, setGenErr] = useState('');
  const genCore = async (force = false) => {
    if (genning) return;
    setGenning(true); setGenErr('');
    const { data, error } = await crGate(() => supabase.functions.invoke('core-review', { body: { note_id: note.id, force } }));
    setGenning(false);
    const r = (data as { review?: CoreReview } | null)?.review;
    if (error || !r) { setGenErr('핵심복습을 만들지 못했어요. 다시 시도해 주세요.'); return; }
    setReview(r);
  };
  useEffect(() => {
    if (!review && !genning && !genErr) genCore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cfg = getNoteConfig(note);
  // 정답 근거(a2)가 텍스트·이미지 모두 비어 있으면 '정답 미입력'
  const answerMissing = !((note.fields?.a2 ?? '').trim()) && !note.fields?.['a2_img'];

  // 본인 오답노트 편집 (삭제는 불가 — RLS상 멘토만 삭제 가능)
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [eProblem, setEProblem] = useState('');
  const [eFields, setEFields] = useState<Record<string, string>>({});
  const [eCauses, setECauses] = useState<string[]>([]);
  const [eOne, setEOne] = useState('');
  const [eQtype, setEQtype] = useState('');       // 유형(fields.qtype)
  const [eSource, setESource] = useState('');      // 출처
  const [eSourcePage, setESourcePage] = useState(''); // 문항번호/페이지
  const [eExamId, setEExamId] = useState('');      // 기출 시험지 연결(exam_bank.id)
  const [examOpts, setExamOpts] = useState<ExamOpt[]>([]); // 선택 가능한 기출 시험지
  const qtypeOptions = note.subject === 'english' ? (QTYPES[note.area] ?? []) : []; // 수학은 소단원이라 유형칩 미적용

  function startEdit() {
    const init: Record<string, string> = {};
    for (const f of cfg.fields) {
      if (f.type === 'oneline' || f.type === 'causes') continue;
      init[f.k] = note.fields?.[f.k] ?? '';
    }
    setEProblem(note.problem_text || '');
    setEFields(init);
    setECauses(note.causes || []);
    setEOne(note.one_line || '');
    setEQtype(note.fields?.qtype ?? '');
    setESource(note.source || '');
    setESourcePage(note.source_page || '');
    setEExamId(note.exam_id || '');
    loadExamOptions().then(setExamOpts);
    setEditing(true);
    setOpen(true);
  }
  function toggleECause(c: string) {
    setECauses(prev => (prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]));
  }
  async function saveEdit() {
    setSaving(true);
    const mergedFields: Record<string, string> = { ...(note.fields || {}) };
    for (const f of cfg.fields) {
      if (f.type === 'oneline' || f.type === 'causes') continue;
      mergedFields[f.k] = (eFields[f.k] ?? '').trim();
    }
    if (eQtype) mergedFields.qtype = eQtype; else delete mergedFields.qtype;
    const { error } = await supabase.from('notes').update({
      problem_text: eProblem.trim(),
      fields: mergedFields,
      causes: eCauses,
      one_line: eOne.trim(),
      source: eSource.trim(),
      source_page: eSourcePage.trim(),
      exam_id: eExamId || null,
    }).eq('id', note.id);
    setSaving(false);
    if (!error) { setEditing(false); onRefresh(); }
  }

  return (
    <div ref={cardRef} className={`border rounded-xl p-3.5 mt-2.5 bg-paper transition-colors ${flash ? 'border-primary-600 ring-2 ring-primary-200' : 'border-line'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AreaBadge area={note.area} subject={note.subject} />
          {note.subject === 'math' && note.topic && (
            <span className="text-micro text-primary-600 font-semibold truncate">{note.topic}</span>
          )}
          <button
            onClick={togglePass}
            className={`text-section leading-none transition-colors ${note.pass ? 'text-amber-400' : 'text-neutral-300 hover:text-amber-300'}`}
            aria-label={note.pass ? 'PASS 해제' : 'PASS 표시'}
          >
            ★
          </button>
          <button
            onClick={toggleCorrected}
            title={note.corrected_at ? '핵심복습 교정 완료 — 눌러서 해제' : '복습 끝냈으면 눌러서 복습완료 체크'}
            className={`shrink-0 text-micro font-extrabold rounded-md px-1.5 py-0.5 border-2 transition-colors ${
              note.corrected_at
                ? 'text-primary-800 border-primary-600 bg-primary-100 -rotate-6'
                : 'text-neutral-500 border-neutral-100 bg-paper hover:text-primary-800 hover:border-primary-200'
            }`}
          >
            {note.corrected_at ? '✅ 교정완료' : '✓ 복습완료'}
          </button>
        </div>
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          {note.source && (
            <span className="text-micro bg-primary-100 text-neutral-600 rounded-md px-2 py-0.5 font-semibold truncate max-w-[45vw]">
              {note.source}{note.source_page ? ` · ${note.source_page}` : ''}
            </span>
          )}
          <span className="text-micro text-neutral-500 shrink-0">{fmt(note.created_at)}</span>
        </div>
      </div>

      {/* 문제 — 시험지 폰트 + 정답 근거 하이라이트 */}
      <ExamPaper note={note} highlights={review?.highlights ?? []} />

      {/* 올바른 사고과정 — 이 문제를 맞히기 위해 했어야 하는 사고를 메커니즘(단계)대로 */}
      {!editing && (
        <div className="mt-2 rounded-xl border border-primary-200 bg-primary-50 p-3">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <p className="text-micro font-black text-primary-700 inline-flex items-center gap-1">🧭 올바른 사고과정</p>
            {review && !genning && (
              <button onClick={() => genCore(true)} className="text-micro font-semibold text-[#a99bd0] hover:text-primary-600">다시 정리</button>
            )}
          </div>
          {genning ? (
            <p className="text-micro text-[#8b7fb0] py-1">AI가 올바른 사고과정을 정리하는 중…</p>
          ) : genErr ? (
            <div className="flex items-center justify-between gap-2">
              <p className="text-micro text-danger">{genErr}</p>
              <button onClick={() => genCore()} className="shrink-0 text-micro font-bold text-white bg-primary-600 rounded-lg px-2.5 py-1">다시 시도</button>
            </div>
          ) : review && review.steps.length ? (
            <ol className="space-y-1.5">
              {review.steps.map((s, i) => (
                <li key={i} className="flex gap-2">
                  <span className="shrink-0 w-5 h-5 rounded-full bg-primary-600 text-white text-micro font-black flex items-center justify-center mt-0.5">{i + 1}</span>
                  <div className="min-w-0">
                    {s.title && <p className="text-caption font-bold text-primary-900">{note.subject === 'math' ? <MathText text={s.title} /> : s.title}</p>}
                    {s.detail && <p className="text-caption text-[#564a73] leading-relaxed mt-0.5">{note.subject === 'math' ? <MathText text={s.detail} /> : s.detail}</p>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-micro text-[#a99bd0] py-1">아직 정리된 사고과정이 없어요.</p>
          )}
        </div>
      )}

      {/* 정답(정답 근거)이 비어 있는 오답노트 — 정답 입력 안내 */}
      {answerMissing && !editing && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-warning/30 bg-primary-100 px-3 py-2">
          <p className="text-micro font-semibold text-warning">✏️ 정답(정답 근거)이 아직 안 적혀 있어요. 정답을 입력해 주세요.</p>
          <button onClick={startEdit} className="shrink-0 text-micro font-bold text-white bg-warning rounded-lg px-2.5 py-1 hover:bg-warning/90 transition-colors">정답 입력</button>
        </div>
      )}

      {/* 핵심정리(총정리): 지문(위) + 내가 입력한 오답노트 + AI 맞춤해설 — 항상 표시 */}
      {!editing && (() => {
        const filled = cfg.fields.filter(f => (note.fields[f.k] && String(note.fields[f.k]).trim()) || note.fields[`${f.k}_img`]);
        if (!filled.length && !note.one_line) return null;
        return (
          <div className="mt-2 rounded-xl bg-neutral-50 border border-primary-200 p-3 space-y-2">
            <p className="text-micro font-black text-primary-900">핵심정리</p>
            {filled.map(f => {
              const val = note.fields[f.k];
              const img = note.fields[`${f.k}_img`];
              return (
                <div key={f.k} className="text-caption">
                  <span className="text-micro font-bold text-neutral-600">{f.label}</span>
                  {val && <p className="text-[#444] mt-0.5 whitespace-pre-wrap leading-relaxed">{val}</p>}
                  {img && <ZoomableImage src={img} alt={f.label} className="mt-1 max-h-56 rounded-lg border border-line" />}
                </div>
              );
            })}
            {note.one_line && (
              <div className="bg-primary-100 rounded-lg px-3 py-2 text-caption text-[#453a63] font-medium leading-relaxed">
                <span className="text-micro font-black text-primary-600 block mb-0.5">AI 맞춤해설</span>{note.one_line}
              </div>
            )}
          </div>
        );
      })()}

      <div className="flex items-center gap-3 mt-2">
        {!editing && (
          <button onClick={startEdit} className="flex items-center gap-1 text-neutral-500 font-bold text-caption hover:text-primary-800 transition-colors">
            <Pencil size={14} /> 편집
          </button>
        )}
      </div>

      {/* 편집 폼 — 본인 오답노트 수정 (삭제는 불가) */}
      {editing && (
        <div className="mt-2 space-y-2.5 border border-line rounded-xl p-3 bg-neutral-50">
          <div>
            <label className="block text-micro font-bold text-neutral-600 mb-1">문제</label>
            <textarea aria-label="문제" rows={2} value={eProblem} onChange={e => setEProblem(e.target.value)} className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 resize-y bg-paper" />
          </div>
          {/* 유형 — 작성자가 고쳐 담는다 (영어: 영역별 유형 칩) */}
          {qtypeOptions.length > 0 && (
            <div>
              <label className="block text-micro font-bold text-neutral-600 mb-1">유형 <span className="font-normal text-neutral-500">({note.area})</span></label>
              <div className="flex flex-wrap gap-1.5">
                {qtypeOptions.map(t => (
                  <button key={t} type="button" onClick={() => setEQtype(t === eQtype ? '' : t)}
                    className={`text-micro font-bold px-2.5 py-1 rounded-control border transition-colors ${eQtype === t ? 'bg-primary-600 text-white border-primary-600' : 'bg-neutral-50 text-neutral-600 border-primary-200'}`}>{t}</button>
                ))}
              </div>
            </div>
          )}
          {/* 기출 시험지 연결 — 고르면 '시험지별' 보기에서 그 기출 그룹으로 이동 */}
          <div>
            <label className="block text-micro font-bold text-neutral-600 mb-1">기출 시험지 연결</label>
            <select aria-label="기출 시험지 연결" value={eExamId} onChange={e => setEExamId(e.target.value)}
              className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper">
              <option value="">연결 안 함 (그 밖의 오답노트)</option>
              {eExamId && !examOpts.some(o => o.id === eExamId) && <option value={eExamId}>현재 연결된 시험지</option>}
              {examOpts.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <p className="text-micro text-neutral-500 mt-1">기출 문항 풀기에 올라온 시험지 목록이에요. 고르면 '시험지별' 보기에서 그 시험지로 묶여요.</p>
          </div>
          {/* 출처 — 기출 학교·연도 등 */}
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div>
              <label className="block text-micro font-bold text-neutral-600 mb-1">출처</label>
              <input aria-label="출처" type="text" value={eSource} onChange={e => setESource(e.target.value)} placeholder="예: 기출 · 덕성여자대학교 2026학년도" className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper" />
            </div>
            <div className="w-24">
              <label className="block text-micro font-bold text-neutral-600 mb-1">문항</label>
              <input aria-label="문항 번호" type="text" value={eSourcePage} onChange={e => setESourcePage(e.target.value)} placeholder="7" className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper" />
            </div>
          </div>
          {cfg.fields.map(f => {
            if (f.type === 'oneline' || f.type === 'causes') return null;
            const isAnswer = f.k === 'a2';
            return (
              <div key={f.k}>
                <label className="block text-micro font-bold text-neutral-600 mb-1">
                  {f.label}{isAnswer && answerMissing && <span className="ml-1 text-warning">정답을 넣어 주세요</span>}
                </label>
                <textarea aria-label={f.label}
                  rows={2}
                  value={eFields[f.k] ?? ''}
                  onChange={e => setEFields(prev => ({ ...prev, [f.k]: e.target.value }))}
                  placeholder={f.ph}
                  className={`w-full border rounded-lg px-2.5 py-1.5 text-caption outline-none resize-y bg-paper ${isAnswer && answerMissing ? 'border-warning/30 focus:border-warning/60' : 'border-line focus:border-primary-500'}`}
                />
              </div>
            );
          })}
          <div>
            <label className="block text-micro font-bold text-neutral-600 mb-1">오답 원인</label>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              {cfg.causes.map(c => (
                <label key={c} className="flex items-center gap-2 text-caption text-neutral-600 cursor-pointer select-none">
                  <input type="checkbox" checked={eCauses.includes(c)} onChange={() => toggleECause(c)} className="w-4 h-4 accent-primary-600" />
                  {c}
                </label>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-micro font-bold text-neutral-600 mb-1">시험장까지 가져갈 한 줄 정리 <span className="font-normal text-neutral-500">(선택)</span></label>
            <input aria-label="시험장까지 가져갈 한 줄 정리" type="text" value={eOne} onChange={e => setEOne(e.target.value)} className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper" />
          </div>
          <div className="flex gap-2 pt-1">
            <button onClick={saveEdit} disabled={saving} className="flex-1 py-2 rounded-lg bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 transition-colors disabled:opacity-60">{saving ? '저장 중…' : '저장'}</button>
            <button onClick={() => setEditing(false)} disabled={saving} className="flex-1 py-2 rounded-lg bg-paper text-neutral-500 border border-line text-caption font-bold hover:bg-neutral-50 transition-colors">취소</button>
          </div>
          <p className="text-micro text-neutral-500">사진·손글씨는 그대로 유지돼요. 삭제는 멘토만 할 수 있어요.</p>
        </div>
      )}

      <div className="flex items-center gap-2 mt-3 pt-2.5 border-t border-dashed border-line">
        <span className="text-micro text-neutral-500">복습</span>
        <ReviewDots count={note.review_count} readOnly />
        <span className="text-micro text-neutral-500">{note.review_count}회</span>
        {note.wrong_count > 0 && (
          <span className="text-micro text-danger font-semibold ml-1">복습 오답 {note.wrong_count}회</span>
        )}
      </div>

      <NoteComments noteId={note.id} subject={note.subject} />
    </div>
  );
}

export function ListTab({ notes, onRefresh, focusNoteId }: ListTabProps) {
  const [subject, setSubject] = useState<Subject>('english');
  const [cat, setCat] = useState<string>('all');
  const [period, setPeriod] = useState<'all' | '7' | '30'>('all'); // 날짜 필터
  const [view, setView] = useState<'recent' | 'area' | 'exam'>('recent'); // 보기: 최신순 / 영역별 / 시험지별
  const [examName, setExamName] = useState<Record<string, string>>({}); // exam_id → 시험지명

  // 내 시험지 채점에서 만든 오답노트가 있으면 그 시험지명을 불러와 그룹 헤더로 쓴다
  useEffect(() => {
    const ids = [...new Set(notes.map(n => n.exam_id).filter(Boolean))] as string[];
    const missing = ids.filter(id => !(id in examName));
    if (!missing.length) return;
    (async () => {
      const resolved: Record<string, string> = {};
      // 1) 내 시험지(my_exams)
      const { data: mine } = await supabase.from('my_exams').select('id, title, school, year').in('id', missing);
      for (const e of (mine ?? []) as { id: string; title: string | null; school: string | null; year: string | null }[]) {
        resolved[e.id] = (e.title || `${e.school || ''} ${e.year || ''}`).trim() || '시험지';
      }
      // 2) 기출 문항 풀기 시험지 — my_exams 에 없던 id 는 crops(인증 읽기 보장)에서 학교·연도·유형으로.
      const rest = missing.filter(id => !(id in resolved));
      if (rest.length) {
        const { data: crops } = await supabase.from('exam_question_crops').select('exam_id, school, year, track').in('exam_id', rest);
        for (const e of (crops ?? []) as { exam_id: string; school: string | null; year: number | null; track: string | null }[]) {
          if (resolved[e.exam_id]) continue;
          const tr = (e.track ?? '').trim();
          resolved[e.exam_id] = `${e.school || ''} ${e.year || ''}학년도${tr ? ' · ' + tr : ''}`.trim() || '기출 시험지';
        }
      }
      if (Object.keys(resolved).length) setExamName(prev => ({ ...prev, ...resolved }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);

  // 알림에서 넘어온 오답노트가 필터에 가려지지 않게 과목/유형을 그 노트에 맞춤
  useEffect(() => {
    if (!focusNoteId) return;
    const n = notes.find(x => x.id === focusNoteId);
    if (n) { setSubject(n.subject === 'math' ? 'math' : 'english'); setCat('all'); }
  }, [focusNoteId, notes]);

  // 왼쪽 서브탭: 과목에 따라 카테고리가 달라짐
  const catTabs =
    subject === 'english'
      ? [{ id: 'all', label: '전체' }, { id: '독해', label: '독해' }, { id: '논리', label: '논리' }, { id: '문법', label: '문법' }]
      : [{ id: 'all', label: '전체' }, ...MATH_UNIT_NAMES.map(u => ({ id: u, label: u }))];

  const subjectNotes = notes.filter(n => (n.subject === 'math' ? 'math' : 'english') === subject);
  const byCat = cat === 'all' ? subjectNotes : subjectNotes.filter(n => n.area === cat);
  const periodMs = period === '7' ? 7 * 864e5 : period === '30' ? 30 * 864e5 : 0;
  const cutoff = periodMs ? Date.now() - periodMs : 0;
  const filtered = periodMs ? byCat.filter(n => new Date(n.created_at).getTime() >= cutoff) : byCat;
  const passCount = subjectNotes.filter(n => n.pass).length;

  return (
    <div className="mt-4">
      <div className="flex gap-2 mb-3">
        {([['english', '📘 영어'], ['math', '📐 수학']] as [Subject, string][]).map(([s, lbl]) => (
          <button
            key={s}
            onClick={() => { setSubject(s); setCat('all'); }}
            className={`flex-1 text-caption font-bold py-2 rounded-xl border transition-colors ${
              subject === s
                ? (s === 'math' ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-primary-100 text-primary-800 border-primary-200')
                : 'bg-paper text-neutral-600 border-line hover:border-primary-500'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5 mb-3">
        <span className="text-micro font-bold text-neutral-500 mr-0.5">기간</span>
        {([['all', '전체'], ['7', '최근 7일'], ['30', '최근 30일']] as ['all' | '7' | '30', string][]).map(([p, lbl]) => (
          <button
            key={p}
            onClick={() => setPeriod(p)}
            className={`text-micro font-semibold rounded-full px-2.5 py-1 border transition-colors ${
              period === p ? 'bg-primary-100 border-primary-200 text-primary-800' : 'bg-paper border-line text-neutral-600 hover:border-primary-500'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* 영역 필터 (상단 가로) */}
      <div className="flex items-center gap-1.5 flex-wrap mb-3">
        <span className="text-micro font-bold text-neutral-500 mr-0.5">영역</span>
        {catTabs.map(t => (
          <button
            key={t.id}
            onClick={() => setCat(t.id)}
            className={`text-micro font-semibold rounded-full px-2.5 py-1 border transition-colors ${
              cat === t.id ? 'bg-primary-100 border-primary-200 text-primary-800' : 'bg-paper border-line text-neutral-600 hover:border-primary-500'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 보기: 최신순 / 영역별 / 시험지별 */}
      <div className="flex items-center gap-1.5 mb-3">
        <span className="text-micro font-bold text-neutral-500 mr-0.5">보기</span>
        {(([['recent', '최신순'], ['area', '영역별'], ...(notes.some(n => n.exam_id) ? [['exam', '시험지별']] : [])]) as ['recent' | 'area' | 'exam', string][]).map(([v, lbl]) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={`text-micro font-semibold rounded-full px-2.5 py-1 border transition-colors ${
              view === v ? 'bg-primary-100 border-primary-200 text-primary-800' : 'bg-paper border-line text-neutral-600 hover:border-primary-500'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div>
        <p className="text-micro text-neutral-500 mb-1">
          {period === 'all' ? `총 ${subjectNotes.length}개` : `${filtered.length}개`} · ⭐ PASS {passCount} · 복습 필요 {subjectNotes.length - passCount}
        </p>
        {filtered.length === 0 ? (
          <EmptyState emoji="🗂️" title="해당하는 오답노트가 없어요" desc="'작성' 탭에서 오답을 기록하면 여기에 쌓여요." />
        ) : view === 'exam' ? (
          (() => {
            // exam_id별 그룹. 시험지 있는 그룹 먼저(그룹 내 최신 노트 순), '기타'(시험지 없음) 맨 끝.
            const groups = new Map<string, Note[]>();
            for (const n of filtered) {
              const k = n.exam_id || '__none__';
              (groups.get(k) || groups.set(k, []).get(k)!).push(n);
            }
            const ordered = [...groups.entries()].sort((a, b) => {
              if (a[0] === '__none__') return 1;
              if (b[0] === '__none__') return -1;
              const ta = new Date(a[1][0].created_at).getTime();
              const tb = new Date(b[1][0].created_at).getTime();
              return tb - ta;
            });
            return ordered.map(([k, list]) => (
              <div key={k} className="mb-5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-caption font-extrabold text-neutral-800">
                    {k === '__none__' ? '🗒️ 그 밖의 오답노트' : `📄 ${examName[k] || '시험지'}`}
                  </span>
                  <span className="text-micro text-neutral-500">{list.length}개</span>
                </div>
                {list.map(n => <NoteCard key={n.id} note={n} onRefresh={onRefresh} focus={n.id === focusNoteId} />)}
              </div>
            ));
          })()
        ) : view === 'area' ? (
          (() => {
            // 영역별 그룹 (독해/논리/문법/수학 대단원 등). 많은 영역 먼저.
            const groups = new Map<string, Note[]>();
            for (const n of filtered) {
              const k = n.area || '기타';
              (groups.get(k) || groups.set(k, []).get(k)!).push(n);
            }
            const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
            return ordered.map(([k, list]) => (
              <div key={k} className="mb-5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-caption font-extrabold text-neutral-800">{k}</span>
                  <span className="text-micro text-neutral-500">{list.length}개</span>
                </div>
                {list.map(n => <NoteCard key={n.id} note={n} onRefresh={onRefresh} focus={n.id === focusNoteId} />)}
              </div>
            ));
          })()
        ) : (
          filtered.map(n => <NoteCard key={n.id} note={n} onRefresh={onRefresh} focus={n.id === focusNoteId} />)
        )}
      </div>
    </div>
  );
}

export { FieldLabel };
