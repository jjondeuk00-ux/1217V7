import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note, Subject } from '@/types';
import { MATH_UNIT_NAMES } from '@/types';
import { REGIONS } from '@/lib/schools';
import { MathText } from '@/components/MathText';
import { AnnotateOverlay, type AnnotateHandle } from '@/components/AnnotateOverlay';
import { useRef } from 'react';
import { Sparkles, Loader2, Check, X, FileDown, BookmarkCheck, Pencil, Eraser, Undo2, Trash2 } from 'lucide-react';
import katex from 'katex';
import { ProblemTimer } from '@/components/ProblemTimer';
import { PastThoughtCard } from '@/components/PastThoughtCard';
import { toast } from '@/lib/toast';

const ALL_SCHOOLS = REGIONS.flatMap(r => r.schools);
const PEN_COLORS = ['#111111', '#e02424', '#2563eb'];

// 맞춤학습: 영역만 고르면 그동안 틀린 문제를 분석해 약한 유형으로, 편입 기출 스타일(+목표 학교)의 문제를 생성.
// 개수 선택 · 지문 출처 표기 · 시험지 PDF(날짜) 출력 지원.

interface Problem {
  id?: string; // 클라이언트 부여 uuid — 세션·문제은행·attempt를 엮는 키
  subject: string; area?: string;
  passage?: string; question: string;
  choices: { label: string; text: string }[];
  answer: string; explanation: string; evidence?: string; source?: string; insight?: string;
  twinKind?: 'same' | 'similar';
}
type Mode = 'school' | 'weakness' | 'twin';

const ENG_AREAS = ['독해', '논리', '문법'];
const COUNTS = [1, 3, 5];

// 학교명 정규화(서버 generate-problem과 동일): 공백·'대학교'·'대' 접미 제거
function normSchool(s: string) {
  return (s || '').replace(/\s+/g, '').replace(/(대학교|대)$/, '');
}

function escapeHtml(s: string) {
  return s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c));
}
// $...$ / $$...$$ 를 KaTeX HTML로, 나머지는 escape (시험지 PDF용)
function mathToHtml(text: string) {
  return (text || '').split(/(\$\$[^$]*\$\$|\$[^$]*\$)/g).map(seg => {
    try {
      if (seg.startsWith('$$') && seg.endsWith('$$')) return katex.renderToString(seg.slice(2, -2), { displayMode: true, throwOnError: false });
      if (seg.startsWith('$') && seg.endsWith('$') && seg.length > 2) return katex.renderToString(seg.slice(1, -1), { throwOnError: false });
    } catch { /* fall through */ }
    return escapeHtml(seg).replace(/\n/g, '<br>');
  }).join('');
}

export function ProblemGenerator({ notes, subject, lockMode }: { notes: Note[]; subject: Subject; lockMode?: Mode }) {
  const { profile } = useAuth();
  const isMath = subject === 'math';
  const areas = isMath ? MATH_UNIT_NAMES : ENG_AREAS;
  const [mode, setMode] = useState<Mode>(lockMode ?? 'weakness'); // 학교별 맞춤 / 약점 맞춤
  const [area, setArea] = useState('');
  const [school, setSchool] = useState(profile?.target_school || '');
  const [twinNoteId, setTwinNoteId] = useState<string>(''); // 쌍둥이 문제로 만들 원본 오답노트
  const [twinKind, setTwinKind] = useState<'same' | 'similar'>('similar'); // 같은 지문·다른 유형 / 비슷한 유형·새 지문
  const [count, setCount] = useState(1);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [probs, setProbs] = useState<Problem[]>([]);
  const [picked, setPicked] = useState<Record<number, string>>({}); // 최종(잠긴) 선택
  const [savedNote, setSavedNote] = useState<Record<number, boolean>>({});
  // 오답 1차 → 사고과정 작성 → 재도전 흐름
  const [firstWrong, setFirstWrong] = useState<Record<number, string>>({}); // 1차 오답 선택
  const [reason, setReason] = useState<Record<number, string>>({});         // 내가 그렇게 생각한 이유
  const [retryOpen, setRetryOpen] = useState<Record<number, boolean>>({});   // 사고 교정 받은 뒤 재선택 허용
  const [correction, setCorrection] = useState<Record<number, string>>({});  // AI 사고 교정(전체해설 전, 지문 어디를 어떻게 봤어야)
  const [correcting, setCorrecting] = useState<Record<number, boolean>>({}); // 교정 생성 중
  const [corrErr, setCorrErr] = useState<Record<number, string>>({});        // 교정 실패 메시지
  const [readyProfiles, setReadyProfiles] = useState<{ school: string; subject: string }[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [pastSessions, setPastSessions] = useState<{ id: string; area: string; school: string; problems: Problem[]; picked: Record<number, string>; created_at: string }[]>([]);
  // 문제 위 필기(굿노트식)
  const [annotQi, setAnnotQi] = useState<number | null>(null);
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [erase, setErase] = useState(false);
  const [penWidth, setPenWidth] = useState(3.5);
  const annotRef = useRef<AnnotateHandle>(null);
  function resetAttempts() { setFirstWrong({}); setReason({}); setRetryOpen({}); setCorrection({}); setCorrecting({}); setCorrErr({}); }
  useEffect(() => { setArea(''); setProbs([]); setPicked({}); setSavedNote({}); setSessionId(null); setTwinNoteId(''); resetAttempts(); }, [subject]);

  // 쌍둥이 대상 오답노트: 이 과목(+영역) 것 중 문제 원문이 있는 것 우선
  const twinNotes = useMemo(() => {
    return notes
      .filter(n => (n.subject === 'math' ? 'math' : 'english') === subject && (!area || n.area === area))
      .filter(n => (n.problem_text || '').trim().length > 0)
      .slice(0, 40);
  }, [notes, subject, area]);
  const twinNote = useMemo(() => twinNotes.find(n => n.id === twinNoteId) || null, [twinNotes, twinNoteId]);
  // 오답노트 fields(JSON)에서 사고 서술을 안전하게 꺼낸다
  const f = (n: { fields?: Record<string, unknown> | null }, k: string) =>
    String((n?.fields as Record<string, unknown> | null)?.[k] ?? '').trim();
  // 원본 오답을 쌍둥이 생성용 텍스트로 압축
  const twinText = useMemo(() => {
    if (!twinNote) return '';
    return [
      `[영역] ${twinNote.area || '-'}${twinNote.topic ? ' / ' + twinNote.topic : ''}`,
      `[원본 문제]\n${(twinNote.problem_text || '').slice(0, 1500)}`,
      twinNote.one_line ? `[핵심/해설 요약] ${twinNote.one_line.slice(0, 300)}` : '',
      (twinNote.causes || []).length ? `[내가 틀린 원인] ${(twinNote.causes || []).join(', ')}` : '',
      // 학생이 직접 쓴 사고 과정 — 쌍둥이 함정을 재현하는 핵심 단서
      f(twinNote, 'a1') ? `[그때 내 사고 흐름] ${f(twinNote, 'a1').slice(0, 300)}` : '',
      f(twinNote, 'a3') ? `[내가 적은 교정] ${f(twinNote, 'a3').slice(0, 300)}` : '',
    ].filter(Boolean).join('\n\n');
  }, [twinNote]);
  useEffect(() => { supabase.from('exam_style_profiles').select('school, subject').then(({ data }) => setReadyProfiles(data || [])); }, []);

  const loadPastSessions = useCallback(async () => {
    if (!profile?.id) return;
    const { data } = await supabase.from('problem_gen_sessions')
      .select('id, area, school, problems, picked, created_at').eq('subject', subject).order('updated_at', { ascending: false }).limit(20);
    setPastSessions((data || []) as typeof pastSessions);
  }, [profile?.id, subject]);
  useEffect(() => { loadPastSessions(); }, [loadPastSessions]);
  function openSession(s: { id: string; area: string; school: string; problems: Problem[]; picked: Record<number, string> }) {
    setSessionId(s.id); setProbs(s.problems || []); setPicked(s.picked || {}); setSavedNote({}); resetAttempts(); setArea(s.area || ''); setSchool(s.school || ''); setErr('');
  }

  // 목표 학교를 골랐는데 그 과목 기출 프로파일이 없으면 = 아직 준비 전 (비우면 공통이라 허용)
  const schoolReady = useMemo(() => {
    const t = school.trim();
    if (!t) return true;
    const ns = normSchool(t);
    return readyProfiles.some(r => r.subject === subject && !!ns && (ns.includes(r.school) || r.school.includes(ns)));
  }, [school, subject, readyProfiles]);
  const notReady = mode === 'school' && !!school.trim() && !schoolReady;
  const needSchool = mode === 'school' && !school.trim(); // 학교별 모드인데 학교 미선택
  const needTwin = mode === 'twin' && !twinNoteId;        // 쌍둥이 모드인데 원본 미선택

  // 이 영역에서 학생이 예전에 틀린 문제/유형/사고 요약 (insight 비교용)
  const pastSummary = useMemo(() => {
    return notes
      .filter(n => (n.subject === 'math' ? 'math' : 'english') === subject && (!area || n.area === area))
      .slice(0, 8)
      .map(n => `- [${n.area}${n.topic ? '/' + n.topic : ''}] 원인:${(n.causes || []).join(',') || '-'}${n.one_line ? ' · ' + n.one_line.slice(0, 60) : ''}`)
      .join('\n').slice(0, 1600);
  }, [notes, subject, area]);

  // 틀린 맞춤문제를 오답노트(notes)에 자동 저장 (1차 오답·사고과정·최종 선택 포함)
  async function saveWrongToNote(qi: number, prob: Problem, finalLabel: string) {
    if (savedNote[qi]) return;
    setSavedNote(s => ({ ...s, [qi]: true }));
    const choicesText = prob.choices.map(c => `${c.label} ${c.text}`).join('\n');
    const noteArea = area || prob.area || (isMath ? '기타' : '독해');
    const fw = firstWrong[qi];
    const my = reason[qi]?.trim();
    const problem_text = [
      prob.passage?.trim(),
      prob.question.trim(),
      choicesText,
      `— 1차 선택: ${fw ?? '-'} / 최종: ${finalLabel} / 정답: ${prob.answer}`,
      my ? `— 내 사고과정: ${my}` : '',
    ].filter(Boolean).join('\n\n');
    const { error } = await supabase.from('notes').insert({
      subject, area: noteArea, topic: '',
      source: '맞춤학습 자동생성', source_page: '',
      problem_text, image_url: null, image_urls: [], fields: {},
      causes: [], one_line: (prob.explanation || '').slice(0, 500),
    });
    if (error) setSavedNote(s => ({ ...s, [qi]: false })); // 실패 시 재시도 가능
  }
  // 문제은행(bank_problems) 적재 — 생성 즉시. 재사용 서빙·크라우드 통계(Phase 2~3)의 토대.
  // 실패해도(테이블 미적용 등) 생성 흐름엔 영향 없게 best-effort.
  function recordBankProblem(prob: Problem, schoolStyle: string) {
    if (!profile?.id || !prob.id) return;
    const causeTags = autoWeak ? autoWeak.split(',').map(s => s.trim()).filter(Boolean) : [];
    supabase.from('bank_problems').insert({
      id: prob.id, subject, area: area || prob.area || null, school_style: schoolStyle,
      cause_tags: causeTags, passage: prob.passage || '', question: prob.question,
      choices: prob.choices, answer: prob.answer, explanation: prob.explanation || '',
      creator_id: profile.id,
    }).then(() => {});
  }
  // 풀이 결과(bank_attempts) 기록 — 선지·정오·1차오답·사고. 크라우드 '함정 지도'의 원재료.
  function recordBankAttempt(qi: number, prob: Problem, finalLabel: string) {
    if (!profile?.id || !prob.id) return;
    supabase.from('bank_attempts').insert({
      problem_id: prob.id, user_id: profile.id,
      picked: finalLabel, correct: finalLabel === prob.answer,
      first_wrong: firstWrong[qi] ?? null, reason: reason[qi]?.trim() || null,
    }).then(() => {});
  }
  // 사고 교정 받기 — 오답+내 사고를 보내 '전체 해설 전에' 어디가 틀렸고 지문 어디를 어떻게 봤어야 했는지 먼저 받는다.
  // 성공하면 재선택을 연다(retryOpen). 정답·전체해설은 재도전 뒤 공개.
  async function getCorrection(qi: number, prob: Problem) {
    const my = reason[qi]?.trim();
    if (!my || correcting[qi]) return;
    setCorrecting(s => ({ ...s, [qi]: true }));
    setCorrErr(s => ({ ...s, [qi]: '' }));
    const choicesText = prob.choices.map(c => `${c.label} ${c.text}`).join('\n');
    const { data, error } = await supabase.functions.invoke('think-correct', {
      body: {
        subject, area: area || prob.area || '', passage: prob.passage || '',
        question: prob.question, choices: choicesText, picked_wrong: firstWrong[qi] ?? '', my_thought: my,
      },
    });
    setCorrecting(s => ({ ...s, [qi]: false }));
    if (error || !data?.text) {
      let msg = '사고 교정 생성에 실패했어. 다시 시도해.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setCorrErr(s => ({ ...s, [qi]: msg }));
      return;
    }
    setCorrection(s => ({ ...s, [qi]: data.text as string }));
    setRetryOpen(s => ({ ...s, [qi]: true })); // 교정 확인 후 다시 풀 수 있게
  }
  // 최종 선택 확정 → 정답·해설 공개 + 세션 저장(+오답이면 노트 저장)
  function lockFinal(qi: number, prob: Problem, label: string) {
    const next = { ...picked, [qi]: label };
    setPicked(next);
    if (label !== prob.answer) saveWrongToNote(qi, prob, label);
    if (sessionId) supabase.from('problem_gen_sessions').update({ picked: next, updated_at: new Date().toISOString() }).eq('id', sessionId).then(() => {});
    recordBankAttempt(qi, prob, label); // 문제은행 풀이결과 기록(best-effort)
  }
  function pickAnswer(qi: number, prob: Problem, label: string) {
    if (picked[qi] != null) return; // 이미 확정됨
    const isFirstTry = firstWrong[qi] == null;
    if (isFirstTry) {
      if (label === prob.answer) { lockFinal(qi, prob, label); return; } // 1번에 정답 → 바로 공개
      setFirstWrong(s => ({ ...s, [qi]: label }));                       // 오답 → 정답 숨기고 사고과정 요청
      return;
    }
    if (!retryOpen[qi]) return;   // 사고과정 작성 전에는 재선택 막기
    lockFinal(qi, prob, label);   // 재도전 선택 → 정답·해설 공개
  }

  const autoWeak = useMemo(() => {
    const rows = notes.filter(n => (n.subject === 'math' ? 'math' : 'english') === subject && (!area || n.area === area));
    const m = new Map<string, number>();
    for (const n of rows) for (const c of (n.causes || [])) m.set(c, (m.get(c) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c).join(', ');
  }, [notes, subject, area]);

  async function generate() {
    if (loading) return;
    if (needSchool) { setErr('학교별 맞춤은 목표 학교를 먼저 골라줘.'); return; }
    if (needTwin) { setErr('쌍둥이 문제로 만들 오답을 먼저 골라줘.'); return; }
    if (notReady) {
      setErr(`아직 '${school.trim()}' 기출 자료가 없어서 이 학교 맞춤 출제는 준비 중이야. 약점 맞춤으로 풀거나 다른 학교를 골라봐.`);
      return;
    }
    const sendSchool = mode === 'school' ? school.trim() : '';
    setLoading(true); setErr(''); setProbs([]); setPicked({}); setSavedNote({}); resetAttempts();
    // 세션 먼저 생성 → 만들어지는 즉시 저장(원하는 개수 못 채워도 이미 만든 건 보존)
    let sid: string | null = null;
    if (profile?.id) {
      const { data: ins } = await supabase.from('problem_gen_sessions')
        .insert({ user_id: profile.id, subject, area, school: sendSchool, problems: [], picked: {} }).select('id').single();
      sid = ins?.id ?? null;
      setSessionId(sid);
    }
    // 쌍둥이 '둘 다'면 같은지문·다른유형 1개 + 비슷한 새 문제 1개. 그 외엔 개수만큼.
    const kinds: ('same' | 'similar')[] = mode === 'twin'
      ? (Array(count).fill(twinKind) as ('same' | 'similar')[])
      : (Array(count).fill('similar') as ('same' | 'similar')[]);
    const total = kinds.length;
    const out: Problem[] = [];
    for (let i = 0; i < total; i++) {
      const { data, error } = await supabase.functions.invoke('generate-problem', {
        body: { subject, area, weakness: autoWeak, school: sendSchool, mode, past: pastSummary, twin: mode === 'twin' ? twinText : '', twinKind: kinds[i] },
      });
      if (data?.notReady) { setErr(data.error || '해당 학교는 아직 준비 중이야.'); break; }
      if (error || !data?.problem) {
        if (i === 0) {
          let msg = '문제 생성에 실패했어. 다시 시도해.';
          try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
          setErr(msg);
        } else {
          setErr(`${out.length}개까지 생성했어(저장됨). 나머지는 다시 시도해.`);
        }
        break;
      }
      const prob = { ...(data.problem as Problem), id: crypto.randomUUID() };
      out.push(prob);
      setProbs([...out]);
      if (sid) await supabase.from('problem_gen_sessions').update({ problems: out, updated_at: new Date().toISOString() }).eq('id', sid);
      recordBankProblem(prob, sendSchool); // 문제은행 적재(best-effort)
    }
    setLoading(false);
    if (!out.length && sid) { await supabase.from('problem_gen_sessions').delete().eq('id', sid); setSessionId(null); } // 하나도 못 만들면 빈 세션 제거
    loadPastSessions();
  }

  const PDF_STYLE = `
    body{font-family:'Noto Sans KR',sans-serif;color:#111;max-width:720px;margin:0 auto;padding:28px 24px;line-height:1.7}
    .head{border-bottom:2px solid #222;padding-bottom:8px;margin-bottom:18px}
    .head h1{font-size:20px;margin:0 0 4px}
    .meta{font-size:12px;color:#444}
    .q{margin:0 0 22px;page-break-inside:avoid}
    .qn{font-weight:800;margin-right:6px}
    .passage{background:#f6f6f4;border:1px solid #e3e3df;border-radius:8px;padding:12px;margin:6px 0 10px;font-size:14px}
    .question{font-weight:600;margin:4px 0}
    .choices{list-style:none;padding-left:6px;margin:8px 0}
    .choices li{margin:4px 0}
    .k{margin:0 0 16px;font-size:13px;page-break-inside:avoid;border-bottom:1px solid #eee;padding-bottom:10px}
    .k b{font-size:14px}
    .exp{color:#333;margin:3px 0}
    .src{color:#888;font-size:11px;margin-top:2px}
    @media print{ a{display:none} }`;
  function metaLine(date: string) {
    return `과목: ${isMath ? '편입수학' : '편입영어'}${area ? ' · ' + escapeHtml(area) : ''}${school ? ' · 목표: ' + escapeHtml(school) : ''} · 날짜: ${date} · 이름: ____________`;
  }
  function openPrint(title: string, inner: string) {
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css">
      <style>${PDF_STYLE}</style></head><body>${inner}
      <script>window.onload=function(){setTimeout(function(){window.print()},400)}</script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { toast('팝업이 차단됐어요. 팝업을 허용한 뒤 다시 눌러 주세요.'); return; }
    w.document.write(html); w.document.close();
  }
  const mhOf = (t: string) => isMath ? mathToHtml(t) : escapeHtml(t).replace(/\n/g, '<br>');

  // 시험지 PDF — 문제만 (정답·해설 없음)
  function exportPdf() {
    if (!probs.length) return;
    const date = new Date().toLocaleDateString('ko-KR');
    const body = probs.map((p, i) => `
      <div class="q">
        <div class="qhead"><span class="qn">${i + 1}.</span></div>
        ${p.passage ? `<div class="passage">${mhOf(p.passage)}</div>` : ''}
        <div class="question">${mhOf(p.question)}</div>
        <ol class="choices">${p.choices.map(c => `<li>${escapeHtml(c.label)} ${mhOf(c.text)}</li>`).join('')}</ol>
      </div>`).join('');
    openPrint(`편입 맞춤 시험지 ${date}`, `<div class="head"><h1>편입 맞춤 모의 시험지</h1><div class="meta">${metaLine(date)}</div></div>${body}`);
  }

  // 해설지 PDF — 정답 + 해설만 (따로 다운로드)
  function exportAnswerPdf() {
    if (!probs.length) return;
    const date = new Date().toLocaleDateString('ko-KR');
    const key = probs.map((p, i) => `
      <div class="k"><b>${i + 1}. 정답 ${escapeHtml(p.answer)}</b>
      <div class="exp">${mhOf(p.explanation)}</div>
      ${p.evidence ? `<div class="exp" style="color:#555">근거: ${mhOf(p.evidence)}</div>` : ''}
      ${p.source ? `<div class="src">지문 출처: ${escapeHtml(p.source)}</div>` : ''}</div>`).join('');
    openPrint(`편입 맞춤 해설지 ${date}`, `<div class="head"><h1>정답 및 해설</h1><div class="meta">${metaLine(date)}</div></div>${key}`);
  }

  const accentBtn = isMath ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600';
  const T = (t: string, cls = '') => (isMath ? <MathText text={t} className={cls} /> : <span className={`whitespace-pre-wrap ${cls}`}>{t}</span>);

  return (
    <div className="rounded-2xl border border-line bg-paper p-4">
      {/* 모드: 학교별 맞춤 / 약점 맞춤 (lockMode면 상위 탭이 고정하므로 토글 숨김) */}
      {!lockMode && (
        <div className="flex items-center gap-1.5 mb-2.5">
          {([['school', '🏫 학교별'], ['weakness', '🎯 약점'], ['twin', '👯 쌍둥이']] as [Mode, string][]).map(([m, l]) => (
            <button key={m} onClick={() => { setMode(m); setProbs([]); setPicked({}); setSessionId(null); setErr(''); resetAttempts(); }}
              className={`flex-1 text-caption font-bold py-2 rounded-xl border transition-colors ${mode === m ? (isMath ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-primary-100 text-primary-800 border-primary-200') : 'bg-paper text-neutral-500 border-line'}`}>{l}</button>
          ))}
        </div>
      )}
      <p className="text-micro text-neutral-500 mb-3">
        {mode === 'school'
          ? <>지문은 <b>GRE·해외 원서·전공서적</b>에서 발췌하고, 문제는 <b className="text-primary-800">고른 학교 기출 스타일</b>대로 내줘. 과거 오답과 비슷하면 비교 인사이트도.</>
          : mode === 'twin'
          ? <>오답노트에서 <b className="text-primary-800">문제 하나를 고르면</b>, 같은 <b>유형·개념·난이도</b>의 <b className="text-primary-800">쌍둥이 문제</b>를 새로 만들어줘(지문·숫자·선지는 전부 새로). 같은 함정을 다시 연습!</>
          : <>지문은 <b>GRE·해외 원서·전공서적</b>에서 발췌하고, 문제는 <b className="text-primary-800">편입 빈출 범용 스타일</b>로. 그동안 틀린 유형·사고와 비교해 인사이트를 줘.</>}
      </p>

      {/* 영역/단원 */}
      <div className="flex gap-1.5 flex-wrap mb-2">
        {areas.map(a => (
          <button key={a} onClick={() => setArea(v => v === a ? '' : a)}
            className={`text-micro font-semibold px-3 py-1.5 rounded-full border transition-colors ${area === a ? (isMath ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-primary-100 text-primary-800 border-primary-200') : 'bg-paper text-neutral-600 border-line'}`}>
            {a}
          </button>
        ))}
      </div>

      {/* 목표 학교(학교별 모드만) + 개수 */}
      <div className="flex items-center gap-1.5 mb-2 flex-wrap">
        {mode === 'school' && (
          <>
            <span className="text-micro font-bold text-neutral-500 shrink-0">🎓 학교</span>
            <input type="text" list="pg-schools" value={school} onChange={e => setSchool(e.target.value)}
              placeholder="목표 학교 고르거나 입력" className="flex-1 min-w-[140px] border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500" />
            <datalist id="pg-schools">
              {ALL_SCHOOLS.map(s => <option key={s} value={s} />)}
            </datalist>
          </>
        )}
        <>
            <span className="text-micro font-bold text-neutral-500 shrink-0 ml-1">개수</span>
            <div className="inline-flex gap-1 p-0.5 rounded-lg bg-primary-100 border border-line">
              {COUNTS.map(c => (
                <button key={c} onClick={() => setCount(c)} className={`text-caption font-bold px-2.5 py-1 rounded-md ${count === c ? 'bg-paper text-primary-800 shadow-sm' : 'text-neutral-500'}`}>{c}</button>
              ))}
            </div>
          </>
      </div>

      {/* 쌍둥이 모드: 원본 오답노트 고르기 */}
      {mode === 'twin' && (
        <div className="mb-2.5">
          {/* 쌍둥이 종류 */}
          <div className="mb-2">
            <p className="text-micro font-bold text-neutral-600 mb-1">🧬 쌍둥이 종류</p>
            <div className="flex gap-1.5">
              {([['same', '같은 지문·다른 유형'], ['similar', '비슷한 유형·새 지문']] as ['same' | 'similar', string][]).map(([k, l]) => (
                <button key={k} onClick={() => setTwinKind(k)}
                  className={`flex-1 text-micro font-bold py-1.5 px-1 rounded-lg border transition-colors ${twinKind === k ? (isMath ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-primary-100 text-primary-800 border-primary-200') : 'bg-paper text-neutral-500 border-line'}`}>{l}</button>
              ))}
            </div>
            <p className="text-micro text-neutral-500 mt-1">
              {twinKind === 'same'
                ? '원본 지문은 그대로, 묻는 유형만 다르게 — 같은 글을 다른 각도로 읽어야 풀려'
                : '내가 걸렸던 함정 구조는 그대로, 지문·소재는 새로 (GRE·전공서적 원서)'}
            </p>
          </div>
          <p className="text-micro font-bold text-neutral-600 mb-1.5">👯 쌍둥이로 만들 오답 고르기 {area ? `· ${area}` : ''}</p>
          {twinNotes.length === 0 ? (
            <p className="text-micro text-warning bg-warning-soft border border-warning/30 rounded-lg px-2.5 py-2">
              이 {isMath ? '과목' : '영역'}에 문제 원문이 있는 오답노트가 아직 없어. 오답노트에 문제를 등록하거나 {area ? '영역 선택을 풀어봐.' : '다른 과목을 골라봐.'}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
              {twinNotes.map(n => {
                const on = n.id === twinNoteId;
                const preview = (n.problem_text || '').replace(/\s+/g, ' ').trim().slice(0, 70);
                return (
                  <button key={n.id} onClick={() => setTwinNoteId(on ? '' : n.id)}
                    className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${on ? (isMath ? 'border-primary-600 bg-primary-100' : 'border-primary-500 bg-primary-100') : 'border-line bg-paper hover:border-primary-500'}`}>
                    <div className="flex items-center gap-1.5">
                      <span className={`text-micro font-bold px-1.5 py-0.5 rounded ${on ? 'bg-primary-600 text-white' : 'bg-primary-100 text-neutral-500'}`}>{n.area || (isMath ? '수학' : '영어')}</span>
                      {n.topic && <span className="text-micro text-neutral-500">{n.topic}</span>}
                      {on && <Check size={13} className="text-primary-800 ml-auto" />}
                    </div>
                    <p className="text-micro text-neutral-800 mt-1 line-clamp-2">{preview || '(원문 미리보기 없음)'}</p>
                  </button>
                );
              })}
            </div>
          )}
          {twinNote && (
            <div className="mt-2">
              <PastThoughtCard note={twinNote} defaultOpen />
            </div>
          )}
        </div>
      )}

      {autoWeak && !notReady && mode !== 'twin' && (
        <p className="text-micro text-neutral-500 mb-2.5">🔎 분석된 약점: <b className="text-neutral-600">{autoWeak}</b> {area ? '' : '(영역 고르면 더 정확)'}</p>
      )}
      {notReady && (
        <p className="text-micro text-warning bg-warning-soft border border-warning/30 rounded-lg px-2.5 py-2 mb-2.5">
          🚧 <b>‘{school.trim()}’</b> 기출 자료는 아직 준비 전이라 이 학교 맞춤 출제는 <b>기능 구현 전</b>이야. 학교를 비우면 편입 공통 스타일로 생성할 수 있어.
        </p>
      )}

      <div className="flex gap-2">
        <button onClick={generate} disabled={loading || notReady || needSchool || needTwin}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-white text-caption font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${accentBtn}`}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {loading ? `문제 만드는 중… (${probs.length}/${count})` : notReady ? '준비 중인 학교예요' : needSchool ? '학교를 골라줘' : needTwin ? '원본 오답을 골라줘' : probs.length ? '새로 만들기' : mode === 'school' ? `${school.trim() || '학교'} 맞춤 ${count}개 만들기` : mode === 'twin' ? `쌍둥이 ${count}개 만들기` : `약점 맞춤 ${count}개 만들기`}
        </button>
        {probs.length > 0 && !loading && (
          <>
            <button onClick={exportPdf} className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-line bg-paper text-caption font-bold text-neutral-600 hover:border-primary-500">
              <FileDown size={15} /> 시험지
            </button>
            <button onClick={exportAnswerPdf} className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-line bg-paper text-caption font-bold text-neutral-600 hover:border-primary-500">
              <FileDown size={15} /> 해설지
            </button>
          </>
        )}
      </div>
      {err && <p className="text-micro text-danger mt-2">{err}</p>}

      {/* 지난 생성 문제 (지금 푸는 세트가 없을 때) */}
      {probs.length === 0 && !loading && pastSessions.length > 0 && (
        <div className="mt-4">
          <p className="text-micro font-bold text-neutral-600 mb-1.5">🗂️ 지난 생성 문제</p>
          <div className="space-y-1.5">
            {pastSessions.map(s => {
              const qs = s.problems || [];
              const pk = s.picked || {};
              const done = Object.keys(pk).length;
              const correct = Object.entries(pk).filter(([i, l]) => qs[Number(i)]?.answer === l).length;
              return (
                <button key={s.id} onClick={() => openSession(s)} className="w-full text-left rounded-lg border border-line bg-paper px-3 py-2 hover:border-primary-500 flex items-center gap-2">
                  <span className="text-caption font-bold text-neutral-800">{s.area || (isMath ? '수학' : '영어')}{s.school ? ` · ${s.school}` : ''}</span>
                  <span className="text-micro text-neutral-500">{qs.length}문항 · {done > 0 ? `${correct}/${done} 정답` : '미완료'}</span>
                  <span className="text-micro text-neutral-500 ml-auto">{new Date(s.created_at).toLocaleDateString('ko-KR')}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {probs.length > 0 && (
        <button onClick={() => { setProbs([]); setPicked({}); setSessionId(null); resetAttempts(); loadPastSessions(); }} className="mt-3 text-micro font-bold text-neutral-500 hover:text-primary-800">지난 생성 목록</button>
      )}

      {/* 문제 풀이 타이머 (문제별 시간 측정) */}
      {probs.length > 0 && <ProblemTimer count={probs.length} />}

      {/* 생성된 문제들 */}
      {probs.map((prob, qi) => {
        const pick = picked[qi] ?? null;      // 최종(잠긴) 선택
        const fw = firstWrong[qi] ?? null;    // 1차 오답 선택
        const retry = !!retryOpen[qi];
        const phase: 'first' | 'reasoning' | 'retry' | 'done' =
          pick !== null ? 'done' : fw == null ? 'first' : retry ? 'retry' : 'reasoning';
        return (
          <div key={qi} className="mt-4 pt-4 border-t border-dashed border-line">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-caption font-extrabold text-neutral-600">문제 {qi + 1}</span>
              {prob.twinKind && (
                <span className={`text-micro font-bold px-1.5 py-0.5 rounded ${prob.twinKind === 'same' ? 'bg-info-soft text-info' : 'bg-neutral-100 text-[#6a5f86]'}`}>
                  {prob.twinKind === 'same' ? '같은 지문·다른 유형' : '비슷한 새 문제'}
                </span>
              )}
              {prob.source && <span className="text-micro text-neutral-500">· 출처: {prob.source}</span>}
              {sessionId && (
                <button onClick={() => { setAnnotQi(v => v === qi ? null : qi); setErase(false); }}
                  className={`ml-auto inline-flex items-center gap-1 text-micro font-bold rounded-md px-1.5 py-0.5 ${annotQi === qi ? 'bg-primary-600 text-white' : 'text-neutral-500 hover:text-primary-800'}`}>
                  <Pencil size={12} /> 필기
                </button>
              )}
            </div>
            {annotQi === qi && (
              <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                {PEN_COLORS.map(c => (
                  <button key={c} onClick={() => { setPenColor(c); setErase(false); }} aria-label="펜 색"
                    className={`w-6 h-6 rounded-full border-2 ${!erase && penColor === c ? 'border-primary-600 scale-110' : 'border-paper'} shadow`} style={{ background: c }} />
                ))}
                {[2, 3.5, 6].map(w => (
                  <button key={w} onClick={() => { setPenWidth(w); setErase(false); }} aria-label="펜 굵기"
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center ${!erase && penWidth === w ? 'border-primary-600 bg-primary-100' : 'border-line bg-paper'}`}>
                    <span className="rounded-full bg-[#333]" style={{ width: w + 1, height: w + 1 }} />
                  </button>
                ))}
                <button onClick={() => setErase(e => !e)} className={`inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 border ${erase ? 'bg-warning-soft border-warning/30 text-warning' : 'bg-paper border-line text-neutral-600'}`}><Eraser size={13} /> 지우개</button>
                <button onClick={() => annotRef.current?.undo()} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-line text-neutral-600"><Undo2 size={13} /> 취소</button>
                <button onClick={() => { if (confirm('이 문제 필기를 지울까?')) annotRef.current?.clear(); }} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-danger-soft text-danger"><Trash2 size={13} /> 전체</button>
                <button onClick={() => setAnnotQi(null)} className="ml-auto text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1">완료</button>
              </div>
            )}
            <div className="relative">
              {prob.passage && (
                <div className="rounded-xl border border-line bg-primary-100 p-3 mb-2.5">
                  <p className="text-body text-neutral-800 whitespace-pre-wrap leading-relaxed">{prob.passage}</p>
                </div>
              )}
              <div className="mb-2.5">{T(prob.question, 'text-body font-semibold text-neutral-800')}</div>
              <div className="space-y-1.5">
                {prob.choices.map((c, i) => {
                  const isAns = c.label === prob.answer;
                  const isPicked = pick === c.label;      // 최종 선택
                  const isFW = fw === c.label;            // 1차 오답
                  const showFinal = phase === 'done';
                  const markWrong = isFW && (phase === 'reasoning' || phase === 'retry'); // 1차 오답만 표시(정답은 숨김)
                  const disabled = phase === 'done' || phase === 'reasoning' || (phase === 'retry' && isFW);
                  const cls = showFinal
                    ? (isAns ? 'border-primary-600 bg-primary-100' : isPicked ? 'border-danger/60 bg-danger-soft' : 'border-line bg-paper opacity-70')
                    : markWrong ? 'border-danger/60 bg-danger-soft opacity-80'
                      : (phase === 'first' || phase === 'retry') ? 'border-line bg-paper hover:border-primary-500'
                        : 'border-line bg-paper opacity-70';
                  return (
                    <button key={i} onClick={() => pickAnswer(qi, prob, c.label)} disabled={disabled}
                      className={`w-full text-left rounded-xl border px-3 py-2 text-body flex items-start gap-2 transition-colors ${cls}`}>
                      <span className="font-bold shrink-0">{c.label}</span>
                      <span className="flex-1">{T(c.text)}</span>
                      {showFinal && isAns && <Check size={16} className="text-primary-800 shrink-0" />}
                      {showFinal && isPicked && !isAns && <X size={16} className="text-danger shrink-0" />}
                      {markWrong && <X size={16} className="text-danger shrink-0" />}
                    </button>
                  );
                })}
              </div>
              {annotQi === qi && sessionId && (
                <AnnotateOverlay ref={annotRef} table="gen_annotations" idField="session_id" idValue={sessionId} page={qi} active color={penColor} erase={erase} penWidth={penWidth} />
              )}
            </div>

            {/* 오답 1차 → 사고과정 작성 (정답 아직 비공개) */}
            {phase === 'reasoning' && (
              <div className="mt-3 rounded-xl border border-warning/30 bg-warning-soft p-3">
                <p className="text-caption font-bold text-warning mb-1.5">🤔 <b>{fw}</b>번은 정답이 아니야. 답을 알려주기 전에 — <b>왜 그 답을 골랐는지</b> 네 사고과정을 적어봐.</p>
                <textarea value={reason[qi] || ''} onChange={e => setReason(s => ({ ...s, [qi]: e.target.value }))} rows={3}
                  placeholder="예: ○○라고 판단해서 △△를 골랐다…" className="w-full border border-warning/30 rounded-lg px-2.5 py-2 text-caption outline-none focus:border-warning/60 bg-paper resize-y" />
                <button onClick={() => getCorrection(qi, prob)} disabled={!reason[qi]?.trim() || !!correcting[qi]}
                  className="mt-2 w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-warning text-white text-caption font-bold hover:bg-warning/90 disabled:opacity-50 disabled:cursor-not-allowed">
                  {correcting[qi] ? <><Loader2 size={14} className="animate-spin" /> 사고 교정 받는 중…</> : <>작성 완료 · 사고 교정 받기</>}
                </button>
                {corrErr[qi] && <p className="mt-1.5 text-micro text-danger">{corrErr[qi]}</p>}
              </div>
            )}

            {/* 사고 교정(전체해설 전) → 재선택 안내 */}
            {phase === 'retry' && (
              <div className="mt-3 rounded-xl border border-primary-200 bg-neutral-50 p-3">
                <p className="text-micro font-extrabold text-[#6a5f86] mb-0.5">✍️ 내가 쓴 생각</p>
                <p className="text-micro text-neutral-600 whitespace-pre-wrap mb-2.5 pb-2.5 border-b border-dashed border-primary-200">{reason[qi]}</p>
                {correction[qi] ? (
                  <>
                    <p className="text-micro font-extrabold text-primary-800 mb-1 inline-flex items-center gap-1"><Sparkles size={12} /> 꼬집의 사고 교정</p>
                    <div className="text-caption text-neutral-800 leading-relaxed whitespace-pre-wrap mb-2">{T(correction[qi])}</div>
                  </>
                ) : null}
                <p className="text-caption font-bold text-primary-800">이제 지문을 다시 보고, 한 번 더 답을 골라봐 👆</p>
              </div>
            )}

            {pick !== null && (
              <div className="mt-3 rounded-xl border border-line bg-neutral-50 p-3">
                <p className={`text-caption font-extrabold mb-1 ${pick === prob.answer ? 'text-primary-800' : 'text-danger'}`}>
                  {pick === prob.answer ? '정답이에요! 🎉' : `아쉽네요 — 정답은 ${prob.answer}`}
                </p>
                {fw && <p className="text-micro text-neutral-500 mb-1.5">1차 선택 <b className="text-danger">{fw}</b> → 최종 <b>{pick}</b></p>}
                {reason[qi]?.trim() && (
                  <p className="mb-2 text-micro text-neutral-600 bg-paper/70 border border-line rounded-lg px-2.5 py-1.5"><b className="text-[#6a5f86]">내 생각:</b> {reason[qi]}</p>
                )}
                <div className="text-caption text-neutral-800">{T(prob.explanation)}</div>
                {prob.evidence && <p className="mt-2 text-micro text-neutral-600 border-l-2 border-primary-200 pl-2 italic">근거: {prob.evidence}</p>}
                {prob.insight && (
                  <div className="mt-2.5 rounded-lg bg-neutral-100 border border-primary-100 px-3 py-2">
                    <p className="text-micro font-extrabold text-[#6a5f86] mb-0.5">🔗 내 오답과 비교</p>
                    <p className="text-caption text-neutral-600 leading-relaxed whitespace-pre-wrap">{prob.insight}</p>
                  </div>
                )}
                {pick !== prob.answer && savedNote[qi] && (
                  <p className="mt-2 inline-flex items-center gap-1 text-micro font-bold text-primary-800"><BookmarkCheck size={13} /> 오답노트에 저장했어요</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
