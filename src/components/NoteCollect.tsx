import { useEffect, useMemo, useState } from 'react';
import type { Note } from '@/types';
import { ListTab } from '@/components/ListTab';
import { ProblemReview, isReviewableNote } from '@/components/ProblemReview';
import { ImageGallery } from '@/components/ImageViewer';
import { EmptyState } from '@/components/EmptyState';
import { DrillHeader, PrimaryButton, CIRCLED } from '@/components/ReviewUI';
import { ChevronDown, ChevronRight, Check } from 'lucide-react';
import { AppButton } from '@/components/CommonControls';
import { NoteComments } from '@/components/NoteComments';

// 오답노트 · 모아보기 (피그마 WF 03b 목록 / 03c 노트 펼침)

const md = (ts: string) => { const d = new Date(ts); return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`; };
const toNo = (v?: string) => {
  if (!v) return '';
  const c = CIRCLED.indexOf(v.trim());
  if (c >= 0) return String(c + 1);
  const m = v.match(/\d+/);
  return m ? m[0] : '';
};
const circ = (no: string) => CIRCLED[Number(no) - 1] || no;
const isExam = (n: Note) => !!n.exam_id || (n.source || '').startsWith('기출');
const srcLabel = (n: Note) => [n.source, n.source_page ? (/^\d+$/.test(String(n.source_page)) ? `p.${n.source_page}` : n.source_page) : ''].filter(Boolean).join(' ');
const fixLineOf = (n: Note) => (n.one_line || n.fields?.a3 || '').trim();
// 목록 제목용 문제 한 줄 (지문이 길면 줄바꿈을 접어서)
const problemLineOf = (n: Note) => ((n.problem_text || '').trim() || (n.exam_sheet?.question || '').trim()).replace(/\s+/g, ' ');

interface ReviewLog { at?: string; ok?: boolean; qa?: { q: string; a: string }[]; why?: { no: number; text: string }[]; pick?: string; ai?: string | { good?: string; careful?: string; check?: string } }
function parseLog(n: Note): ReviewLog | null {
  const raw = n.fields?.review_log;
  if (!raw) return null;
  try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; }
}
// 선지 정리(있으면): fields.choice_notes = JSON [{no, text}] 또는 { "1": "..." }
function parseChoiceNotes(n: Note): { no: number; text: string }[] {
  const raw = n.fields?.choice_notes;
  if (!raw) return [];
  try {
    const j = JSON.parse(raw);
    if (Array.isArray(j)) return j.map((x: { no: number; text: string }) => ({ no: Number(x.no), text: String(x.text || '') })).filter(x => x.text.trim());
    return Object.entries(j).map(([k, v]) => ({ no: Number(k), text: String(v || '') })).filter(x => x.text.trim());
  } catch { return []; }
}
const wrongReviews = (n: Note) => n.wrong_count || 0;

function Pill({ label, value, options, onChange }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void }) {
  const cur = options.find(o => o.id === value);
  const active = value !== options[0]?.id;
  return (
    <label className={`kk-chip relative focus-within:ring-2 focus-within:ring-primary-600 ${active ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>
      <span>{active ? cur?.label : label}</span>
      <ChevronDown size={13} />
      <select value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" aria-label={label}>
        {options.map(o => <option key={o.id} value={o.id}>{label} · {o.label}</option>)}
      </select>
    </label>
  );
}

// readOnly: 멘토·운영진이 멘티 노트를 볼 때 (수정·삭제·다시 풀기 없이, 아래에 코멘트)
export function NoteDetail({ note, onBack, onRedo, onRefresh, readOnly, ownerName }: { note: Note; onBack: () => void; onRedo?: () => void; onRefresh?: () => void; readOnly?: boolean; ownerName?: string }) {
  const [showImg, setShowImg] = useState(false);
  const [edit, setEdit] = useState(false);
  const sheet = note.exam_sheet || null;
  const choices = (sheet?.choices && sheet.choices.length ? sheet.choices : sheet?.questions?.[0]?.choices) || [];
  const passage = sheet?.passage || '';
  const question = sheet?.question || sheet?.questions?.[0]?.question || '';
  const body = passage || question ? [passage, question].filter(Boolean).join('\n\n') : (note.problem_text || '');
  const images = [...new Set([...(note.image_urls || []), ...(note.image_url ? [note.image_url] : [])].filter(Boolean))] as string[];
  const myPick = toNo(note.fields?.my_pick);
  const ans = toNo(note.fields?.answer_no);
  const thought = (note.fields?.thought || note.fields?.a1 || '').trim();
  const causes = (note.causes || []).filter(Boolean).join(', ');
  const fix = fixLineOf(note);
  const reason = (note.fields?.a2 || '').trim();
  const cn = parseChoiceNotes(note);
  const log = parseLog(note);
  const meta = [note.area, note.fields?.qtype, isExam(note) && !(note.source || '').startsWith('기출') ? '기출' : '', srcLabel(note)].filter(Boolean).join(' · ');
  const lastMark = log ? (log.ok ? '통과' : '오답') : '';

  if (edit) {
    return (
      <div>
        <DrillHeader title="노트 수정·삭제" onBack={() => { setEdit(false); onRefresh?.(); }} />
        <ListTab notes={[note]} onRefresh={onRefresh || (() => {})} focusNoteId={note.id} />
      </div>
    );
  }

  const Card = ({ label, tone, children }: { label: string; tone?: 'violet'; children: React.ReactNode }) => (
    <div className={`rounded-2xl p-4 ${tone === 'violet' ? 'bg-primary-50' : 'bg-paper'}`}>
      <h3 className={`mb-1 text-caption ${tone === 'violet' ? 'text-primary-700' : 'text-neutral-700'}`}>{label}</h3>
      <div className="text-body text-neutral-800 leading-relaxed whitespace-pre-wrap break-words">{children}</div>
    </div>
  );

  return (
    <div className="space-y-3 pb-2">
      <DrillHeader title={meta || '오답노트'} sub={readOnly ? `${ownerName || '멘티'}님의 오답노트 · ${md(note.created_at)}` : undefined} onBack={onBack}
        right={readOnly ? undefined : <button onClick={() => setEdit(true)} className="kk-text -mr-2 whitespace-nowrap">수정·삭제</button>} />
      <div className="rounded-2xl bg-paper p-4 space-y-3">
        <h3 className="text-caption text-primary-800">문제</h3>
        <p className="whitespace-pre-wrap break-words text-body leading-relaxed text-neutral-900">{body || '사진으로 올린 문제예요.'}</p>
        {choices.length > 0 && (
          <ul className="space-y-1.5">
            {choices.map((c, i) => (
              <li key={i} className={`text-body rounded-control px-2.5 py-1.5 ${String(i + 1) === ans ? 'bg-success-soft text-success font-bold' : String(i + 1) === myPick ? 'bg-danger-soft text-danger' : 'text-neutral-800'}`}>
                {CIRCLED[i]} {c.text}
              </li>
            ))}
          </ul>
        )}
        {(myPick || ans) && (
          <p className="text-caption font-bold">
            {myPick && <span className="text-danger">내 오답 {circ(myPick)}</span>}
            {myPick && ans && <span className="text-neutral-600">  ·  </span>}
            {ans && <span className="text-success">정답 {circ(ans)}</span>}
          </p>
        )}
        {images.length > 0 && (
          <div>
            <button onClick={() => setShowImg(v => !v)} className="text-caption font-bold text-primary-600 inline-flex items-center gap-0.5">
              {showImg ? '원본 사진 접기' : '원본 사진 보기'} <ChevronRight size={14} className={showImg ? 'rotate-90' : ''} />
            </button>
            {showImg && <div className="mt-2"><ImageGallery urls={images} alt="문제" className="w-full max-h-[70vh] object-contain rounded-control bg-paper" /></div>}
          </div>
        )}
      </div>

      <Card label={readOnly ? '멘티가 적은 생각' : '내 생각'}>{thought || (readOnly ? '적은 생각이 없어요.' : '아직 기록한 생각이 없어요.')}{causes && <p className="mt-2 text-caption text-neutral-600">틀린 이유 · {causes}</p>}</Card>
      <Card label="교정" tone="violet">{fix ? <span className="font-bold">{fix}</span> : '아직 기록한 교정이 없어요.'}</Card>
      {reason && <Card label="정답 근거">{reason}</Card>}
      {cn.length > 0 && (
        <Card label="선지 정리">
          <div className="space-y-2">
            {cn.map(c => (
              <div key={c.no}>
                <p className="text-caption font-bold text-neutral-600">{circ(String(c.no))}{String(c.no) === ans ? ' 정답' : String(c.no) === myPick ? ' 내가 고른 답 · 오답' : ' 오답'}</p>
                <p>{c.text}</p>
              </div>
            ))}
          </div>
        </Card>
      )}
      {log && ((log.qa || []).some(x => x.a) || (log.why || []).some(x => x.text)) && (
        <Card label={readOnly ? '지난 복습 때 적은 답변' : '지난 복습 때 내가 적은 답변'}>
          <div className="space-y-2">
            {log.at && <p className="text-micro font-bold text-neutral-500">{md(log.at)}</p>}
            {(log.qa || []).filter(x => x.a).map((x, i) => (
              <div key={i}><p className="text-caption font-bold text-neutral-600">{x.q}</p><p>{x.a}</p></div>
            ))}
            {(log.why || []).filter(x => x.text).map(x => (
              <div key={x.no}><p className="text-caption font-bold text-neutral-600">{circ(String(x.no))}</p><p>{x.text}</p></div>
            ))}
            {log.ai && (() => { const a = log.ai; const parts = typeof a === 'string' ? [a] : [a.good && `잘했어요 · ${a.good}`, a.careful && `조심해요 · ${a.careful}`, a.check && `점검해요 · ${a.check}`].filter(Boolean) as string[]; return parts.length ? <div className="rounded-control bg-neutral-100 px-3 py-2.5 text-caption space-y-1"><p className="font-bold text-primary-600">AI 점검</p>{parts.map((t, k) => <p key={k} className="leading-relaxed">{t}</p>)}</div> : null; })()}
          </div>
        </Card>
      )}
      <p className="text-micro text-neutral-500 px-1">
        복습 {note.review_count || 0}회 · 복습 오답 {wrongReviews(note)}회{log?.at ? ` · 마지막 ${md(log.at)} ${lastMark}` : ''}
      </p>
      {readOnly ? (
        <div className="rounded-2xl bg-paper p-4">
          <h3 className="mb-1 text-caption text-neutral-700">멘토 코멘트</h3>
          <NoteComments noteId={note.id} subject={note.subject} reviewer={readOnly} />
        </div>
      ) : (
        <section aria-label="다시 풀기">
          <PrimaryButton onClick={onRedo || (() => {})}>이 문제 다시 풀기</PrimaryButton>
        </section>
      )}
    </div>
  );
}

export function NoteCollect({ notes, onRefresh, focusId }: { notes: Note[]; onRefresh: () => void; focusId?: string }) {
  const [src, setSrc] = useState('all');
  const [area, setArea] = useState('all');
  const [sort, setSort] = useState('new');
  const [period, setPeriod] = useState('all');
  const [needsReview, setNeedsReview] = useState(false);
  const [openId, setOpenId] = useState<string | null>(focusId || null);
  const [redo, setRedo] = useState<Note[] | null>(null);
  const [mathView, setMathView] = useState(false);
  useEffect(() => { if (focusId) setOpenId(focusId); }, [focusId]);

  const eng = useMemo(() => notes.filter(n => n.subject !== 'math'), [notes]);
  const mathCount = notes.length - eng.length;
  const passCount = eng.filter(n => n.pass).length;
  const needList = eng.filter(isReviewableNote);

  const srcOptions = useMemo(() => {
    const names = [...new Set(eng.map(n => (n.source || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
    return [{ id: 'all', label: '전체' }, { id: '__exam', label: '기출' }, { id: '__book', label: '교재·인강' }, ...names.map(s => ({ id: 's:' + s, label: s }))];
  }, [eng]);
  const areaOptions = useMemo(() => {
    const names = [...new Set(eng.map(n => n.area).filter(Boolean))];
    return [{ id: 'all', label: '전체' }, ...names.map(a => ({ id: a, label: a }))];
  }, [eng]);

  const list = useMemo(() => {
    let l = eng.slice();
    if (src === '__exam') l = l.filter(isExam);
    else if (src === '__book') l = l.filter(n => !isExam(n));
    else if (src.startsWith('s:')) l = l.filter(n => (n.source || '').trim() === src.slice(2));
    if (area !== 'all') l = l.filter(n => n.area === area);
    if (needsReview) l = l.filter(isReviewableNote);
    if (period !== 'all') {
      const now = new Date();
      const from = period === 'week' ? Date.now() - 7 * 864e5 : new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      l = l.filter(n => new Date(n.created_at).getTime() >= from);
    }
    const t = (n: Note) => new Date(n.created_at).getTime();
    l.sort(sort === 'old' ? (a, b) => t(a) - t(b) : sort === 'wrong' ? (a, b) => wrongReviews(b) - wrongReviews(a) || t(b) - t(a) : (a, b) => t(b) - t(a));
    return l;
  }, [eng, src, area, sort, period, needsReview]);

  if (redo) {
    return <ProblemReview notes={redo} onBack={() => setRedo(null)} onFinish={() => { setRedo(null); onRefresh(); }} onChanged={onRefresh} finishLabel="모아보기로 돌아가기" />;
  }
  if (mathView) {
    return (
      <div>
        <button onClick={() => setMathView(false)} className="text-caption font-bold text-primary-600 mb-1">영어 오답노트로 돌아가기</button>
        <ListTab notes={notes.filter(n => n.subject === 'math')} onRefresh={onRefresh} focusNoteId={focusId} />
      </div>
    );
  }
  const open = openId ? notes.find(n => n.id === openId) : null;
  if (open && open.subject !== 'math') {
    return <NoteDetail note={open} onBack={() => setOpenId(null)} onRefresh={onRefresh} onRedo={() => setRedo([open])} />;
  }

  return (
    <div className="pb-2">
      <p className="mb-2.5 text-caption text-neutral-700">기록 <span className="kk-number font-bold">{eng.length}개</span> · 복습 완료 <span className="kk-number font-bold">{passCount}개</span></p>
      <div className="flex gap-1.5 flex-wrap mb-3">
        <Pill label="영역" value={area} options={areaOptions} onChange={setArea} />
        <button type="button" aria-pressed={needsReview} onClick={() => setNeedsReview(v => !v)} className={`kk-chip gap-1 ${needsReview ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-700'}`}>{needsReview && <Check size={14} aria-hidden="true" />}복습 필요만</button>
      </div>
      <details className="kk-disclosure mb-3">
        <summary className="inline-flex min-h-touch cursor-pointer items-center gap-1 py-2 text-caption font-bold text-neutral-600">상세 필터 (출처·정렬·기간)<ChevronRight size={15} className="kk-disclosure-icon" aria-hidden="true" /></summary>
        <div className="flex flex-wrap gap-1.5">
        <Pill label="출처" value={src} options={srcOptions} onChange={setSrc} />
        <Pill label="정렬" value={sort} options={[{ id: 'new', label: '최신순' }, { id: 'old', label: '오래된순' }, { id: 'wrong', label: '복습 많이 틀린 순' }]} onChange={setSort} />
        <Pill label="기간" value={period} options={[{ id: 'all', label: '전체' }, { id: 'week', label: '이번 주' }, { id: 'month', label: '이번 달' }]} onChange={setPeriod} />
        </div>
      </details>

      {eng.length === 0 ? (
        <EmptyState emoji="" title="아직 오답노트가 없어요" desc="작성하기에서 틀린 문제를 기록하면 여기에 모여요." />
      ) : list.length === 0 ? (
        <EmptyState emoji="" title="조건에 맞는 오답노트가 없어요" desc="필터를 바꿔 보세요." />
      ) : (
        <div className="space-y-3">
          {list.map(n => {
            const fix = fixLineOf(n);
            const log = parseLog(n);
            const head = [n.fields?.qtype, srcLabel(n)].filter(Boolean).join(' · ');
            const rc = n.review_count || 0;
            const sub = n.pass
              ? `복습 ${rc}회${log?.at ? ` · ${md(log.at)} 통과` : ''}`
              : rc > 0 ? `복습 ${rc}회 · 복습 오답 ${wrongReviews(n)}회` : '복습 0회';
            return (
              <button key={n.id} onClick={() => setOpenId(n.id)} className="kk-card block w-full text-left">
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-pill bg-primary-100 px-2 py-0.5 text-micro font-bold text-primary-800">{n.area}</span>
                  <span className="kk-number shrink-0 text-micro text-neutral-600">{md(n.created_at)}</span>
                </div>
                {/* 제목 = 문제(무엇을 틀렸는지 알아보게), 아래 = 교정 한 줄 */}
                <p className="mt-2 line-clamp-2 text-body font-bold text-neutral-900">{problemLineOf(n) || fix || '사진으로 올린 문제예요'}</p>
                {fix && problemLineOf(n) && <p className="mt-1 line-clamp-1 text-caption text-primary-800">→ {fix}</p>}
                {head && <p className="mt-1 text-caption text-neutral-600">{head}</p>}
                <div className="flex items-center justify-between mt-2.5">
                  <span className={`text-micro font-bold rounded-pill px-2 py-0.5 ${n.pass ? 'bg-success-soft text-success' : 'bg-primary-100 text-primary-700'}`}>{n.pass ? '복습 완료' : isReviewableNote(n) ? '복습 필요' : '복습 대기'}</span>
                  <span className="text-micro text-neutral-500">{sub}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {mathCount > 0 && (
        <button onClick={() => setMathView(true)} className="mt-3 w-full text-center text-caption font-bold text-primary-600">수학 오답노트 {mathCount}개 보기</button>
      )}

      {needList.length > 0 && (
        <div className="sticky bottom-3 mt-4">
          <AppButton variant="secondary" className="w-full" onClick={() => setRedo(needList.filter(n => list.some(x => x.id === n.id)).length ? needList.filter(n => list.some(x => x.id === n.id)) : needList)}>
            복습 필요 {needList.length}개 · 다시 풀기
          </AppButton>
        </div>
      )}
    </div>
  );
}
