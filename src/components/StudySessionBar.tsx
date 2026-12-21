import { useEffect, useRef, useState } from 'react';
import { Play, Square, Check, SkipForward } from 'lucide-react';
import { logStudy } from '@/lib/studyLog';

// 학습 시간 측정 바. 각 학습 기능 상단에 두면 완료 시 study_logs에 시간·내용을 기록한다.
//  · mode='timer'    : 카운트다운(설정 시간만큼 재고 복습). 문법·공식.
//  · mode='stopwatch': 카운트업. 구문.
//  · mode='pomodoro' : 뽀모도로(집중 25분 → 휴식 5분, 4회마다 15분 장휴식) 자동 순환. 단어.
//  · 벽시계 기반이라 앱을 나가도 계속 측정된다.
const MIN_OPTS = [10, 20, 30, 50];
const POMO_FOCUS_MIN = 25;
const POMO_SHORT_BREAK_MIN = 5;
const POMO_LONG_BREAK_MIN = 15;
const POMO_CYCLES = 4;

export function StudySessionBar({ activity, mode = 'stopwatch', defaultMin = 20, getDetail }: {
  activity: string; mode?: 'timer' | 'stopwatch' | 'pomodoro'; defaultMin?: number; getDetail?: () => string;
}) {
  const isTimer = mode === 'timer';
  const isPomo = mode === 'pomodoro';
  const [durationMin, setDurationMin] = useState(defaultMin);
  const [running, setRunning] = useState(false);
  const [anchor, setAnchor] = useState<number | null>(null); // ms: 스톱워치=시작시각, 타이머/뽀모도로=종료시각
  const [now, setNow] = useState(() => Date.now());
  const [justSaved, setJustSaved] = useState(false);
  const [pomoPhase, setPomoPhase] = useState<'focus' | 'break'>('focus');
  const [pomoCycle, setPomoCycle] = useState(0); // 이번 세트에서 끝낸 집중 횟수(0~3, 4번째에 장휴식)

  const ref = useRef({ running, anchor, durationMin, isTimer, isPomo, activity, pomoPhase, pomoCycle });
  ref.current = { running, anchor, durationMin, isTimer, isPomo, activity, pomoPhase, pomoCycle };
  const getDetailRef = useRef(getDetail); getDetailRef.current = getDetail;

  const countdown = ref.current.isTimer || ref.current.isPomo;
  const elapsedOf = (nowMs: number) => {
    const a = ref.current.anchor; if (a == null) return 0;
    return countdown
      ? Math.min(ref.current.durationMin * 60, Math.max(0, ref.current.durationMin * 60 - Math.round((a - nowMs) / 1000)))
      : Math.max(0, Math.floor((nowMs - a) / 1000));
  };

  function stop(natural: boolean) {
    const a = ref.current.anchor; if (a == null) { setRunning(false); return; }
    // 뽀모도로 휴식 구간은 기록하지 않음(집중 구간만 학습시간으로 기록)
    if (!ref.current.isPomo || ref.current.pomoPhase === 'focus') {
      const sec = natural && countdown ? ref.current.durationMin * 60 : elapsedOf(Date.now());
      if (sec > 0) logStudy(ref.current.activity, sec, getDetailRef.current?.() ?? '');
    }
    try { navigator.vibrate?.(natural ? 300 : 120); } catch { /* ignore */ }
    setRunning(false); setAnchor(null); setJustSaved(true);
    setPomoPhase('focus'); setPomoCycle(0);
    setTimeout(() => setJustSaved(false), 2600);
  }

  // 뽀모도로: 한 구간이 자연 종료되면 다음 구간으로 자동 전환(집중↔휴식)
  function pomoAdvance() {
    if (ref.current.pomoPhase === 'focus') {
      logStudy(ref.current.activity, POMO_FOCUS_MIN * 60, getDetailRef.current?.() ?? '');
      const nextCycle = ref.current.pomoCycle + 1;
      const longBreak = nextCycle % POMO_CYCLES === 0;
      setPomoCycle(nextCycle);
      setPomoPhase('break');
      setDurationMin(longBreak ? POMO_LONG_BREAK_MIN : POMO_SHORT_BREAK_MIN);
      setAnchor(Date.now() + (longBreak ? POMO_LONG_BREAK_MIN : POMO_SHORT_BREAK_MIN) * 60 * 1000);
    } else {
      setPomoPhase('focus');
      setDurationMin(POMO_FOCUS_MIN);
      setAnchor(Date.now() + POMO_FOCUS_MIN * 60 * 1000);
    }
    try { navigator.vibrate?.([200, 100, 200]); } catch { /* ignore */ }
  }

  // 틱 + 구간 종료 감지
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const t = Date.now();
      if (countdown && ref.current.anchor && t >= ref.current.anchor) {
        if (ref.current.isPomo) pomoAdvance(); else stop(true);
      } else setNow(t);
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // 복귀 시 catch-up
  useEffect(() => {
    function onVis() {
      if (document.hidden) return;
      const t = Date.now();
      if (countdown && ref.current.anchor && t >= ref.current.anchor) { if (ref.current.isPomo) pomoAdvance(); else stop(true); }
      else setNow(t);
    }
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 시작한 채 화면 이탈(언마운트) → 자동 기록(뽀모도로 휴식 중이면 기록 없음)
  useEffect(() => () => {
    if (ref.current.anchor != null && (!ref.current.isPomo || ref.current.pomoPhase === 'focus')) {
      logStudy(ref.current.activity, elapsedOf(Date.now()), getDetailRef.current?.() ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function start() {
    setJustSaved(false);
    if (isPomo) { setPomoPhase('focus'); setPomoCycle(0); setDurationMin(POMO_FOCUS_MIN); setAnchor(Date.now() + POMO_FOCUS_MIN * 60 * 1000); }
    else setAnchor(countdown ? Date.now() + durationMin * 60 * 1000 : Date.now());
    setRunning(true); setNow(Date.now());
  }

  // 휴식을 건너뛰고 바로 다음 집중으로
  function skipBreak() {
    setPomoPhase('focus'); setDurationMin(POMO_FOCUS_MIN); setAnchor(Date.now() + POMO_FOCUS_MIN * 60 * 1000); setNow(Date.now());
  }

  const remaining = countdown && anchor ? Math.max(0, Math.round((anchor - now) / 1000)) : 0;
  const elapsed = !countdown && anchor ? Math.max(0, Math.floor((now - anchor) / 1000)) : 0;
  const showSec = countdown ? remaining : elapsed;
  const mm = String(Math.floor(showSec / 60)).padStart(2, '0');
  const ss = String(showSec % 60).padStart(2, '0');
  const onBreak = isPomo && pomoPhase === 'break';

  return (
    <div className="mb-3 rounded-xl border border-line bg-primary-100 px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="text-micro font-bold text-neutral-600">
          {isPomo ? (onBreak ? '☕' : '🍅') : '⏱️'} {activity}{' '}
          <span className="text-micro font-medium text-neutral-500">
            {isPomo ? (running ? (onBreak ? '휴식' : '집중') : '뽀모도로') : isTimer ? '타이머' : '스톱워치'}
          </span>
        </span>
        {running ? (
          <>
            <span className="text-caption font-black tabular-nums" style={{ color: onBreak ? '#2c8bd9' : countdown ? '#734db8' : '#734db8' }}>{mm}:{ss}</span>
            {onBreak && (
              <button onClick={skipBreak} className="inline-flex items-center gap-1 text-micro font-bold text-neutral-600 bg-paper border border-line rounded-lg px-2.5 py-1.5 hover:border-primary-500">
                <SkipForward size={12} /> 건너뛰기
              </button>
            )}
            <button onClick={() => stop(false)} className="ml-auto inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600">
              <Square size={13} /> 학습 완료
            </button>
          </>
        ) : (
          <>
            {justSaved
              ? <span className="text-micro font-bold text-primary-800 inline-flex items-center gap-1"><Check size={13} /> 플래너에 기록했어요</span>
              : <span className="text-micro text-neutral-500">
                  {isPomo ? `25분 집중 · 5분 휴식(4회마다 15분) 자동 반복` : isTimer ? '시간을 정하고 그 안에 복습해 보세요' : '시작을 누르면 공부 시간이 기록돼요'}
                </span>}
            <button onClick={start} className="ml-auto inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600">
              <Play size={13} /> 학습 시작
            </button>
          </>
        )}
      </div>

      {/* 타이머: 시작 전 시간 선택 */}
      {isTimer && !running && !justSaved && (
        <div className="flex items-center gap-1.5 mt-2">
          {MIN_OPTS.map(m => (
            <button key={m} onClick={() => setDurationMin(m)}
              className={`text-micro font-bold px-2.5 py-1 rounded-full border ${durationMin === m ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line hover:border-primary-500'}`}>{m}분</button>
          ))}
        </div>
      )}

      {/* 뽀모도로: 이번 세트 진행도(4회마다 장휴식) */}
      {isPomo && running && (
        <div className="flex items-center gap-1 mt-2">
          {Array.from({ length: POMO_CYCLES }, (_, k) => (
            <span key={k} className="text-caption leading-none">{k < pomoCycle % POMO_CYCLES ? '🍅' : '○'}</span>
          ))}
          <span className="text-micro text-neutral-500 ml-1">누적 {pomoCycle}회</span>
        </div>
      )}
    </div>
  );
}
