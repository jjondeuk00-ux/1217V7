import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ArrowRight, Loader2, Check, X, Sparkles, Quote } from 'lucide-react';

// 로그인 전 '무료 레벨테스트 체험' — 비로그인으로 진단 문제를 풀고(level-test는 anon 호출 가능),
// 영역별 약점 + 개선 포인트를 보여준 뒤, 꼬집 AI 코칭 실제 사례(닉네임 가림)로 넘겨 가입 유도.

type Q = { area: string; passage?: string; source?: string; question: string; choices: { label: string; text: string }[]; answer: string; explanation: string };

const AREAS = ['독해', '논리', '문법', '어휘'] as const;
const TIP: Record<string, string> = {
  독해: '지문의 방향 전환 신호(however·but·in fact)를 먼저 잡고, 선지를 지문보다 넓게 해석하지 않기.',
  논리: '빈칸 앞뒤의 논리 방향(대비·인과)과 연결어 단서부터 확인하기.',
  문법: '주어-동사 수일치·병렬·관계사 같은 빈출 포인트를 문장 구조로 먼저 점검하기.',
  어휘: '외운 뜻으로만 보지 말고, 문맥상 의미와 동급 유의어 함정을 구분하기.',
};

// 꼬집 AI 코칭 실제 사례(닉네임 가림) — 함정 해부·사고교정 결과를 보여주는 소셜 프루프
const CASES = [
  { who: 'ㄱ**님', area: '독해', wrong: '필자 태도 문제에서 ④를 고름', coach: '④에 끌린 건 지문 한 문장만 보고 감정을 단정한 ‘성급한 일반화’예요. 필자 태도는 글 전체 톤에서 나와요 — 마지막 단락의 평가 어휘부터 보면 ②가 보여요.' },
  { who: '익명의 편입생', area: '논리', wrong: '빈칸 추론에서 반대 방향 선지를 고름', coach: '빈칸 앞 however를 놓쳐서 방향을 반대로 잡았어요. 연결어가 방향을 트는 순간을 표시하는 습관만 들이면 이 함정은 사라져요.' },
  { who: 'ㅇ**님', area: '어휘', wrong: '문맥상 동의어에서 사전 1번 뜻을 고름', coach: '외운 첫 번째 뜻으로 바로 골랐네요. 이 문항은 문맥상 2차 의미를 물어요 — 앞뒤 문장에서 단어가 ‘어떻게 쓰였는지’를 먼저 보세요.' },
];

export function DemoTest({ onSignup }: { onSignup: () => void }) {
  const [phase, setPhase] = useState<'loading' | 'quiz' | 'result' | 'showcase'>('loading');
  const [qs, setQs] = useState<Q[]>([]);
  const [ans, setAns] = useState<Record<number, string>>({});
  const [err, setErr] = useState('');
  const [cases, setCases] = useState(CASES); // 검수된 실제 코칭 사례(coaching_showcase)로 교체, 없으면 기본값

  useEffect(() => { void load(); /* eslint-disable-next-line */ }, []);
  useEffect(() => {
    supabase.from('coaching_showcase').select('area, nickname, wrong, coach').eq('active', true).order('sort').limit(5)
      .then(({ data }) => {
        const rows = (data as { area: string; nickname: string; wrong: string; coach: string }[] | null) || [];
        if (rows.length) setCases(rows.map(r => ({ who: r.nickname, area: r.area, wrong: r.wrong, coach: r.coach })));
      }, () => { /* 실패 시 기본 사례 유지 */ });
  }, []);

  async function load() {
    setPhase('loading'); setErr('');
    // 미리 생성해 둔 문제 풀에서 즉시 로드(AI 생성 대기 없음)
    const { data, error } = await supabase.from('demo_questions')
      .select('area, passage, question, choices, answer, explanation').eq('active', true).limit(60);
    const all = ((data as Q[]) || []).slice();
    if (error || all.length === 0) { setErr('문제를 불러오지 못했어요. 잠시 후 다시 시도해주세요.'); return; }
    // 방문마다 순서 섞기
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[all[i], all[j]] = [all[j], all[i]]; }
    // 영역 균형: 영역별 최대 2문항씩 → 약점 진단에 충분
    const picked: Q[] = [];
    for (const a of AREAS) picked.push(...all.filter(q => q.area === a).slice(0, 2));
    const final = (picked.length >= 4 ? picked : all).slice(0, 8);
    setQs(final); setAns({}); setPhase('quiz');
  }

  const graded = useMemo(() => {
    const per: Record<string, { correct: number; total: number }> = {};
    let correct = 0;
    qs.forEach((q, i) => {
      const a = q.area || '기타';
      per[a] = per[a] || { correct: 0, total: 0 };
      per[a].total += 1;
      if (ans[i] && ans[i] === q.answer) { per[a].correct += 1; correct += 1; }
    });
    const areas = Object.entries(per).map(([area, v]) => ({ area, ...v, rate: v.total ? v.correct / v.total : 0 }));
    const weak = [...areas].sort((x, y) => x.rate - y.rate)[0];
    return { per, correct, total: qs.length, pct: qs.length ? Math.round((correct / qs.length) * 100) : 0, areas, weak };
  }, [qs, ans]);

  const allAnswered = qs.length > 0 && qs.every((_, i) => ans[i]);

  // ── 로딩 ──
  if (phase === 'loading') {
    return (
      <div className="max-w-[560px] mx-auto px-5 py-20 text-center">
        <Loader2 size={28} className="animate-spin text-primary-800 mx-auto mb-3" />
        <p className="text-body font-bold text-neutral-800">진단 문제 준비 중…</p>
        <p className="text-micro text-neutral-500 mt-1">편입영어 독해·논리·문법·어휘를 섞어 출제해요</p>
        {err && (
          <div className="mt-4">
            <p className="text-caption text-red-500 mb-2">{err}</p>
            <button onClick={load} className="text-caption font-bold text-primary-800 underline">다시 시도</button>
          </div>
        )}
      </div>
    );
  }

  // ── 퀴즈 ──
  if (phase === 'quiz') {
    return (
      <div className="max-w-[560px] mx-auto px-5 py-6">
        <div className="text-center mb-5">
          <span className="inline-flex items-center gap-1 text-micro font-bold text-primary-800 bg-success-soft rounded-full px-3 py-1"><Sparkles size={13} /> 무료 진단 · {qs.length}문항</span>
          <p className="text-caption text-neutral-600 mt-2">편하게 풀어봐요. 로그인 없이 바로 결과를 볼 수 있어요.</p>
        </div>
        <div className="space-y-3">
          {qs.map((q, i) => (
            <div key={i} className="bg-paper border border-line rounded-2xl p-4">
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-micro font-bold text-primary-800 bg-success-soft rounded-full px-2 py-0.5">{q.area}</span>
                <span className="text-micro text-neutral-500">Q{i + 1}</span>
              </div>
              {q.passage && (
                <div className="mb-2">
                  <p className="text-caption leading-[1.75] text-neutral-800 whitespace-pre-wrap" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>{q.passage}</p>
                  <p className="mt-1.5 text-micro text-neutral-500">출처 · {q.source || '창작 지문'}</p>
                </div>
              )}
              <p className="text-body font-semibold text-neutral-800 mb-2 whitespace-pre-wrap">{q.question}</p>
              <div className="space-y-1.5">
                {q.choices?.map(c => {
                  const on = ans[i] === c.label;
                  return (
                    <button key={c.label} onClick={() => setAns(p => ({ ...p, [i]: c.label }))}
                      className={`w-full text-left flex gap-2 text-caption rounded-xl border px-3 py-2 transition-colors ${on ? 'border-primary-600 bg-success-soft text-primary-800 font-semibold' : 'border-line text-neutral-600 hover:border-primary-200'}`}>
                      <span className="shrink-0">{c.label}</span><span>{c.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <button
          onClick={() => setPhase('result')} disabled={!allAnswered}
          className="w-full mt-4 inline-flex items-center justify-center gap-2 text-section font-bold py-3.5 rounded-2xl bg-primary-600 text-white disabled:opacity-50 hover:bg-primary-600 transition-colors"
        >
          {allAnswered ? <>진단 결과 보기 <ArrowRight size={17} /></> : `${Object.keys(ans).length}/${qs.length} — 다 풀면 결과가 나와요`}
        </button>
      </div>
    );
  }

  // ── 결과 ──
  if (phase === 'result') {
    return (
      <div className="max-w-[560px] mx-auto px-5 py-8">
        <p className="text-center text-caption font-bold text-neutral-500">진단 결과</p>
        <p className="text-center text-hero font-black text-primary-800 leading-tight">{graded.pct}점</p>
        <p className="text-center text-micro text-neutral-500 mb-5">{graded.total}문항 중 {graded.correct}개 정답</p>

        <div className="bg-paper border border-line rounded-2xl p-4 mb-3">
          <p className="text-caption font-bold text-neutral-800 mb-2.5">영역별 정답률</p>
          <div className="space-y-2">
            {graded.areas.map(a => (
              <div key={a.area} className="flex items-center gap-2">
                <span className="text-micro text-neutral-600 w-9 shrink-0">{a.area}</span>
                <div className="flex-1 h-2.5 rounded-full bg-primary-100 overflow-hidden">
                  <div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.round(a.rate * 100)}%` }} />
                </div>
                <span className="text-micro text-neutral-500 w-12 text-right shrink-0">{a.correct}/{a.total}</span>
              </div>
            ))}
          </div>
        </div>

        {graded.weak && (
          <div className="bg-primary-100 border border-primary-100 rounded-2xl p-4 mb-5">
            <p className="text-caption font-bold text-neutral-800 mb-1">가장 약한 영역 · {graded.weak.area}</p>
            <p className="text-caption text-neutral-800 leading-relaxed">{TIP[graded.weak.area] || '틀린 유형의 사고 과정을 되짚어 같은 실수를 반복하지 않는 게 핵심이에요.'}</p>
          </div>
        )}

        <button onClick={() => setPhase('showcase')} className="w-full inline-flex items-center justify-center gap-2 text-section font-bold py-3.5 rounded-2xl bg-primary-600 text-white hover:bg-primary-600 transition-colors">
          꼬집이 어떻게 코칭하는지 보기 <ArrowRight size={17} />
        </button>
        <p className="text-micro text-neutral-500 text-center mt-2">내 오답으로 받으면 훨씬 정확해져요</p>
      </div>
    );
  }

  // ── 코칭 사례 쇼케이스 ──
  return (
    <div className="max-w-[560px] mx-auto px-5 py-8">
      <p className="text-center text-screen font-black text-primary-800 tracking-tight leading-tight">틀린 문제를 던지면<br />꼬집은 이렇게 코칭해요</p>
      <p className="text-center text-caption text-neutral-600 mt-2 mb-5">정답이 아니라 ‘왜 그 오답에 끌렸는지’를 짚어줘요</p>

      <div className="space-y-3">
        {cases.map((c, i) => (
          <div key={i} className="bg-paper border border-line rounded-2xl p-4">
            <div className="flex items-center gap-1.5 mb-2">
              <span className="text-micro font-bold text-primary-800 bg-success-soft rounded-full px-2 py-0.5">{c.area}</span>
              <span className="text-micro text-neutral-500">{c.who}의 오답</span>
            </div>
            <p className="text-caption text-neutral-500 mb-2 inline-flex items-center gap-1"><X size={13} className="text-red-400" /> {c.wrong}</p>
            <div className="flex gap-2 rounded-xl bg-success-soft border border-primary-200 p-2.5">
              <Quote size={14} className="text-primary-800 shrink-0 mt-0.5" />
              <p className="text-caption text-neutral-800 leading-relaxed">{c.coach}</p>
            </div>
          </div>
        ))}
      </div>

      <button onClick={onSignup} className="w-full mt-6 inline-flex items-center justify-center gap-2 text-section font-bold py-4 rounded-2xl bg-primary-600 text-white hover:bg-primary-600 transition-colors shadow-[0_10px_24px_-10px_rgba(13,92,70,0.5)]">
        <Check size={18} /> 내 오답으로 코칭 받기 (무료 시작)
      </button>
      <p className="text-micro text-neutral-500 text-center mt-2">30초 가입이면 바로 시작돼요</p>
    </div>
  );
}
