import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconButton, InputField, TextareaField } from '@figma/astraui'
import type { View } from './App'

type Page = 'notes' | 'words' | 'formulas' | 'questions'
type Route = { name: string; back: () => void; go: (page: View) => void }
const action = 'min-h-touch rounded-control font-bold whitespace-normal'
const quiet = `${action} bg-lavender text-brand`
const note = 'text-sm text-muted'
const panel = 'rounded-panel bg-paper p-panel'
const choices = ['①', '②', '③', '④', '⑤']
const topics = ['독해', '문법', '논리', '어휘', '구문', '수학']

function usePreview<T,>(key: string, initial: T) {
  const [value, update] = useState<T>(() => { try { const saved = sessionStorage.getItem(key); return saved ? JSON.parse(saved) as T : initial } catch { return initial } })
  function set(next: T) { update(next); try { sessionStorage.setItem(key, JSON.stringify(next)) } catch { /* The preview still works in memory. */ } }
  return [value, set] as const
}
function Art({ id }: { id: string }) {
  const [failed, fail] = useState(false)
  return failed ? <span aria-hidden="true">·</span> : <img alt="" src={`/assets/${id}.svg`} onError={() => fail(true)} />
}
function Title({ title, back, name, go }: Route & { title: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [title])
  return <header className="flex items-center gap-2"><IconButton variant="subtle" aria-label="뒤로" className="size-touch shrink-0 p-0" icon={<Art id="870f0c3e68cca780" />} onClick={back} /><h1 ref={heading} tabIndex={-1} className="grow text-page font-bold text-title-ink">{title}</h1><Button className="size-touch shrink-0 rounded-full p-0" aria-label="프로필" onClick={() => go('profile')}>{name[0]}</Button></header>
}
function Card({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <section className={`${panel} grid gap-3`}><h2 className="font-bold">{title}</h2>{children}</section>
}
function Select({ label, items, value, choose }: { label: string; items: readonly string[]; value: string | string[]; choose: (item: string) => void }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-1">{items.map((item) => {
    const selected = Array.isArray(value) ? value.includes(item) : value === item
    return <Button key={item} type="button" variant="subtle" className={`${action} px-3 ${selected ? 'bg-brand text-paper' : 'bg-paper text-muted'}`} aria-pressed={selected} onClick={() => choose(item)}>{item}</Button>
  })}</div>
}
type Mistake = { prompt: string; thought: string; source: string; topic: string; mine: string; correct: string; retry: string; reason: string; causes: string[] }
const initial: Mistake = { prompt: '', thought: '', source: '기출', topic: '독해', mine: '', correct: '', retry: '', reason: '', causes: [] }
function Mistakes(props: Route) {
  const [entries, setEntries] = usePreview<Mistake[]>('kkojip-mistake-notes', [])
  const [state, setState] = useState('안내')
  const [form, setForm] = useState(initial)
  const [photo, setPhoto] = useState('')
  const [direct, setDirect] = useState(false)
  const [expanded, setExpanded] = useState(true)
  const [filter, setFilter] = useState('전체')
  const [active, setActive] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo) }, [photo])
  const update = (key: keyof Mistake, value: string | string[]) => setForm({ ...form, [key]: value })
  const number = (label: string, key: 'mine' | 'correct' | 'retry') => <div className="grid gap-1"><p className={note}>{label}</p><Select label={label} items={choices} value={form[key]} choose={(value) => update(key, value)} /></div>
  const chosen = entries[active]
  return <><Title {...props} title="오답노트" back={state === '상세' ? () => setState('모아보기') : state === '정리' || state === '유형 선택' ? () => setState('작성하기') : props.back} />
    <Select label="오답노트 메뉴" items={['작성하기', '모아보기']} value={state === '모아보기' || state === '상세' ? '모아보기' : '작성하기'} choose={setState} />
    {state === '안내' ? <Card title="오답노트 쓰는 법"><p className={note}>틀린 이유를 내 말로 쓰고, 처음 답은 잊고 다시 골라보세요.</p><Button className={action} onClick={() => setState('작성하기')}>작성하기</Button></Card>
      : state === '유형 선택' ? <Card title="문제 유형을 골라 주세요"><Select label="문제 유형" items={topics} value={form.topic} choose={(value) => { update('topic', value); setState('작성하기') }} /></Card>
      : state === '모아보기' ? <><Select label="유형 필터" items={['전체', ...topics]} value={filter} choose={setFilter} /><Card title="모아보기">{entries.every((entry) => filter !== '전체' && entry.topic !== filter) && <p className={note}>아직 이 유형에 저장한 오답노트가 없어요.</p>}{entries.map((entry, index) => (filter === '전체' || entry.topic === filter) && <Button key={index} variant="subtle" className={`${quiet} h-auto justify-start text-left`} onClick={() => { setActive(index); setState('상세') }}>{entry.topic} · {entry.prompt}</Button>)}<Button className={quiet} variant="subtle" onClick={() => props.go('problem')}>복습 필요 다시 풀기</Button></Card></>
      : state === '상세' && chosen ? <Card title={chosen.prompt}><p className={note}>{chosen.source} · {chosen.topic}</p><p>내가 처음 생각한 것: {chosen.thought}</p><p>다시 고른 이유: {chosen.reason}</p><p className={note}>내 답 {chosen.mine} · 다시 고른 답 {chosen.retry} · 정답 {chosen.correct}</p><Button className={action} onClick={() => props.go('problem')}>다시 풀기</Button></Card>
      : state === '정리' ? <Card title="사고 교정·정리"><p>{form.retry === form.correct ? '다시 고른 답이 정답과 같아요.' : `다시 고른 답 ${form.retry} · 정답 ${form.correct}`}</p><p className={note}>내가 처음 본 단서: {form.thought}</p><p className={note}>다시 고른 이유: {form.reason}</p><p className={note}>자동 채점 결과가 아니라 입력한 답을 비교한 내용이에요.</p><Button className={action} onClick={() => { setEntries([...entries, { ...form, prompt: form.prompt.trim() || '사진으로 추가한 문제' }]); setForm(initial); setPhoto(''); setDirect(false); setState('모아보기') }}>오답노트 저장</Button></Card>
      : <>
        <Button variant="subtle" className={`${action} justify-self-start text-brand`} iconStart={<Art id="42fe2cd622a5cf96" />} onClick={() => setState('안내')}>오답노트 쓰는 법 다시 보기</Button>
        <p className={note}>{form.topic} · 직접 추가한 문제</p><Select label="오답노트 단계" items={['① 내 생각 쓰기', '② 사고 교정·정리']} value="① 내 생각 쓰기" choose={(value) => { if (value.startsWith('②') && (form.prompt.trim() || photo) && form.mine && form.correct && form.thought && form.retry && form.reason) setState('정리') }} />
        <Card title="출처 · 하나 선택"><Select label="출처" items={['기출', '인강', '교재', '기타']} value={form.source} choose={(value) => update('source', value)} /></Card>
        <Card title="문제"><Button variant="subtle" className={`${quiet} justify-self-start`} onClick={() => setState('유형 선택')}>{form.topic} · 유형 선택</Button>
          <div className="grid grid-cols-2 gap-2"><Button variant="subtle" className={quiet} iconStart={<Art id="cec062f4a9db356d" />} onClick={() => file.current?.click()}>사진 찍기</Button><Button variant="subtle" className={quiet} iconStart={<Art id="c9870f23e815d9a0" />} onClick={() => setDirect(!direct)}>직접 입력</Button></div>
          <input hidden type="file" ref={file} accept="image/*" aria-label="문제 사진" onChange={(event) => { const image = event.target.files?.[0]; if (image) setPhoto(URL.createObjectURL(image)) }} />
          {photo && <img src={photo} alt="첨부한 문제 사진" className="max-w-full rounded-control" onError={() => setPhoto('')} />}
          {direct && <TextareaField label="지문과 보기" value={form.prompt} onChange={(value) => update('prompt', value)} />}
          <div className="grid gap-2 rounded-control bg-lavender p-3"><Button variant="subtle" className={quiet} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>내 답과 정답을 골라 주세요 · {expanded ? '접기' : '펼치기'}</Button>{expanded && <>{number('내 답', 'mine')}{number('정답', 'correct')}</>}</div>
        </Card>
        <div className="grid gap-2"><p className="font-bold">오답을 고른 이유 <span className={note}>(다중 선택 가능)</span></p><Select label="오답 이유" items={['단어 뜻 몰라서', '해석 실수', '글 구조 오해', '근거 못 찾음', '시간 부족']} value={form.causes} choose={(value) => update('causes', form.causes.includes(value) ? form.causes.filter((item) => item !== value) : [...form.causes, value])} /></div>
        <Card title="풀 때 어떻게 생각했나요?"><TextareaField label="내 생각" value={form.thought} onChange={(value) => update('thought', value)} /><p className={note}>처음 판단, 근거로 본 부분, 헷갈린 선지를 적어 주세요.</p></Card>
        <Card title="처음 답은 잊고 다시 골라보세요">{number('다시 고른 답', 'retry')}<TextareaField label="그 답을 고른 이유는?" value={form.reason} onChange={(value) => update('reason', value)} /></Card>
        <Button className={action} disabled={!(form.prompt.trim() || photo) || !form.mine || !form.correct || !form.thought.trim() || !form.retry || !form.reason.trim()} onClick={() => setState('정리')}>교정 받기</Button>
      </>}
  </>
}

const seedFolders = ['논리 301', 'MVP 보카', '오답노트 단어', '미분류']
const seedWords = [
  { word: 'ubiquitous', meaning: '어디에나 있는', folder: '논리 301' },
  { word: 'static', meaning: '정체된, 변화 없는', folder: '논리 301' },
  { word: 'abate', meaning: '줄이다', folder: 'MVP 보카' },
]
function Words(props: Route) {
  const [folders, setFolders] = usePreview('kkojip-folders', seedFolders)
  const [words, setWords] = usePreview('kkojip-words', seedWords)
  const [tab, setTab] = useState('내 단어장')
  const [folder, setFolder] = useState('')
  const [stage, setStage] = useState('')
  const [word, setWord] = useState('')
  const [meaning, setMeaning] = useState('')
  const [school, setSchool] = useState('')
  const [visible, reveal] = useState<string[]>([])
  const shown = folder === '전체 단어' ? words : words.filter((item) => item.folder === folder)
  const start = (value: string) => { setFolder(value); setStage(''); reveal([]) }
  return <><Title {...props} title={stage || folder || '단어장'} back={stage ? () => setStage('') : folder ? () => start('') : props.back} />
    {!folder && !stage && <Select label="단어장 분류" items={['내 단어장', '기출단어장']} value={tab} choose={(value) => { setTab(value); setSchool('') }} />}
    {stage === '단어 추가' ? <Card title="단어와 뜻"><form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (word.trim() && meaning.trim()) { setWords([...words, { word: word.trim(), meaning: meaning.trim(), folder: folder === '전체 단어' ? '미분류' : folder }]); setWord(''); setMeaning(''); setStage('') } }}><InputField label="단어" value={word} onChange={setWord} /><InputField label="뜻" value={meaning} onChange={setMeaning} /><Button className={action} type="submit" disabled={!word.trim() || !meaning.trim()}>추가</Button></form></Card>
      : stage === '폴더 편집' ? <Card title="폴더"><form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); if (word.trim() && !folders.includes(word.trim())) { setFolders([...folders, word.trim()]); setWord('') } }}><InputField label="새 폴더 이름" value={word} onChange={setWord} /><Button type="submit" className={action} disabled={!word.trim() || folders.includes(word.trim())}>폴더 추가</Button></form><ul className="divide-y divide-line">{folders.map((item) => <li key={item} className="flex justify-between gap-2 py-2"><span>{item}</span>{item !== '미분류' && <Button variant="subtle" className={quiet} onClick={() => { setWords(words.map((entry) => entry.folder === item ? { ...entry, folder: '미분류' } : entry)); setFolders(folders.filter((value) => value !== item)) }}>삭제</Button>}</li>)}</ul></Card>
      : folder ? <><div className="flex flex-wrap gap-2"><Button className={quiet} variant="subtle" onClick={() => setStage('단어 추가')}>단어 추가</Button><Button className={action} onClick={() => props.go('hub')}>복습 시작</Button></div><Card title={folder === '전체 단어' ? '전체 단어' : 'Day 1'}>{shown.length === 0 && <p className={note}>이 폴더에는 아직 단어가 없어요.</p>}{shown.map((entry, i) => { const key = `${entry.word}-${i}`; return <div key={key} className="flex flex-wrap justify-between gap-2 border-b border-line py-2"><div><strong lang="en">{entry.word}</strong>{visible.includes(key) && <p className={note}>{entry.meaning}</p>}</div><Button variant="subtle" className={quiet} aria-expanded={visible.includes(key)} onClick={() => reveal(visible.includes(key) ? visible.filter((item) => item !== key) : [...visible, key])}>{visible.includes(key) ? '뜻 가리기' : '뜻 보기'}</Button></div> })}</Card></>
      : tab === '기출단어장' ? <Card title={school || '학교별 기출단어장'}><Select label="학교" items={['한양대', '이화여대', '건국대']} value={school} choose={setSchool} />{school && <><p className={note}>{school} · 예시 편입 기출 단어</p>{seedWords.map((entry) => <p key={entry.word}><strong lang="en">{entry.word}</strong> · {entry.meaning}</p>)}</>}</Card> :
        <><dl className={`${panel} grid grid-cols-3 text-center`}>{[[18, '오늘 복습'], [words.length, '모은 단어'], [0, '연속 복습']].map(([value, label]) => <div className="flex flex-col gap-1" key={label}><dt className={`order-1 ${note}`}>{label}</dt><dd className="font-bold">{value}{label === '연속 복습' ? '일' : '개'}</dd></div>)}</dl><Button className={action} onClick={() => props.go('hub')}>오늘 단어 복습 18개 시작</Button>
          <Card title={<span className="flex items-center justify-between">폴더<Button variant="subtle" className={quiet} onClick={() => setStage('폴더 편집')}>편집</Button></span>}>{['전체 단어', ...folders].map((item) => <Button variant="subtle" key={item} className={`${action} h-auto w-full justify-start gap-3 border-b border-line text-left text-ink`} onClick={() => start(item)} iconStart={<Art id={item === '전체 단어' ? '2d48a43f24c17743' : '9f7e87dc14330b6d'} />} iconEnd={<Art id="32a52f0b1e44c759" />}><span className="grow">{item}<span className={`block font-normal ${note}`}>{item === '전체 단어' ? words.length : words.filter((entry) => entry.folder === item).length}단어</span></span></Button>)}</Card>
          <Card title="최근 추가한 단어">{words.slice(-3).map((entry, index) => <Button variant="subtle" key={index} className={`${action} h-auto justify-start text-left`} onClick={() => start(entry.folder)}><span><strong lang="en">{entry.word}</strong> <span className={note}>{entry.meaning}</span><span className={`block ${note}`}>{entry.folder}</span></span></Button>)}</Card>
        </>}
  </>
}

function Formulas(props: Route) {
  const [items, setItems] = usePreview<Array<{ title: string; formula: string }>>('kkojip-formulas', [])
  const [edit, setEdit] = useState(false)
  const [open, setOpen] = useState<number[]>([])
  const [title, setTitle] = useState('')
  const [formula, setFormula] = useState('')
  return <><Title {...props} title={edit ? '공식 직접 추가' : '공식'} back={edit ? () => setEdit(false) : props.back} />
    {edit ? <Card title="공식 정보"><form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (title.trim() && formula.trim()) { setItems([...items, { title: title.trim(), formula: formula.trim() }]); setTitle(''); setFormula(''); setEdit(false) } }}><InputField label="공식 이름" value={title} onChange={setTitle} /><TextareaField label="공식" value={formula} onChange={setFormula} /><Button type="submit" className={action} disabled={!title.trim() || !formula.trim()}>저장</Button></form></Card> :
      <><Card title={<span className="flex gap-2"><Art id="8262ab12de32e49b" />공식 암기장</span>}><p className={note}>수학 오답노트를 저장하면 외울 공식을 여기로 모을 수 있어요. 직접 추가도 돼요.</p><Button variant="subtle" className={`${action} justify-self-start text-brand`} onClick={() => setEdit(true)}>＋ 공식 직접 추가</Button></Card>
        {!items.length && <p className={`py-4 text-center ${note}`}>아직 저장된 공식이 없어요.</p>}{items.map((item, index) => <Card key={index} title={item.title}>{open.includes(index) && <p className="break-words">{item.formula}</p>}<Button variant="subtle" className={quiet} aria-expanded={open.includes(index)} onClick={() => setOpen(open.includes(index) ? open.filter((value) => value !== index) : [...open, index])}>{open.includes(index) ? '가리기' : '공식 보기'}</Button></Card>)}</>}
  </>
}

const sample = [
  { topic: '논리', text: '18번에서 although 뒤 빈칸이 왜 부정 방향인지 모르겠어요. 앞 문장이 긍정인데 왜 그런가요?', source: '기출 · 한양대 2025', answer: 'although는 대조를 나타내요. 두 절에서 평가 방향이 어떻게 바뀌는지 확인하세요.' },
  { topic: '문법', text: 'by the time 절이 과거일 때 주절에 과거완료를 쓰는 이유가 궁금해요.', source: '교재 · 해커스 문법 · 112', answer: '' },
  { topic: '독해', text: '26번 주제 찾기에서 마지막 문장을 주제로 잡으면 안 되는 이유가 있을까요?', source: '기출 · 이화여대 2024', answer: '' },
]
function Questions(props: Route) {
  const [mine, setMine] = usePreview<typeof sample>('kkojip-questions', [])
  const [stage, setStage] = useState('')
  const [topic, setTopic] = useState('전체')
  const [subject, setSubject] = useState('영어')
  const [draft, setDraft] = useState('')
  const [source, setSource] = useState('')
  const [query, setQuery] = useState('')
  const [detail, setDetail] = useState<(typeof sample)[number] | null>(null)
  const list = (stage === '내 질문' ? mine : [...mine, ...sample]).filter((item) => (subject === '수학' ? item.topic === '수학' : item.topic !== '수학') && (topic === '전체' || item.topic === topic) && item.text.toLowerCase().includes(query.trim().toLowerCase()))
  return <><Title {...props} title={detail ? '질문 열기' : stage || '질문게시판'} back={detail ? () => setDetail(null) : stage ? () => { setStage(''); setQuery('') } : props.back} />
    {detail ? <><Card title={detail.text}><p className={note}>{detail.topic} · {detail.source}</p></Card><Card title="AI · 멘토 답변"><p className={note}>{detail.answer ? `예시 답변: ${detail.answer}` : '아직 답변이 없어요. 실제 답변 요청은 전송되지 않아요.'}</p></Card></>
      : stage === '질문하기' ? <Card title="모르는 문제는 바로 물어보세요"><form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (draft.trim() && topic !== '전체') { setMine([{ topic, text: draft.trim(), source: source.trim() || '직접 입력', answer: '' }, ...mine]); setSubject(topic === '수학' ? '수학' : '영어'); setTopic('전체'); setDraft(''); setSource(''); setStage('내 질문') } }}><Select label="질문 유형" items={topics} value={topic} choose={setTopic} /><InputField label="문제 출처" value={source} onChange={setSource} /><TextareaField label="질문 내용" value={draft} onChange={setDraft} /><p className={note}>이 탭의 미리보기에만 저장돼요.</p><Button type="submit" className={action} disabled={!draft.trim() || topic === '전체'}>질문 올리기</Button></form></Card>
      : <><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-brand">모르는 문제는 바로 물어보세요</p><Button className={action} iconStart={<Art id="c0d33777d1fe5bc6" />} onClick={() => { setTopic('전체'); setStage('질문하기') }}>질문하기</Button></div>
        <div className="flex flex-wrap items-center gap-2"><span className={note}>오늘 질문 {mine.length}</span><span className="flex items-center gap-1 rounded-full bg-paper px-3 py-2 text-sm"><Art id="bd7fc680f4c0cec3" />포도알 1500개</span><Button variant="subtle" className={quiet} onClick={() => { setTopic('전체'); setStage(stage === '내 질문' ? '' : '내 질문') }}>내 질문 {mine.length}</Button><IconButton variant="subtle" aria-label="검색" className="size-touch bg-paper" icon={<Art id="0868d21c0bc0bad6" />} onClick={() => { setStage(stage === '검색' ? '' : '검색'); setQuery('') }} /></div>
        {stage === '검색' && <InputField label="질문 검색" value={query} onChange={setQuery} />}
        <Select label="과목" items={['영어', '수학']} value={subject} choose={(value) => { setSubject(value); setTopic('전체') }} /><Select label="유형" items={['전체', ...(subject === '영어' ? topics.slice(0, -1) : ['수학'])]} value={topic} choose={setTopic} />
        {list.length === 0 && <p className={`${panel} ${note}`}>표시할 질문이 없어요.</p>}{list.map((item, index) => <article className={`${panel} grid gap-2`} key={index}><p className={note}>{item.topic}{item.answer && ' · AI 답변'}</p><Button variant="subtle" className={`${action} h-auto justify-start p-0 text-left text-title-ink`} onClick={() => setDetail(item)}>{item.text}</Button><p className={note}>{item.source}</p><p className={`flex items-center gap-2 ${note}`}><Art id="5990323e1bda3caf" />답변 {item.answer ? 2 : 0}<Art id="094abb0373aa1ed8" /></p></article>)}</>}
  </>
}

export function StudyDetail({ page, ...props }: Route & { page: Page }) {
  return <div className="grid gap-section">{page === 'notes' ? <Mistakes {...props} /> : page === 'words' ? <Words {...props} /> : page === 'formulas' ? <Formulas {...props} /> : <Questions {...props} />}</div>
}
