import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconButton, InputField } from '@figma/astraui'
import type { View } from './App'

type Route = { go: (view: View) => void; back: () => void; name: string; setName: (value: string) => void }
const action = 'min-h-touch rounded-control font-bold'
const quiet = `${action} bg-lavender text-brand`
const card = 'rounded-panel bg-paper p-panel'
const note = 'text-sm leading-relaxed text-muted'
const backId = '870f0c3e68cca780'

function Art({ id }: { id: string }) {
  const [failed, setFailed] = useState(false)
  return failed ? <span aria-hidden="true">·</span> : <img alt="" src={`/assets/${id}.svg`} onError={() => setFailed(true)} />
}

function Title({ title, back }: { title: string; back: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => { ref.current?.focus() }, [title])
  return <header className="flex items-center gap-2"><IconButton variant="subtle" aria-label="뒤로" icon={<Art id={backId} />} className="size-touch shrink-0 p-0" onClick={back} /><h1 ref={ref} tabIndex={-1} className="text-page font-bold text-title-ink">{title}</h1></header>
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className={`${card} grid gap-3`}><h2 className="font-bold text-title-ink">{title}</h2>{children}</section>
}

function MentorTabs({ go, active }: { go: Route['go']; active: View }) {
  return <nav aria-label="멘토 메뉴" className="flex flex-wrap gap-1 self-start rounded-control bg-track p-1">{([['상담', 'mentor'], ['마켓', 'market'], ['커뮤니티', 'community']] as const).map(([title, route]) => <Button key={route} variant="subtle" aria-current={active === route ? 'page' : undefined} className={`${action} ${active === route ? 'bg-paper text-brand' : 'text-muted'}`} onClick={() => go(route)}>{title}</Button>)}</nav>
}

export function Entry({ go, back, name, setName }: Route) {
  const [step, setStep] = useState('시작')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [draft, setDraft] = useState(name)
  const [role, setRole] = useState('편입 준비생')
  const [school, setSchool] = useState('')
  const [sent, setSent] = useState(false)
  const home = () => { setPassword(''); go('home') }
  return <div className="mx-auto grid w-full max-w-sm gap-section pt-screen-inset">
    {step === '시작' || step === '로그인' ? <div className="grid justify-items-center gap-3 py-section text-center"><span className="grid size-16 place-items-center rounded-panel bg-brand"><Art id="d08c3222f2aaf9df" /></span><h1 className="text-page font-bold text-title-ink">{step === '시작' ? '꼬집' : '오늘도 합격에 한 걸음 더'}</h1><p className={note}>2027 편입 합격생이 되는 그날까지</p></div> : <Title title={step} back={() => setStep('로그인')} />}
    {step === '시작' ? <>
      <Button className={action} onClick={() => setStep('로그인')}>로그인</Button>
      <Button variant="subtle" className={quiet} onClick={() => setStep('회원가입')}>회원가입</Button>
      <Button variant="subtle" className={action} onClick={() => go('market')}>비회원으로 자료 둘러보기</Button>
      <Button variant="subtle" className={action} onClick={back}>이전 화면</Button>
    </> : step === '목표 설정' ? <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) { setName(draft.trim()); home() } }}>
      <p className={note}>편입 준비 상태를 알려주세요.</p>
      <div className="grid grid-cols-2 gap-2">{['편입 준비생', '합격자'].map((item) => <Button type="button" variant="subtle" key={item} aria-pressed={role === item} className={`${quiet} ${role === item ? 'ring-1 ring-brand' : ''}`} onClick={() => setRole(item)}>{item}</Button>)}</div>
      <InputField label="이름" value={draft} onChange={setDraft} />
      <InputField label={role === '합격자' ? '합격한 학교' : '목표 학교'} value={school} onChange={setSchool} />
      <Button type="submit" className={action} disabled={!draft.trim() || !school.trim()}>꼬집 시작하기</Button>
    </form> : <>
      {step === '로그인' && <><Button variant="subtle" className={`${action} bg-paper text-ink`} iconStart={<Art id="90095a49d5d77b91" />} onClick={home}>Google로 계속하기</Button><p className={`text-center ${note}`}>또는 이메일로</p></>}
      <p className={note}>미리보기입니다. 실제 계정 정보나 비밀번호를 입력하지 마세요.</p>
      <form className="grid gap-3" onSubmit={(event) => {
        event.preventDefault()
        if (step === '비밀번호를 잊었나요?') setSent(true)
        else if (step === '회원가입') { setPassword(''); setStep('목표 설정') }
        else home()
      }}>
        <div className="flex items-end gap-2 rounded-control bg-paper px-3 py-2"><span className="mb-2"><Art id="e21c7395c4509cd0" /></span><div className="min-w-0 grow"><InputField label="이메일" type="email" value={email} onChange={setEmail} /></div></div>
        {step !== '비밀번호를 잊었나요?' && <div className="flex items-end gap-2 rounded-control bg-paper px-3 py-2"><span className="mb-2"><Art id="de696dd35ed1ae7a" /></span><div className="min-w-0 grow"><InputField label="비밀번호" type="password" value={password} onChange={setPassword} /></div></div>}
        <Button type="submit" className={action} disabled={!email.includes('@') || (step !== '비밀번호를 잊었나요?' && !password)}>{step === '비밀번호를 잊었나요?' ? '재설정 안내 보기' : step}</Button>
      </form>
      {step === '비밀번호를 잊었나요?' && sent && <p role="status" className={note}>재설정 요청 예시예요. 실제 이메일은 보내지 않았어요.</p>}
      {step === '로그인' && <><Button variant="subtle" className={action} onClick={() => setStep('비밀번호를 잊었나요?')}>비밀번호를 잊었나요?</Button><Button variant="subtle" className={action} onClick={() => setStep('회원가입')}>아직 계정이 없나요? 회원가입</Button></>}
    </>}
  </div>
}

export function Omr({ back }: Route) {
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [mode, setMode] = useState('채점·리포트')
  const [graded, grade] = useState(false)
  const [custom, setCustom] = useState(false)
  const [key, setKey] = useState('')
  const [details, setDetails] = useState(false)
  const questions = Array.from({ length: 35 }, (_, i) => i + 1)
  const count = Object.keys(answers).length
  const score = questions.filter((num) => answers[num] === (custom ? Number(key[num - 1]) : (num * 3 % 5) + 1)).length
  return <div className="grid gap-section">
    <div className="flex flex-wrap gap-1 rounded-control bg-track p-1" role="group" aria-label="기출분석 메뉴">{['채점·리포트', '문항 보기', '학교 분석'].map((title) => <Button key={title} variant="subtle" className={`${action} grow ${mode === title ? 'bg-paper text-brand' : 'text-muted'}`} aria-pressed={mode === title} onClick={() => setMode(title)}>{title}</Button>)}</div>
    <Title title="한양대 2025 편입영어" back={back} />
    <p className={note}>답안을 마킹하면 바로 채점해요</p>
    <Panel title={`입력 진행 ${count} / 35`}><progress value={count} max={35} aria-label="답안 입력 진행" className="w-full accent-brand" /></Panel>
    <Button variant="subtle" className={`${action} justify-between bg-paper text-ink`} aria-expanded={details} onClick={() => setDetails(!details)}>시험 정보 <Art id="0dfbe64b170ecfdf" /></Button>
    {details && <p className={`${card} ${note}`}>일반편입 · 영어 · 인문 · 35문항 · 5지선다</p>}
    {mode === '학교 분석' ? <Panel title="학교 분석"><p className={note}>{graded ? `이번 연습에서 ${score}문항을 맞혔어요.` : '답안을 채점하면 이 화면에서 결과를 확인할 수 있어요.'}</p><Button className={action} onClick={() => setMode('채점·리포트')}>채점·리포트</Button></Panel> :
      mode === '문항 보기' || graded ? <Panel title={graded ? `채점 결과 · ${score} / 35` : '문항별 답안'}>
        <p className={note}>연습용 예시 정답으로 표시해요. 실제 기출 정답이 아니에요.</p><ol className="divide-y divide-line">{questions.map((num) => <li key={num} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><strong>{num}번</strong><span>내 답 {answers[num] ?? '미입력'}{graded && ` · 정답 ${custom ? key[num - 1] : (num * 3 % 5) + 1}`}</span></li>)}</ol><Button className={action} onClick={() => { grade(false); setMode('채점·리포트') }}>답안 수정</Button>
      </Panel> : <>
        <div className={`${card} grid gap-2`}><strong className="flex items-center gap-2 text-brand"><Art id="833fc28133696712" />꼬집에 이 시험 정답이 있어요</strong><p className={note}>미리보기에서는 예시 정답으로 채점해요.</p><Button variant="subtle" className={quiet} aria-pressed={custom} onClick={() => setCustom(!custom)}>내 시험지 정답으로 채점하기</Button>{custom && <InputField label="정답 35개 (1~5, 공백 없이)" value={key} onChange={setKey} />}</div>
        <Panel title="OMR 답안 · 내 답"><ol className="grid gap-1">{questions.map((num) => <li key={num} className="grid grid-cols-6 items-center gap-1" role="group" aria-label={`${num}번 답안`}><span className="text-sm font-bold">{num}</span>{[1, 2, 3, 4, 5].map((value) => <Button key={value} aria-label={`${num}번 ${value} 선택`} variant="subtle" aria-pressed={answers[num] === value} className={`min-h-touch min-w-0 rounded-full border border-line p-0 ${answers[num] === value ? 'bg-brand text-paper' : 'text-muted'}`} onClick={() => setAnswers({ ...answers, [num]: value })}>{value}</Button>)}</li>)}</ol></Panel>
        <Button className={action} disabled={count === 0 || (custom && !/^[1-5]{35}$/.test(key))} onClick={() => { grade(true); window.scrollTo(0, 0) }}>채점하기</Button>
      </>}
  </div>
}

const product = '한양대 영어 핵심 어휘 1200'
export function Market({ go, back, name, library }: Route & { library: boolean }) {
  const [stage, setStage] = useState('')
  const [saved, save] = useState(false)
  const [payer, setPayer] = useState(name)
  const [purchased, buy] = useState(() => { try { return sessionStorage.getItem('kkojip-order-preview') === 'pending' } catch { return false } })
  const [status, setStatus] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (stage === '주문 확인') dialog.current?.showModal() }, [stage])
  return <div className="grid gap-section">
    <MentorTabs go={go} active="market" />
    <Title title={library ? '내 자료함' : stage === '판매자' ? '판매자 프로필' : stage ? '자료 상세보기' : '마켓'} back={stage ? () => setStage('') : back} />
    {library ? <Panel title="구매한 자료">{purchased ? <><strong>{product}</strong><p className={note}>입금 확인 대기 · 예시 주문</p></> : <p className={note}>아직 구매한 자료가 없어요.</p>}<Button className={action} onClick={() => go('market')}>마켓 보기</Button></Panel> :
      !stage ? <><Panel title="합격 선배의 자료"><Button variant="subtle" className={`${quiet} h-auto whitespace-normal py-3`} onClick={() => setStage('상세')}>{product} · 9,900원</Button></Panel><Button className={quiet} variant="subtle" onClick={() => go('library')}>내 자료함</Button></> :
      stage === '판매자' ? <Panel title="김OO 멘토"><p className={note}>한양대 영어영문학과 · 상담 12회</p><Button className={action} onClick={() => go('mentor')}>상담 보기</Button></Panel> : <>
        <div className={`${card} grid justify-items-center gap-2 bg-lavender py-section text-brand`}><Art id="34dcd563fe45d189" /><strong>PDF · 2.3MB</strong><p className={note}>구매 후 내 자료함에서 열려요</p></div>
        <Panel title={product}><p>9,900원 · 4.9 (리뷰 31)</p><p className={note}>어휘 · 판매 128</p><Button variant="subtle" className={quiet} aria-pressed={saved} iconStart={<Art id="5c27e6bc74914c4f" />} onClick={() => save(!saved)}>{saved ? '저장됨' : '저장'}</Button></Panel>
        <Panel title="자료 소개"><p className={note}>한양대 편입 영어의 핵심 어휘를 모았어요.</p><Button variant="subtle" className={quiet} iconEnd={<Art id="90d973f4ad8c26a5" />} onClick={() => setStage('판매자')}>멘토 프로필 보기</Button></Panel>
        <Panel title="후기"><p className={note}>단어만 외웠는데 빈칸 정답률이 올랐어요.</p></Panel>
        <Button className={action} onClick={() => setStage('주문 확인')}>구매하기</Button>
      </>}
    {stage === '주문 확인' && <dialog ref={dialog} aria-labelledby="order-title" onClose={() => setStage('상세')} className="fixed inset-x-0 top-auto bottom-0 mx-auto max-h-dvh w-full max-w-xl overflow-y-auto rounded-t-panel bg-paper p-panel text-ink backdrop:bg-title-ink/40">
      <form className="grid gap-section" onSubmit={(event) => { event.preventDefault(); if (payer.trim()) { try { sessionStorage.setItem('kkojip-order-preview', 'pending') } catch {} buy(true); go('library') } }}>
        <div className="flex items-center justify-between"><h2 id="order-title" className="text-lg font-bold">주문 확인</h2><IconButton type="button" aria-label="닫기" variant="subtle" className="size-touch" icon={<Art id="4800447f74b6b487" />} onClick={() => dialog.current?.close()} /></div>
        <strong>{product} · 9,900원</strong><p className={note}>PDF · 입금 확인 후 내 자료함에서 열 수 있어요</p>
        <div className="flex flex-wrap items-center justify-between gap-2"><span>김OO 멘토</span><Button type="button" className={quiet} variant="subtle" onClick={() => setStage('판매자')}>판매자 프로필 보기</Button></div>
        <strong>입금할 금액 · 9,900원</strong><div className="flex items-center justify-between gap-2 rounded-control bg-lavender p-3"><span>토스뱅크 · 예시 계좌</span><Button type="button" variant="subtle" className={action} iconStart={<Art id="579bf24ef69392c4" />} onClick={() => setStatus('미리보기에서는 실제 계좌를 복사하지 않아요.')}>복사</Button></div>
        <InputField label="입금자명" value={payer} onChange={setPayer} /><p role="status" className={note}>{status || '실제로 입금하지 마세요. 주문 상태만 이 탭에 저장돼요.'}</p>
        <Button type="submit" className={action} disabled={!payer.trim()}>입금했어요</Button>
      </form>
    </dialog>}
  </div>
}

const firstPost = { title: '독학으로 한양대 영문 합격했어요', body: '인강 하나만 끝까지 듣고, 기출은 10개년 3회독 했어요. 논리는 신호어 표시부터 습관 들이세요.' }
export function Community({ go, back }: Route) {
  const [step, setStep] = useState('입장')
  const [school, setSchool] = useState('한양대학교')
  const [agree, setAgree] = useState(false)
  const [post, setPost] = useState(firstPost)
  const [posts, setPosts] = useState([firstPost, { title: '편입 영어 기출 스터디 모집', body: '매주 기출을 한 세트 풀고 풀이를 공유해요.' }])
  const [saved, save] = useState<string[]>([])
  const [comments, setComments] = useState<Record<string, string[]>>({})
  const [comment, setComment] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [options, setOptions] = useState(false)
  const [reaction, react] = useState<string[]>([])
  const shown = comments[post.title] ?? []
  return <div className="grid gap-section"><MentorTabs go={go} active="community" /><Title title={step === '상세' ? '합격후기' : step === '목록' || step === '입장' ? '멘티 커뮤니티' : step} back={step === '입장' || step === '목록' ? back : () => setStep('목록')} />
    {step === '입장' ? <Panel title="학교와 약속"><InputField label="목표 학교" value={school} onChange={setSchool} /><Button variant="subtle" className={quiet} aria-pressed={agree} onClick={() => setAgree(!agree)}>{agree ? '✓ ' : ''}커뮤니티 약속에 동의해요</Button><Button className={action} disabled={!agree || !school.trim()} onClick={() => setStep('목록')}>커뮤니티 입장</Button></Panel> :
      step === '상세' ? <>
        <section className={`${card} grid gap-3`}><div className="flex items-center justify-between gap-2"><p className="text-sm font-bold text-brand">합격후기 · {school} 영어영문학과</p><IconButton variant="subtle" aria-label="글 옵션" aria-expanded={options} icon={<Art id="8164e20e43fa91e4" />} className="size-touch" onClick={() => setOptions(!options)} /></div>{options && <Button variant="subtle" className={quiet} onClick={() => { setOptions(false); setStep('목록') }}>목록으로</Button>}<h2 className="text-lg font-bold">{post.title}</h2><p className={note}>합격한선배 · 3시간 전</p><p>{post.body}</p><div className="flex flex-wrap items-center gap-2"><IconButton variant="subtle" aria-label="공감" aria-pressed={reaction.includes(post.title)} icon={<Art id="094abb0373aa1ed8" />} className={`size-touch ${reaction.includes(post.title) ? 'bg-lavender' : ''}`} onClick={() => react(reaction.includes(post.title) ? reaction.filter((item) => item !== post.title) : [...reaction, post.title])} /><Button variant="subtle" className={quiet} aria-pressed={saved.includes(post.title)} iconStart={<Art id="2208b7fcdeb1444c" />} onClick={() => save(saved.includes(post.title) ? saved.filter((item) => item !== post.title) : [...saved, post.title])}>저장 {Number(saved.includes(post.title))}</Button><span className={note}>댓글 {shown.length}</span></div></section>
        <Panel title="댓글">{shown.map((item, i) => <p className="rounded-control bg-lavender p-2" key={i}>{item}</p>)}<form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (comment.trim()) { setComments({ ...comments, [post.title]: [...shown, comment.trim()] }); setComment('') } }}><div className="min-w-0 grow"><InputField label="댓글 달기" value={comment} onChange={setComment} /></div><IconButton type="submit" aria-label="댓글 추가" disabled={!comment.trim()} className="size-touch shrink-0" icon={<Art id="f35a7ec917c471e8" />} /></form><p className={note}>댓글은 이 미리보기에서만 보여요.</p></Panel>
      </> : step === '글쓰기' ? <Panel title="새 글"><form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (title.trim() && body.trim()) { setPosts([{ title: title.trim(), body: body.trim() }, ...posts]); setTitle(''); setBody(''); setStep('목록') } }}><InputField label="제목" value={title} onChange={setTitle} /><InputField label="내용" value={body} onChange={setBody} /><Button type="submit" className={action} disabled={!title.trim() || !body.trim()}>미리보기에 저장</Button></form></Panel> :
        <Panel title={step === '저장한 글' ? '저장한 글' : school}><div className="flex flex-wrap gap-2"><Button variant="subtle" className={quiet} onClick={() => setStep(step === '저장한 글' ? '목록' : '저장한 글')}>{step === '저장한 글' ? '전체 글' : '저장한 글'}</Button><Button className={action} onClick={() => setStep('글쓰기')}>글쓰기</Button></div>{step === '저장한 글' && saved.length === 0 && <p className={note}>아직 저장한 글이 없어요.</p>}{posts.filter((item) => step !== '저장한 글' || saved.includes(item.title)).map((item, i) => <Button key={i} variant="subtle" className={`${quiet} h-auto justify-start whitespace-normal text-left`} onClick={() => { setPost(item); setOptions(false); setStep('상세') }}>{item.title}</Button>)}</Panel>}
  </div>
}

export function MentorMode({ name, setName, go, back }: Route) {
  const [panel, setPanel] = useState('')
  const [accepting, accept] = useState(true)
  const [accepted, setAccepted] = useState(false)
  const [draft, setDraft] = useState(name)
  const [bio, setBio] = useState('')
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState<string[]>([])
  return <div className="grid gap-section"><Title title={panel || '멘토'} back={panel ? () => setPanel('') : back} />
    {!panel ? <><MentorTabs go={go} active="mentor" /><p className="text-sm font-bold text-brand">합격자 인증이 완료됐어요 · 예시 계정</p>
      <Panel title="상담 받기"><div className="flex items-center justify-between gap-2"><p className={note}>원할 때만 켜 두면 돼요</p><Button variant="subtle" className={`${quiet} ${accepting ? 'bg-brand text-paper' : ''}`} role="switch" aria-checked={accepting} onClick={() => accept(!accepting)}>{accepting ? '켜짐' : '꺼짐'}</Button></div></Panel>
      <Panel title={`새 상담 요청 ${accepted ? 0 : 1}건`}>{!accepted && <><strong>학습방향·슬럼프 고민</strong><p className={note}>논리 정답률이 60%대에서 안 올라요.</p><Button variant="subtle" className={quiet} onClick={() => setPanel('상담 요청 상세')}>상세보기</Button></>}</Panel>
      <Panel title={`진행 중인 상담 ${accepted ? 2 : 1}건`}><strong>이화여대 텐블랭크 시간 배분</strong>{accepted && <p>학습방향·슬럼프 고민</p>}<div className="grid grid-cols-2 gap-2"><Button className={action} iconStart={<Art id="b975941830c4d8e9" />} onClick={() => setPanel('상담방')}>상담방 열기</Button><Button variant="subtle" className={quiet} onClick={() => setPanel('멘티 학습 리포트')}>멘티 학습 리포트</Button></div><p className={note}>상담료 10,000원 · 수수료 2,000원 · 받을 금액 8,000원</p></Panel>
      <Panel title="내가 운영하는 스터디그룹"><p className={note}>아직 운영 중인 스터디가 없어요.</p></Panel>
      <Panel title="이번 달 현황"><p>완료한 상담 0건 · 예정된 상담 {accepted ? 1 : 0}건</p></Panel>
      <Panel title="정산현황"><Button variant="subtle" className={quiet} iconEnd={<Art id="7a36ed2a393b0b60" />} onClick={() => setPanel('받은 정산금')}>받은 정산금 7,740원</Button></Panel>
      <Button variant="subtle" className={quiet} iconEnd={<Art id="1f6b776ca7a45c88" />} onClick={() => go('community')}>멘토 커뮤니티</Button>
      <Button variant="subtle" className={quiet} onClick={() => setPanel('멘토 프로필 수정')}>프로필 수정하기</Button><Button variant="subtle" className={quiet} onClick={() => setPanel('내 자료함')}>내 자료함</Button>
    </> : panel === '상담 요청 상세' ? <Panel title="학습방향·슬럼프 고민"><p className={note}>화상 · 30분 1만원</p><Button className={action} disabled={!accepting} onClick={() => { setAccepted(true); setPanel('') }}>미리보기에서 수락하기</Button></Panel> :
      panel === '멘토 프로필 수정' ? <Panel title="프로필"><form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) { setName(draft.trim()); setPanel('') } }}><InputField label="이름" value={draft} onChange={setDraft} /><InputField label="멘토 소개" value={bio} onChange={setBio} /><Button className={action} type="submit" disabled={!draft.trim()}>저장</Button></form></Panel> :
      panel === '상담방' ? <Panel title="이화여대 텐블랭크 시간 배분"><p className={note}>아래 메시지는 실제로 전송되지 않아요.</p>{messages.map((text, i) => <p key={i}>{text}</p>)}<form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); if (message.trim()) { setMessages([...messages, message.trim()]); setMessage('') } }}><InputField label="메시지" value={message} onChange={setMessage} /><Button className={action} type="submit" disabled={!message.trim()}>미리보기에 추가</Button></form></Panel> :
      <Panel title={panel === '받은 정산금' ? '7,740원' : panel === '내 자료함' ? product : '기출 학습 현황'}><p className={note}>{panel === '받은 정산금' ? '예시 정산 내역이에요.' : panel === '내 자료함' ? '판매 자료 · PDF · 9,900원' : '아직 쌓인 기출 학습데이터가 없어요.'}</p></Panel>}
  </div>
}
