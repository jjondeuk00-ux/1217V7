import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Subject } from '@/types';
import { MATH_UNIT_NAMES } from '@/types';
import { Loader2, FlaskConical, CheckCircle2, BookmarkCheck } from 'lucide-react';
import { ProblemScribble } from '@/components/ProblemScribble';
import { ProblemTimer } from '@/components/ProblemTimer';

// 실력 진단 — '현재 실력'을 주관적으로 고르는 대신 데이터로 측정한다.
//  ① 기출 기록: exam_attempts 점수 + 영역별 약점/강점
//  ② 토익/수능 등급: 점수·등급으로 베이스 추정
//  ③ 진단테스트: 문법·독해·논리·어휘 섞은 10문제(AI 생성)로 측정
// 산출된 레벨(노베이스/중하/중급/중상)은 onLevel로 넘겨 커리큘럼 계획의 '현재 실력'에 자동 반영한다.

export const LEVELS = ['노베이스', '중하', '중급', '중상'];

function pctToLevel(pct: number) {
  if (pct < 40) return '노베이스';
  if (pct < 60) return '중하';
  if (pct < 78) return '중급';
  return '중상';
}
function toeicToLevel(t: number) {
  if (t < 550) return '노베이스';
  if (t < 700) return '중하';
  if (t < 830) return '중급';
  return '중상';
}
function suneungToLevel(g: number) {
  if (g >= 5) return '노베이스';
  if (g === 4) return '중하';
  if (g >= 2) return '중급';
  return '중상';
}

type Method = 'exam' | 'score' | 'test';

const METHOD_LABEL: Record<string, string> = { exam: '기출 기록', score: '토익·수능/자기평가', test: '진단테스트' };

// 대시보드용: 최근 저장된 실력 진단을 영역별로 표시
export function DiagnosisHistory({ subject = 'english' }: { subject?: Subject }) {
  const { profile } = useAuth();
  const [row, setRow] = useState<{ level: string; method: string; areas: Record<string, { label?: string; pct?: number }>; note: string; created_at: string } | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!profile?.id) { setLoading(false); return; }
    supabase.from('level_diagnoses').select('level, method, areas, note, created_at')
      .eq('user_id', profile.id).eq('subject', subject).order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => { setRow((data?.[0] as typeof row) ?? null); setLoading(false); });
  }, [profile?.id, subject]);
  if (loading || !row) return null;
  const areaEntries = Object.entries(row.areas || {});
  return (
    <div className="rounded-2xl border border-line bg-paper p-4">
      <div className="flex items-baseline gap-2 mb-2">
        <p className="text-caption font-extrabold text-neutral-800">🧪 최근 실력 진단</p>
        <span className="text-micro text-neutral-500">{METHOD_LABEL[row.method] || row.method} · {new Date(row.created_at).toLocaleDateString('ko-KR')}</span>
      </div>
      <p className="text-screen font-extrabold text-primary-800 leading-none">{row.level}</p>
      {row.note && <p className="text-micro text-neutral-600 mt-1">{row.note}</p>}
      {areaEntries.length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          {areaEntries.map(([area, v]) => (
            <div key={area} className="flex items-center gap-2 text-micro">
              <span className="w-9 shrink-0 font-bold text-neutral-600">{area}</span>
              {typeof v.pct === 'number' ? (
                <>
                  <div className="flex-1 h-2 rounded-full bg-primary-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(3, v.pct)}%`, background: v.pct < 60 ? '#734db8' : '#734db8' }} />
                  </div>
                  <span className="w-9 text-right font-bold text-neutral-600">{v.pct}%</span>
                </>
              ) : (
                <span className={`font-semibold ${v.label === '약함' ? 'text-primary-600' : v.label === '강함' ? 'text-primary-800' : 'text-neutral-600'}`}>{v.label || '-'}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface Attempt { area: string | null; correct: number; total: number; score: number | null; total_score: number | null; }
function pctOf(a: Attempt) {
  if (a.total_score && a.score != null) return Math.round((a.score / a.total_score) * 100);
  return a.total ? Math.round((a.correct / a.total) * 100) : 0;
}

interface TestQ { area?: string; passage?: string; source?: string; question: string; choices: { label: string; text: string }[]; answer: string; explanation?: string; }

type Areas = Record<string, { label?: string; pct?: number }>;

export function LevelDiagnosis({ subject = 'english', current, onLevel, defaultOpen = false, defaultMethod = 'exam', hideToggle = false }: { subject?: Subject; current: string; onLevel: (lvl: string) => void; defaultOpen?: boolean; defaultMethod?: Method; hideToggle?: boolean }) {
  const { profile } = useAuth();
  const [open, setOpen] = useState(defaultOpen);
  const [method, setMethod] = useState<Method>(defaultMethod);
  const [saved, setSaved] = useState(false);

  // 진단 결과를 반영(현재 실력) + 대시보드용으로 저장
  async function apply(m: Method, level: string, areas: Areas, note: string) {
    onLevel(level);
    if (profile?.id) {
      await supabase.from('level_diagnoses').insert({ subject, method: m, level, areas, note });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    }
  }

  return (
    <div className="w-full">
      {!hideToggle && (
        <button onClick={() => setOpen(o => !o)}
          className="inline-flex items-center gap-1.5 text-micro font-bold text-primary-800 hover:text-primary-800">
          <FlaskConical size={14} /> {open ? '진단 닫기' : '🧪 현재 상태 진단하기'}
          <span className="text-micro font-medium text-neutral-500">현재: {current}</span>
        </button>
      )}

      {open && (
        <div className={`rounded-xl border border-line bg-primary-100 p-3 ${hideToggle ? '' : 'mt-2'}`}>
          <div className="inline-flex gap-1 p-0.5 rounded-lg bg-primary-100 border border-line mb-3">
            {([['exam', '🏛️ 기출 기록'], ['score', '📄 토익·수능'], ['test', '📝 진단테스트']] as [Method, string][]).map(([m, l]) => (
              <button key={m} onClick={() => setMethod(m)}
                className={`text-micro font-bold px-2.5 py-1 rounded-md ${method === m ? 'bg-paper text-primary-800 shadow-sm' : 'text-neutral-500'}`}>{l}</button>
            ))}
          </div>

          {method === 'exam' && <ExamMethod subject={subject} profileId={profile?.id} onApply={(l, a, n) => apply('exam', l, a, n)} />}
          {method === 'score' && <ScoreMethod onApply={(l, a, n) => apply('score', l, a, n)} />}
          {method === 'test' && <TestMethod subject={subject} onApply={(l, a, n) => apply('test', l, a, n)} />}
          {saved && <p className="mt-2 text-micro font-bold text-primary-800">✅ 진단 결과를 대시보드에 저장했어.</p>}
        </div>
      )}
    </div>
  );
}

function LevelResult({ level, note, onApply }: { level: string; note?: string; onApply: () => void }) {
  return (
    <div className="mt-3 rounded-xl border border-primary-200 bg-primary-100 p-3">
      <p className="text-micro text-neutral-600">진단 결과 추정 실력</p>
      <p className="text-screen font-extrabold text-primary-800 leading-tight">{level}</p>
      {note && <p className="text-micro text-neutral-600 mt-1 leading-relaxed">{note}</p>}
      <button onClick={onApply}
        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary-600 text-white px-3 py-1.5 text-micro font-bold hover:bg-primary-600">
        <CheckCircle2 size={14} /> 이 실력으로 계획 설정
      </button>
    </div>
  );
}

// ① 기출 기록 기반
function ExamMethod({ subject, profileId, onApply }: { subject: Subject; profileId?: string; onApply: (l: string, a: Areas, n: string) => void }) {
  const [rows, setRows] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!profileId) return;
    setLoading(true);
    const { data } = await supabase.from('exam_attempts')
      .select('area, correct, total, score, total_score, subject')
      .eq('user_id', profileId);
    setRows(((data || []) as (Attempt & { subject?: string })[]).filter(a => !a.subject || a.subject === subject));
    setLoading(false);
  }, [profileId, subject]);
  useEffect(() => { load(); }, [load]);

  const stat = useMemo(() => {
    if (!rows.length) return null;
    const avg = Math.round(rows.reduce((s, a) => s + pctOf(a), 0) / rows.length);
    const m = new Map<string, { c: number; t: number }>();
    rows.forEach(a => { const k = a.area || '기타'; const e = m.get(k) || { c: 0, t: 0 }; e.c += a.correct; e.t += a.total; m.set(k, e); });
    const areas = [...m.entries()].map(([area, e]) => ({ area, pct: e.t ? Math.round((e.c / e.t) * 100) : 0 })).sort((x, y) => x.pct - y.pct);
    return { avg, weak: areas[0], strong: areas[areas.length - 1], areas };
  }, [rows]);

  if (loading) return <p className="text-micro text-neutral-500 py-3"><Loader2 size={14} className="animate-spin inline mr-1" /> 기출 기록 불러오는 중…</p>;
  if (!stat) return <p className="text-micro text-neutral-500 py-2 leading-relaxed">아직 채점한 기출 기록이 없어. <b>🏛️ 기출문제</b>에서 OMR 채점·기록을 저장하거나, 다른 방법으로 진단해봐.</p>;

  const level = pctToLevel(stat.avg);
  const note = `기출 평균 ${stat.avg}점${stat.weak ? ` · 약점 ${stat.weak.area}(${stat.weak.pct}%)` : ''}${stat.strong && stat.strong.area !== stat.weak?.area ? ` · 강점 ${stat.strong.area}(${stat.strong.pct}%)` : ''}`;
  return (
    <div>
      <div className="space-y-1.5">
        {stat.areas.map(a => (
          <div key={a.area} className="flex items-center gap-2 text-micro">
            <span className="w-14 shrink-0 font-bold text-neutral-600">{a.area}</span>
            <div className="flex-1 h-2 rounded-full bg-primary-100 overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${Math.max(3, a.pct)}%`, background: a.pct < 60 ? '#734db8' : '#734db8' }} />
            </div>
            <span className="w-9 text-right font-bold text-neutral-600">{a.pct}%</span>
          </div>
        ))}
      </div>
      <LevelResult level={level} note={note} onApply={() => onApply(level, Object.fromEntries(stat.areas.map(a => [a.area, { pct: a.pct }])), note)} />
    </div>
  );
}

// ② 토익/수능 + 영역별 자기평가 기반
const AREAS4 = ['문법', '독해', '논리', '어휘'];
const RATINGS: [number, string][] = [[0, '약함'], [1, '보통'], [2, '강함']];
function ScoreMethod({ onApply }: { onApply: (l: string, a: Areas, n: string) => void }) {
  const [toeic, setToeic] = useState('');
  const [suneung, setSuneung] = useState('');
  // 영역별 자기평가: 문법/독해/논리/어휘 각각 약함(0)/보통(1)/강함(2), 미평가는 -1
  const [areaRate, setAreaRate] = useState<Record<string, number>>({});
  const t = parseInt(toeic, 10);
  const g = parseInt(suneung, 10);
  const baseLevel = !isNaN(t) && t > 0 ? toeicToLevel(t) : !isNaN(g) && g >= 1 && g <= 9 ? suneungToLevel(g) : null;

  const rated = AREAS4.filter(a => areaRate[a] != null);
  // 영역 평균(0~2) → 레벨. 4영역 각각을 데이터로 남기려고 개별 저장.
  const areaLevel = rated.length
    ? (() => { const avg = rated.reduce((s, a) => s + areaRate[a], 0) / rated.length; return avg < 0.6 ? '노베이스' : avg < 1.1 ? '중하' : avg < 1.6 ? '중급' : '중상'; })()
    : null;

  // 최종: 두 신호(시험점수/영역평균)를 레벨 인덱스로 평균
  const idxs = [baseLevel, areaLevel].filter(Boolean).map(l => LEVELS.indexOf(l as string));
  const level = idxs.length ? LEVELS[Math.round(idxs.reduce((s, v) => s + v, 0) / idxs.length)] : null;

  const rateLabel = (v: number) => RATINGS.find(r => r[0] === v)?.[1] ?? '';

  return (
    <div className="space-y-2.5">
      <div className="flex gap-2">
        <div className="flex-1">
          <label className="block text-micro font-bold text-neutral-600 mb-1">토익 점수</label>
          <input value={toeic} onChange={e => setToeic(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="예: 720"
            className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper" />
        </div>
        <div className="flex-1">
          <label className="block text-micro font-bold text-neutral-600 mb-1">수능 영어 등급</label>
          <select value={suneung} onChange={e => setSuneung(e.target.value)}
            className="w-full border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper">
            <option value="">선택 안 함</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <option key={n} value={n}>{n}등급</option>)}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-micro font-bold text-neutral-600 mb-1.5">영역별 자기평가 <span className="text-micro font-medium text-neutral-500">(문법·독해·논리·어휘 각각)</span></label>
        <div className="space-y-1.5">
          {AREAS4.map(a => (
            <div key={a} className="flex items-center gap-2">
              <span className="w-9 shrink-0 text-micro font-bold text-neutral-600">{a}</span>
              <div className="inline-flex gap-1 p-0.5 rounded-lg bg-primary-100 border border-line">
                {RATINGS.map(([v, l]) => (
                  <button key={v} onClick={() => setAreaRate(s => ({ ...s, [a]: v }))}
                    className={`text-micro font-bold px-2.5 py-1 rounded-md ${areaRate[a] === v ? (v === 0 ? 'bg-paper text-primary-600 shadow-sm' : v === 2 ? 'bg-paper text-primary-800 shadow-sm' : 'bg-paper text-neutral-600 shadow-sm') : 'text-neutral-500'}`}>{l}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {level ? (
        <LevelResult level={level}
          note={`${!isNaN(t) && t > 0 ? `토익 ${t}점` : g ? `수능 ${g}등급` : '영역 자기평가'} 기준${rated.length ? ` · ${rated.map(a => `${a} ${rateLabel(areaRate[a])}`).join(', ')}` : ''}`}
          onApply={() => onApply(level!, Object.fromEntries(rated.map(a => [a, { label: rateLabel(areaRate[a]) }])), `${!isNaN(t) && t > 0 ? `토익 ${t}점` : g ? `수능 ${g}등급` : '영역 자기평가'} 기준`)} />
      ) : (
        <p className="text-micro text-neutral-500">토익·수능 또는 영역별 자기평가를 입력하면 추정 실력이 나와.</p>
      )}
    </div>
  );
}

// ③ 진단테스트(AI 생성 10문제)
type TestMode = 'general' | 'area' | 'weakness' | 'school';
function TestMethod({ subject, onApply }: { subject: Subject; onApply: (l: string, a: Areas, n: string) => void }) {
  const [phase, setPhase] = useState<'idle' | 'loading' | 'solving' | 'done'>('idle');
  const [mode, setMode] = useState<TestMode>('general');
  const [area, setArea] = useState('');
  const [school, setSchool] = useState('');
  const testAreas = subject === 'math' ? MATH_UNIT_NAMES : ['독해', '논리', '문법', '어휘'];
  const [qs, setQs] = useState<TestQ[]>([]);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [err, setErr] = useState('');
  // 오답노트 입력(문항별): 이유 / 몰랐던 구문·문장 / 모르는 단어
  const [wnote, setWnote] = useState<Record<number, { reason?: string; syntax?: string; words?: string }>>({});
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const applied = useRef(false);

  async function start() {
    if (mode === 'area' && !area) { setErr('영역을 골라줘.'); return; }
    if (mode === 'school' && !school.trim()) { setErr('학교를 입력해줘.'); return; }
    applied.current = false; setWnote({}); setNotesSaved(false);
    setPhase('loading'); setErr(''); setPicks({});
    const { data, error } = await supabase.functions.invoke('level-test', {
      body: { subject, mode, area: mode === 'area' ? area : '', school: mode === 'school' ? school.trim() : '' },
    });
    if (error || !data?.questions?.length) {
      let msg = '진단 문제 생성에 실패했어. 잠시 후 다시 시도해.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setErr(msg); setPhase('idle'); return;
    }
    setQs(data.questions as TestQ[]); setPhase('solving');
  }

  const result = useMemo(() => {
    if (phase !== 'done') return null;
    let correct = 0; const byArea = new Map<string, { c: number; t: number }>();
    qs.forEach((q, i) => {
      const ok = picks[i] === q.answer;
      if (ok) correct++;
      const k = q.area || '기타'; const e = byArea.get(k) || { c: 0, t: 0 }; e.t++; if (ok) e.c++; byArea.set(k, e);
    });
    const pct = Math.round((correct / qs.length) * 100);
    const areas = [...byArea.entries()].map(([area, e]) => ({ area, pct: e.t ? Math.round((e.c / e.t) * 100) : 0 })).sort((x, y) => x.pct - y.pct);
    return { correct, pct, level: pctToLevel(pct), areas };
  }, [phase, qs, picks]);

  // 무조건 1번 보면 개인화 데이터(진단결과) 자동 저장
  useEffect(() => {
    if (phase === 'done' && result && !applied.current) {
      applied.current = true;
      onApply(result.level, Object.fromEntries(result.areas.map(a => [a.area, { pct: a.pct }])), `진단테스트 ${result.pct}점 기준`);
    }
  }, [phase, result, onApply]);

  // 틀린 문항 목록
  const wrongList = qs.map((q, i) => ({ q, i })).filter(({ q, i }) => picks[i] && picks[i] !== q.answer);
  async function saveNotes() {
    if (savingNotes || !wrongList.length) return;
    setSavingNotes(true);
    const rows = wrongList.map(({ q, i }) => {
      const inp = wnote[i] || {};
      const problem_text = [
        `[진단테스트 · ${q.area || '기타'}]`,
        q.passage?.trim(), q.question.trim(),
        q.choices.map(c => `${c.label} ${c.text}`).join('\n'),
        `— 내 답: ${picks[i]} / 정답: ${q.answer}`,
        inp.reason?.trim() ? `— 오답 이유: ${inp.reason.trim()}` : '',
        inp.syntax?.trim() ? `— 몰랐던 구문/해석: ${inp.syntax.trim()}` : '',
        inp.words?.trim() ? `— 모르는 단어: ${inp.words.trim()}` : '',
      ].filter(Boolean).join('\n');
      return { subject: 'english', area: q.area || '독해', topic: '', source: '진단테스트', source_page: '', problem_text, image_url: null, image_urls: [], fields: {}, causes: [], one_line: (q.explanation || '').slice(0, 500) };
    });
    const { error } = await supabase.from('notes').insert(rows);
    setSavingNotes(false);
    if (!error) setNotesSaved(true);
  }

  if (phase === 'idle') {
    const MODES: [TestMode, string, string][] = [
      ['general', '🎯 종합', '전 영역 섞어서'],
      ['area', '📚 영역별', '한 영역만 집중'],
      ['weakness', '⚠️ 약점', '내 오답 기반 공략'],
      ['school', '🏫 학교별', '지망교 기출 스타일'],
    ];
    return (
      <div>
        <p className="text-micro text-neutral-500 mb-2 leading-relaxed">AI가 즉석에서 진단 문제를 내줘. <b>축</b>을 골라 — 종합/영역별/약점/학교별로 다르게 진단해.</p>
        <div className="grid grid-cols-2 gap-1.5 mb-2">
          {MODES.map(([m, l, d]) => (
            <button key={m} onClick={() => { setMode(m); setErr(''); }}
              className={`text-left rounded-lg border px-2.5 py-1.5 transition-colors ${mode === m ? 'border-primary-500 bg-primary-100' : 'border-line bg-paper hover:border-primary-200'}`}>
              <div className={`text-micro font-bold ${mode === m ? 'text-primary-800' : 'text-neutral-600'}`}>{l}</div>
              <div className="text-micro text-neutral-500">{d}</div>
            </button>
          ))}
        </div>

        {mode === 'area' && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {testAreas.map(a => (
              <button key={a} onClick={() => setArea(area === a ? '' : a)}
                className={`text-micro font-semibold px-2.5 py-1 rounded-full border ${area === a ? 'border-primary-500 bg-primary-100 text-primary-800' : 'border-line bg-paper text-neutral-600'}`}>{a}</button>
            ))}
          </div>
        )}
        {mode === 'school' && (
          <input value={school} onChange={e => setSchool(e.target.value)} placeholder="지망 학교 (예: 한양대)"
            className="w-full mb-2 border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500" />
        )}
        {mode === 'weakness' && <p className="text-micro text-neutral-500 mb-2">📝 내가 그동안 틀린 오답(원인·영역)을 분석해 약점을 집중 출제해.</p>}

        <button onClick={start}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 text-white px-3 py-1.5 text-caption font-bold hover:bg-primary-600">
          <FlaskConical size={14} /> {mode === 'general' ? '종합' : mode === 'area' ? (area || '영역') : mode === 'weakness' ? '약점' : '학교별'} 진단 시작
        </button>
        {err && <p className="text-micro text-danger mt-1.5">{err}</p>}
      </div>
    );
  }
  if (phase === 'loading') {
    return <p className="text-micro text-neutral-500 py-3"><Loader2 size={14} className="animate-spin inline mr-1" /> AI가 진단 문제 10개 만드는 중… (20~40초)</p>;
  }

  const allAnswered = qs.every((_, i) => picks[i]);
  return (
    <div>
      {phase === 'solving' && <ProblemTimer count={qs.length} />}
      <ProblemScribble>
      <div className="space-y-3">
        {qs.map((q, i) => {
          const graded = phase === 'done';
          // 독해 꼬리문제: 같은 지문은 위 문항에서 한 번만 보여주고 이어지는 문항엔 생략
          const showPassage = !!q.passage && q.passage !== qs[i - 1]?.passage;
          return (
            <div key={i} className="rounded-lg border border-line bg-paper p-3" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-micro font-bold text-white bg-primary-600 rounded px-1.5 py-0.5" style={{ fontFamily: 'inherit' }}>{q.area || '기타'}</span>
                <span className="text-micro font-bold text-neutral-500">{i + 1} / {qs.length}</span>
              </div>
              {showPassage && (
                <div className="mb-2 bg-neutral-50 rounded-lg p-3 border border-primary-100">
                  <p className="text-body text-neutral-800 whitespace-pre-wrap leading-[1.7]">{q.passage}</p>
                  <p className="mt-2 pt-2 border-t border-primary-100 text-micro text-neutral-600">출처 · {q.source || '창작 지문'}</p>
                </div>
              )}
              <p className="text-body text-neutral-800 whitespace-pre-wrap leading-[1.7] mb-2 font-semibold">{q.question}</p>
              <div className="space-y-1">
                {q.choices.map(c => {
                  const on = picks[i] === c.label;
                  const isAns = graded && c.label === q.answer;
                  const isWrongPick = graded && on && c.label !== q.answer;
                  return (
                    <button key={c.label} disabled={graded}
                      onClick={() => setPicks(p => ({ ...p, [i]: c.label }))}
                      className={`w-full text-left flex gap-1.5 rounded-lg border px-2 py-1.5 text-caption transition-colors ${
                        isAns ? 'border-primary-600 bg-primary-100 text-primary-800 font-bold'
                        : isWrongPick ? 'border-danger/30 bg-danger-soft text-danger'
                        : on ? 'border-primary-500 bg-neutral-50 text-neutral-800'
                        : 'border-line bg-paper text-neutral-600 hover:border-primary-200'}`}>
                      <span className="shrink-0 font-bold">{c.label}</span>
                      <span className="whitespace-pre-wrap">{c.text}</span>
                    </button>
                  );
                })}
              </div>
              {graded && q.explanation && (
                <p className="text-micro text-neutral-600 mt-1.5 leading-relaxed bg-primary-100 rounded p-2 border border-line"><b className="text-primary-800">해설</b> · {q.explanation}</p>
              )}
            </div>
          );
        })}
      </div>
      </ProblemScribble>

      {phase === 'solving' && (
        <button onClick={() => setPhase('done')} disabled={!allAnswered}
          className="w-full mt-3 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 disabled:opacity-50">
          {allAnswered ? '제출하고 결과 보기' : `아직 ${qs.filter((_, i) => !picks[i]).length}문제 남았어`}
        </button>
      )}

      {phase === 'done' && result && (
        <div className="mt-3">
          <div className="rounded-xl border border-primary-200 bg-primary-100 p-3">
            <p className="text-caption font-extrabold text-primary-800">{result.correct} / {qs.length} 맞음 · {result.pct}점 <span className="text-micro font-bold text-neutral-600">· 추정 실력 {result.level}</span></p>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {result.areas.map(a => (
                <span key={a.area} className="text-micro font-semibold rounded-full px-2 py-0.5 border" style={{ color: a.pct < 60 ? '#734db8' : '#734db8', borderColor: a.pct < 60 ? '#e0d5f3' : '#e0d5f3', background: a.pct < 60 ? '#f1ecfa' : '#fff' }}>
                  {a.area} {a.pct}%
                </span>
              ))}
            </div>
            <p className="text-micro text-primary-800 mt-1.5 inline-flex items-center gap-1"><CheckCircle2 size={12} /> 진단 결과·영역별 데이터를 대시보드에 저장했어.</p>
          </div>

          {/* 틀린 문제 오답노트 정리 (컴팩트) */}
          {wrongList.length > 0 && (
            <div className="mt-3 rounded-xl border border-primary-200 bg-primary-100 p-3">
              <p className="text-caption font-extrabold text-primary-600 mb-2">📕 틀린 {wrongList.length}문제 오답노트 정리 <span className="text-micro font-medium text-primary-700">간단히 채우고 저장하면 오답노트로 넘어가</span></p>
              <div className="space-y-2.5">
                {wrongList.map(({ q, i }) => {
                  const inp = wnote[i] || {};
                  const set = (patch: Partial<{ reason: string; syntax: string; words: string }>) => setWnote(w => ({ ...w, [i]: { ...w[i], ...patch } }));
                  return (
                    <div key={i} className="rounded-lg border border-primary-100 bg-paper p-2.5">
                      <p className="text-micro text-neutral-600 mb-1.5"><b className="text-primary-600">{q.area}</b> · 내 답 {picks[i]} / 정답 {q.answer} — {q.question.slice(0, 46)}{q.question.length > 46 ? '…' : ''}</p>
                      <div className="space-y-1">
                        <input disabled={notesSaved} value={inp.reason || ''} onChange={e => set({ reason: e.target.value })} placeholder="오답 고른 이유 (간단히)" className="w-full border border-line rounded-md px-2 py-1.5 text-micro outline-none focus:border-primary-400 bg-paper disabled:bg-neutral-50" />
                        <input disabled={notesSaved} value={inp.syntax || ''} onChange={e => set({ syntax: e.target.value })} placeholder="몰랐던 구문 / 해석 안 된 문장" className="w-full border border-line rounded-md px-2 py-1.5 text-micro outline-none focus:border-primary-400 bg-paper disabled:bg-neutral-50" />
                        <input disabled={notesSaved} value={inp.words || ''} onChange={e => set({ words: e.target.value })} placeholder="모르는 단어 (쉼표로 구분)" className="w-full border border-line rounded-md px-2 py-1.5 text-micro outline-none focus:border-primary-400 bg-paper disabled:bg-neutral-50" />
                      </div>
                    </div>
                  );
                })}
              </div>
              {notesSaved ? (
                <p className="mt-2 text-micro font-bold text-primary-800 inline-flex items-center gap-1"><BookmarkCheck size={13} /> 오답노트에 저장했어 · 오답노트 탭에서 수정할 수 있어</p>
              ) : (
                <button onClick={saveNotes} disabled={savingNotes}
                  className="mt-2 w-full py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 disabled:opacity-60 inline-flex items-center justify-center gap-1.5">
                  {savingNotes ? <Loader2 size={14} className="animate-spin" /> : <BookmarkCheck size={14} />} 오답노트에 저장
                </button>
              )}
            </div>
          )}

          <button onClick={start} className="mt-2 text-micro font-bold text-neutral-500 hover:text-primary-800">🔄 다시 진단</button>
        </div>
      )}
    </div>
  );
}
