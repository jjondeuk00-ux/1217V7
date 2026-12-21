import { useRef, useState } from 'react';
import type { Note } from '@/types';
import { getNoteConfig } from '@/types';
import { AreaBadge } from '@/components/AreaBadge';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { uploadNoteImage } from '@/lib/storage';
import { CameraCapture } from '@/components/CameraCapture';
import { DrawingPad } from '@/components/DrawingPad';
import { PhotoPickButton } from '@/components/PhotoPickButton';
import { enhancePhoto } from '@/lib/imageProcess';
import { ZoomableImage, ImageGallery, PreviewThumb } from '@/components/ImageViewer';
import { PenLine, Camera, Image as ImageIcon, X } from 'lucide-react';

// 수학 풀이 입력용 자주 쓰는 기호
const MATH_SYMBOLS = ['√', '∫', '∑', 'π', 'θ', '≤', '≥', '≠', '≈', '∞', '±', '×', '÷', '²', '³', '^', '→', '∂', '∇', '∈', '∴'];

interface ReviewTabProps {
  notes: Note[];
  onRefresh: () => void;
  subject?: 'english' | 'math';
}

// 로컬 시간 기준 날짜 키 (카드에 보이는 월/일과 동일하게 맞춤)
const dateKey = (ts: string) => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
function dateLabel(key: string) {
  const [, m, d] = key.split('-');
  return `${Number(m)}/${Number(d)}`; // 월/일
}

export function ReviewTab({ notes, onRefresh, subject }: ReviewTabProps) {
  const { profile } = useAuth();
  const isMathSubj = subject === 'math';
  const fileRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<Note[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [done, setDone] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'todo' | 'pass' | 'all'>('todo');
  const [srcFilter, setSrcFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  // 능동 복습(다시 풀기 → AI 채점) 상태
  const [attempt, setAttempt] = useState('');
  const [attemptImg, setAttemptImg] = useState<{ file: File; preview: string } | null>(null);
  const [drawOpen, setDrawOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [grading, setGrading] = useState(false);
  const [gradeErr, setGradeErr] = useState('');
  const [result, setResult] = useState<{ correct: boolean; feedback: string; wrong: number; prevReason?: string | null } | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [mode, setMode] = useState<'quick' | 'full'>('quick'); // 복습 모드 (카드 넘겨도 유지)

  function resetCard() {
    setAttempt(''); setAttemptImg(null); setDrawOpen(false); setCameraOpen(false);
    setGrading(false); setGradeErr(''); setResult(null); setShowAnswer(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  function applyAttemptImage(file: File) {
    const reader = new FileReader();
    reader.onload = () => setAttemptImg({ file, preview: reader.result as string });
    reader.readAsDataURL(file);
  }
  // 카메라·앨범 사진은 크롭+선명화 후 적용 (드로잉 손글씨는 원본 그대로)
  async function attachAttemptPhoto(file: File) {
    applyAttemptImage(await enhancePhoto(file));
  }

  // 상태(복습필요/PASS/전체) 기준으로 후보를 먼저 좁히고, 그 안에서 출처·날짜 필터
  const base = notes.filter(n =>
    statusFilter === 'all' ? true : statusFilter === 'pass' ? n.pass : !n.pass,
  );
  const sources = [...new Set(base.map(n => n.source).filter(Boolean))].sort();
  const dates = [...new Set(base.map(n => dateKey(n.created_at)))].sort().reverse();

  const matched = base
    .filter(n => !srcFilter || n.source === srcFilter)
    .filter(n => !dateFilter || dateKey(n.created_at) === dateFilter);

  function startReview() {
    const q = matched
      .slice()
      .sort((a, b) => a.review_count - b.review_count || new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      .slice(0, 10);
    setQueue(q);
    setIdx(0);
    resetCard();
    setDone(q.length === 0);
  }

  // 학생이 다시 푼 사고과정을 AI가 채점
  async function grade() {
    if (!queue || grading) return;
    if (!attempt.trim() && !attemptImg) return;
    const n = queue[idx];
    setGrading(true); setGradeErr('');
    let attemptImagePath: string | null = null;
    if (attemptImg && profile) {
      const { path, error: upErr } = await uploadNoteImage(attemptImg.file, profile.id);
      if (upErr) { setGrading(false); setGradeErr('사진 업로드에 실패했어. 다시 시도해.'); return; }
      attemptImagePath = path;
    }
    // 저번(직전)에 틀렸던 이유 — 이번 채점 전에 확보해서 결과에 함께 보여줌
    const prevReason = n.last_wrong_reason || '';
    const { data, error } = await supabase.functions.invoke('ai-review-grade', {
      body: { note_id: n.id, attempt: attempt.trim(), attempt_image_url: attemptImagePath, mode, prev_wrong_reason: prevReason },
    });
    setGrading(false);
    if (error || !data || typeof data.correct !== 'boolean') {
      let msg = 'AI 채점에 실패했어. 잠시 후 다시 시도해.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setGradeErr(msg);
      return;
    }
    const feedback = String(data.feedback || '');
    let wrong = n.wrong_count || 0;
    if (!data.correct) {
      // 연속 오답: 이번 틀린 이유를 저장 (다음에 '저번 이유'로 보여줌)
      wrong += 1;
      await supabase.from('notes').update({ wrong_count: wrong, last_wrong_reason: feedback }).eq('id', n.id);
      onRefresh();
    } else if (prevReason) {
      // 교정 성공: 저번 오답 이유는 이제 지움
      await supabase.from('notes').update({ last_wrong_reason: null }).eq('id', n.id);
      onRefresh();
    }
    setResult({ correct: data.correct, feedback, wrong, prevReason });
  }

  async function handlePass() {
    if (!queue) return;
    const n = queue[idx];
    await supabase.from('notes').update({ pass: true, review_count: Math.min(5, (n.review_count || 0) + 1) }).eq('id', n.id);
    onRefresh();
    advance();
  }

  // 채점 후 다음 문제로 (복습 횟수 +1)
  async function next() {
    if (!queue) return;
    const n = queue[idx];
    await supabase.from('notes').update({ review_count: Math.min(5, (n.review_count || 0) + 1) }).eq('id', n.id);
    onRefresh();
    advance();
  }

  function advance() {
    if (!queue) return;
    resetCard();
    if (idx + 1 >= queue.length) {
      setDone(true);
    } else {
      setIdx(i => i + 1);
    }
  }

  const current = queue && !done ? queue[idx] : null;

  return (
    <div>
      <div className="bg-paper border border-line rounded-2xl p-4 mt-4 shadow-sm">
        <p className="text-caption text-neutral-600 leading-relaxed">
          PASS 안 된 오답노트를 <strong>복습 횟수 적은 것부터</strong> 다시 봐. 스스로 설명되면 ⭐ PASS.
        </p>

        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as 'todo' | 'pass' | 'all')}
          className="w-full border border-line rounded-xl px-3 py-2 text-caption font-semibold text-neutral-800 bg-paper outline-none focus:border-primary-500 mt-3"
        >
          <option value="todo">복습 필요 (PASS 안 된 것)</option>
          <option value="pass">⭐ PASS 한 것 다시 보기</option>
          <option value="all">전체</option>
        </select>

        <div className="flex gap-2 mt-2">
          <select
            value={srcFilter}
            onChange={e => setSrcFilter(e.target.value)}
            className="flex-1 min-w-0 border border-line rounded-xl px-3 py-2 text-caption text-neutral-800 bg-paper outline-none focus:border-primary-500"
          >
            <option value="">전체 출처</option>
            {sources.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select
            value={dateFilter}
            onChange={e => setDateFilter(e.target.value)}
            className="flex-1 min-w-0 border border-line rounded-xl px-3 py-2 text-caption text-neutral-800 bg-paper outline-none focus:border-primary-500"
          >
            <option value="">전체 날짜</option>
            {dates.map(d => <option key={d} value={d}>{dateLabel(d)}</option>)}
          </select>
        </div>
        <p className="text-micro text-neutral-500 mt-1.5">복습 대상 {matched.length}개</p>

        <button
          onClick={startReview}
          disabled={matched.length === 0}
          className={`flex items-center justify-center w-full mt-2 py-3 rounded-xl bg-paper border text-section font-bold transition-colors disabled:opacity-40 ${
            isMathSubj ? 'text-primary-600 border-primary-200 hover:bg-primary-50' : 'text-primary-800 border-primary-200 hover:bg-primary-100'
          }`}
        >
          복습 시작
        </button>
      </div>

      {done && (
        <p className="text-caption text-center text-neutral-500 py-6">
          {queue?.length === 0
            ? '복습할 오답노트가 없어. (다 PASS했거나 비어있어)'
            : '복습 완료! 잘했어.'}
        </p>
      )}

      {current && (
        <div className="bg-primary-100 border border-primary-200 rounded-2xl p-4 mt-3">
          <div className="flex items-center gap-2 mb-3">
            <AreaBadge area={current.area} subject={current.subject} />
            {current.subject === 'math' && current.topic && (
              <span className="text-micro text-primary-600 font-semibold">{current.topic}</span>
            )}
            {current.source && (
              <span className="text-micro bg-paper/70 text-neutral-600 rounded-md px-2 py-0.5 font-semibold truncate max-w-[40vw]">
                {current.source}{current.source_page ? ` · ${current.source_page}` : ''}
              </span>
            )}
            <span className="text-micro text-neutral-500">복습 {current.review_count}회</span>
            <span className="ml-auto text-micro text-neutral-600 font-semibold shrink-0">{idx + 1} / {queue!.length}</span>
          </div>

          {(current.image_urls?.length ? current.image_urls : current.image_url ? [current.image_url] : []).length > 0 && (
            <div className="mb-2">
              <ImageGallery
                urls={current.image_urls?.length ? current.image_urls : [current.image_url!]}
                alt="문제"
                className="w-full max-h-[75vh] object-contain rounded-xl border border-line bg-paper"
              />
              <p className="text-micro text-neutral-500 mt-0.5">사진을 누르면 크게 보고 ＋/−로 크기 조절돼요</p>
            </div>
          )}

          <p className="text-caption text-neutral-800 whitespace-pre-wrap leading-relaxed">
            {current.problem_text || '(사진 문제)'}
          </p>

          {/* 능동 복습: 다시 풀고 AI 채점 */}
          {!result ? (
            <div className="mt-3">
              <div className="flex gap-1.5 mb-2">
                {([['quick', '⚡ 빠른 인출'], ['full', '✍️ 완전 풀이']] as ['quick' | 'full', string][]).map(([m, l]) => (
                  <button key={m} onClick={() => setMode(m)}
                    className={`text-micro font-bold px-3 py-1.5 rounded-full border transition-colors ${
                      mode === m ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line'
                    }`}>{l}</button>
                ))}
              </div>
              {mode === 'quick' ? (
                <>
                  <p className="text-caption font-bold text-neutral-600">⚡ 무슨 유형이고, 어떻게 풀어야 할까요?</p>
                  <p className="text-micro text-neutral-600 mb-1.5">
                    {current.subject === 'math'
                      ? '다 계산하지 말고 “○○ 유형 → ○○ 공식/정리로 시작” 핵심 접근만 적어주세요.'
                      : '다 풀지 말고 “○○ 유형이라 → ○○로 시작” 한 줄만 떠올려 적어주세요.'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-caption font-bold text-neutral-600">🤔 이 문제 다시 풀어보세요.</p>
                  <p className="text-micro text-neutral-600 mb-1.5">
                    {current.subject === 'math'
                      ? '풀이 과정을 적거나, 손글씨·사진으로 올려주세요.'
                      : '답과 함께 “왜 그렇게 생각했는지” 근거까지 적어주세요.'}
                  </p>
                </>
              )}
              {/* 타이핑 + (수학이면 기호) + 손글씨/사진이 한 박스 안에 (영어·수학 공통) */}
              <div className="border border-primary-200 rounded-xl bg-paper overflow-hidden focus-within:border-primary-600 transition-colors">
                {current.subject === 'math' && (
                  <div className="flex flex-wrap gap-1 px-2 pt-2">
                    {MATH_SYMBOLS.map(s => (
                      <button key={s} type="button" onClick={() => setAttempt(a => a + s)}
                        className="w-7 h-7 text-caption rounded-md border border-line bg-neutral-50 text-[#5b4b7a] hover:border-primary-200 hover:bg-primary-100 transition-colors">{s}</button>
                    ))}
                  </div>
                )}
                <textarea
                  rows={mode === 'quick' ? 2 : 4}
                  value={attempt}
                  onChange={e => setAttempt(e.target.value)}
                  placeholder={mode === 'quick'
                    ? (current.subject === 'math' ? '예: 곱의 적분 → 부분적분(∫u dv = uv − ∫v du)으로 시작' : '예: 빈칸 앞뒤가 대비 → 역접 연결사, 반대 의미 선지')
                    : (current.subject === 'math' ? '예: 부분적분으로 ∫x·eˣ dx = xeˣ − ∫eˣ dx …' : '예: 정답은 ②예요. 둘째 문단 however 뒤에서 앞과 반대로 뒤집히니까…')}
                  className="w-full px-3 py-2 text-caption outline-none resize-y bg-transparent border-0"
                />
                {attemptImg && (
                  <div className="px-2 pb-2 relative inline-block">
                    <PreviewThumb src={attemptImg.preview} alt="내 풀이" className="max-h-[70vh] rounded-lg border border-line bg-primary-100" />
                    <button type="button" onClick={() => setAttemptImg(null)} className="absolute top-1 right-3 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/70" aria-label="첨부 제거"><X size={13} /></button>
                  </div>
                )}
                <div className="flex gap-2 flex-wrap px-2 py-2 border-t border-line bg-neutral-50">
                  <button type="button" onClick={() => setDrawOpen(true)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-micro font-bold transition-colors ${current.subject === 'math' ? 'bg-primary-100 text-primary-600 border border-primary-200 hover:bg-primary-100' : 'bg-primary-100 text-primary-800 border border-primary-200 hover:bg-primary-100'}`}><PenLine size={13} /> 손글씨</button>
                  <button type="button" onClick={() => setCameraOpen(true)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-paper text-neutral-600 border border-line text-micro font-bold hover:border-primary-500 transition-colors"><Camera size={13} /> 카메라</button>
                  <PhotoPickButton onPick={attachAttemptPhoto} />
                </div>
              </div>
              <button
                onClick={grade}
                disabled={grading || (!attempt.trim() && !attemptImg)}
                className="flex items-center justify-center gap-1.5 w-full mt-2 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 transition-colors disabled:opacity-50"
              >
                {grading ? 'AI가 채점 중…' : 'AI 채점받기'}
              </button>
              {gradeErr && <p className="text-micro text-danger mt-1">{gradeErr}</p>}
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) attachAttemptPhoto(f); }} />
            </div>
          ) : (
            <div className="mt-3">
              {/* 저번에 틀린 이유 (직전 오답이 있을 때만) */}
              {result.prevReason && (
                <div className="rounded-xl px-3 py-2.5 border border-primary-100 bg-primary-100 mb-2">
                  <p className="text-micro font-bold text-primary-600">📌 저번에 틀린 이유</p>
                  <p className="text-caption text-neutral-800 mt-0.5 whitespace-pre-wrap leading-relaxed">{result.prevReason}</p>
                </div>
              )}
              <div className={`rounded-xl px-3 py-2.5 border ${result.correct ? 'bg-paper border-primary-200' : 'bg-neutral-50 border-danger/30'}`}>
                <p className={`text-caption font-bold ${result.correct ? 'text-primary-800' : 'text-danger'}`}>
                  {result.correct
                    ? (result.prevReason ? '✅ 이번엔 맞았어요! 사고가 교정됐어요.' : '✅ 정답이에요! 잘했어요.')
                    : `❌ 이번에도 틀렸어요 · 이 문제 누적 ${result.wrong}회`}
                </p>
                {result.feedback && (
                  <>
                    {!result.correct && <p className="text-micro font-bold text-danger mt-1.5">❌ 이번에 틀린 이유</p>}
                    {result.correct && result.prevReason && <p className="text-micro font-bold text-primary-800 mt-1.5">🔧 교정된 사고</p>}
                    <p className="text-caption text-neutral-800 mt-0.5 whitespace-pre-wrap leading-relaxed">{result.feedback}</p>
                  </>
                )}
              </div>
              <div className="flex gap-2 mt-2 flex-wrap">
                {result.correct ? (
                  <>
                    <button onClick={handlePass} className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 transition-colors">⭐ PASS</button>
                    <button onClick={next} className="flex-1 py-2.5 rounded-xl bg-paper text-primary-800 border border-primary-200 text-caption font-bold hover:bg-primary-100 transition-colors">다음 문제</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => { setResult(null); setGradeErr(''); }} className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 transition-colors">다시 풀기</button>
                    <button onClick={next} className="flex-1 py-2.5 rounded-xl bg-paper text-neutral-500 border border-line text-caption font-bold hover:bg-primary-100 transition-colors">다음 문제</button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 정답·모범답안 (선택) */}
          <button
            onClick={() => setShowAnswer(v => !v)}
            className="mt-3 inline-flex items-center gap-1 text-micro font-bold text-neutral-600 hover:text-primary-800"
          >
            {showAnswer ? '정답·보완 사고 숨기기' : '정답·보완 사고 보기'}
          </button>
          {showAnswer && (
            <div className="mt-2 space-y-2">
              {getNoteConfig(current).fields.map(f => {
                const val = current.fields[f.k];
                const img = current.fields[`${f.k}_img`];
                if (!val && !img) return null;
                return (
                  <div key={f.k} className="text-caption bg-paper/70 rounded-lg px-3 py-2">
                    <span className="font-bold text-neutral-600">{f.label}</span>
                    {val && <p className="text-[#444] mt-0.5 whitespace-pre-wrap">{val}</p>}
                    {img && <ZoomableImage src={img} alt={f.label} className="mt-1 max-h-56 rounded-lg border border-line" />}
                  </div>
                );
              })}
              {current.one_line && (
                <div className="bg-paper rounded-lg px-3 py-2 text-caption text-neutral-600 font-semibold">✍️ {current.one_line}</div>
              )}
            </div>
          )}

          {drawOpen && (
            <DrawingPad
              targets={[{ key: 'attempt', label: '내 풀이' }]}
              initialTarget="attempt"
              onCapture={(f) => { setDrawOpen(false); applyAttemptImage(f); }}
              onClose={() => setDrawOpen(false)}
            />
          )}
          {cameraOpen && (
            <CameraCapture onCapture={f => { setCameraOpen(false); attachAttemptPhoto(f); }} onClose={() => setCameraOpen(false)} />
          )}
        </div>
      )}
    </div>
  );
}
