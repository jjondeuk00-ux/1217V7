import { useEffect, useRef, useState, type FormEvent } from 'react'

const assets = '/assets'
const icons = {
  bell: 'e53eb83fd1d4b5e1', review: '76c8095c7a51b9ed', quiz: '66cebc4b8213964a',
  book: 'e827a09d22752527', smallArrow: '2a0bf717e234d8f4', arrow: '32a52f0b1e44c759',
  home: 'e8f66c85638206a8', study: 'd327d55e9a6b8298', plan: 'c45256b9c633c8f5',
  mentor: '9289bf1744ae5421', back: '870f0c3e68cca780', sound: '6455b22fcad4b876',
}

type IconName = keyof typeof icons
type View = 'home' | 'review' | 'plan' | 'complete'
const frame = (node: string) => `https://www.figma.com/design/9hOCBlx5fOHUdEqepF4N7m?node-id=1386-${node}`
const card = 'rounded-[20px] bg-white p-4'
const primary = 'flex min-h-[48px] w-full items-center justify-center rounded-[14px] bg-brand px-4 py-2 font-bold text-white hover:bg-[#603aa1]'
const secondary = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-xl px-2 text-sm font-medium text-brand'

const plans = ['독해 인강 Day 12 · 3강', '편입 영단어 Day 12 · 30개', '기출 독해 · 2지문']
const groups = [
  { name: '단어', items: [
    ['candid', '솔직한|진솔한|숨김없는'], ['abrupt', '갑작스러운|돌연한'], ['retain', '유지하다|보유하다'],
    ['reluctant', '꺼리는|마지못한'], ['obscure', '모호한|불분명한'], ['sustain', '지속하다|유지하다'],
    ['scarce', '부족한|희소한'], ['inevitable', '불가피한|피할 수 없는'], ['coherent', '일관된|조리 있는'],
    ['diminish', '줄어들다|감소하다'], ['plausible', '그럴듯한|타당한'], ['subtle', '미묘한|섬세한'],
    ['resilient', '회복력 있는|탄력 있는'], ['allocate', '할당하다|배분하다'], ['verify', '확인하다|검증하다'],
    ['tentative', '잠정적인|임시의'], ['prevalent', '널리 퍼진|보편적인'], ['compelling', '설득력 있는|강력한'],
  ] },
  { name: '구문', items: [
    ['Not until dawn did the rain stop.', '새벽이 되어서야 비가 그쳤다'],
    ['He is far from being careless.', '그는 결코 부주의하지 않다'],
    ['She cannot help laughing.', '그녀는 웃지 않을 수 없다'],
    ['The more you read, the more you learn.', '더 많이 읽을수록 더 많이 배운다'],
    ['I would rather stay home.', '나는 차라리 집에 있고 싶다'],
    ['It goes without saying that practice matters.', '연습이 중요하다는 것은 두말할 필요가 없다'],
    ['No sooner had I arrived than it began to rain.', '내가 도착하자마자 비가 오기 시작했다'],
    ['He took it for granted that she would agree.', '그는 그녀가 동의할 것을 당연하게 여겼다'],
    ['Whatever happens, stay calm.', '무슨 일이 있어도 침착해라'],
    ['What matters is how you respond.', '중요한 것은 어떻게 대응하느냐이다'],
  ] },
  { name: '문법', items: [['Neither of the answers ___ correct. (is / are)', 'is']] },
  { name: '오답', items: [
    ['She suggested ___ a break. (taking / to take)', 'taking'],
    ['If I ___ you, I would wait. (were / am)', 'were'],
    ['The book, ___ I bought yesterday, is on the desk. (which / what)', 'which'],
  ] },
]
const questions = groups.flatMap(({ name, items }) =>
  items.map(([prompt, answers]) => ({ name, prompt, answers: answers.split('|') })),
)
const total = questions.length
const today = new Date()
const dayLabel = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' }).format(today)
const storageKey = `kkojip-review-v1-${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`
const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

function restore(): number {
  try {
    const value = Number(sessionStorage.getItem(storageKey))
    return Number.isInteger(value) && value >= 0 && value <= total ? value : 0
  } catch { return 0 }
}

function Icon({ name }: { name: IconName }) {
  const [failed, setFailed] = useState(false)
  return failed
    ? <span aria-hidden="true" className="inline-grid size-5 place-items-center text-brand">·</span>
    : <img src={`${assets}/${icons[name]}.svg`} alt="" className="shrink-0" onError={() => setFailed(true)} />
}

function Tile({ name }: { name: IconName }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lavender"><Icon name={name} /></span>
}

function PlanList() {
  return <ol className="divide-y divide-[#eee8f6]">
    {plans.map((plan, index) => <li key={plan} className="flex min-h-10 items-center gap-3 py-2 text-sm">
      <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-lavender text-xs font-bold text-brand" aria-hidden="true">{index + 1}</span>
      <span>{plan}</span>
    </li>)}
  </ol>
}

function Nav({ view, go }: { view: View; go: (view: View) => void }) {
  const style = 'flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 text-sm font-bold'
  return <nav aria-label="하단 메뉴" className="sticky bottom-0 z-10 mt-auto border-t border-[#ebe4f8] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
    <div className="mx-auto grid max-w-5xl grid-cols-4 px-2">
      <button type="button" className={`${style} ${view !== 'plan' ? 'text-brand' : 'text-muted'}`} aria-current={view !== 'plan' ? 'page' : undefined} onClick={() => go('home')}><Icon name="home" />홈</button>
      <a className={`${style} text-muted`} href={frame('20023')} target="_blank" rel="noreferrer" aria-label="학습 (Figma에서 열기)"><Icon name="study" />학습</a>
      <button type="button" className={`${style} ${view === 'plan' ? 'text-brand' : 'text-muted'}`} aria-current={view === 'plan' ? 'page' : undefined} onClick={() => go('plan')}><Icon name="plan" />플랜</button>
      <a className={`${style} text-muted`} href={frame('32084')} target="_blank" rel="noreferrer" aria-label="멘토 (Figma에서 열기)"><Icon name="mentor" />멘토</a>
    </div>
  </nav>
}

export default function App() {
  const [view, setView] = useState<View>('home')
  const [completed, setCompleted] = useState(restore)
  const [started, setStarted] = useState(() => {
    try { return sessionStorage.getItem(`${storageKey}-started`) === 'yes' } catch { return false }
  })
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<'correct' | 'compare' | null>(null)
  const [audioMessage, setAudioMessage] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const previousView = useRef<View>('home')
  const question = questions[index]
  const finished = completed === total
  const grapes = finished ? 3 : 2

  useEffect(() => {
    if (previousView.current === view) return
    previousView.current = view
    window.scrollTo(0, 0)
    heading.current?.focus()
  }, [view])

  function start() {
    if (finished) { setView('complete'); return }
    setStarted(true)
    try { sessionStorage.setItem(`${storageKey}-started`, 'yes') } catch { /* Available in memory. */ }
    setIndex(completed)
    setAnswer('')
    setResult(null)
    setAudioMessage('')
    setView('review')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!normalize(answer) || result) return
    setResult(question.answers.some((expected) => normalize(expected) === normalize(answer)) ? 'correct' : 'compare')
    setCompleted(index + 1)
    try { sessionStorage.setItem(storageKey, String(index + 1)) } catch { /* Available in memory. */ }
    requestAnimationFrame(() => document.getElementById('answer-result')?.focus())
  }

  function next() {
    if (finished) { setView('complete'); return }
    setIndex(completed)
    setAnswer('')
    setResult(null)
    setAudioMessage('')
    requestAnimationFrame(() => heading.current?.focus())
  }

  function speak() {
    if (!('speechSynthesis' in window)) { setAudioMessage('이 브라우저에서는 발음을 재생할 수 없어요.'); return }
    const audio = new SpeechSynthesisUtterance(question.prompt)
    audio.lang = 'en-US'
    audio.onerror = () => setAudioMessage('발음을 재생할 수 없어요.')
    setAudioMessage('')
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(audio)
  }

  return <div lang="ko" className="flex min-h-dvh w-full flex-col bg-[linear-gradient(134deg,#f3eefb_6%,#efe7f8_54%,#f1ecfa_94%)] text-ink">
    <main className={`mx-auto w-full px-4 pb-6 pt-[max(28px,calc(env(safe-area-inset-top,0px)+12px))] sm:px-8 sm:pt-[max(36px,calc(env(safe-area-inset-top,0px)+12px))] ${view === 'home' ? 'max-w-5xl' : 'max-w-2xl'}`}>
      {view === 'home' ? <>
        <header className="mb-2 flex min-h-11 items-center gap-2 px-0.5">
          <p className="mr-auto text-sm font-bold text-brand">신혜님</p>
          <a href={frame('19522')} target="_blank" rel="noreferrer" aria-label="알림 (Figma에서 열기)" className="grid size-11 place-items-center rounded-full bg-white"><Icon name="bell" /></a>
          <a href={frame('34490')} target="_blank" rel="noreferrer" aria-label="프로필 (Figma에서 열기)" className="grid size-11 place-items-center rounded-full bg-brand font-bold text-white">신</a>
        </header>
        <div className="mb-4 px-0.5">
          <p className="text-sm text-muted">{dayLabel}</p>
          <h1 ref={heading} tabIndex={-1} className="mt-0.5 text-2xl leading-[33px] font-bold tracking-[-0.02em] text-[#1a1721]">오늘의 학습계획</h1>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="grid gap-4">
            <section aria-label="오늘 공부할 항목" className={card}>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
                <div className="flex items-center gap-3"><Tile name="book" /><p className="font-bold">오늘 공부할 내용</p></div>
                <button type="button" onClick={() => setView('plan')} className={secondary}>전체 계획 보기 <Icon name="smallArrow" /></button>
              </div>
              <PlanList />
            </section>
            <section aria-labelledby="today-review" className={card}>
              <div className="flex items-center gap-3">
                <Tile name="review" />
                <div className="min-w-0">
                  <h2 id="today-review" className="flex flex-wrap items-center gap-2 font-bold">오늘의 복습 <span className="rounded-lg bg-lavender px-2 py-0.5 text-xs text-brand">{finished ? '+1알 획득' : '+1알'}</span></h2>
                  <p className="mt-0.5 text-sm text-muted">{groups.map(({ name, items }) => `${name} ${items.length}`).join(' · ')}</p>
                </div>
              </div>
              {started && !finished && <p className="mt-3 text-sm text-muted">{completed}/{total}문제 완료</p>}
              <button type="button" className={`mt-3 ${finished ? `${secondary} w-full bg-lavender` : primary}`} onClick={start}>{finished ? '복습 완료 보기' : started ? '복습 이어하기' : '복습 시작'}</button>
            </section>
            <a href={frame('19845')} target="_blank" rel="noreferrer" aria-label="오늘의 문법 퀴즈 (Figma에서 열기)" className={`${card} flex min-h-11 items-center gap-3 hover:bg-[#fcfaff]`}>
              <Tile name="quiz" />
              <div className="mr-auto"><h2 className="font-bold">오늘의 문법 퀴즈</h2><p className="mt-0.5 text-sm text-muted">매일 새 5문제 · 약 2분</p></div>
              <span className="shrink-0 rounded-full bg-lavender px-3 py-2 text-sm font-bold text-brand">보기</span>
            </a>
          </div>
          <div className="grid gap-4">
            <section className={card} aria-labelledby="grapes">
              <div className="flex items-center justify-between gap-2">
                <h2 id="grapes" className="text-sm font-bold">포도알</h2>
                <a href={frame('19537')} target="_blank" rel="noreferrer" aria-label="모은 포도 214송이 (Figma에서 열기)" className={`${secondary} text-muted`}>모은 포도 214송이 <Icon name="smallArrow" /></a>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div aria-hidden="true" className="flex min-w-0 gap-1.5">{Array.from({ length: 7 }, (_, i) => <span key={i} className={`size-[clamp(17px,6.1vw,26px)] rounded-full ${i < grapes ? 'bg-[#8c66cf]' : i === grapes ? 'border border-dashed border-[#a58ad6] bg-[#fbf9fe]' : 'bg-lavender'}`} />)}</div>
                <p className="shrink-0 text-sm text-muted"><strong className="text-2xl text-brand">{grapes}</strong>/7</p>
              </div>
              <p className="mt-2 text-sm text-muted">{7 - grapes}알 더 모으면 한 송이 완성</p>
            </section>
            <a href={frame('28878')} target="_blank" rel="noreferrer" aria-label="목표 시험일 (Figma에서 열기)" className={`${card} flex items-center gap-3 hover:bg-[#fcfaff]`}>
              <span className="shrink-0 rounded-lg bg-[#fdf0f0] px-2 py-1 text-xs font-bold text-[#a43737]">D-39</span>
              <div className="mr-auto"><h2 className="text-sm font-bold">한양대학교 영어영문학과 편입시험</h2><p className="mt-0.5 text-sm text-muted">다가오는 목표 시험일 · 예시</p></div>
              <Icon name="arrow" />
            </a>
          </div>
        </div>
      </> : <>
        <header className="mb-3 flex items-start gap-1">
          <button type="button" onClick={() => setView('home')} className="grid size-11 shrink-0 place-items-center rounded-xl" aria-label="홈으로 돌아가기"><Icon name="back" /></button>
          <div className="min-w-0">
            <h1 ref={heading} tabIndex={-1} className="text-2xl leading-[30px] font-bold text-[#1a1721]">{view === 'review' ? `${question.name} 복습` : view === 'plan' ? '오늘의 학습계획' : '오늘의 복습 완료'}</h1>
            <p className="mt-1 text-sm text-muted">{view === 'review' ? `전체 ${index + 1} / ${total} · 지정된 순서로 복습해요.` : view === 'plan' ? dayLabel : `오늘의 ${total}문제를 모두 풀었어요.`}</p>
          </div>
        </header>
        {view === 'plan' ? <section aria-label="전체 계획" className={card}><PlanList /></section> : view === 'complete' ? <section className={`${card} grid gap-4`}>
          <div className="flex items-center gap-3"><Tile name="review" /><p className="font-bold">오늘의 복습 보상으로 포도알 1개를 받았어요.</p></div>
          <div className="flex items-center gap-3 rounded-[14px] bg-lavender p-3">
            <Icon name="book" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-brand">이어서 할 공부</h2>
              <p className="mt-1 font-medium">{plans[0]}</p>
            </div>
          </div>
          <div className="grid gap-1">
            <button type="button" className={primary} onClick={() => setView('plan')}>학습계획 보기</button>
            <button type="button" className={`${secondary} justify-self-center`} onClick={() => setView('home')}>홈으로</button>
          </div>
        </section> : <>
          <progress value={index + 1} max={total} aria-label="현재 문제 순서" className="mb-3 block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-[#e6def4] [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-[#e6def4] [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-brand" />
          <section className="mb-3 rounded-2xl bg-white p-4" aria-label="복습 문제">
            <p className="mb-1 text-xs font-bold text-brand">{question.name === '단어' ? '틀렸던 단어 · 어휘' : `${question.name} · 오늘의 복습`}</p>
            <p lang="en" className={`break-words font-bold ${question.name === '단어' ? 'text-[32px] leading-10' : 'text-xl'}`}>{question.prompt}</p>
            {question.name === '단어' && <button type="button" className={`${secondary} -ml-2 text-muted`} onClick={speak}><Icon name="sound" /> 발음 듣기</button>}
            {audioMessage && <p role="status" className="text-sm text-muted">{audioMessage}</p>}
          </section>
          {!result ? <form className="grid gap-3" onSubmit={submit}>
            <div className="grid gap-2 rounded-2xl bg-white p-4">
              <label htmlFor="review-answer" className="font-bold">{question.name === '단어' ? '단어의 뜻' : question.name === '구문' ? '문장의 뜻' : '빈칸에 들어갈 답'}</label>
              <input id="review-answer" autoComplete="off" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={question.name === '단어' || question.name === '구문' ? '뜻을 입력하세요' : '답을 입력하세요'} className="min-h-[54px] w-full rounded-[14px] border border-[#a58ad6] bg-[#f6f3fb] px-4 placeholder:text-muted" />
              <p className="text-sm text-muted">답을 입력하고 예시 정답과 비교해 보세요.</p>
            </div>
            <button type="submit" disabled={!normalize(answer)} className={`${primary} disabled:cursor-not-allowed disabled:bg-[#dfd2ef] disabled:text-[#523a70]`}>정답 확인</button>
          </form> : <section className="grid gap-3">
            <div id="answer-result" tabIndex={-1} className="rounded-2xl bg-white p-4">
              <h2 className="font-bold text-brand">{result === 'correct' ? '맞았어요!' : '예시 정답과 비교해 보세요'}</h2>
              <p className="mt-2 text-sm text-muted">내 답: {answer}</p>
              <p className="mt-1 font-bold">예시 정답: {question.answers.join(' · ')}</p>
            </div>
            <button type="button" className={primary} onClick={next}>{finished ? '복습 완료' : '다음 문제'}</button>
          </section>}
        </>}
      </>}
    </main>
    <Nav view={view} go={setView} />
  </div>
}
