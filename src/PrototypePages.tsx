import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconButton, InputField } from '@figma/astraui'
import type { View } from './App'
import { Entry, Omr, Market, Community, MentorMode } from './MoreFlows'

export type PrototypePage = 'study' | 'plan' | 'mentor' | 'profile' | 'notifications' | 'grapes' | 'quiz' | 'syntax' | 'problem' | 'exams' | 'entry' | 'omr' | 'market' | 'community' | 'mentorMode' | 'library'
type Go = (view: View) => void
type Props = {
  page: PrototypePage; go: Go; back: () => void; name: string; setName: (value: string) => void
  earned: number; onQuizDone: () => void; seenReview: boolean; taskChanges: Record<string, number>
  setTaskChanges: (value: Record<string, number>) => void; extraTasks: string[]; setExtraTasks: (value: string[]) => void
}
const card = 'rounded-panel bg-paper p-panel'
const action = 'min-h-touch rounded-control font-bold'
const subtle = `${action} text-brand`
const note = 'text-sm leading-relaxed text-muted'
const badge = 'rounded-control bg-lavender px-2 py-1 text-xs font-bold text-brand'
const arrow = '32a52f0b1e44c759'
const backIcon = '870f0c3e68cca780'
const symbols = ['①', '②', '③', '④', '⑤']
const formatter = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })
const date = new Date()
const daysUntil = (target: string) => Math.round((new Date(`${target}T00:00:00`).getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86400000)
export const targetDay = formatDday(daysUntil('2027-01-24'))
function formatDday(days: number) { return days > 0 ? `D-${days}` : days === 0 ? 'D-Day' : `D+${-days}` }

function Art({ id }: { id: string }) {
  const [failed, fail] = useState(false)
  return failed ? <span aria-hidden="true" className="text-brand">·</span> : <img alt="" src={`/assets/${id}.svg`} className="shrink-0" onError={() => fail(true)} />
}

function Head({ title, back, backId = backIcon, name, profile }: { title: string; back?: () => void; backId?: string; name?: string; profile?: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => { ref.current?.focus() }, [title])
  return <header className="mb-4 flex min-h-touch items-center gap-2">
    {back && <IconButton variant="subtle" aria-label="뒤로" className="size-touch shrink-0 p-0" icon={<Art id={backId} />} onClick={back} />}
    <h1 ref={ref} tabIndex={-1} className="grow text-page font-bold text-title-ink">{title}</h1>
    {profile && <Button aria-label={`${name}님 프로필`} className="size-touch rounded-full p-0" onClick={profile}>{name?.[0]}</Button>}
  </header>
}

function Seg({ values, selected, choose, label }: { values: readonly string[]; selected: string; choose: (value: string) => void; label: string }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-control bg-track p-1">
    {values.map((item) => <Button key={item} variant="subtle" aria-pressed={selected === item} onClick={() => choose(item)} className={`${action} flex-1 px-2 ${selected === item ? 'bg-paper text-brand' : 'text-muted'}`}>{item}</Button>)}
  </div>
}

function Stats({ items }: { items: Array<[number | string, string]> }) {
  return <dl className="flex flex-wrap rounded-panel bg-paper py-3">
    {items.map(([value, label]) => <div key={label} className="flex min-w-fit flex-1 flex-col gap-2 px-2 text-center"><dt className="text-note text-muted">{label}</dt><dd className="-order-1 text-page font-bold text-title-ink">{value}</dd></div>)}
  </dl>
}

function MenuRow({ icon, title, detail, pill, open, trailing = arrow }: { icon: string; title: string; detail?: string; pill?: string; open: () => void; trailing?: string }) {
  return <Button variant="subtle" className="flex min-h-touch h-auto w-full justify-start gap-3 whitespace-normal rounded-none px-panel py-3 text-left text-ink hover:bg-lavender" onClick={open}>
    <span className="grid size-10 shrink-0 place-items-center rounded-control bg-lavender"><Art id={icon} /></span>
    <span className="min-w-0 grow"><span className="flex flex-wrap items-center gap-2 font-bold">{title}{pill && <span className={badge}>{pill}</span>}</span>{detail && <span className="block text-note font-normal text-muted">{detail}</span>}</span>
    <Art id={trailing} />
  </Button>
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className={`${card} grid gap-3`}><h2 className="font-bold text-title-ink">{title}</h2>{children}</section>
}

const studyItems = [
  ['기출분석', '최근 98점', 'OMR체크 · 자동채점 · 맞춤분석 · 학교별 분석', '2fd923ed5b69a571'],
  ['오답노트', '미복습 4', '내가 왜 틀렸는지 분석해보세요', '41854e8022a4aec2'],
  ['복습노트', '오늘 28', '오늘의 복습 · 다시풀기', 'c1dfe4d8024f9ff8'],
  ['단어장', '4개', '내 단어장 · 학교별 기출단어장', '649d9c4ce8e36143'],
  ['공식', '4개', '수학 공식 · 가리고 암기', 'b7d6d88c7cc4a88a'],
  ['질문게시판', '새 답변 4', '모르는 문제를 올리면 AI와 멘토가 답해요', 'bcbdda8cfa94f440'],
] as const

function Study({ name, go }: Pick<Props, 'name' | 'go'>) {
  const [section, setSection] = useState('')
  const [entry, setEntry] = useState('')
  const [entries, setEntries] = useState<Record<string, string[]>>({})
  const [revealed, reveal] = useState(false)
  if (section) return <>
    <Head title={section} back={() => { setSection(''); setEntry(''); reveal(false) }} />
    <div className="grid gap-section">
      {section === '기출분석' ? <Panel title="채점·리포트"><Stats items={[[98, '최근 기출 점수']]} /><Button className={action} onClick={() => go('omr')}>한양대 2025 편입영어 · OMR 답안 입력</Button><Button className={subtle} variant="subtle" onClick={() => go('problem')}>문제 다시 풀기</Button></Panel>
        : section === '공식' ? <Panel title="공식 암기장"><p>이차방정식의 근의 공식</p>{revealed && <p role="status">x = (−b ± √(b² − 4ac)) / 2a</p>}<Button className={action} onClick={() => reveal(!revealed)}>{revealed ? '가리기' : '공식 보기'}</Button></Panel>
        : <Panel title={section === '단어장' ? '내 단어장' : section === '오답노트' ? '모아보기' : '내 질문'}>
          {section === '오답노트' && <Button className={action} onClick={() => go('problem')}>문제 복습</Button>}
          {section === '단어장' && <p className={note}>논리 301 · 편입 기출 단어</p>}
          {(entries[section] ?? []).map((item, index) => <p key={index} className="rounded-control bg-lavender p-3">{item}</p>)}
          <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); if (!entry.trim()) return; setEntries({ ...entries, [section]: [...(entries[section] ?? []), entry.trim()] }); setEntry('') }}>
            <InputField label={section === '단어장' ? '단어와 뜻' : section === '오답노트' ? '오답 메모' : '질문 내용'} value={entry} onChange={setEntry} />
            <Button type="submit" className={action} disabled={!entry.trim()}>이 화면에 추가</Button>
          </form>
        </Panel>}
    </div>
  </>
  return <>
    <Head title="학습" name={name} profile={() => go('profile')} />
    <div className="grid gap-section">
      <Stats items={[[4, '미복습 오답'], [18, '오늘 단어'], ['98점', '최근 기출']]} />
      <p className={note}>추천 순서는 기출풀이, 오답노트, 복습이에요</p>
      <div className="divide-y divide-line overflow-hidden rounded-panel bg-paper">
        {studyItems.map(([title, pill, detail, icon]) => <MenuRow key={title} {...{ title, pill, detail, icon }} open={() => title === '복습노트' ? go('hub') : setSection(title)} />)}
      </div>
    </div>
  </>
}

const starterTasks = [
  ['reading', '인강', '독해 인강 Day 12 · 3강', '김영 독해 올인원'],
  ['grammar', '인강', '문법 강의 2강', ''],
  ['past', '기출', '한양대 2024 기출 1세트', '40문항 풀고 채점'],
  ['review', '복습', '오늘의 복습 32개', '문제 3 · 단어 18 · 구문 10 · 문법 1'],
]

function Plan(props: Props) {
  const { name, go, taskChanges, setTaskChanges, seenReview, extraTasks, setExtraTasks } = props
  const [period, setPeriod] = useState('일간')
  const [offset, setOffset] = useState(0)
  const [editor, setEditor] = useState('')
  const [text, setText] = useState('')
  const [moved, setMoved] = useState(false)
  const [removed, remove] = useState<string[]>([])
  const days = Array.from({ length: period === '월간' ? new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() : 7 }, (_, index) => {
    const day = new Date(date)
    if (period === '월간') day.setDate(index + 1)
    else day.setDate(date.getDate() - ((date.getDay() + 6) % 7) + index)
    return day
  })
  const selection = new Date(date)
  selection.setDate(date.getDate() + offset)
  const activeTasks = [...starterTasks, ...extraTasks.map((title, index) => [`extra${index}`, '계획', title, ''])].filter(([id]) => !removed.includes(id))
  const status = (id: string) => id === 'review' && seenReview ? 1 : taskChanges[id] ?? 0
  const planTasks = activeTasks.filter(([id]) => id !== 'review')
  const done = planTasks.filter(([id]) => status(id) === 1).length
  return <>
    <Head title="플랜" name={name} profile={() => go('profile')} />
    <div className="grid gap-3">
      <Seg values={['내 플랜', '편입 일정']} selected="내 플랜" choose={(value) => { if (value === '편입 일정') go('exams') }} label="플랜 메뉴" />
      <Button variant="subtle" className={`${subtle} justify-self-end`} iconStart={<Art id="57d34aa109e8d07c" />} onClick={() => setEditor(editor === '편집' ? '' : '편집')}>{editor === '편집' ? '편집 완료' : '편집'}</Button>
      <Seg values={['일간', '주간', '월간']} selected={period} choose={setPeriod} label="계획 기간" />
      <div className="grid grid-cols-7 gap-1 rounded-panel bg-paper p-2">{days.map((day) => {
        const delta = Math.round((day.getTime() - date.getTime()) / 86400000)
        return <Button key={day.toISOString()} variant="subtle" aria-label={formatter.format(day)} aria-pressed={offset === delta} onClick={() => setOffset(delta)} className={`${action} h-auto flex-col px-0 py-2 ${offset === delta ? 'bg-brand text-paper' : 'text-ink'}`}><span className="text-xs">{new Intl.DateTimeFormat('ko-KR', { weekday: 'short' }).format(day)}</span>{day.getDate()}</Button>
      })}</div>
      <section className="grid gap-2 rounded-panel bg-brand p-panel text-paper">
        <div className="flex flex-wrap justify-between gap-2 text-sm"><span>{formatter.format(selection)}</span><span className="font-bold">한양대학교 영어영문학과까지 {targetDay}</span></div>
        <h2 className="text-lg font-bold">{offset ? '이날의 학습계획' : `할 일 ${planTasks.length}개 중 ${done}개 완료`}</h2>
        {!offset && <><progress className="w-full accent-paper" value={done} max={Math.max(1, planTasks.length)} aria-label="오늘 계획 완료" /><p className="text-sm">남은 할 일 {planTasks.length - done}개</p><p className="text-sm">기출 1세트와 오늘의 복습을 끝내면 + 포도알 2알</p></>}
      </section>
      {!offset && <>
        <div className="flex items-center justify-between gap-3 rounded-control bg-lavender px-3"><p className={note}>{moved ? '보강일로 옮겼어요.' : '못 끝낸 할 일이 1개 있어요. 일요일 보강일로 옮길까요?'}</p>{!moved && <Button variant="subtle" className={subtle} onClick={() => setMoved(true)}>옮기기</Button>}</div>
        <div className="flex flex-wrap justify-between gap-2"><h2 className="text-sm font-bold">오늘 할 일</h2><span className={note}>한 번 누르면 완료 · 두 번 일부</span></div>
        <ul className="divide-y divide-line rounded-panel bg-paper">{activeTasks.map(([id, category, title, detail]) => <li key={id} className="flex items-center gap-2 p-3">
          <IconButton variant="subtle" aria-label={`${title} 상태 변경`} aria-pressed={status(id) === 1} className="size-touch shrink-0 p-0" icon={<Art id={status(id) === 1 ? '02335e0047e96b4a' : '215679ffde847a9f'} />} onClick={() => setTaskChanges({ ...taskChanges, [id]: (status(id) + 1) % 3 })} />
          <span className="min-w-0 grow"><span className={badge}>{category}{id === 'review' && ' · +1알'}</span><strong className="mt-1 block font-bold">{title}</strong><span className={note}>{status(id) === 1 ? '끝냈어요' : status(id) === 2 ? '일부 완료' : detail}</span></span>
          {editor === '편집' ? <Button variant="subtle" className={subtle} onClick={() => remove([...removed, id])}>삭제</Button> : (id === 'past' || id === 'review') && <Button variant="subtle" className={`${subtle} bg-lavender`} onClick={() => go(id === 'review' ? 'hub' : 'problem')}>시작</Button>}
        </li>)}</ul>
        <Button variant="subtle" className={`${subtle} bg-lavender`} iconStart={<Art id="3b4fa55cf9fbbffe" />} onClick={() => setEditor('할 일 추가')}>할 일 추가</Button>
      </>}
      {offset !== 0 && <p className={`${card} ${note}`}>{moved && selection.getDay() === 0 ? '보강일 · 못 끝낸 인강 이어서 보기' : '등록된 할 일이 없어요.'}</p>}
      {editor === '할 일 추가' && <Panel title={editor}><form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); if (text.trim()) { setExtraTasks([...extraTasks, text.trim()]); setText(''); setEditor('') } }}><InputField label="할 일" value={text} onChange={setText} /><Button type="submit" className={action} disabled={!text.trim()}>추가</Button></form></Panel>}
      {['커리큘럼 관리', '교재 진도'].includes(editor) && <Panel title={editor}><p className={note}>{editor === '커리큘럼 관리' ? '김영 독해 올인원 · Day 12' : '등록된 교재 진도가 없어요.'}</p></Panel>}
      <div className="flex flex-wrap justify-center">{['커리큘럼 관리', '교재 진도', '시험 일정'].map((label) => <Button key={label} variant="subtle" className={subtle} onClick={() => label === '시험 일정' ? go('exams') : setEditor(editor === label ? '' : label)}>{label}</Button>)}</div>
    </div>
  </>
}

function Exams({ go, back }: Pick<Props, 'go' | 'back'>) {
  const [only, setOnly] = useState(false)
  const [favorites, setFavorites] = useState<string[]>([])
  const exams = [
    ['12-19', '고려대', '경기대', '숙명여대', '연세대'], ['12-20', '국민대'], ['12-22', '경상국립대', '단국대학교 천안캠퍼스'], ['12-24', '건국대'], ['12-25', '경희대', '경희대학교 국제캠퍼스'], ['12-26', '단국대'], ['12-28', '가천대', '서울대'], ['12-31', '홍익대', '홍익대학교 세종캠퍼스'], ['01-02', '세종대', '성균관대'], ['01-03', '수원대'], ['01-05', '대구가톨릭대', '숭실대'], ['01-06', '서울시립대'], ['01-07', '경성대', '삼육대'], ['01-08', '서울과학기술대', '영남대', '인하대'], ['01-09', '강원대', '건양대', '덕성여대', '동국대학교 WISE캠퍼스'],
  ].flatMap(([day, ...schools]) => schools.map((school) => ({ school, day: `${day.startsWith('12') ? '2026' : '2027'}-${day}` })))
  const visible = only ? exams.filter(({ school }) => favorites.includes(school)) : exams
  return <div className="grid gap-3">
    <Seg values={['내 플랜', '편입 일정']} selected="편입 일정" choose={(value) => { if (value === '내 플랜') go('plan') }} label="플랜 메뉴" />
    <Head title="일정" back={back} /><p className={note}>놓치면 안 되는 일정만 모아 뒀어요</p>
    <div className="flex items-center justify-between gap-2"><h2 className="font-bold">다가오는 시험 {visible.length}</h2><Button variant="subtle" className={subtle} aria-pressed={only} onClick={() => setOnly(!only)}>{only ? '전체 학교 보기' : '관심 학교만 보기'}</Button></div>
    <ul className="divide-y divide-line rounded-panel bg-paper">{visible.map(({ school, day }) => {
      const checked = favorites.includes(school)
      return <li className="flex items-center gap-3 px-panel py-2" key={school}><strong className="text-sm text-brand">{formatDday(daysUntil(day))}</strong><span className="min-w-0 grow"><span className="block font-bold">{school} 편입 필기</span><time className={note} dateTime={day}>{day.replaceAll('-', '.')} 시험</time></span><IconButton variant="subtle" aria-pressed={checked} aria-label={`${school} 관심 학교`} className={`size-touch p-0 ${checked ? 'bg-lavender ring-1 ring-brand' : ''}`} icon={<Art id="9276dcabec457b2b" />} onClick={() => setFavorites(checked ? favorites.filter((value) => value !== school) : [...favorites, school])} /></li>
    })}</ul>
    {visible.length === 0 && <p className={`${card} ${note}`}>표시한 관심 학교가 없어요.</p>}
  </div>
}

function Mentor({ name, go }: Pick<Props, 'name' | 'go'>) {
  const [tab, setTab] = useState('상담')
  const [panel, setPanel] = useState('')
  const [draft, setDraft] = useState('')
  const [requests, setRequests] = useState<string[]>([])
  const [deposit, setDeposit] = useState(name)
  const [confirmed, setConfirmed] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [messages, setMessages] = useState<string[]>([])
  return <>
    <Head title="멘토" name={name} profile={() => go('profile')} />
    <div className="grid gap-section">
      <Seg values={['상담', '마켓', '커뮤니티']} selected={tab} choose={(value) => { if (value === '마켓') go('market'); else if (value === '커뮤니티') go('community'); else { setTab(value); setPanel('') } }} label="멘토 메뉴" />
      {tab !== '상담' ? <Panel title={tab}>{tab === '마켓' ? <><p className={note}>합격 선배가 만든 편입 학습 자료를 찾아보세요.</p><Button variant="subtle" className={subtle} onClick={() => setPanel('필요한 자료 요청하기')}>필요한 자료 요청하기</Button></> : <><p className={note}>학교별 멘티와 공부 이야기를 나눠 보세요.</p><Button variant="subtle" className={subtle} onClick={() => setPanel('커뮤니티 글쓰기')}>글쓰기</Button></>}</Panel> : <>
        <section className="grid gap-3 rounded-panel bg-brand p-panel text-paper">
          <h2 className="text-lg font-bold">합격 선배 1:1 상담</h2><p className="text-sm leading-relaxed">먼저 합격한 선배에게 공부 방향, 슬럼프, 지원 전략을 물어보세요. 상담료(30분 1만원)는 멘토가 정해진 뒤 꼬집 계좌로 보내요.</p>
          <Button variant="subtle" className={`${action} bg-paper text-brand`} onClick={() => setPanel('상담 요청하기')}>상담 요청하기</Button>
        </section>
        <div className="flex items-center justify-between"><h2 className="font-bold">내 상담 {2 + requests.length}</h2><Button variant="subtle" className={subtle} iconStart={<Art id="d3ba94cfb769e96c" />} onClick={() => setPanel('메시지함')}>메시지함</Button></div>
        <div className="divide-y divide-line rounded-panel bg-paper">
          {['남은 두 달 공부 방향이 맞는지 모르겠어요', ...requests].map((subject, index) => <section key={`${subject}-${index}`} className="grid gap-2 p-panel"><div className="flex items-start justify-between gap-2"><h3 className="font-bold">{subject}</h3><span className={`${badge} shrink-0`}>멘토 지원 받는 중</span></div><p className={note}>학습방향·슬럼프 · 화상</p><p className={note}>아직 지원한 멘토가 없어요. 멘토가 지원하면 여기에 보여요.</p></section>)}
          <section className="grid gap-3 p-panel">
            <div className="flex items-start justify-between gap-2"><div><h3 className="font-bold">이화여대 텐블랭크 시간 배분</h3><p className={note}>학교별 전략 · 채팅</p></div><span className={badge}>매칭 완료</span></div>
            <div className="flex items-center gap-2"><span className="grid size-9 place-items-center rounded-full bg-brand font-bold text-paper">김</span><span><strong className="block">김OO 멘토</strong><span className={note}>한양대 영어영문학과</span></span></div>
            <div className="grid grid-cols-2 gap-2"><Button className={action} iconStart={<Art id="b975941830c4d8e9" />} onClick={() => setPanel('상담방 입장')}>상담방 입장</Button><Button variant="subtle" className={`${subtle} bg-lavender`} onClick={() => setPanel('상담 방법 보기')}>상담 방법 보기</Button></div>
            <div><div className="flex items-center justify-between"><h3 className="flex items-center gap-1 text-sm font-bold text-brand"><Art id="4156c1a679c5d9a6" />학습 데이터 리포트</h3><Button variant="subtle" className={subtle} iconStart={<Art id="62a392c78fad3a6f" />} onClick={() => setFeedback('학습 리포트를 확인했어요.')}>갱신</Button></div><p className={note}>멘토에게 전달된 내 기출 학습 현황이에요.</p><p className="text-sm font-bold">아직 쌓인 기출 학습데이터가 없어요.</p></div>
            <div className="grid gap-2 rounded-control bg-lavender p-3"><p className="text-sm">상담료 <strong>30분 1만원</strong> · 미리보기에서는 실제 입금하지 마세요.</p><div className="flex items-center justify-between gap-2"><span><span className={`block ${note}`}>토스뱅크 · 예시 계좌</span><strong>1002-5651-2441</strong></span><Button variant="subtle" className={subtle} iconStart={<Art id="579bf24ef69392c4" />} onClick={async () => { try { await navigator.clipboard.writeText('1002-5651-2441'); setFeedback('예시 계좌를 복사했어요.') } catch { setFeedback('복사하지 못했어요.') } }}>복사</Button></div><div className="flex flex-wrap items-end gap-2"><div className="min-w-0 grow"><InputField label="입금자명" value={deposit} onChange={setDeposit} /></div><Button className={action} disabled={!deposit.trim() || confirmed} onClick={() => { setConfirmed(true); setFeedback('예시 입금 상태를 이 화면에 표시했어요.') }}>{confirmed ? '확인 대기' : '입금했어요'}</Button></div></div>
            <Button variant="subtle" className={subtle} onClick={() => setPanel('후기 남기기')}>상담을 마쳤다면 후기 남기기</Button>
          </section>
        </div>
        <Button className={action} onClick={() => setPanel('상담 요청하기')}>새 상담 신청하기</Button>
      </>}
      {panel && <Panel title={panel}>
        {panel === '상담 방법 보기' ? <p className={note}>매칭이 완료되면 상담방에서 멘토와 날짜와 시간을 정해요.</p> : <>
          {(panel === '상담방 입장' || panel === '메시지함') && (messages.length ? messages.map((value, index) => <p key={index} className="rounded-control bg-lavender p-3">{value}</p>) : <p className={note}>아직 보낸 메시지가 없어요.</p>)}
          <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); if (!draft.trim()) return; if (panel === '상담 요청하기') setRequests([...requests, draft.trim()]); else if (panel === '상담방 입장' || panel === '메시지함') setMessages([...messages, draft.trim()]); setFeedback('이 미리보기에서만 반영됐어요. 실제로 전송되지 않았어요.'); setDraft(''); if (panel !== '상담방 입장' && panel !== '메시지함') setPanel('') }}><InputField label="내용" value={draft} onChange={setDraft} /><Button type="submit" className={action} disabled={!draft.trim()}>미리보기에 저장</Button></form>
        </>}
        <Button variant="subtle" className={subtle} onClick={() => { setPanel(''); setDraft('') }}>닫기</Button>
      </Panel>}
      {feedback && <p role="status" className={note}>{feedback}</p>}
    </div>
  </>
}

function Profile({ name, setName, earned, go, back }: Pick<Props, 'name' | 'setName' | 'earned' | 'go' | 'back'>) {
  const [panel, setPanel] = useState('')
  const [draft, setDraft] = useState(name)
  const [enabled, setEnabled] = useState(true)
  const sections: [string, Array<[string, string, string, View?]>][] = [
    ['내 학습', [['맞춤 학습 리포트', '나의 약점 분석 · 학교별 분석', 'e3aad07e01863725'], ['학습하기', '오답노트 · 기출분석 · 복습노트 · 미복습 4', '97fc27e403aaf39f', 'study'], ['나의 플랜', '인강 커리큘럼 · My plan', '57c9e45f86df8d6b', 'plan']]],
    ['멘토', [['멘토 상담', '진행 중 2 · 완료 0', '8a8cb7431d39c045', 'mentor'], ['구매 목록', '내 자료함', '6667165b0145a98d', 'library'], ['커뮤니티', '멘티 커뮤니티 · 멘토에게 질문하기', '823d68786dfd2ec7', 'community'], ['합격자 멘토로 활동하기', '합격 서류로 인증하면 상담·자료 판매를 할 수 있어요', '88e779a38bcaa408', 'mentorMode']]],
    ['', [['운영진 도구', '입금·상담료 확인 · 자료 검수 · 멘토 인증 · 정산', '1c273f415ebd312f'], ['알림 설정', '알림 · 계정 · 약관 · 회원 탈퇴', '9a289d0f143061f9'], ['시작 화면 보기', '', '975722c193397a0b', 'entry']]],
  ]
  return <>
    <Head title={panel || '프로필'} back={panel ? () => setPanel('') : back} />
    {panel ? panel === '프로필 수정' ? <Panel title="내 정보"><form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) { setName(draft.trim()); setPanel('') } }}><InputField label="이름" value={draft} onChange={setDraft} /><Button type="submit" className={action} disabled={!draft.trim()}>저장</Button></form></Panel>
      : <Panel title={panel}>{panel === '알림 설정' ? <Button variant="subtle" className={subtle} aria-pressed={enabled} onClick={() => setEnabled(!enabled)}>학습 알림 {enabled ? '켜짐' : '꺼짐'}</Button> : panel === '맞춤 학습 리포트' ? <Stats items={[[4, '미복습 오답'], ['98점', '최근 기출']]} /> : <p className={note}>이 미리보기에서는 실제 계정, 결제 및 인증 정보를 사용하지 않아요.</p>}</Panel>
      : <div className="grid gap-section">
        <Panel title={name}><p className={note}>인강·독학 · 한양대학교 영어영문학과 목표 · {targetDay}</p><Button variant="subtle" className={`${subtle} justify-self-start`} iconEnd={<Art id="5fb832d52bab28a1" />} onClick={() => setPanel('프로필 수정')}>프로필 수정</Button></Panel>
        <div className="grid grid-cols-4 gap-2">{[[4, '오답'], [4, '외운 단어'], ['0일', '연속'], [1500 + earned, '포도알']].map(([value, label]) => label === '포도알' ? <Button key={label} variant="subtle" className="flex h-auto min-w-0 flex-col items-start rounded-panel bg-paper p-2 text-ink" onClick={() => go('grapes')}><strong className="text-lg">{value}</strong><span className="text-xs text-muted">{label}</span></Button> : <div className="min-w-0 rounded-panel bg-paper p-2" key={label}><strong className="text-lg">{value}</strong><p className="text-xs text-muted">{label}</p></div>)}</div>
        {sections.map(([section, items]) => <section className="grid gap-2" key={section}>{section && <h2 className="text-sm font-bold">{section}</h2>}<div className="overflow-hidden rounded-panel bg-paper">{items.map(([title, detail, icon, route]) => <MenuRow key={title} {...{ title, detail, icon }} trailing="30e69863be46f96a" open={() => route ? go(route) : setPanel(title)} />)}</div></section>)}
      </div>}
  </>
}

function Notifications({ back }: Pick<Props, 'back'>) {
  const [tab, setTab] = useState('전체')
  return <><Head title="알림" back={back} /><Seg values={['전체', '학습', '멘토']} selected={tab} choose={setTab} label="알림 분류" /><p role="status" className={`py-empty text-center ${note}`}>{tab === '전체' ? '아직 알림이 없어요.' : `아직 ${tab} 알림이 없어요.`}</p><p className={note}>알림 설정은 프로필 &gt; 설정에서 바꿀 수 있어요.</p></>
}

function Grapes({ earned, back }: Pick<Props, 'earned' | 'back'>) {
  return <>
    <Head title="포도알 미션" back={back} backId="cad7aad37fdbaa8a" />
    <div className="grid gap-section">
      <p className={note}>미션을 하나 끝낼 때마다 포도알이 하나씩 쌓여요. 7알을 모으면 포도 한 송이가 돼요.</p>
      <div className={`${card} grid justify-items-center gap-2`}><Art id="baf6980e5b01faef" /><p className="text-sm font-bold text-brand">{5 - earned}알 더 모으면 한 송이 완성</p></div>
      <Panel title="보유한 포도알"><p className="text-word font-bold">{(1500 + earned).toLocaleString('ko-KR')}<span className="text-sm text-brand">알</span></p><p className={note}>포도 214송이 + {2 + earned}알</p><div className="rounded-control bg-lavender p-3"><strong>포도알 쓰는 곳</strong><p className={note}>질문 게시판에 질문을 올릴 때 질문 1개에 포도 1송이(7알)를 써요.</p></div></Panel>
      <section><h2 className="mb-2 text-sm font-bold">이번 달 수확 {earned}알</h2><Stats items={[[`${earned}알`, `${date.getMonth() + 1}월에 모은 알`], [`${2 + earned}/7`, '지금 채우는 송이'], ['214송이', '채운 송이']]} /></section>
      <Panel title="포도알 모으는 방법">{['오늘의 복습하기', '오답노트 작성하고 교정 받기', '기출 1세트 풀고 오답노트하기', '구매한 자료에 후기 남기기'].map((title) => <p className="flex justify-between gap-2 border-b border-line py-2 last:border-none" key={title}><span>{title}</span><strong className="shrink-0 text-brand">+1알</strong></p>)}</Panel>
      <p className={note}>미션마다 하루 한 번 받을 수 있어요. 후기는 자료마다 한 번만 받아요.</p>
      <Panel title="포도알 사용내역"><p className="text-center font-bold">아직 내역이 없어요</p><p className={`text-center ${note}`}>홈의 오늘 미션을 끝내면 첫 포도알이 들어와요.</p></Panel>
    </div>
  </>
}

const quizzes = [
  ['시제', 'I have lived in Seoul since 2020.', true, 'since 2020은 시작 시점을 나타내고, 현재완료와 함께 쓸 수 있어요.'],
  ['수 일치', 'Each of the books are on the shelf.', false, 'Each가 주어이므로 is를 써요.'],
  ['관계사', 'This is the book that I bought yesterday.', true, '목적격 관계대명사 that의 올바른 쓰임이에요.'],
  ['동명사', 'She suggested to take a break.', false, 'suggest 다음에는 taking처럼 동명사가 와요.'],
  ['가정법', 'If I were you, I would wait.', true, '현재 사실과 반대되는 상황을 가정하는 문장이에요.'],
] as const

function Quiz({ back, onQuizDone }: Pick<Props, 'back' | 'onQuizDone'>) {
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<boolean[]>([])
  const [finished, setFinished] = useState(false)
  const [writing, setWriting] = useState(false)
  const [memo, setMemo] = useState('')
  const [saved, setSaved] = useState('')
  const current = quizzes[index]
  const picked = answers[index]
  const score = answers.filter((value, position) => value === quizzes[position][2]).length
  if (finished) return <><Head title={writing ? '오답노트 쓰기' : '오늘의 문법 퀴즈 결과'} back={writing ? () => setWriting(false) : back} /><Panel title={writing ? '틀린 문제 정리' : `${score} / ${quizzes.length} 정답`}>
    {writing ? <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (memo.trim()) { setSaved(memo.trim()); setWriting(false) } }}><InputField label="왜 틀렸는지 적어 보세요" value={memo} onChange={setMemo} /><Button className={action} type="submit" disabled={!memo.trim()}>저장</Button></form> : <><p className={note}>오늘의 문법 퀴즈 완료 · 포도알 +1</p>{quizzes.filter((question, i) => question[2] !== answers[i]).map((question) => <p key={question[1]} className="rounded-control bg-lavender p-3 text-sm">{question[1]} · {question[3]}</p>)}{saved && <p role="status" className={note}>오답 메모: {saved}</p>}{score < quizzes.length && <Button variant="subtle" className={subtle} onClick={() => setWriting(true)}>틀린 문제 오답노트 쓰기</Button>}<Button className={action} onClick={back}>홈으로 돌아가기</Button></>}
  </Panel></>
  return <div className="flex grow flex-col gap-4">
    <header className="flex items-center gap-3"><IconButton variant="subtle" aria-label="퀴즈 닫기" className="size-touch p-0" icon={<Art id="c10364ce2810f20d" />} onClick={back} /><div aria-hidden="true" className="flex grow gap-1">{quizzes.map((question, position) => <span key={question[1]} className={`h-1.5 flex-1 rounded-full ${position <= index ? 'bg-reward' : 'bg-track'}`} />)}</div><p className={note}>{index + 1}/{quizzes.length}</p></header>
    <section className="mt-6 grid gap-4"><p className={note}><span className={badge}>{current[0]}</span> 편입 빈출</p><h1 className="text-sm font-bold text-muted">이 문장, 어법상 맞을까요?</h1><p lang="en" className="font-question text-page font-semibold text-title-ink">{current[1]}</p></section>
    <div className="mt-auto grid gap-3 pt-6">
      {picked === undefined ? <><div className="grid grid-cols-2 gap-3">{[true, false].map((choice) => <Button variant="subtle" key={String(choice)} className="flex h-auto min-h-quiz-choice flex-col rounded-panel bg-paper text-title-ink" onClick={() => setAnswers([...answers, choice])}><strong className="text-word">{choice ? 'O' : 'X'}</strong><span className="text-sm">{choice ? '맞아요' : '틀려요'}</span></Button>)}</div><p className={`text-center ${note}`}>문장이 맞으면 O, 틀리면 X를 눌러요</p></> : <Panel title={picked === current[2] ? '정답이에요!' : '틀렸어요. 해설을 확인해요'}><p role="status" className={note}>{current[3]}</p><Button className={action} onClick={() => { if (index + 1 === quizzes.length) { setFinished(true); onQuizDone() } else setIndex(index + 1) }}>{index + 1 === quizzes.length ? '결과 보기' : '다음 문제'}</Button></Panel>}
    </div>
  </div>
}

function Problem({ back, go }: Pick<Props, 'back' | 'go'>) {
  const [filter, setFilter] = useState('전체 3')
  const [index, setIndex] = useState(0)
  const [pick, setPick] = useState<number | null>(null)
  const [checked, setChecked] = useState(false)
  const [skip, setSkip] = useState(false)
  const prompts = [
    'Calculus is (A) different from the mathematics that you have studied previously. Calculus is less static and more (B).',
    'The researcher evaluated the evidence before drawing a conclusion.',
    'Although the samples differed in size, the results were consistent.',
  ]
  const total = filter === '전체 3' ? 3 : 1
  const question = filter === '논리 1' ? 1 : index
  return <div className="grid gap-3">
    <div className="flex gap-2"><Button variant="subtle" className={`${subtle} bg-paper`} onClick={() => go('study')}>작성하기</Button><Button variant="subtle" className={`${subtle} bg-lavender`} onClick={() => go('study')}>모아보기</Button></div>
    <Head title="문제 복습" back={back} />
    <p className={note}>틀렸던 문제를 다시 풀고, 그때 내 생각과 교정 한 줄로 확인해요.</p>
    <Seg values={['전체 3', '독해 1', '논리 1']} selected={filter} choose={(value) => { setFilter(value); setIndex(0); setPick(null); setChecked(false) }} label="문제 유형" />
    <div className="flex justify-between gap-2 text-sm"><strong>{filter.split(' ')[0]} {index + 1} / {total}</strong><span className="text-brand">기출 · 이화여대 2023</span></div>
    <progress className="w-full accent-brand" value={index + 1} max={total} aria-label="문제 복습 진행도" />
    <div className={`${card} grid gap-2`}><p className="text-sm font-bold text-brand">{question === 1 ? '논리' : '독해'} · 지난번 ✕ (12/15)</p><p lang="en" className="font-passage leading-relaxed">{prompts[question]}</p></div>
    <Panel title="답을 고르기 전에, 지문부터 이해했는지 확인해요">
      {!skip && <><p className={note}>답을 고르는 데 필수인 질문이에요. 짧게 내 말로 적어 보세요.</p>{['1. 이 글의 핵심 소재(주제)는 무엇인가요?', '2. 글 전체 흐름을 한 문장으로 정리해 보세요 (도입, 전개, 결론)', '3. 이 문장을 해석해 보세요'].map((label, i) => <div className="grid gap-2" key={`${question}-${i}`}>{i === 2 && <p lang="en" className="rounded-control bg-lavender p-3 text-sm text-brand">{prompts[question].split('. ')[0]}.</p>}<InputField label={label} placeholder={['한 줄로 적어 보세요', '예: A라는 통념이 있지만 B이고, 결국 C', '직역 대신 뜻이 통하게'][i]} /></div>)}</>}
      <Button variant="subtle" className={`${subtle} justify-self-start`} onClick={() => setSkip(!skip)}>{skip ? '질문 다시 보기' : '질문 없이 바로 푸는 게 나아요'}</Button>
    </Panel>
    <Panel title="정답 번호를 골라 주세요"><div className="grid grid-cols-5 gap-1">{symbols.map((label, position) => <Button variant="subtle" key={label} disabled={checked} aria-pressed={pick === position} className={`${subtle} px-0 ${pick === position ? 'bg-brand text-paper' : 'bg-lavender'}`} onClick={() => setPick(position)}>{label}</Button>)}</div></Panel>
    <div><h2 className="text-sm font-bold">그때 왜 틀렸을까요?</h2><p role="status" className={note}>{checked ? `예시 정답은 ${symbols[[1, 2, 0][question]]}예요. 문장에서 판단의 근거가 되는 말을 다시 확인해 보세요.` : '풀고 나면 보여요. 한 번 더 풀어 보세요.'}</p></div>
    <Button className={action} disabled={pick === null} onClick={() => { if (!checked) setChecked(true); else if (index + 1 < total) { setIndex(index + 1); setPick(null); setChecked(false) } else back() }}>{!checked ? '정답 확인' : index + 1 < total ? '다음 문제' : '복습 완료'}</Button>
  </div>
}

export function Reminder({ close, save, initial }: { close: () => void; save: (value: string) => void; initial: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [option, setOption] = useState(['오전 9시', '오후 11시'].includes(initial) ? initial : '직접 입력')
  const [time, setTime] = useState(initial || '오후 9시')
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close() }, [])
  return <dialog ref={dialog} aria-labelledby="reminder-title" onCancel={(event) => { event.preventDefault(); close() }} className="fixed inset-x-0 top-auto bottom-0 mx-auto m-0 w-full max-w-xl max-h-dvh overflow-y-auto rounded-t-panel bg-paper p-panel text-ink backdrop:bg-title-ink/35">
    <div className="mx-auto mb-5 h-1 w-9 rounded-full bg-track" aria-hidden="true" />
    <span className="mb-3 grid size-10 place-items-center rounded-control bg-lavender"><Art id="e53eb83fd1d4b5e1" /></span>
    <h2 id="reminder-title" className="mb-2 text-lg font-bold">복습할 시간을 알려 드릴까요?</h2>
    <p className={note}>잊기 직전에 다시 보는 게 복습의 핵심이에요. 이 미리보기에서는 시간만 저장되고 실제 알림은 발송되지 않아요.</p>
    <form className="mt-4 grid gap-3" onSubmit={(event) => { event.preventDefault(); const value = option === '직접 입력' ? time.trim() : option; if (value) save(value) }}>
      <p className="text-sm font-bold">언제 알려 드릴까요?</p><Seg values={['오전 9시', '오후 11시', '직접 입력']} selected={option} choose={setOption} label="복습 알림 시간" />
      {option === '직접 입력' && <InputField label="시간 직접 입력" value={time} onChange={setTime} />}
      <Button className={action} type="submit" disabled={option === '직접 입력' && !time.trim()}>알림 받기</Button>
      <Button className={subtle} type="button" variant="subtle" onClick={close}>나중에 할게요</Button>
    </form>
  </dialog>
}

export function PrototypePages(props: Props) {
  switch (props.page) {
    case 'entry': return <Entry {...props} />
    case 'omr': return <Omr {...props} />
    case 'market': case 'library': return <Market {...props} library={props.page === 'library'} />
    case 'community': return <Community {...props} />
    case 'mentorMode': return <MentorMode {...props} />
    case 'study': return <Study {...props} />
    case 'plan': return <Plan {...props} />
    case 'mentor': return <Mentor {...props} />
    case 'profile': return <Profile {...props} />
    case 'notifications': return <Notifications {...props} />
    case 'grapes': return <Grapes {...props} />
    case 'quiz': return <Quiz {...props} />
    case 'problem': return <Problem {...props} />
    case 'exams': return <Exams {...props} />
    case 'syntax': return <><Head title="구문 복습" back={props.back} /><div className="grid justify-items-center gap-3 pt-empty text-center"><span className="grid size-10 place-items-center rounded-control bg-lavender"><Art id="8af69ae567cfbd85" /></span><h2 className="font-bold">오늘 복습할 구문이 없어요</h2><p className={note}>오답노트에 '해석이 안 됐던 문장'을 넣으면 다음 날부터 여기에 나와요.</p></div></>
  }
}
