import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, IconButton, InputField, ThemeProvider } from '@figma/astraui'
import { PrototypePages, Reminder, targetDay, type PrototypePage } from './PrototypePages'

const assets = '/assets'
const icons = {
  bell: 'e53eb83fd1d4b5e1', review: '76c8095c7a51b9ed', quiz: '66cebc4b8213964a',
  book: 'e827a09d22752527', smallArrow: '2a0bf717e234d8f4', arrow: '32a52f0b1e44c759',
  home: 'e8f66c85638206a8', study: 'd327d55e9a6b8298', plan: 'c45256b9c633c8f5',
  mentor: '9289bf1744ae5421', back: '870f0c3e68cca780', sound: '6455b22fcad4b876',
  reminder: '27c5471bab650f6f', words: '096e08033a9dc319',
  syntax: '935c1aabd6f7c33f', grammar: '8a7050e094173df5',
}

type IconName = keyof typeof icons
export type View = 'home' | 'hub' | 'review' | PrototypePage
const card = 'rounded-panel bg-paper p-panel'
const primary = 'min-h-review-action w-full rounded-control font-bold disabled:opacity-100 disabled:bg-track disabled:text-ink'
const secondary = 'inline-flex min-h-touch items-center justify-center gap-1 rounded-control px-2 text-sm font-medium text-brand hover:bg-lavender'
const progressStyle = 'block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-track [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-track [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-brand'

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
const questions = groups[0].items.slice(0, 17).map(([prompt, answers]) => ({ prompt, answers: answers.split('|') }))
const total = questions.length
const today = new Date()
const dayLabel = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' }).format(today)
const storageKey = `kkojip-wireframe-words-${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`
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

function Nav({ go, view }: { go: (view: View) => void; view: View }) {
  const style = 'flex min-h-nav flex-col items-center justify-center gap-1 rounded-control px-1 text-xs font-bold hover:bg-canvas'
  const active = ['study', 'problem', 'omr', 'notes', 'words', 'formulas', 'questions'].includes(view) ? 'study' : ['plan', 'exams'].includes(view) ? 'plan' : ['mentor', 'market', 'community', 'library', 'mentorMode'].includes(view) ? 'mentor' : 'home'
  return <nav aria-label="하단 메뉴" className="sticky bottom-0 z-10 mt-auto border-t border-line bg-paper pb-[env(safe-area-inset-bottom)]">
    <div className="mx-auto grid max-w-2xl grid-cols-4 px-2">
      {([
        ['홈', 'home', 'e8f66c85638206a8', '09b380b5f8aa86cf'],
        ['학습', 'study', 'a81b6b3f1f4915e3', 'd327d55e9a6b8298'],
        ['플랜', 'plan', '06570dfc4673d8dc', 'c45256b9c633c8f5'],
        ['멘토', 'mentor', '8d7ba8ab084d974e', '9289bf1744ae5421'],
      ] as const).map(([name, target, selected, idle]) => <Button key={target} variant="subtle" className={`${style} ${active === target ? 'text-brand' : 'text-muted'}`} aria-current={active === target ? 'page' : undefined} onClick={() => go(target)}><img alt="" src={`/assets/${active === target ? selected : idle}.svg`} />{name}</Button>)}
    </div>
  </nav>
}

export default function App() {
  return <ThemeProvider><StudyApp /></ThemeProvider>
}

function StudyApp() {
  const [view, setView] = useState<View>('home')
  const trail = useRef<View[]>([])
  const [reminderOpen, showReminder] = useState(false)
  const [reminder, setReminder] = useState('')
  const [quizDone, setQuizDone] = useState(false)
  const [planSeen, setPlanSeen] = useState(false)
  const [name, setName] = useState('신혜')
  const [taskChanges, setTaskChanges] = useState<Record<string, number>>({ grammar: 1 })
  const [extraTasks, setExtraTasks] = useState<string[]>([])
  function go(nextView: View) {
    if (nextView === view) return
    trail.current.push(view)
    if (nextView === 'plan') setPlanSeen(true)
    setView(nextView)
  }
  function back() { setView(trail.current.pop() ?? 'home') }
  const [completed, setCompleted] = useState(restore)
  const [speakingMode, setSpeakingMode] = useState(false)
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<'correct' | 'compare' | null>(null)
  const [audioMessage, setAudioMessage] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const previousView = useRef<View>('home')
  const question = questions[index]
  const finished = completed === total
  const earned = Number(finished) + Number(quizDone)
  const grapes = 2 + earned
  const missionsDone = earned + Number(planSeen)

  useEffect(() => {
    if (previousView.current === view) return
    previousView.current = view
    window.scrollTo(0, 0)
    heading.current?.focus()
  }, [view])

  function start() {
    if (finished) return
    setIndex(0)
    setAnswer('')
    setResult(null)
    setSpeakingMode(false)
    setAudioMessage('')
    go('review')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!normalize(answer) || result) return
    setResult(question.answers.some((expected) => normalize(expected) === normalize(answer)) ? 'correct' : 'compare')
    markChecked()
  }

  function markChecked() {
    const count = Math.max(completed, index + 1)
    setCompleted(count)
    try { sessionStorage.setItem(storageKey, String(count)) } catch { /* Available in memory. */ }
    requestAnimationFrame(() => document.getElementById('answer-result')?.focus())
  }

  function next() {
    if (index + 1 === total) { back(); return }
    setIndex(index + 1)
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

  return <div lang="ko" className="kkojip flex min-h-dvh w-full flex-col bg-canvas bg-[linear-gradient(134deg,var(--color-gradient-start)_6.4456%,var(--color-gradient-middle)_54.355%,var(--color-gradient-end)_93.554%)] text-ink">
    <main key={view} className={`mx-auto flex w-full grow flex-col animate-screen-dissolve px-gutter pb-8 sm:px-8 ${view === 'home' ? 'max-w-5xl pt-[max(var(--spacing-home-top),env(safe-area-inset-top))]' : 'max-w-xl pt-[max(var(--spacing-screen-top),env(safe-area-inset-top))]'}`}>
      {view === 'home' ? <>
        <header className="mb-1 flex items-center gap-1 px-0.5">
          <p className="mr-auto text-sm font-bold text-brand">{name}님</p>
          <IconButton type="button" variant="subtle" aria-label="알림" className="size-touch rounded-full bg-paper p-0 hover:bg-lavender" icon={<Icon name="bell" />} onClick={() => go('notifications')} />
          <Button type="button" aria-label={`${name}님 프로필`} className="size-touch rounded-full p-0 font-bold" onClick={() => go('profile')}>{name[0]}</Button>
        </header>
        <div className="mb-4 px-0.5">
          <h1 ref={heading} tabIndex={-1} className="text-page font-bold tracking-tight text-title-ink">{missionsDone === 3 ? '오늘 미션을 모두 끝냈어요' : `오늘 할 일 ${3 - missionsDone}개 남았어요`}</h1>
          <p className="mt-2 text-note text-muted">{dayLabel} · 한양대학교 영어영문학과까지 {targetDay}</p>
        </div>
        <div className="grid items-start gap-section md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <section aria-labelledby="missions">
            <div className="mb-3 flex justify-between gap-2 px-0.5 text-sm">
              <h2 id="missions" className="font-bold">오늘 미션</h2>
              <p className="text-note text-muted">{missionsDone} / 3 완료</p>
            </div>
            <ul className="divide-y divide-line rounded-panel bg-paper px-panel">
              {([
                { icon: 'review', title: '오늘의 복습', detail: groups.map(({ name, items }) => `${name} ${items.length}`).join(' · '), reward: true, action: finished ? '완료' : '시작', route: 'hub' },
                { icon: 'quiz', title: '오늘의 문법 퀴즈', detail: '매일 새 5문제 · 약 2분', reward: true, action: quizDone ? '다시 보기' : '시작', route: 'quiz' },
                { icon: 'book', title: '오늘의 학습계획', detail: '독해 인강 Day 12 · 3강 외 2개', reward: false, action: '보기', route: 'plan' },
              ] as const).map((item) => {
                const label = <><Tile name={item.icon} /><span className="min-w-0 grow"><span className="flex flex-wrap items-center gap-x-1.5 font-bold">{item.title}{item.reward && <span className="rounded-lg bg-lavender px-2 py-0.5 text-xs text-brand">+1알</span>}</span><span className="block text-note text-muted">{item.detail}</span></span><span className={`shrink-0 rounded-full px-3.5 py-2 text-note font-bold ${item.reward ? 'bg-brand text-paper' : 'bg-lavender text-brand'}`}>{item.action}</span></>
                const row = 'flex w-full items-center gap-3 py-3.5 text-left'
                return <li key={item.icon}><Button type="button" variant="subtle" className={`${row} h-auto justify-start rounded-none px-0 normal-case text-ink hover:bg-transparent`} onClick={() => go(item.route)}>{label}</Button></li>
              })}
            </ul>
          </section>
          <div className="grid gap-section">
            <section className={card} aria-labelledby="grapes">
              <div className="flex items-center justify-between gap-2">
                <h2 id="grapes" className="text-sm font-bold">포도알</h2>
                <Button variant="subtle" onClick={() => go('grapes')} className={`${secondary} text-muted`}>모은 포도 214송이 <Icon name="smallArrow" /></Button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div aria-hidden="true" className="grid min-w-0 grow grid-cols-7 gap-1.5">{Array.from({ length: 7 }, (_, i) => <span key={i} className={`aspect-square w-full max-w-grape rounded-full ${i < grapes ? 'bg-reward' : i === grapes ? 'border border-dashed border-field-edge bg-canvas' : 'bg-lavender'}`} />)}</div>
                <p className="shrink-0 text-sm text-muted"><strong className="text-2xl text-brand">{grapes}</strong>/7</p>
              </div>
              <p className="mt-2 text-note text-muted">{7 - grapes}알 더 모으면 한 송이 완성</p>
            </section>
            <Button variant="subtle" onClick={() => go('exams')} aria-label="목표 시험일" className={`${card} flex h-auto w-full justify-start items-center gap-3 text-left text-ink hover:bg-lavender`}>
              <span className="shrink-0 rounded-control bg-deadline-tint px-2 py-1 text-xs font-bold text-deadline">{targetDay}</span>
              <span className="mr-auto min-w-0"><span className="block text-sm font-bold">한양대학교 영어영문학과 편입시험</span><span className="mt-0.5 block text-note text-muted">다가오는 목표 시험일</span></span>
              <Icon name="arrow" />
            </Button>
          </div>
        </div>
      </> : view === 'hub' || view === 'review' ? <>
        <header className="mb-3 flex items-start">
          <IconButton type="button" variant="subtle" onClick={back} className="size-touch -ml-2 shrink-0 p-0" aria-label="뒤로" icon={<Icon name="back" />} />
          <div className="min-w-0">
            <h1 ref={heading} tabIndex={-1} className="text-page font-bold tracking-tight text-title-ink">{view === 'hub' ? '오늘의 복습' : '단어 복습'}</h1>
            {view === 'review' && <p className="mt-0.5 text-note text-muted">{index + 1} / {total} · 뜻을 떠올려 보고 입력해요.</p>}
          </div>
        </header>
        {view === 'hub' ? <div className="grid gap-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-note text-muted">맞힌 건 졸업하고, 틀린 건 맞힐 때까지 다음 날 다시 보여 드려요</p>
            <Button variant="subtle" onClick={() => showReminder(true)} className={`${secondary} shrink-0 border border-line bg-paper px-3`}><Icon name="reminder" />{reminder || '알림'}</Button>
          </div>
          <div className="grid gap-1">
            <p className="text-note font-bold">이번 주 복습 {finished ? 1 : 0}일 / 7일</p>
            <progress className={progressStyle} value={finished ? 1 : 0} max={7} aria-label="이번 주 복습 일수" />
          </div>
          <section className="grid gap-2" aria-labelledby="problem-review">
            <h2 id="problem-review" className="text-sm font-bold">문제 복습 · 3문항</h2>
            <div className={`${card} grid gap-3`}>
              <p className="text-note text-muted">틀렸던 문제를 다시 풀고, 생각이 바로잡혔는지 확인해요</p>
              <p className="flex gap-7 rounded-control bg-track px-4 py-2.5 text-xs font-medium text-muted"><span>독해 1</span><span>논리 1</span></p>
              <Button className={primary} onClick={() => go('problem')}>문제 복습 시작</Button>
            </div>
          </section>
          <section className="grid gap-2" aria-labelledby="type-review">
            <h2 id="type-review" className="text-sm font-bold">단어 · 구문 · 문법 복습 · 28개</h2>
            <ul className="divide-y divide-line rounded-panel bg-paper">
              {([
                { icon: 'words', title: '단어 18', detail: '뜻 입력 · 말하기 · 틀렸던 단어 2개', done: finished },
                { icon: 'syntax', title: '구문 10', detail: '해석을 쓰면 구조를 짚어 드려요', done: false },
                { icon: 'grammar', title: '문법 0', detail: '오늘은 복습할 게 없어요', done: true },
              ] as const).map((item) => {
                const label = <><Tile name={item.icon} /><span className="min-w-0 grow"><span className="block font-bold">{item.title}</span><span className="block text-note text-muted">{item.detail}</span></span><span className={`text-note font-bold ${item.done ? 'text-muted' : 'text-brand'}`}>{item.done ? '완료' : '시작'}</span></>
                const row = 'flex w-full items-center gap-3 px-panel py-3.5 text-left'
                return <li key={item.icon}>{item.done ? <div className={row}>{label}</div>
                  : <Button variant="subtle" type="button" className={`${row} h-auto justify-start rounded-none text-ink hover:bg-transparent`} onClick={item.icon === 'syntax' ? () => go('syntax') : start}>{label}</Button>}</li>
              })}
            </ul>
          </section>
          <p className="text-note text-muted">채점 기준: 단어는 핵심 뜻만 맞으면 정답</p>
        </div> : <>
          <progress value={index + 1} max={total} aria-label="현재 문제 순서" className={`${progressStyle} mb-3`} />
          <section className={`${card} mb-4`} aria-label="복습 문제">
            <p className="mb-1 text-xs font-bold text-brand">틀렸던 단어 · 어휘</p>
            <p lang="en" className="break-words text-word font-bold">{question.prompt}</p>
            <Button type="button" variant="subtle" className={`${secondary} -ml-2 text-muted`} onClick={speak} iconStart={<Icon name="sound" />}>발음 듣기</Button>
            {audioMessage && <p role="status" className="text-sm text-muted">{audioMessage}</p>}
          </section>
          {!result ? <div className="grid gap-1">
            <form className="grid gap-3" onSubmit={submit}>
              <div className={`${card} grid gap-2`}>
                {speakingMode ? <p className="text-sm font-bold">뜻을 소리 내어 말한 뒤 정답을 확인해요.</p> : <InputField id="review-answer" autoComplete="off" value={answer} onChange={setAnswer} label="단어의 뜻" placeholder="뜻을 입력하세요" className="[&_input]:min-h-answer [&_input]:placeholder:text-muted [&_input:focus-visible]:outline-brand" />}
                <p className="text-note text-muted">핵심 단어가 맞으면 정답으로 처리해요.</p>
              </div>
              {speakingMode ? <Button type="button" className={primary} onClick={() => { setAnswer(''); setResult('compare'); markChecked() }}>정답 확인</Button> : <Button type="submit" disabled={!normalize(answer)} className={primary}>정답 확인</Button>}
            </form>
            <Button type="button" variant="subtle" className={`${secondary} justify-self-center text-note text-muted underline`} onClick={() => setSpeakingMode((mode) => !mode)}>{speakingMode ? '뜻 입력으로 돌아가기' : '소리 내어 말하며 복습하기'}</Button>
          </div> : <section className="grid gap-3">
            <div id="answer-result" tabIndex={-1} className={card}>
              <h2 className="font-bold text-brand">{result === 'correct' ? '맞았어요!' : '예시 정답과 비교해 보세요'}</h2>
              {answer && <p className="mt-2 text-sm text-muted">내 답: {answer}</p>}
              <p className="mt-1 font-bold">예시 정답: {question.answers.join(' · ')}</p>
            </div>
            <Button type="button" className={primary} onClick={next}>{index + 1 === total ? '복습 완료' : '다음 문제'}</Button>
          </section>}
        </>}
      </> : <PrototypePages page={view} go={go} back={back} name={name} setName={setName} earned={earned} onQuizDone={() => setQuizDone(true)} seenReview={finished} taskChanges={taskChanges} setTaskChanges={setTaskChanges} extraTasks={extraTasks} setExtraTasks={setExtraTasks} />}
    </main>
    {!['notifications', 'profile', 'quiz', 'grapes', 'entry'].includes(view) && <Nav go={go} view={view} />}
    {reminderOpen && <Reminder initial={reminder} close={() => showReminder(false)} save={(value) => { setReminder(value); showReminder(false) }} />}
  </div>
}
