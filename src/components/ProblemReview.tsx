import { useMemo, useState } from 'react';
import { EXAM_FONT } from '@/components/ExamPaper';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { ImageGallery } from '@/components/ImageViewer';
import { EmptyState } from '@/components/EmptyState';
import { DrillHeader, ProgressBar, Card, LabeledCard, ResultBanner, PrimaryButton, CIRCLED } from '@/components/ReviewUI';
import { Check, Loader2, CheckCircle2, AlertTriangle, HelpCircle } from 'lucide-react';

// 문제 복습 · 다시 풀기 (피그마 WF 09b~09e)
//  틀렸던 문제를 다시 풀고 → 정답 확인 → '그때 내 생각 / 내 교정 한 줄 / 정답 근거'로 생각이 바로잡혔는지 확인.
//  · 오답노트에 정답 번호(fields.answer_no)가 있으면 번호를 골라 바로 채점
//  · 없으면(예전 노트) 풀이를 적어 AI 채점(ai-review-grade)
//  · 맞히면 PASS(복습 목록에서 빠짐), 틀리면 오답 횟수 +1 → 맞힐 때까지 다시 나옴

const AREAS = ['어휘', '논리', '문법', '독해'] as const;

// 문제 글에 붙어 있는 보기(①②③④⑤)를 떼어 내요. 보기가 따로 저장되지 않은 노트도 보기를 눌러 다시 풀 수 있게.
//  '① antiques\n② ruins', '① a ② b'(한 줄), '①\nmeticulous\n②\nirrelevant'(번호와 보기가 다른 줄) 모두 처리해요.
export function splitChoices(text: string): { stem: string; choices: { label: string; text: string }[] } {
  const t = text || '';
  const at = t.indexOf('①');
  if (at < 0 || t.indexOf('②', at) < 0) return { stem: t, choices: [] };
  const parts = t.slice(at).split(/(?=[①②③④⑤])/);
  const choices: { label: string; text: string }[] = [];
  for (const part of parts) {
    const label = part[0];
    if (CIRCLED.indexOf(label) !== choices.length) break; // ①부터 차례대로인 것만
    const first = part.slice(1).split('\n').map(l => l.trim()).find(Boolean) || '';
    if (!first) break;
    choices.push({ label, text: first });
  }
  if (choices.length < 2) return { stem: t, choices: [] };
  return { stem: t.slice(0, at).trim(), choices };
}

export function isReviewableNote(n: Note) {
  return n.subject !== 'math' && !n.pass && (!!(n.problem_text || '').trim() || !!n.image_url || !!(n.image_urls && n.image_urls.length));
}

// 복습 순서: 복습 횟수 적은 것 → 오래된 것
export function pickReviewNotes(notes: Note[], limit?: number) {
  const q = notes.filter(isReviewableNote)
    .slice()
    .sort((a, b) => (a.review_count || 0) - (b.review_count || 0) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  return limit ? q.slice(0, limit) : q;
}

// '밑줄 친 mitigate와 …' 처럼 문제에 밑줄 단어가 적혀 있으면, 영어 문장 속 그 단어에 밑줄을 그어 보여 줘요
function withUnderline(text: string) {
  const w = text.match(/밑줄\s*친\s*([A-Za-z][A-Za-z'-]*)/)?.[1];
  if (!w) return text;
  const re = new RegExp(`\\b(${w.replace(/[-']/g, '\\$&')})\\b`, 'gi');
  return text.split('\n').map((line, li, arr) => {
    const parts = /밑줄/.test(line) ? [line] : line.split(re);
    return (
      <span key={li}>
        {parts.map((p, i) => (i % 2 === 1 ? <u key={i} className="decoration-2 underline-offset-4">{p}</u> : p))}
        {li < arr.length - 1 ? '\n' : ''}
      </span>
    );
  });
}

const md = (ts: string) => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
const toNo = (v?: string) => {
  if (!v) return '';
  const c = CIRCLED.indexOf(v.trim());
  if (c >= 0) return String(c + 1);
  const m = v.match(/\d+/);
  return m ? m[0] : '';
};
const circ = (no: string) => CIRCLED[Number(no) - 1] || no;

interface Verdict { correct: boolean; pick?: string; feedback?: string }

// ── 사고 교정 질문: 답을 고르기 전에 지문 이해를 스스로 말해 보게 해요 (영역별로 필수 질문을 만들어요)
interface GQ { id: string; label: string; ph: string; quote?: string }
const CONTRAST = /\b(However|But|Yet|Nevertheless|Nonetheless|In contrast|On the other hand|Although|Though|Whereas|Instead|Rather)\b/i;
const CONN_ALL = /\b(Therefore|Thus|Hence|Consequently|As a result|In fact|For example|For instance|Moreover|Furthermore|In addition|While|Because|Since|Unless|Despite|Even though)\b/i;
const clip = (s: string, n = 220) => (s.length > n ? s.slice(0, n) + '…' : s);

function buildQuestions(area: string, text: string): GQ[] {
  const clean = (text || '').trim();
  const sentences = (clean.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+["')\]]?/g) || []).map(s => s.trim()).filter(s => s.length > 25);
  const connSent = sentences.find(s => CONTRAST.test(s)) || sentences.find(s => CONN_ALL.test(s));
  const connWord = connSent ? (connSent.match(CONTRAST) || connSent.match(CONN_ALL))?.[0] : '';
  const paras = clean.split(/\n\s*\n/).map(p => p.trim()).filter(p => p.length > 40);
  const longest = sentences.filter(s => s.length <= 300).sort((a, b) => b.length - a.length)[0];
  const qs: GQ[] = [];
  if (area === '어휘') {
    qs.push({ id: 'meaning', label: '밑줄 친 말(또는 빈칸)의 뜻을 우리말로 먼저 적어 보세요', ph: '예: 완화하다' });
    return qs;
  }
  if (area === '문법') {
    qs.push({ id: 'point', label: '이 문제가 묻는 문법 포인트는 무엇인가요?', ph: '예: 수 일치 / 시제 / 분사구문 …' });
    if (longest) qs.push({ id: 'sv', label: '이 문장의 주어와 동사를 찾고, 문장을 해석해 보세요', quote: clip(longest), ph: '주어 / 동사 / 해석' });
    return qs;
  }
  qs.push({ id: 'topic', label: '이 글의 핵심 소재(주제)는 무엇인가요?', ph: '한 줄로 적어 보세요' });
  qs.push({ id: 'flow', label: area === '논리' ? '빈칸 앞뒤에서 내용이 이어지는 방향은? (같은 방향 / 반대 방향, 그 근거)' : '글 전체 흐름을 한 문장으로 정리해 보세요 (도입, 전개, 결론)', ph: area === '논리' ? '예: 앞에서 ~라고 했고 however로 반대라서 빈칸은 부정적' : '예: A라는 통념이 있지만 B이고, 결국 C' });
  if (connSent) qs.push({ id: 'conn', label: `‘${connWord}’ 앞뒤로 무엇이 어떻게 달라졌나요?`, quote: clip(connSent), ph: '앞 내용은 ~, 뒤 내용은 ~' });
  if (area !== '논리') {
    if (paras.length >= 2) qs.push({ id: 'para', label: '마지막 단락을 한 줄로 요약해 보세요', quote: clip(paras[paras.length - 1], 120), ph: '이 단락의 핵심' });
    else if (longest && longest !== connSent) qs.push({ id: 'trans', label: '이 문장을 해석해 보세요', quote: clip(longest), ph: '직역 대신 뜻이 통하게' });
  }
  return qs;
}

export function ProblemReview({ notes, initialArea = 'all', onBack, onFinish, finishLabel = '복습 마치기', onChanged }: {
  notes: Note[];                 // 복습할 문제(이미 골라진 목록)
  initialArea?: 'all' | string;
  onBack?: () => void;
  onFinish?: (stats: { done: number; correct: number }) => void;
  finishLabel?: string;
  onChanged?: () => void;        // 노트가 바뀌었을 때(PASS 등) 부모 새로고침
}) {
  const [area, setArea] = useState<string>(initialArea);
  const [idx, setIdx] = useState(0);
  const [pick, setPick] = useState('');
  const [attempt, setAttempt] = useState('');
  const [grading, setGrading] = useState(false);
  const [err, setErr] = useState('');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [stats, setStats] = useState({ done: 0, correct: 0 });
  const [qa, setQa] = useState<Record<string, string>>({});       // 사고 교정 질문 답변
  const [why, setWhy] = useState<Record<number, string>>({});    // 선지별 정답/오답 이유
  const [skipGuide, setSkipGuide] = useState(false);              // 질문 없이 바로 풀기
  const [aiNote, setAiNote] = useState<{ loading: boolean; text?: string; good?: string; careful?: string; check?: string; err?: string } | null>(null); // 답변 AI 코멘트
  const [showPhoto, setShowPhoto] = useState(false);              // 시험지 글이 있을 때 사진 보기 토글
  const [showText, setShowText] = useState(false);                // 사진이 문제일 때 적어 둔 글 보기 토글

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const n of notes) m[n.area] = (m[n.area] || 0) + 1;
    return m;
  }, [notes]);
  const list = useMemo(() => (area === 'all' ? notes : notes.filter(n => n.area === area)), [notes, area]);
  const cur = list[idx];

  function reset() { setPick(''); setAttempt(''); setErr(''); setVerdict(null); setQa({}); setWhy({}); setAiNote(null); setShowPhoto(false); setShowText(false); }
  function changeArea(a: string) { setArea(a); setIdx(0); reset(); }

  const answerNo = cur ? toNo(cur.fields?.answer_no) : '';
  const lastPick = cur ? toNo(cur.fields?.my_pick) : '';
  const sheet = cur?.exam_sheet || null;
  const sheetChoices = (sheet?.choices && sheet.choices.length ? sheet.choices : sheet?.questions?.[0]?.choices) || [];
  const parsed = useMemo(() => splitChoices(cur?.problem_text || ''), [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const choices = sheetChoices.length ? sheetChoices : parsed.choices;
  const choiceText = (no: string) => {
    const c = choices[Number(no) - 1];
    return c ? c.text : '';
  };
  const images = cur ? [...new Set([...(cur.image_urls || []), ...(cur.image_url ? [cur.image_url] : [])].filter(Boolean))] as string[] : [];

  const guideText = (() => {
    if (!cur) return '';
    const s = cur.exam_sheet;
    return [s?.passage, s?.question || s?.questions?.[0]?.question].filter(Boolean).join('\n\n') || (cur.problem_text || '');
  })();
  const gqs = useMemo(() => (cur ? buildQuestions(cur.area, guideText) : []), [cur, guideText]); // eslint-disable-line react-hooks/exhaustive-deps
  const guideOn = !skipGuide && !!answerNo;
  const guideDone = !guideOn || (gqs.every(q => (qa[q.id] || '').trim().length >= 2) && (choices.length === 0 || choices.every((_, i) => (why[i] || '').trim().length >= 2)));

  // 내 답변 저장(notes.fields.review_log) + AI 코멘트 (실패해도 복습 결과는 그대로)
  async function saveAnswers(ok: boolean) {
    if (!cur) return;
    const qaList = gqs.map(q => ({ q: q.label, a: (qa[q.id] || '').trim() }));
    const whyList = choices.map((_, i) => ({ no: i + 1, text: (why[i] || '').trim() }));
    const log = { at: new Date().toISOString(), ok, qa: qaList, why: whyList, pick };
    const writeLog = (extra?: { good: string; careful: string; check: string }) =>
      supabase.from('notes').update({ fields: { ...(cur.fields || {}), review_log: JSON.stringify(extra ? { ...log, ai: extra } : log) } }).eq('id', cur.id);
    void writeLog();
    setAiNote({ loading: true });
    const { data, error } = await supabase.functions.invoke('review-guide-check', {
      body: { area: cur.area, passage: sheet?.passage || cur.problem_text || '', question: sheet?.question || sheet?.questions?.[0]?.question || '',
        choices: choices.map(c => ({ text: c.text })), answer_no: answerNo, qa: qaList, why: whyList },
    });
    const r = data as { text?: string; good?: string; careful?: string; check?: string } | null;
    if (error || !r?.text) { setAiNote({ loading: false, err: 'AI 코멘트를 불러오지 못했어요.' }); return; }
    const ai = { good: r.good || '', careful: r.careful || '', check: r.check || '' };
    setAiNote({ loading: false, text: r.text, ...ai });
    if (ai.good || ai.careful || ai.check) void writeLog(ai);
  }

  async function save(correct: boolean, feedback?: string) {
    if (!cur) return;
    const rc = Math.min(5, (cur.review_count || 0) + 1);
    const patch = correct
      ? { pass: true, review_count: rc, last_wrong_reason: null }
      : { review_count: rc, wrong_count: (cur.wrong_count || 0) + 1, ...(feedback ? { last_wrong_reason: feedback } : {}) };
    await supabase.from('notes').update(patch).eq('id', cur.id);
    setStats(s => ({ done: s.done + 1, correct: s.correct + (correct ? 1 : 0) }));
    onChanged?.();
  }

  async function check() {
    if (!cur || grading) return;
    if (answerNo) {
      if (!pick) return;
      const ok = pick === answerNo;
      setVerdict({ correct: ok, pick });
      await save(ok);
      if (guideOn) void saveAnswers(ok);
      return;
    }
    // 정답 번호가 없는 노트: 고른 보기(+근거)로 AI 채점
    if (choices.length ? !pick : !attempt.trim()) return;
    const tried = choices.length
      ? `내 답: ${circ(pick)} ${choiceText(pick)}${attempt.trim() ? `\n근거: ${attempt.trim()}` : ''}`
      : attempt.trim();
    setGrading(true); setErr('');
    const { data, error } = await supabase.functions.invoke('ai-review-grade', {
      body: { note_id: cur.id, attempt: tried, attempt_image_url: null, mode: 'quick', prev_wrong_reason: cur.last_wrong_reason || '' },
    });
    setGrading(false);
    if (error || !data || typeof data.correct !== 'boolean') {
      let msg = 'AI 채점을 하지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setErr(msg); return;
    }
    const fb = String(data.feedback || '');
    setVerdict({ correct: data.correct, feedback: fb, pick: pick || undefined });
    await save(data.correct, data.correct ? undefined : fb);
  }

  function next() {
    if (idx + 1 >= list.length) { onFinish?.(stats); return; }
    setIdx(i => i + 1); reset();
  }

  const chips = (
    <div className="flex gap-1.5 flex-wrap">
      {[['all', `전체 ${notes.length}`], ...AREAS.filter(a => counts[a]).map(a => [a, `${a} ${counts[a]}`])].map(([k, l]) => (
        <button key={k} onClick={() => changeArea(k)}
          className={`text-caption font-medium rounded-full px-3 py-1.5 transition-colors ${area === k ? 'bg-primary-600 text-white font-bold' : 'bg-paper text-neutral-600'}`}>{l}</button>
      ))}
    </div>
  );

  if (!notes.length) {
    return (
      <div className="space-y-3">
        <DrillHeader title="문제 복습" onBack={onBack} />
        <EmptyState title="복습할 문제가 없어요" desc="오답노트에 틀린 문제를 올리면 여기서 다시 풀어 볼 수 있어요." />
      </div>
    );
  }

  if (!cur) {
    return (
      <div className="space-y-3">
        <DrillHeader title="문제 복습" onBack={onBack} />
        {chips}
        <Card className="text-center py-8">
          <p className="text-section font-bold text-neutral-800">이 영역 복습을 마쳤어요</p>
          <p className="text-caption text-neutral-600 mt-1">{stats.done}문제 중 {stats.correct}문제를 맞혔어요</p>
        </Card>
        <PrimaryButton className="!rounded-card !min-h-action py-3.5" onClick={() => onFinish?.(stats)}>{finishLabel}</PrimaryButton>
      </div>
    );
  }

  const srcLabel = [cur.source, cur.source_page].filter(Boolean).join(' · ');
  const meta = [cur.area, cur.fields?.qtype, (cur.wrong_count || 0) > 0 || lastPick ? `지난번 ✕ (${md(cur.created_at)})` : ''].filter(Boolean).join(' · ');
  const thought = (cur.fields?.thought || cur.fields?.a1 || '').trim();
  const fixLine = (cur.one_line || cur.fields?.a3 || '').trim();
  const causeLabel = (cur.causes || []).filter(Boolean).slice(0, 2).join(', '); // 오답노트에 고른 원인이 있을 때만
  const reason = (cur.fields?.a2 || '').trim();
  const isLast = idx + 1 >= list.length;
  const nextItem = list[idx + 1];
  const nextLabel = nextItem && cur && nextItem.area !== cur.area
    ? `다음 ${nextItem.area} 문제 (1 / ${list.filter(n => n.area === nextItem.area).length})`
    : `다음 문제 (${idx + 2} / ${list.length})`;
  const areaLabel = area === 'all' ? '전체' : area;

  // ── 확인 화면 (WF 09c/09d/09e)
  if (verdict) {
    const v = verdict;
    const head = answerNo
      ? (v.correct
        ? `${circ(answerNo)} 정답이에요.${lastPick && lastPick !== answerNo ? ` 지난번엔 ${circ(lastPick)}번을 골랐어요` : ''}`
        : `정답은 ${circ(answerNo)}번이에요. 이번엔 ${circ(v.pick || '')}번을 골랐어요`)
      : v.pick
        ? (v.correct ? `${circ(v.pick)} 정답이에요. 생각이 바로잡혔어요` : `${circ(v.pick)}번은 아니에요. 한 번 더 볼게요`)
        : (v.correct ? '정답이에요. 생각이 바로잡혔어요' : '아직 덜 잡혔어요. 한 번 더 볼게요');
    return (
      <div className="space-y-3">
        <DrillHeader title="문제 복습" onBack={onBack} sub={`${areaLabel} ${idx + 1} / ${list.length}${srcLabel ? ` · ${srcLabel}` : ''}`} />
        <ResultBanner ok={v.correct} title={head}
          desc={answerNo && choiceText(answerNo) ? choiceText(answerNo) : (v.correct ? '복습 목록에서 빼 둘게요' : '맞힐 때까지 다시 보여 드려요')} />
        {v.feedback && <LabeledCard label="AI 채점">{v.feedback}</LabeledCard>}
        {aiNote && (
          <div className="rounded-2xl bg-paper px-4 py-4">
            <p className="text-micro font-bold text-primary-600 mb-2">AI 답변 점검</p>
            {aiNote.loading ? <span className="inline-flex items-center gap-1.5 text-caption text-neutral-600"><Loader2 size={13} className="animate-spin" /> 내 답변을 점검하고 있어요</span>
              : aiNote.err ? <span className="text-caption text-neutral-500">{aiNote.err}</span>
              : (aiNote.good || aiNote.careful || aiNote.check) ? (
                <div className="space-y-3">
                  {aiNote.good && <div><p className="text-caption font-bold text-success inline-flex items-center gap-1"><CheckCircle2 size={14} /> 잘했어요</p><p className="text-body leading-relaxed mt-0.5 whitespace-pre-wrap break-words">{aiNote.good}</p></div>}
                  {aiNote.careful && <div><p className="text-caption font-bold text-primary-600 inline-flex items-center gap-1"><AlertTriangle size={14} /> 조심해요</p><p className="text-body leading-relaxed mt-0.5 whitespace-pre-wrap break-words">{aiNote.careful}</p></div>}
                  {aiNote.check && <div><p className="text-caption font-bold text-primary-800 inline-flex items-center gap-1"><HelpCircle size={14} /> 점검해요</p><p className="text-body leading-relaxed mt-0.5 whitespace-pre-wrap break-words">{aiNote.check}</p></div>}
                </div>
              ) : <span className="whitespace-pre-wrap text-body leading-relaxed">{aiNote.text}</span>}
          </div>
        )}
        {guideOn && (gqs.some(q => (qa[q.id] || '').trim()) || Object.values(why).some(w => w.trim())) && (
          <LabeledCard label="내가 했던 사고과정">
            <div className="space-y-2.5 text-body">
              {gqs.filter(q => (qa[q.id] || '').trim()).map(q => (
                <div key={q.id}><p className="text-micro font-bold text-primary-600">{q.label}</p><p className="whitespace-pre-wrap break-words">{qa[q.id]}</p></div>
              ))}
              {choices.map((c, i) => (why[i] || '').trim() ? (
                <div key={i}>
                  <p className="text-micro font-bold" style={{ color: String(i + 1) === answerNo ? '#217049' : '#ad3140' }}>{CIRCLED[i]} {String(i + 1) === answerNo ? '정답' : '오답'} · {clip(c.text, 40)}</p>
                  <p className="whitespace-pre-wrap break-words">{why[i]}</p>
                </div>
              ) : null)}
            </div>
            <p className="text-micro text-neutral-600 mt-2">이 답변은 이 오답노트에 저장돼서 모아보기에서 다시 볼 수 있어요.</p>
          </LabeledCard>
        )}
        {(thought || causeLabel) && <LabeledCard label={causeLabel ? `그때 내 생각 · ${causeLabel}` : "그때 내 생각"} tone="red">{thought}</LabeledCard>}
        {fixLine && <LabeledCard label="내 교정 한 줄" tone="violet"><span className="text-section font-bold">{fixLine}</span></LabeledCard>}
        {reason && <LabeledCard label="정답 근거">{reason}</LabeledCard>}
        {!thought && !fixLine && !reason && !v.feedback && (
          <p className="text-caption text-neutral-600 px-1">이 문제에는 적어 둔 생각·교정이 없어요. 오답노트에서 채워 두면 다음 복습 때 같이 보여 드려요.</p>
        )}
        <PrimaryButton className="!rounded-card !min-h-action py-3.5" onClick={next}>{isLast ? finishLabel : nextLabel}</PrimaryButton>
      </div>
    );
  }

  // ── 다시 풀기 화면 (WF 09b)
  const passage = sheet?.passage || '';
  const question = sheet?.question || sheet?.questions?.[0]?.question || '';
  const sheetText = passage || question ? [passage, question].filter(Boolean).join('\n\n') : '';
  // 시험지 글이 없으면 노트 글에서 보기를 뗀 문제 부분만 보여요 (보기는 아래에서 눌러 고르게)
  const bodyText = sheetText || (parsed.choices.length ? parsed.stem : (cur.problem_text || ''));
  // 시험지 글이 없고 사진이 있으면 사진이 곧 문제예요 → 사진을 먼저 크게 보여 줘요
  const photoFirst = images.length > 0 && !sheetText;
  const isVocab = cur.area === '어휘';
  return (
    <div className="space-y-3">
      <DrillHeader title="문제 복습" onBack={onBack} sub="틀렸던 문제를 다시 풀고, 그때 내 생각과 교정 한 줄로 확인해요" />
      {chips}
      <div>
        <div className="flex items-center justify-between mb-1.5 px-0.5">
          <span className="text-caption font-bold text-neutral-800">{areaLabel} {idx + 1} / {list.length}</span>
          {srcLabel && <span className="text-micro font-medium text-primary-600 truncate max-w-[60%]">{srcLabel}</span>}
        </div>
        <ProgressBar value={idx + 1} total={list.length} />
      </div>

      <Card>
        {meta && <p className="text-micro font-bold text-primary-600 mb-1.5">{meta}</p>}
        {photoFirst ? (
          <>
            <ImageGallery urls={images} alt="문제 사진" className="w-full max-h-[70vh] object-contain rounded-control bg-paper" />
            {bodyText && (
              <>
                <button onClick={() => setShowText(v => !v)} aria-expanded={showText} className="mt-2 text-micro font-bold text-primary-700">{showText ? '적어 둔 글 숨기기' : '적어 둔 글도 보기'}</button>
                {showText && <p className="mt-1.5 text-body text-neutral-800 leading-[1.7] whitespace-pre-wrap break-words" style={{ fontFamily: EXAM_FONT }}>{bodyText}</p>}
              </>
            )}
          </>
        ) : (
          <>
            {bodyText && <p className="text-section text-neutral-900 leading-[1.8] whitespace-pre-wrap break-words" style={{ fontFamily: EXAM_FONT }}>{withUnderline(bodyText)}</p>}
            {images.length > 0 && (
              <p className="text-micro text-neutral-500 mt-2">원래 사진도 있어요{' '}
                <button onClick={() => setShowPhoto(v => !v)} aria-expanded={showPhoto} className="font-bold text-primary-700">{showPhoto ? '사진 숨기기' : '사진 보기'}</button></p>
            )}
            {images.length > 0 && showPhoto && (
              <div className="mt-2">
                <ImageGallery urls={images} alt="문제 사진" className="w-full max-h-[70vh] object-contain rounded-control bg-paper" />
              </div>
            )}
          </>
        )}
        {!bodyText && !images.length && <p className="text-body text-neutral-600">이 노트에는 문제 글이나 사진이 없어요. 오답노트에서 문제를 채워 두면 여기서 다시 풀 수 있어요.</p>}
      </Card>

      {guideOn && gqs.length > 0 && (
        <Card>
          <p className="text-body font-bold text-neutral-800">답을 고르기 전에, 지문부터 이해했는지 확인해요</p>
          <p className="text-micro text-neutral-600 mt-0.5">답을 고르는 데 필수인 질문이에요. 짧게 내 말로 적어 보세요.</p>
          <div className="space-y-3 mt-3">
            {gqs.map((q, k) => (
              <div key={q.id}>
                <p className="text-caption font-bold text-neutral-900">{k + 1}. {q.label}</p>
                {q.quote && <p className="text-caption text-primary-800 bg-neutral-100 rounded-control px-3 py-2 mt-1.5 leading-relaxed break-words">{q.quote}</p>}
                <textarea aria-label={q.label} rows={2} value={qa[q.id] || ''} onChange={e => setQa(s => ({ ...s, [q.id]: e.target.value }))} placeholder={q.ph}
                  className="mt-1.5 w-full rounded-control bg-neutral-100 px-3.5 py-2.5 text-body text-neutral-900 outline-none focus:ring-1 focus:ring-primary-400 resize-y" />
              </div>
            ))}
          </div>
          <button onClick={() => setSkipGuide(true)} className="mt-3 text-micro font-bold text-neutral-500">질문 없이 바로 푸는 게 나아요</button>
        </Card>
      )}

      {choices.length > 0 ? (
          <div className="rounded-2xl bg-paper overflow-hidden" role="radiogroup" aria-label="보기">
            <p className="px-4 pt-3 pb-1 text-caption font-bold text-neutral-800">{guideOn ? (isVocab ? '선지 단어마다 뜻을 적고, 정답 하나를 고르세요' : '선지마다 왜 맞는지 · 왜 틀린지 적고, 정답 하나를 고르세요') : '정답이라고 생각하는 보기를 골라 주세요'}</p>
            {choices.map((c, i) => {
              const no = String(i + 1);
              const on = pick === no;
              return (
                <div key={i} className={`${i > 0 ? 'border-t border-line' : ''}`}>
                  <button role="radio" aria-checked={on} onClick={() => setPick(on ? '' : no)} className={`w-full flex items-center gap-2 text-left px-4 py-3 ${on ? 'bg-primary-50' : ''}`}>
                    <span className="flex-1 text-body font-bold text-neutral-900 break-words">{c.label || CIRCLED[i]} {c.text}</span>
                    {on && <span className="shrink-0 text-caption font-bold text-primary-600 inline-flex items-center gap-0.5">선택 <Check size={13} /></span>}
                  </button>
                  {guideOn && (
                    <div className="px-4 pb-3">
                      <textarea aria-label={isVocab ? `${CIRCLED[i]} 뜻` : `${CIRCLED[i]} 근거`} rows={2} value={why[i] || ''} onChange={e => setWhy(s => ({ ...s, [i]: e.target.value }))}
                        placeholder={isVocab ? `${CIRCLED[i]} ${c.text} 의 뜻` : `${CIRCLED[i]}가 정답이면 근거, 오답이면 왜 틀린지 (지문 근거와 함께)`}
                        className="w-full rounded-control bg-neutral-100 px-3.5 py-2.5 text-caption text-neutral-900 outline-none focus:ring-1 focus:ring-primary-400 resize-y" />
                    </div>
                  )}
                </div>
              );
            })}
            {!answerNo && (
              <div className="px-4 pb-3 pt-1">
                <textarea aria-label="고른 이유" rows={2} value={attempt} onChange={e => setAttempt(e.target.value)} disabled={grading}
                  placeholder="왜 이 보기를 골랐는지 한 줄 적으면 AI가 더 정확히 봐 줘요 (선택)"
                  className="w-full rounded-control bg-neutral-100 px-3.5 py-2.5 text-caption text-neutral-900 outline-none focus:ring-1 focus:ring-primary-400 resize-y" />
                {err && <p className="text-micro text-danger mt-1">{err}</p>}
              </div>
            )}
          </div>
      ) : answerNo ? (
          <Card>
            <p className="text-caption font-bold text-neutral-800 mb-2">정답 번호를 골라 주세요</p>
            <div className="flex gap-2">
              {['1', '2', '3', '4', '5'].map(no => (
                <button key={no} onClick={() => setPick(pick === no ? '' : no)}
                  className={`flex-1 h-11 rounded-control text-section font-bold transition-colors ${pick === no ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-600'}`}>{CIRCLED[Number(no) - 1]}</button>
              ))}
            </div>
          </Card>
      ) : (
        <Card>
          <p className="text-caption font-bold text-neutral-800">어떤 유형이고, 어떻게 풀어야 할까요?</p>
          <p className="text-micro text-neutral-600 mt-0.5 mb-2">정답 번호가 저장되지 않은 문제예요. 답과 근거를 짧게 적으면 AI가 채점해요.</p>
          <textarea aria-label="정답과 근거" rows={3} value={attempt} onChange={e => setAttempt(e.target.value)} disabled={grading}
            placeholder="예: 정답은 ②예요. however 뒤에서 앞 내용과 반대로 뒤집혀서요"
            className="w-full rounded-control bg-neutral-100 px-3.5 py-2.5 text-body text-neutral-900 outline-none focus:ring-1 focus:ring-primary-400 resize-y" />
          {err && <p className="text-micro text-danger mt-1">{err}</p>}
        </Card>
      )}

      <div className="px-1 py-1">
        <p className="text-micro font-bold text-neutral-600">그때 왜 틀렸을까요?</p>
        <p className="text-micro text-neutral-500 mt-0.5">풀고 나면 보여요. 한 번 더 풀어 보세요.</p>
      </div>

      <PrimaryButton className="!rounded-card !min-h-action py-3.5" onClick={check} disabled={grading || (answerNo ? !pick || !guideDone : choices.length ? !pick : !attempt.trim())}>
        {grading ? <><Loader2 size={16} className="animate-spin" /> 채점하고 있어요</> : answerNo ? '정답 확인' : 'AI 채점받기'}
      </PrimaryButton>
    </div>
  );
}
