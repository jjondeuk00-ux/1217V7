import { ClueText } from '@/components/ExamPaper';
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, Loader2, RotateCw, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { MathText } from '@/components/MathText';
import { SubHeader } from '@/components/SubHeader';
import { awardMission } from '@/lib/reviewStats';
import { ActionDock, AppButton } from '@/components/CommonControls';

// 오답노트 공통 2단계 흐름 (피그마 v2 · WF 03/05 일반, WF 21 ①② 기출)
//  1 내 생각 쓰기 → '교정 받기' → 2 사고 교정·정리 → '저장하기' → WF 08 저장 완료
// 일반·기출 모두 같은 구조. 차이는 문제 입력뿐(기출은 채점에서 자동으로 불러오고, 일반은 사진 찍기/직접 입력).

export const btnPrimary = 'kk-primary';
export const btnSecondary = 'kk-secondary w-full';
export const card = 'rounded-card bg-paper p-4';

// 영역마다 다른 '왜 틀렸나요?' 원인 칩 (피그마 WF 03 / WF 21 하단 안내 문구 기준)
export const NOTE_CAUSES: Record<string, string[]> = {
  논리: ['단어 몰라서', '신호어·단서 놓침', '방향 반대로 읽음', '뉘앙스·강도', '한쪽 빈칸만 봄', '시간 부족'],
  독해: ['단어 뜻 몰라서', '해석 실수', '글 구조 오해', '근거 못 찾음', '시간 부족'],
  문법: ['개념 몰라서', '문법 포인트 못 찾음', '문장 구조 오독', '예외 규칙 몰라서', '시간 부족'],
  어휘: ['단어 뜻 몰라서', '동의어·반의어 헷갈림', '뉘앙스 구분 못 함', '지시문 놓침', '시간 부족'],
};
export const causesFor = (area: string, fallback?: string[]) => NOTE_CAUSES[area] || fallback || NOTE_CAUSES.독해;

/** '← 오답노트' 머리 + 출처 한 줄 + 단계 표시 */
export function NoteHeader({ sub, step, onBack, right }: { sub: string; step: 1 | 2; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="space-y-3">
      {onBack ? <SubHeader title="오답노트" sub={sub} onBack={onBack} right={right} className="" />
        : <div className="flex items-center gap-3"><p className="flex-1 min-w-0 text-caption font-bold text-neutral-600 truncate">{sub}</p>{right && <div className="shrink-0">{right}</div>}</div>}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-control bg-primary-200">
        {([[1, '내 생각 쓰기'], [2, '사고 교정·정리']] as [1 | 2, string][]).map(([n, l]) => (
          <div key={n} role={n === 1 && step === 2 && onBack ? 'button' : undefined} tabIndex={n === 1 && step === 2 && onBack ? 0 : undefined}
            onClick={n === 1 && step === 2 && onBack ? onBack : undefined}
            onKeyDown={n === 1 && step === 2 && onBack ? (e) => { if (e.key === 'Enter' || e.key === ' ') onBack(); } : undefined}
            className={`flex items-center justify-center gap-2 rounded-control px-3 py-2 ${step === n ? 'bg-paper text-primary-800' : 'text-neutral-600'} ${n === 1 && step === 2 && onBack ? 'cursor-pointer hover:bg-paper/60' : ''}`}>
            <span className={`w-5 h-5 rounded-full text-micro font-bold flex items-center justify-center ${step === n ? 'bg-primary-100 text-primary-600' : 'bg-paper/60 text-neutral-500'}`}>{n}</span>
            <span className="text-body font-bold">{l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** ① 내 생각 쓰기 하단: 오답을 고른 이유(칩, 선택) → 풀 때 생각(필수) → 다시 풀어보기(선택 아님: 넘기면 표시) → 그 답을 고른 이유(필수) → 교정 받기
 *  retry* props 를 넘기면 '사고 전후 직면'(오답 DNA) 단계가 풀 때 생각 아래에 나타나요.
 *  causesPosition='bottom' 이면 원인 칩을 맨 아래(기출 WF 21 순서)로 보내요. */
const CIRC = ['①', '②', '③', '④', '⑤'];
const circ = (n?: string) => CIRC[Number(n) - 1] ?? (n || '');
export function ThoughtForm({ area, thought, onThought, causes, onCauses, causeOptions, busy, err, onSubmit, submitLabel = '교정 받기',
  myPick, retryPick, onRetryPick, retryReason, onRetryReason, causesPosition = 'top', clues, onClues, choices, clueText, part }: {
  area: string; thought: string; onThought: (v: string) => void; causes: string[]; onCauses: (v: string[]) => void;
  causeOptions?: string[]; busy?: boolean; err?: string; onSubmit: () => void; submitLabel?: string;
  /** 처음 고른 답(비교 안내용) + 다시 풀어보기 단계 (넘기면 UI 표시) */
  myPick?: string; retryPick?: string; onRetryPick?: (v: string) => void; retryReason?: string; onRetryReason?: (v: string) => void;
  /** 오답을 고른 이유 칩 위치: 'top'(일반 오답노트 WF 03) | 'bottom'(기출 WF 21) */
  causesPosition?: 'top' | 'bottom';
  /** 내가 본 단서(기출): onClues를 넘기면 칩 줄과 '단어를 누르면' 안내가 나타나요 */
  clues?: string[]; onClues?: (v: string[]) => void;
  /** 고를 수 있는 답 (기본 1~5번, 문법 퀴즈는 O·X) */
  choices?: string[];
  /** 일반 오답노트: 문제 글을 단서 칸 안에 보여 주고 단어 누르기·드래그로 담아요 */
  clueText?: string;
  part?: 'causes' | 'thought' | 'retry';
}) {
  const opts5 = choices && choices.length ? choices : ['1', '2', '3', '4', '5'];
  const numbered = opts5.every((c) => /^\d$/.test(c));
  const pickLabel = (n: string) => (numbered ? `${circ(n)}번` : n);
  const opts = causeOptions || causesFor(area);
  const otherHint = area === '논리' ? '독해: 단어·해석·글 구조·근거 / 문법: 개념·포인트·구조·예외'
    : area === '문법' ? '논리: 단어·신호어·방향·뉘앙스·한쪽 빈칸 / 독해: 단어·해석·글 구조·근거'
    : '논리: 단어·신호어·방향·뉘앙스·한쪽 빈칸 / 문법: 개념·포인트·구조·예외';
  const toggle = (c: string) => onCauses(causes.includes(c) ? causes.filter((x) => x !== c) : [...causes, c]);
  const showRetry = !!onRetryPick;
  const changed = showRetry && !!retryPick && !!myPick && retryPick !== myPick;
  const causeBlock = (
    <div>
      <p className="text-body font-bold text-neutral-800">오답을 고른 이유 <span className="text-micro font-medium text-neutral-600">(다중 선택 가능)</span></p>
      <div className="flex gap-1.5 flex-wrap mt-2">
        {opts.map((c) => (
          <button key={c} type="button" onClick={() => toggle(c)} aria-pressed={causes.includes(c)}
            className={`kk-chip ${causes.includes(c) ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{c}</button>
        ))}
      </div>
      {!part && NOTE_CAUSES[area] && <p className="text-micro text-neutral-500 mt-2">원인 항목은 영역마다 달라요 · {otherHint}</p>}
    </div>
  );
  return (
    <div className="space-y-3">
      {(part === 'causes' || (!part && causesPosition === 'top')) && causeBlock}
      {(!part || part === 'thought') && <div className={part ? '' : card}>
        {!part && <p className="text-section font-bold text-neutral-800">풀 때 어떻게 생각했나요? <span className="text-danger text-caption">(필수)</span></p>}
        <textarea rows={4} aria-label="풀 때 한 생각" value={thought} onChange={(e) => onThought(e.target.value)}
          placeholder={area === '문법' ? '예: 주어가 복수라서 동사도 맞다고 봤어요. 관계사 뒤 구조는 확인하지 않았어요' : '예: static이랑 비슷한 말을 찾았어요. 첫 빈칸에 utterly가 자연스러워서 바로 ③을 골랐어요'}
          className="mt-2.5 w-full rounded-control border border-transparent focus:border-primary-400 bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 leading-relaxed outline-none resize-y" />
        <p className="text-caption text-neutral-500 mt-2 leading-relaxed">{onClues
          ? "처음 판단, 근거로 본 부분, 헷갈린 선지를 적어 주세요. 지문에서 단어를 누르거나 여러 단어를 드래그하면 '내가 본 단서'로 들어가요."
          : '처음 판단, 근거로 본 부분, 헷갈린 선지를 적어 주세요.'}</p>
        {onClues && (
          <div className="mt-3 rounded-xl bg-neutral-100 px-3 py-2.5">
            <p className="text-caption font-bold text-primary-800">내가 본 단서</p>
            {clueText && clueText.trim() && (
              <div className="mt-1.5 max-h-48 overflow-y-auto overscroll-contain rounded-control bg-paper px-3 py-2.5">
                <ClueText text={clueText} onWord={(w) => onClues((clues || []).includes(w) ? (clues || []).filter((x) => x !== w) : [...(clues || []), w].slice(0, 12))} marked={clues} />
              </div>
            )}
            {(clues || []).length === 0
              ? <p className="text-micro text-neutral-500 mt-1">{clueText && clueText.trim() ? '위 문제에서 단어를 누르거나 드래그하면 여기에 담겨요.' : '지문에서 단어를 누르거나 드래그하면 여기에 담겨요.'}</p>
              : <div className="flex gap-1.5 flex-wrap mt-1.5">
                  {(clues || []).map((c) => (
                    <button key={c} type="button" onClick={() => onClues((clues || []).filter((x) => x !== c))} aria-label={`${c} 빼기`}
                      className="text-caption font-bold px-2.5 py-1 rounded-full bg-primary-600 text-white">{c} <span className="opacity-70">×</span></button>
                  ))}
                </div>}
          </div>
        )}
      </div>}
      {showRetry && (!part || part === 'retry') && (
        <div className={part ? '' : card}>
          {!part && <p className="text-section font-bold text-neutral-800">처음 답은 잊고 다시 골라보세요 <span className="text-danger text-caption">(필수)</span></p>}
          <p className="text-micro text-neutral-600 mt-1 leading-relaxed">
            {retryPick && myPick
              ? (numbered ? (changed ? `처음엔 ${pickLabel(myPick)}을 골랐어요. 다시 보니 ${pickLabel(retryPick)}이에요.` : `처음과 같은 ${pickLabel(retryPick)}을 다시 골랐어요.`) : (changed ? `처음엔 ${myPick}라고 했는데, 다시 보니 ${retryPick}예요.` : `처음과 같은 ${retryPick}를 다시 골랐어요.`))
              : '처음 답은 잊고, 방금 적은 생각을 바탕으로 다시 골라보세요.'}
          </p>
          <div className="flex flex-wrap gap-2 mt-2.5">
            {opts5.map((n) => (
              <button key={n} type="button" onClick={() => onRetryPick!(n === retryPick ? '' : n)} aria-label={numbered ? `${n}번` : n} aria-pressed={retryPick === n}
                className={`size-touch rounded-pill text-body font-bold ${retryPick === n ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-primary-800'}`}>{circ(n)}</button>
            ))}
          </div>
          <p className="text-caption font-bold text-neutral-800 mt-3">그 답을 고른 이유는? <span className="text-danger text-micro">(필수)</span></p>
          <textarea rows={3} aria-label="다시 고른 답의 이유" value={retryReason ?? ''} onChange={(e) => onRetryReason?.(e.target.value)}
            placeholder={numbered ? '예: 다시 보니 둘째 빈칸이 역접이라 ②가 맞는 것 같아요' : '예: 다시 보니 that 뒤에 완전한 문장이 와서 X예요'}
            className="mt-2 w-full rounded-control border border-transparent focus:border-primary-400 bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 leading-relaxed outline-none resize-y" />
        </div>
      )}
      {!part && causesPosition === 'bottom' && causeBlock}
      {err && <p className="text-caption text-danger px-1">{err}</p>}
      {!part && <ActionDock><AppButton onClick={onSubmit} busy={busy}>{busy ? '저장하는 중…' : submitLabel}</AppButton></ActionDock>}
    </div>
  );
}

interface Explain {
  area_type: string;
  my_answer: string; my_answer_word: string;
  correct_answer: string; correct_word: string; correct_gloss: string;
  my_thought: string; direction_ok: string; where_wrong: string;
  answer_reason: string; answer_expression: string;
  /** 구조화된 정답 근거 (없으면 answer_reason 글로 표시) */
  clues?: { label: string; text: string }[];
  distractors: { label: string; word: string; reason: string; wrong_blanks?: string[] }[];
}

function parseVocab(raw: string): { en: string; ko: string }[] {
  return raw.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const idx = line.search(/[,:]/);
    return idx === -1 ? { en: line, ko: '' } : { en: line.slice(0, idx).trim(), ko: line.slice(idx + 1).trim() };
  }).filter((w) => w.en || w.ko);
}

export interface SavedSummary { words: string[]; sentences: string[] }

/** ② 사고 교정·정리: custom-explain 결과를 피그마 순서로 보여 주고, 교정 한 줄·모르는 단어를 저장 */
export function CorrectionStep({ noteId, isMath = false, thought, causes, initialOneLine = '', vocabExtra, onSaved, saveLabel = '저장하기', awardSource = 'mission_note' }: {
  noteId: string;
  /** 저장하면 받는 포도알 미션 (일반 오답노트 mission_note · 기출 mission_exam) */
  awardSource?: 'mission_note' | 'mission_exam'; isMath?: boolean; thought: string; causes: string[]; initialOneLine?: string;
  /** 저장 버튼 문구 (기출: '저장하고 다음 틀린 문항 (3/9)') */
  saveLabel?: string;
  /** 단어장에 넣을 때 더할 칼럼(기출: exam_id, folder_id) */
  vocabExtra?: () => Promise<Record<string, unknown>>;
  onSaved: (s: SavedSummary) => void;
}) {
  const [ex, setEx] = useState<Explain | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [oneLine, setOneLine] = useState(initialOneLine);
  const [editLine, setEditLine] = useState(false);
  const [vocabOpen, setVocabOpen] = useState(false);
  const [vocabText, setVocabText] = useState('');
  const [syntaxText, setSyntaxText] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async (force = false) => {
    setLoading(true); setErr('');
    const { data, error } = await supabase.functions.invoke('custom-explain', { body: { note_id: noteId, force } });
    setLoading(false);
    const e = (data as { explain?: Explain } | null)?.explain;
    if (error || !e) { setErr((data as { error?: string } | null)?.error || '교정을 만들지 못했어요. 다시 시도해 주세요.'); return; }
    setEx({
      ...e,
      clues: Array.isArray(e.clues) ? e.clues.filter((c) => c && typeof c.text === 'string' && c.text.trim()) : [],
      distractors: Array.isArray(e.distractors) ? e.distractors : [],
    });
    if (!initialOneLine && e.answer_expression) setOneLine((p) => p || e.answer_expression);
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [noteId]);

  const T = (t: string) => (isMath ? <MathText text={t} /> : <span className="whitespace-pre-wrap">{t}</span>);

  async function save() {
    setSaving(true);
    await supabase.from('notes').update({ one_line: oneLine.trim() }).eq('id', noteId).then(() => {}, () => {});
    const words = parseVocab(vocabText);
    const sents = syntaxText.split('\n').map((s) => s.trim()).filter(Boolean);
    let extra: Record<string, unknown> = {};
    if ((words.length || sents.length) && vocabExtra) { try { extra = await vocabExtra(); } catch { extra = {}; } }
    if (words.length) await supabase.from('vocabulary').insert(words.map((w) => ({ note_id: noteId, en: w.en, ko: w.ko, ...extra }))).then(() => {}, () => {});
    if (sents.length) {
      const sx: Record<string, unknown> = 'exam_id' in extra ? { exam_id: extra.exam_id } : {};
      await supabase.from('sentences').insert(sents.map((s) => ({ note_id: noteId, subject: isMath ? 'math' : 'english', sentence: s, ...sx }))).then(() => {}, () => {});
    }
    // 저장하면 AI 멘토 첨삭도 백그라운드로 (실패 무시)
    supabase.functions.invoke('ai-mentor-comment', { body: { note_id: noteId, auto: true } }).catch(() => {});
    await awardMission(awardSource, noteId);
    setSaving(false);
    onSaved({ words: words.map((w) => w.en), sentences: sents });
  }

  if (loading) {
    return (
      <div className={`${card} py-10 text-center`}>
        <Loader2 size={22} className="animate-spin text-primary-600 mx-auto mb-2" />
        <p className="text-body text-neutral-600">적어 준 생각을 보고 교정을 만드는 중이에요…</p>
      </div>
    );
  }
  if (err || !ex) {
    return (
      <div className={`${card} py-8 text-center`}>
        <p className="text-body text-danger mb-3">{err}</p>
        <p className="text-micro text-neutral-600 mb-3">오답노트는 이미 저장돼 있어요.</p>
        <button onClick={() => load(true)} className="inline-flex items-center gap-1 text-caption font-bold text-white bg-primary-600 rounded-control px-4 py-2"><RotateCw size={14} /> 다시 시도</button>
      </div>
    );
  }

  const myLabel = ex.my_answer || '';
  const options = [
    ...(ex.correct_answer ? [{ label: ex.correct_answer, word: ex.correct_word, reason: ex.correct_gloss, ok: true }] : []),
    ...ex.distractors.map((d) => ({ ...d, ok: false })),
  ].sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="space-y-3">
      <div className={card}>
        <p className="text-caption font-bold text-neutral-600">내가 한 생각</p>
        <p className="text-body text-neutral-900 leading-relaxed mt-1.5">{T(ex.my_thought || thought)}</p>
      </div>

      {(ex.where_wrong || ex.direction_ok) && (
        <div className="rounded-card bg-primary-100 p-4">
          <p className="text-caption font-bold text-primary-600">이렇게 생각했어야 해요</p>
          {ex.direction_ok && <p className="text-caption text-success mt-1.5 inline-flex items-start gap-1"><Check size={14} className="mt-0.5 shrink-0" strokeWidth={3} /><span>{ex.direction_ok}</span></p>}
          {ex.where_wrong && <p className="text-body text-neutral-900 leading-relaxed mt-1.5">{T(ex.where_wrong)}</p>}
        </div>
      )}

      <div className="rounded-card bg-paper p-4">
        <p className="text-caption font-bold text-primary-800">교정 한 줄 <span className="font-medium text-neutral-600">(복습할 때 이 문장이 다시 나와요)</span></p>
        {editLine ? (
          <textarea aria-label="다음에 볼 것" autoFocus rows={2} value={oneLine} onChange={(e) => setOneLine(e.target.value)} placeholder="다음에 같은 문제를 만나면 무엇부터 볼지 내 말로 적어 주세요"
            className="mt-2 w-full rounded-control bg-neutral-100 px-3 py-2.5 text-body font-bold text-neutral-800 outline-none resize-y" />
        ) : (
          <p className="text-section font-bold text-neutral-800 leading-relaxed mt-1.5">{oneLine || '교정 한 줄을 적어 주세요.'}</p>
        )}
        <button onClick={() => setEditLine((v) => !v)} className="mt-2 text-caption font-bold text-primary-600">{editLine ? '다 고쳤어요' : '내 말로 고치기'}</button>
      </div>

      {ex.answer_reason && (
        <div className={card}>
          <p className="text-section font-bold text-neutral-800">정답 근거</p>
          {ex.clues && ex.clues.length > 0 ? (
            <div className="mt-2 space-y-1.5">
              {ex.clues.map((c, i) => (
                <div key={i} className="flex items-start gap-2">
                  {c.label && <span className="shrink-0 rounded-lg bg-primary-100 px-2 py-1 text-micro font-bold text-primary-600">{c.label}</span>}
                  <p className="text-body text-neutral-900 leading-relaxed flex-1">{T(c.text)}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-body text-neutral-900 leading-relaxed mt-2">{T(ex.answer_reason)}</p>
          )}
          {ex.answer_expression && <p className="mt-2 rounded-control bg-primary-100 px-3 py-2 text-body font-bold text-primary-800">{T(ex.answer_expression)}</p>}
        </div>
      )}

      {options.length > 0 && (
        <div>
          <div className="flex items-center px-0.5">
            <p className="text-body font-bold text-neutral-800">선지 {options.length}개 정리</p>
            {!isMath && <button onClick={() => setVocabOpen((v) => !v)} className="ml-auto text-caption font-bold text-primary-600">{(() => { const c = parseVocab(vocabText).length; return c ? `모르는 단어 ${c}개 단어장에 담기` : '모르는 단어 단어장에 담기'; })()}</button>}
          </div>
          <div className="mt-2 rounded-card bg-paper overflow-hidden">
            {options.map((o, oi) => {
              const mine = !!myLabel && o.label === myLabel;
              return (
                <div key={o.label + o.word} className={`px-4 py-3 ${oi > 0 ? 'border-t border-line' : ''}`}>
                  <div className="flex items-start gap-2">
                    <p className="text-section font-bold text-neutral-900 flex-1">{o.label} {o.word}{mine && <span className="text-micro font-medium text-danger">  (내 답)</span>}</p>
                    <span className={`text-micro font-bold shrink-0 ${o.ok ? 'text-success' : 'text-danger'}`}>{o.ok ? '정답' : (() => { const wb = (o as { wrong_blanks?: string[] }).wrong_blanks; return Array.isArray(wb) && wb.length ? `${wb.join('·')} ✕` : '✕'; })()}</span>
                  </div>
                  {o.reason && <p className="text-caption text-neutral-600 mt-1 leading-relaxed">{T(o.reason)}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!isMath && (vocabOpen || !options.length) && (
        <div className={card}>
          <p className="text-body font-bold text-neutral-800">모르는 단어 <span className="text-micro font-medium text-neutral-600">한 줄에 하나 · “word, 뜻”</span></p>
          <textarea aria-label="모르는 단어" rows={3} value={vocabText} onChange={(e) => setVocabText(e.target.value)} placeholder={'deviation, 이탈·편차\nremission, 완화·면제'}
            className="mt-2 w-full rounded-control bg-neutral-100 px-3 py-2.5 text-body text-neutral-900 outline-none resize-y" />
          <p className="text-body font-bold text-neutral-800 mt-3">해석이 막혔던 문장 <span className="text-micro font-medium text-neutral-600">한 줄에 한 문장 · 구문 복습장</span></p>
          <textarea aria-label="해석이 막힌 문장" rows={2} value={syntaxText} onChange={(e) => setSyntaxText(e.target.value)} placeholder="해석이 막혔던 영어 문장"
            className="mt-2 w-full rounded-control bg-neutral-100 px-3 py-2.5 text-body text-neutral-900 outline-none resize-y" />
        </div>
      )}

      {causes.length > 0 && <p className="text-caption text-neutral-600 px-1">원인: {causes[0]} · 이 문항은 문제 복습에 다시 나와요</p>}

      <ActionDock><AppButton onClick={save} busy={saving}>{saving ? '저장하는 중…' : saveLabel}</AppButton></ActionDock>
    </div>
  );
}

/** WF 08 저장 완료 · 복습 연결
 *  버튼 위계: 복습 연결(secondary)이 있으면 그게 맨 아래 기본 버튼, primary(돌아가기 등)는 위쪽 보조 버튼. 없으면 primary가 기본 버튼. */
export function SavedDone({ summary, primary, secondary }: {
  summary: SavedSummary;
  primary: { label: string; onClick: () => void };
  secondary?: { label: string; onClick: () => void };
}) {
  const hasShelf = summary.words.length > 0 || summary.sentences.length > 0;
  // 단어·구문이 없으면 이 오답노트 자체가 문제 복습 카드 1개
  const cards = hasShelf ? summary.words.length + summary.sentences.length : 1;
  const shelves = (summary.words.length ? 1 : 0) + (summary.sentences.length ? 1 : 0);
  return (
    <div className="space-y-3">
      <div className="pt-6 pb-2 text-center">
        <span className="inline-flex w-14 h-14 rounded-full bg-primary-100 text-primary-600 items-center justify-center"><Check size={28} strokeWidth={3} /></span>
        <p className="text-screen font-bold text-neutral-800 mt-3">저장했어요</p>
        <p className="text-body text-neutral-600 mt-1">헷갈린 내용을 복습 카드로 만들어 뒀어요.</p>
      </div>
      {secondary && <button onClick={primary.onClick} className="w-full py-2.5 text-body font-bold text-primary-600">{primary.label}</button>}
      <div className="rounded-card bg-primary-100 p-4">
        <p className="text-section font-bold text-primary-800">내일 미션에서 다시 만나요</p>
        <p className="text-caption text-neutral-600 mt-1">지금 한 번 더 보면 훨씬 오래 기억나요.</p>
      </div>
      <div className={card}>
        <p className="text-body font-bold text-neutral-800">복습 카드 {cards}개{shelves ? ` · 복습장 ${shelves}곳` : ''}</p>
        <div className="mt-2.5 space-y-2">
          {summary.words.length > 0 && <div className="rounded-control bg-neutral-100 px-3 py-2.5"><p className="text-micro font-bold text-primary-600">단어 복습장</p><p className="text-body text-neutral-900 mt-0.5 truncate">{summary.words.join(', ')}</p></div>}
          {summary.sentences.length > 0 && <div className="rounded-control bg-neutral-100 px-3 py-2.5"><p className="text-micro font-bold text-primary-600">구문 복습장</p><p className="text-body text-neutral-900 mt-0.5 truncate">{summary.sentences[0]}</p></div>}
          {!hasShelf && <div className="rounded-control bg-neutral-100 px-3 py-2.5"><p className="text-micro font-bold text-primary-600">문제 복습</p><p className="text-body text-neutral-900 mt-0.5">이 오답노트와 교정 한 줄</p></div>}
        </div>
      </div>
      {secondary
        ? <button onClick={secondary.onClick} className={btnPrimary}>{secondary.label}</button>
        : <button onClick={primary.onClick} className={btnPrimary}>{primary.label}</button>}
    </div>
  );
}
