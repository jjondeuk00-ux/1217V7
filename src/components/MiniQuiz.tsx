import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Loader2, RotateCcw, Check } from 'lucide-react';
import { ProblemScribble } from '@/components/ProblemScribble';
import { ProblemTimer } from '@/components/ProblemTimer';

const kstDate = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

// 홈 오늘의 편입퀴즈: 구문해석·문법·편입단어·논리 섞은 7문제(하루 고정, 매일 새로).
//  · 구문해석(type:'input')은 객관식이 아니라 직접 해석을 쓰고 모범 해석과 대조해 자가 채점.
interface Q { area?: string; type?: 'input' | 'mcq'; passage?: string; question: string; choices: { label: string; text: string }[]; answer: string; explanation?: string; source?: string; sourceUrl?: string }
const isInput = (q: Q) => q.type === 'input' || q.area === '구문해석';
// 퀴즈 영역명을 오답노트 영역으로 매핑
function noteArea(a?: string) {
  if (a === '편입단어') return '어휘';
  if (a === '구문해석') return '독해';
  return a || '독해';
}

export function MiniQuiz() {
  const { profile } = useAuth();
  const [qs, setQs] = useState<Q[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<Record<number, string>>({}); // mcq: 선택 라벨 / input: 'correct'|'wrong'
  const [done, setDone] = useState(false);
  const [myText, setMyText] = useState(''); // 구문해석 직접 입력
  const [revealed, setRevealed] = useState(false);
  const [savedWrong, setSavedWrong] = useState<Record<number, boolean>>({}); // 오답노트 저장 완료 표시
  const [restored, setRestored] = useState(false);

  // 저장된 진행 복원: 이미 푼 문제는 유지, 안 푼 첫 문제부터 이어 풀기 (매번 처음부터 다시 안 나오게)
  useEffect(() => {
    if (restored || !profile?.id || !qs.length) return;
    supabase.from('daily_quiz_progress').select('answers').eq('user_id', profile.id).eq('quiz_date', kstDate()).maybeSingle()
      .then(({ data }) => {
        const saved = (data?.answers ?? {}) as Record<number, string>;
        if (Object.keys(saved).length) {
          setPicks(saved);
          const firstUnanswered = qs.findIndex((_, k) => saved[k] == null);
          if (firstUnanswered === -1) setDone(true); else setI(firstUnanswered);
          const sw: Record<number, boolean> = {};
          qs.forEach((q, k) => { if (saved[k] != null && (isInput(q) ? saved[k] === 'wrong' : saved[k] !== q.answer)) sw[k] = true; });
          setSavedWrong(sw);
        }
        setRestored(true);
      });
  }, [profile?.id, qs, restored]);

  // 답을 고르면 즉시 진행 저장(맞은 문제도 기록되어 다시 안 나옴)
  function record(k: number, val: string) {
    setPicks(prev => {
      const next = { ...prev, [k]: val };
      if (profile?.id) supabase.from('daily_quiz_progress').upsert({ user_id: profile.id, quiz_date: kstDate(), answers: next, updated_at: new Date().toISOString() }).then(() => {});
      return next;
    });
  }

  // 틀린 문제를 오답노트(notes)에 자동 등록 (문제당 1회)
  async function saveWrong(k: number, q: Q, myAnswer: string) {
    if (savedWrong[k]) return;
    setSavedWrong(s => ({ ...s, [k]: true }));
    const input = isInput(q);
    const choicesText = (q.choices || []).map(c => `${c.label} ${c.text}`).join('\n');
    const problem_text = [
      `[오늘의 편입퀴즈 · ${q.area || '문제'}]`,
      q.passage?.trim(),
      q.question.trim(),
      input ? '' : choicesText,
      input ? `— 내 해석: ${myAnswer?.trim() || '(미작성)'}\n— 모범 해석: ${q.answer}` : `— 내 답: ${myAnswer} / 정답: ${q.answer}`,
    ].filter(Boolean).join('\n\n');
    const { error } = await supabase.from('notes').insert({
      subject: 'english', area: noteArea(q.area), topic: '',
      source: '오늘의 편입퀴즈', source_page: '',
      problem_text, image_url: null, image_urls: [], fields: {},
      causes: [], one_line: (q.explanation || '').slice(0, 500),
    });
    if (error) setSavedWrong(s => ({ ...s, [k]: false })); // 실패 시 재시도 가능
  }

  useEffect(() => {
    supabase.functions.invoke('daily-quiz', { body: {} }).then(({ data, error }) => {
      setLoading(false);
      if (error || !data?.questions?.length) { setErr('퀴즈를 불러오지 못했어. 잠시 후 다시.'); return; }
      setQs(data.questions as Q[]);
    });
  }, []);
  useEffect(() => { setMyText(''); setRevealed(false); }, [i]);

  if (loading) return (
    <div className="rounded-3xl border border-line bg-paper p-5 shadow-sm">
      <p className="text-caption font-extrabold text-neutral-800 mb-2">오늘의 편입퀴즈</p>
      <p className="text-micro text-neutral-500 inline-flex items-center gap-1.5"><Loader2 size={14} className="animate-spin" /> 오늘의 문제 준비 중…</p>
    </div>
  );
  if (err || !qs.length) return (
    <div className="rounded-3xl border border-line bg-paper p-5 shadow-sm">
      <p className="text-caption font-extrabold text-neutral-800 mb-1">오늘의 편입퀴즈</p>
      <p className="text-micro text-danger">{err || '오늘 퀴즈가 아직 없어.'}</p>
    </div>
  );

  const correct = qs.filter((q, k) => isInput(q) ? picks[k] === 'correct' : picks[k] === q.answer).length;
  const cur = qs[i];
  const picked = picks[i];
  const graded = picked != null;
  const curInput = isInput(cur);

  return (
    <div className="rounded-3xl border border-line bg-paper p-5 shadow-sm">
      <div className="flex items-baseline justify-between mb-2.5">
        <p className="text-caption font-extrabold text-neutral-800">오늘의 편입퀴즈 <span className="text-micro font-medium text-neutral-500">섞어서 {qs.length}문제</span></p>
        {!done && <span className="text-micro font-bold text-neutral-500">{i + 1} / {qs.length}</span>}
      </div>
      {!done && <ProblemTimer count={qs.length} />}

      {done ? (
        <div className="text-center py-2">
          <p className="text-section font-extrabold text-primary-800">{correct} / {qs.length} 정답</p>
          <div className="mt-3 space-y-1.5 text-left">
            {qs.map((q, k) => (
              <div key={k} className="rounded-lg border border-line bg-neutral-50 px-2.5 py-1.5">
                <p className="text-micro"><span className="font-bold text-neutral-600">{q.area || '문제'}</span> · {(isInput(q) ? picks[k] === 'correct' : picks[k] === q.answer) ? <span className="text-primary-800 font-bold">정답</span> : <span className="text-danger font-bold">{picks[k] ? '오답' : '미응답'}</span>} <span className="text-neutral-500">({isInput(q) ? '모범: ' : '정답 '}{q.answer.length > 30 ? q.answer.slice(0, 30) + '…' : q.answer})</span></p>
              </div>
            ))}
          </div>
          <button onClick={() => { setI(0); setPicks({}); setDone(false); setSavedWrong({}); if (profile?.id) supabase.from('daily_quiz_progress').delete().eq('user_id', profile.id).eq('quiz_date', kstDate()); }} className="mt-3 inline-flex items-center gap-1 text-micro font-bold text-primary-800 hover:text-primary-800"><RotateCcw size={13} /> 다시 풀기</button>
          <p className="text-micro text-neutral-500 mt-2">푼 문제는 저장돼서 다음에 안 나와요 · 내일 새로운 7문제로 바뀌어요.</p>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1.5 mb-1.5">
            <span className="text-micro font-bold text-white bg-primary-600 rounded px-1.5 py-0.5">{cur.area || '문제'}</span>
          </div>
          <ProblemScribble>
          <div style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
            {cur.passage && <p className="text-caption text-neutral-800 whitespace-pre-wrap leading-[1.7] mb-2 bg-neutral-50 rounded-lg p-3 border border-primary-100">{cur.passage}</p>}
            {cur.source && (
              <p className="text-micro text-neutral-500 mb-2" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
                출처 · {cur.sourceUrl
                  ? <a href={cur.sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-neutral-500">{cur.source}</a>
                  : cur.source}
              </p>
            )}
            <p className="text-body text-neutral-800 whitespace-pre-wrap leading-[1.7] mb-2 font-semibold">{cur.question}</p>
            {curInput ? (
              // 구문해석: 직접 입력 → 모범 해석과 대조 자가채점
              <div>
                <textarea value={myText} onChange={e => setMyText(e.target.value)} disabled={revealed} rows={3}
                  placeholder="이 문장을 직접 해석해서 써보세요" className="w-full border border-line rounded-lg px-2.5 py-2 text-caption outline-none focus:border-primary-500 resize-y bg-paper disabled:bg-neutral-50" style={{ fontFamily: "'Noto Sans KR', sans-serif" }} />
                {!revealed ? (
                  <button onClick={() => setRevealed(true)} disabled={!myText.trim()}
                    className="mt-2 w-full py-2 rounded-lg bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 disabled:opacity-50">모범 해석 확인</button>
                ) : (
                  <div className="mt-2 rounded-lg border border-primary-200 bg-primary-100 p-2.5" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
                    <p className="text-micro font-bold text-primary-800 mb-0.5">모범 해석</p>
                    <p className="text-caption text-neutral-800 leading-relaxed whitespace-pre-wrap">{cur.answer}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {cur.choices.map(c => {
                  const on = picked === c.label;
                  const isAns = graded && c.label === cur.answer;
                  const isWrong = graded && on && c.label !== cur.answer;
                  return (
                    <button key={c.label} disabled={graded} onClick={() => { record(i, c.label); if (c.label !== cur.answer) saveWrong(i, cur, c.label); }}
                      className={`w-full text-left flex gap-1.5 rounded-lg border px-2.5 py-2 text-caption transition-colors ${
                        isAns ? 'border-primary-600 bg-primary-100 text-primary-800 font-bold'
                        : isWrong ? 'border-danger/30 bg-danger-soft text-danger'
                        : on ? 'border-primary-500 bg-neutral-50'
                        : 'border-line bg-paper text-neutral-600 hover:border-primary-200'}`}>
                      <span className="shrink-0 font-bold">{c.label}</span>
                      <span className="whitespace-pre-wrap">{c.text}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          </ProblemScribble>
          {(graded || (curInput && revealed)) && cur.explanation && (
            <p className="text-micro text-neutral-600 mt-2 leading-relaxed bg-primary-100 rounded-lg p-2 border border-line"><b className="text-primary-800">해설</b> · {cur.explanation}</p>
          )}
          {savedWrong[i] && (
            <p className="text-micro font-bold text-primary-800 mt-1.5 inline-flex items-center gap-1"><Check size={12} /> 틀린 문제를 오답노트에 담았어요</p>
          )}
          {/* 구문해석: 모범 해석 본 뒤 자가 채점 */}
          {curInput && revealed && !graded && (
            <div className="flex gap-2 mt-2">
              <button onClick={() => { record(i, 'wrong'); saveWrong(i, cur, myText); }} className="flex-1 py-2 rounded-lg border border-danger-soft bg-danger-soft text-danger text-caption font-bold hover:bg-danger-soft">틀렸어</button>
              <button onClick={() => record(i, 'correct')} className="flex-1 py-2 rounded-lg bg-primary-600 text-white text-caption font-bold hover:bg-primary-600">맞았어</button>
            </div>
          )}
          {graded && (
            <button onClick={() => { if (i + 1 >= qs.length) setDone(true); else setI(i + 1); }}
              className="w-full mt-3 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 inline-flex items-center justify-center gap-1">
              {i + 1 >= qs.length ? <><Check size={15} /> 결과 보기</> : '다음 문제'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
