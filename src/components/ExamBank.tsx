import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Subject } from '@/types';
import { MATH_UNIT_NAMES } from '@/types';
import { uploadNoteImage } from '@/lib/storage';
import { MathText } from '@/components/MathText';
import { AnnotateOverlay, type AnnotateHandle } from '@/components/AnnotateOverlay';
import { SignedImg, ZoomableImage } from '@/components/ImageViewer';
import { Plus, Loader2, ImagePlus, X, Trash2, ChevronLeft, Eye, EyeOff, BookmarkCheck, Pencil, Eraser, Undo2, Download } from 'lucide-react';
import { StudySessionBar } from '@/components/StudySessionBar';
import { toast } from '@/lib/toast';
import { LoadingCards } from '@/components/LoadingCards';

// 기출문제 뱅크: 멘토가 학교·연도별 실제 기출을 올리면(사진/타이핑) 같은 그룹 학생이 풀고 채점·필기.
// 저작권은 업로더(멘토) 책임. 학생은 정답/해설을 가린 상태로 먼저 풀고, 펼쳐서 확인.
const ENG_AREAS = ['독해', '논리', '문법', '어휘'];
const PEN_COLORS = ['#111111', '#e02424', '#2563eb'];
const TRACKS = ['자연계', '인문계', '공통'];

interface ExamRow {
  id: string; uploader_id: string;
  school: string; year: string; subject: string; area: string; track: string;
  title: string; problem_text: string; image_urls: string[];
  pdf_url: string; answer_pdf_url: string;   // 스토리지 경로(exam-files 버킷). 서명 URL로 열람
  answer_key: number[] | null;               // OMR 자동채점용 정답표(문항별 정답 선택지)
  points: number[] | null;                    // 문항별 배점(가중 채점). 없으면 각 1점
  answer: string; explanation: string; created_at: string;
}

function subjLabel(s: string) { return s === 'math' ? '수학' : s === 'both' ? '영어+수학' : '영어'; }

export function ExamBank({ subject }: { subject: Subject }) {
  const { profile } = useAuth();
  const isMath = subject === 'math';
  const isMentor = profile?.role === 'mentor';
  const areas = isMath ? MATH_UNIT_NAMES : ENG_AREAS;

  const [rows, setRows] = useState<ExamRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [school, setSchool] = useState('');
  const [fSubject, setFSubject] = useState('');
  const [year, setYear] = useState('');
  const [track, setTrack] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from('exam_bank')
      .select('*').order('created_at', { ascending: false });
    setRows((data || []) as ExamRow[]);
    setLoading(false);
  }, []);
  useEffect(() => { load(); setOpenId(null); setShowForm(false); setSchool(''); setFSubject(''); setYear(''); setTrack(''); }, [load]);

  // 학교를 고르면 그 학교 기출을 과목·전형·연도 칩으로 좁힌다
  const schools = useMemo(() => [...new Set(rows.map(r => r.school).filter(Boolean))].sort(), [rows]);
  const inSchool = useMemo(() => rows.filter(r => r.school === school), [rows, school]);
  const fSubjects = useMemo(() => [...new Set(inSchool.map(r => r.subject).filter(Boolean))], [inSchool]);
  const years = useMemo(() => [...new Set(inSchool.map(r => r.year).filter(Boolean))].sort((a, b) => b.localeCompare(a)), [inSchool]);
  const tracks = useMemo(() => [...new Set(inSchool.map(r => r.track).filter(Boolean))], [inSchool]);
  const paper = useMemo(() => inSchool.filter(r => (!fSubject || r.subject === fSubject) && (!year || r.year === year) && (!track || r.track === track)), [inSchool, fSubject, year, track]);
  const openRow = rows.find(r => r.id === openId) || null;
  // 전체 기출 중 가장 최근 연도(4자리) — 이 연도만 정답·해설 무료
  const latestYear = useMemo(() => rows.map(r => r.year).filter(y => /^\d{4}$/.test(y)).sort().slice(-1)[0] || '', [rows]);

  const Step = ({ label, opts, val, onPick, fmt }: { label: string; opts: string[]; val: string; onPick: (v: string) => void; fmt?: (o: string) => string }) => (
    <div>
      <p className="text-micro font-semibold text-neutral-600 mb-1.5">{label}</p>
      <div className="flex gap-1.5 flex-wrap">
        {opts.map(o => {
          const on = val === o;
          return (
            <button key={o} onClick={() => onPick(o)}
              className={`text-micro font-semibold px-3 py-2 rounded-[15px] transition-colors ${on ? 'text-white bg-primary-600' : 'text-primary-600 bg-primary-100 hover:bg-primary-200'}`}>{fmt ? fmt(o) : o}</button>
          );
        })}
      </div>
    </div>
  );

  if (openRow) return <SolveView row={openRow} isMath={openRow.subject === 'math'} latestYear={latestYear} onBack={() => setOpenId(null)} />;

  return (
    <div>
      {/* 헤더 — 피그마 WF18 */}
      <div className="flex items-end gap-2 mb-3 px-0.5">
        <div>
          <h2 className="text-section font-black text-neutral-900">🏛️ 기출문제</h2>
          <p className="text-micro text-primary-600 mt-0.5">학교·연도별로 골라 풀어 보세요</p>
        </div>
        {isMentor && (
          <button onClick={() => setShowForm(v => !v)}
            className="ml-auto shrink-0 inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2.5 py-1.5 bg-primary-600 text-white hover:bg-primary-600">
            {showForm ? <X size={14} /> : <Plus size={14} />} {showForm ? '닫기' : '기출 올리기'}
          </button>
        )}
      </div>

      {isMentor && showForm && <UploadForm subject={subject} areas={areas} onDone={() => { setShowForm(false); load(); }} />}

      {loading ? (
        <LoadingCards />
      ) : rows.length === 0 ? (
        <p className="text-caption text-neutral-500 py-6 text-center">
          {isMentor ? '아직 올린 기출이 없어요. ‘기출 올리기’로 학교·연도·계열별 기출을 등록해 보세요.' : '아직 등록된 기출문제가 없어요. 멘토가 올리면 여기서 풀 수 있어요.'}
        </p>
      ) : (
        <>
          {/* 필터 카드 (학교 → 연도·과목·전형) */}
          <div className="rounded-card bg-paper border border-neutral-200 shadow-[0_7px_18px_rgba(107,77,158,0.1)] p-4 space-y-3">
            <Step label="학교" opts={schools} val={school} onPick={v => { setSchool(v === school ? '' : v); setFSubject(''); setYear(''); setTrack(''); }} />
            {school && years.length > 1 && (
              <Step label="연도" opts={years} val={year} fmt={y => `${y}학년도`} onPick={v => setYear(v === year ? '' : v)} />
            )}
            {school && fSubjects.length > 1 && (
              <Step label="과목" opts={fSubjects} val={fSubject} fmt={subjLabel} onPick={v => setFSubject(v === fSubject ? '' : v)} />
            )}
            {school && tracks.length > 1 && (
              <Step label="전형" opts={tracks} val={track} onPick={v => setTrack(v === track ? '' : v)} />
            )}
            {!school && <p className="text-micro text-neutral-500">학교를 골라 기출 시험지를 보세요. 연도·과목·전형으로 더 좁힐 수 있어요.</p>}
          </div>

          {/* 시험지 카드 (풀기) */}
          {school && (
            paper.length === 0 ? (
              <p className="text-caption text-neutral-500 py-4 text-center">조건에 맞는 시험지가 없어요.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                <p className="text-body font-black text-neutral-900 px-0.5">{school} 기출 시험지 {paper.length}개</p>
                {paper.map(r => {
                  const meta = [`${r.year}학년도`, r.track && r.track !== '공통' ? r.track : '', subjLabel(r.subject), r.area].filter(Boolean).join(' · ');
                  const tag = r.pdf_url ? 'PDF' : r.image_urls?.length ? `📷 ${r.image_urls.length}` : '';
                  return (
                    <div key={r.id} className="rounded-card bg-paper border border-neutral-200 shadow-[0_7px_18px_rgba(107,77,158,0.1)] p-4 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-body font-bold text-neutral-900 truncate">{r.title || `${r.school} ${r.year} ${subjLabel(r.subject)}`}</p>
                          <p className="text-micro text-neutral-600 mt-0.5 truncate">{meta}</p>
                        </div>
                        {(tag || r.answer_pdf_url) && (
                          <span className="shrink-0 text-micro font-bold text-primary-600 bg-[rgba(115,77,184,0.12)] rounded-lg px-2 py-1 whitespace-nowrap">{tag}{tag && r.answer_pdf_url ? ' · ' : ''}{r.answer_pdf_url ? '정답' : ''}</span>
                        )}
                      </div>
                      <button onClick={() => setOpenId(r.id)}
                        className="w-full py-[11px] rounded-[13px] text-white text-caption font-bold bg-primary-600 shadow-[0_8px_18px_rgba(115,77,184,0.33)] hover:brightness-105">풀기</button>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}

// ── 업로드 폼(멘토) ─────────────────────────────
function UploadForm({ subject, areas, onDone }: { subject: Subject; areas: string[]; onDone: () => void }) {
  const { profile } = useAuth();
  const [school, setSchool] = useState('');
  const [year, setYear] = useState('');
  const [track, setTrack] = useState('공통');
  const [area, setArea] = useState('');
  const [title, setTitle] = useState('');
  const [problemText, setProblemText] = useState('');
  const [answer, setAnswer] = useState('');
  const [explanation, setExplanation] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function pickImages(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length || !profile?.id) return;
    setUploading(true); setErr('');
    for (const f of files) {
      const { path, error } = await uploadNoteImage(f, profile.id);
      if (path) setImages(prev => [...prev, path]);
      else if (error) setErr(error);
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function submit() {
    if (!profile?.id) return;
    if (!problemText.trim() && images.length === 0) { setErr('문제 내용(사진 또는 타이핑)을 넣어 주세요.'); return; }
    setSaving(true); setErr('');
    const { error } = await supabase.from('exam_bank').insert({
      uploader_id: profile.id, subject,
      school: school.trim(), year: year.trim(), track, area: area.trim(),
      title: title.trim(), problem_text: problemText.trim(),
      image_urls: images, answer: answer.trim(), explanation: explanation.trim(),
    });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    onDone();
  }

  const inputCls = 'border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500';
  return (
    <div className="rounded-xl border border-primary-200 bg-neutral-50 p-3 mb-3 space-y-2">
      <div className="flex gap-1.5 flex-wrap">
        <input value={school} onChange={e => setSchool(e.target.value)} placeholder="학교 (예: 홍익대)" className={`${inputCls} flex-1 min-w-[110px]`} />
        <input value={year} onChange={e => setYear(e.target.value)} placeholder="연도 (예: 2024)" className={`${inputCls} w-[120px]`} />
      </div>
      <div className="flex gap-1.5 flex-wrap items-center">
        <span className="text-micro font-bold text-neutral-500">계열</span>
        {TRACKS.map(t => (
          <button key={t} onClick={() => setTrack(t)}
            className={`text-micro font-semibold px-2.5 py-1 rounded-full border ${track === t ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}>{t}</button>
        ))}
      </div>
      <div className="flex gap-1.5 flex-wrap">
        {areas.map(a => (
          <button key={a} onClick={() => setArea(v => v === a ? '' : a)}
            className={`text-micro font-semibold px-2.5 py-1 rounded-full border ${area === a ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}>{a}</button>
        ))}
      </div>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="제목(선택)" className={`${inputCls} w-full`} />
      <textarea value={problemText} onChange={e => setProblemText(e.target.value)} rows={4}
        placeholder="문제를 타이핑하거나, 아래에서 사진을 올려도 돼. (수식은 $x^2$ 형태)"
        className={`${inputCls} w-full resize-y`} />

      {/* 이미지 */}
      <div className="flex gap-2 flex-wrap items-center">
        {images.map((u, i) => (
          <div key={i} className="relative">
            <SignedImg src={u} alt="" className="w-16 h-16 object-cover rounded-lg border border-line" />
            <button onClick={() => setImages(prev => prev.filter((_, j) => j !== i))}
              className="absolute -top-1.5 -right-1.5 bg-paper rounded-full border border-line p-0.5 shadow"><X size={11} /></button>
          </div>
        ))}
        <button onClick={() => fileRef.current?.click()} disabled={uploading}
          className="w-16 h-16 rounded-lg border border-dashed border-primary-200 flex items-center justify-center text-primary-800 bg-paper">
          {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={18} />}
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple onChange={pickImages} className="hidden" />
      </div>

      <div className="flex gap-1.5">
        <input value={answer} onChange={e => setAnswer(e.target.value)} placeholder="정답 (예: ③)" className={`${inputCls} w-[130px]`} />
        <span className="text-micro text-neutral-500 self-center">학생은 가린 상태로 풀어요</span>
      </div>
      <textarea value={explanation} onChange={e => setExplanation(e.target.value)} rows={3}
        placeholder="해설(선택)" className={`${inputCls} w-full resize-y`} />

      {err && <p className="text-micro text-danger">{err}</p>}
      <p className="text-micro text-neutral-500">※ 저작권이 확인된 자료만 올려 주세요. 원문 배포 책임은 올린 사람에게 있어요.</p>
      <button onClick={submit} disabled={saving || uploading}
        className="w-full py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 disabled:opacity-60">
        {saving ? <Loader2 size={15} className="animate-spin inline mr-1" /> : null} 기출 등록
      </button>
    </div>
  );
}

// ── 풀이 화면 ─────────────────────────────
function SolveView({ row, isMath, latestYear, onBack }: { row: ExamRow; isMath: boolean; latestYear: string; onBack: () => void }) {
  const { profile } = useAuth();
  const [reveal, setReveal] = useState(false);
  const [myAnswer, setMyAnswer] = useState('');   // 정답 보기 전 내가 적는 답
  const [myReason, setMyReason] = useState('');    // 그 답의 근거
  const [saved, setSaved] = useState(false);
  const [annot, setAnnot] = useState(false);
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [erase, setErase] = useState(false);
  const [penWidth, setPenWidth] = useState(3.5);
  const annotRef = useRef<AnnotateHandle>(null);
  const canDelete = row.uploader_id === profile?.id;
  const premium = !!profile?.premium;   // 정답지·해설·자동채점 열람 권한(유료)
  // 가장 최근 연도(예: 2026)만 무료, 이전 년도는 프리미엄 결제 필요
  const isLatestYear = /^\d{4}$/.test(row.year) && row.year === latestYear;
  const canViewAnswer = premium || isLatestYear;
  function upsell() { toast(`채점은 무료예요. 정답 확인·해설 열람은 ${latestYear || '최신'}학년도만 무료이고, 이전 연도 정답·해설은 아직 열려 있지 않아요.`); }

  // AI 해설 생성 (문제별 1회 생성해 exam_bank.explanation에 캐시 · 최신연도 무료/이전 프리미엄은 함수가 게이트)
  const [aiExp, setAiExp] = useState(row.explanation || '');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiErr, setAiErr] = useState('');
  async function genExplain(regen = false) {
    if (aiLoading) return;
    setAiLoading(true); setAiErr('');
    const { data, error } = await supabase.functions.invoke('exam-explain', { body: { exam_id: row.id, regenerate: regen } });
    setAiLoading(false);
    if (error) {
      let msg = 'AI 해설을 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setAiErr(msg); return;
    }
    if (data?.text) setAiExp(data.text);
  }
  const isPdf = !!(row.pdf_url || row.answer_pdf_url); // 문제지·정답지 중 하나라도 있으면 PDF 시험지

  // 채점·점수 기록(회차별)
  const [attempts, setAttempts] = useState<{ id: string; correct: number; total: number; score: number | null; total_score: number | null; memo: string; created_at: string }[]>([]);
  const loadAttempts = useCallback(async () => {
    if (!profile?.id) return;
    const { data } = await supabase.from('exam_attempts')
      .select('id, correct, total, score, total_score, memo, created_at').eq('exam_id', row.id).order('created_at', { ascending: false });
    setAttempts((data || []) as typeof attempts);
  }, [profile?.id, row.id]);
  useEffect(() => { loadAttempts(); }, [loadAttempts]);
  async function delAttempt(id: string) { await supabase.from('exam_attempts').delete().eq('id', id); loadAttempts(); }
  // 점수%(가중 배점이면 획득/만점, 아니면 맞은/총)
  const pctOf = (a: { correct: number; total: number; score: number | null; total_score: number | null }) =>
    a.total_score && a.score != null ? Math.round((a.score / a.total_score) * 100) : (a.total ? Math.round((a.correct / a.total) * 100) : 0);
  // 다운로드(첨부형 서명 URL)
  async function download(path: string, name: string) {
    const { data } = await supabase.storage.from('exam-files').createSignedUrl(path, 60, { download: name });
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
  }
  const best = attempts.reduce((m, a) => Math.max(m, pctOf(a)), 0);

  async function del() {
    if (!confirm('이 기출문제를 삭제할까요?')) return;
    await supabase.from('exam_bank').delete().eq('id', row.id);
    onBack();
  }
  async function saveToNote() {
    if (saved || !profile?.id) return;
    setSaved(true);
    const problem_text = [
      row.problem_text || row.title,
      myAnswer.trim() ? `— 내 답: ${myAnswer.trim()} / 정답: ${row.answer || '-'}` : '',
      myReason.trim() ? `— 내 근거: ${myReason.trim()}` : '',
    ].filter(Boolean).join('\n\n');
    const { error } = await supabase.from('notes').insert({
      subject: row.subject, area: row.area || (isMath ? '기타' : '독해'), topic: '',
      source: `${row.school || '기출'}${row.year ? ` ${row.year}` : ''}`, source_page: '',
      problem_text, image_url: row.image_urls?.[0] || null,
      image_urls: row.image_urls || [], fields: {},
      causes: [], one_line: (row.explanation || '').slice(0, 500),
    });
    if (error) setSaved(false);
  }

  const T = (t: string, cls = '') => (isMath ? <MathText text={t} className={cls} /> : <span className={`whitespace-pre-wrap ${cls}`}>{t}</span>);

  return (
    <div className="rounded-2xl border border-line bg-paper p-4">
      <div className="flex items-center gap-2 mb-3">
        <button onClick={onBack} className="inline-flex items-center gap-1 text-caption font-bold text-neutral-500 hover:text-primary-800"><ChevronLeft size={15} /> 목록</button>
        <span className="text-micro font-bold text-neutral-600 ml-1">{[row.school, row.year && `${row.year}학년도`, row.track && row.track !== '공통' ? row.track : '', subjLabel(row.subject)].filter(Boolean).join(' · ') || '기출'}</span>
        {!isPdf && (
          <button onClick={() => { setAnnot(a => !a); setErase(false); }}
            className={`ml-auto inline-flex items-center gap-1 text-micro font-bold rounded-md px-2 py-1 ${annot ? 'bg-primary-600 text-white' : 'text-neutral-500 hover:text-primary-800'}`}>
            <Pencil size={13} /> 필기
          </button>
        )}
        {canDelete && <button onClick={del} className={`inline-flex items-center gap-1 text-micro font-bold text-danger ${isPdf ? 'ml-auto' : 'ml-1'}`}><Trash2 size={13} /></button>}
      </div>

      <StudySessionBar activity="기출" getDetail={() => `${row.school || '기출'} ${row.year || ''}`.trim()} />

      {annot && !isPdf && (
        <div className="flex items-center gap-1.5 mb-2 flex-wrap">
          {PEN_COLORS.map(c => (
            <button key={c} onClick={() => { setPenColor(c); setErase(false); }} aria-label="펜 색"
              className={`w-6 h-6 rounded-full border-2 ${!erase && penColor === c ? 'border-primary-600 scale-110' : 'border-paper'} shadow`} style={{ background: c }} />
          ))}
          {[2, 3.5, 6].map(w => (
            <button key={w} onClick={() => { setPenWidth(w); setErase(false); }} aria-label="펜 굵기"
              className={`w-6 h-6 rounded-lg border flex items-center justify-center ${!erase && penWidth === w ? 'border-primary-600 bg-primary-100' : 'border-line bg-paper'}`}>
              <span className="rounded-full bg-[#333]" style={{ width: w + 1, height: w + 1 }} />
            </button>
          ))}
          <button onClick={() => setErase(e => !e)} className={`inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 border ${erase ? 'bg-warning-soft border-warning/30 text-warning' : 'bg-paper border-line text-neutral-600'}`}><Eraser size={13} /> 지우개</button>
          <button onClick={() => annotRef.current?.undo()} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-line text-neutral-600"><Undo2 size={13} /> 취소</button>
          <button onClick={() => setAnnot(false)} className="ml-auto text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1">완료</button>
        </div>
      )}

      {/* 단일 문제(수동 입력)만 화면에 표시. PDF 시험지는 다운로드로. */}
      {!isPdf && (
        <div className="relative rounded-xl border border-line bg-primary-100 p-3.5" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
          {row.title && <p className="text-body font-bold text-neutral-800 mb-2">{row.title}</p>}
          {row.problem_text && <div className="text-body text-neutral-800 leading-relaxed">{T(row.problem_text)}</div>}
          {row.image_urls?.map((u, i) => (
            <ZoomableImage key={i} src={u} alt={`문제 이미지 ${i + 1}`} className="w-full rounded-lg border border-line mt-2.5" />
          ))}
          {annot && (
            <AnnotateOverlay ref={annotRef} table="exam_annotations" idField="exam_id" idValue={row.id} page={0} active color={penColor} erase={erase} penWidth={penWidth} />
          )}
        </div>
      )}

      {isPdf ? (
        <>
          {/* PDF 다운로드: 시험지(무료) · 정답·해설(유료) */}
          <div className="mt-1 flex gap-2 flex-wrap">
            {row.pdf_url && (
              <button onClick={() => download(row.pdf_url, `${row.title || '기출'}_시험지.pdf`)}
                className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600">
                <Download size={15} /> 시험지 PDF 다운로드
              </button>
            )}
            {row.answer_pdf_url && (
              canViewAnswer ? (
                <button onClick={() => download(row.answer_pdf_url, `${row.title || '기출'}_정답해설.pdf`)}
                  className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600">
                  <Download size={15} /> 정답·해설 PDF 다운로드
                </button>
              ) : (
                <button onClick={upsell}
                  className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-primary-200 bg-primary-100 text-caption font-bold text-primary-600">
                  🔒 정답·해설 PDF (프리미엄)
                </button>
              )
            )}
          </div>
          {!row.pdf_url && <p className="mt-2 text-micro text-neutral-500">※ 이 회차는 정답·해설만 등록돼 있어요.</p>}

          {/* AI 해설: 시험지 전체를 AI가 읽고 문제별 해설 생성 (최신연도 무료 / 이전 프리미엄) */}
          <div className="mt-3 rounded-xl border border-line bg-primary-100 p-3">
            <p className="text-caption font-extrabold text-neutral-800 mb-1">🤖 AI 문제별 해설</p>
            {aiExp ? (
              <>
                {row.answer_key?.length ? (
                  <p className="text-micro text-primary-800 bg-primary-100 border border-primary-200 rounded-lg px-2.5 py-1.5 mb-2">
                    ✅ 저장된 <b>정답표 기준</b> 해설이에요. (정답 번호는 그룹장이 입력, 해설은 AI 작성)
                  </p>
                ) : !row.answer_pdf_url ? (
                  <p className="text-micro text-primary-600 bg-primary-100 border border-primary-100 rounded-lg px-2.5 py-1.5 mb-2">
                    ※ 공식 정답이 아니라 <b>AI가 직접 푼 참고 답안</b>이에요. OMR 채점기 “✅ 정답표”에 정답을 입력하면 그 기준으로 다시 생성돼요.
                  </p>
                ) : null}
                <div className="text-caption text-neutral-800 leading-relaxed mt-1">{T(aiExp)}</div>
                {canDelete && (
                  <button onClick={() => genExplain(true)} disabled={aiLoading}
                    className="mt-2 inline-flex items-center gap-1 text-micro font-bold text-neutral-500 hover:text-primary-800 disabled:opacity-60">
                    {aiLoading ? '다시 생성 중…' : '정답표 반영해 다시 만들기'}
                  </button>
                )}
              </>
            ) : canViewAnswer ? (
              <>
                <p className="text-micro text-neutral-500 mb-2">이 시험지의 모든 문제를 AI가 풀어 정답·해설을 순서대로 정리해요. (처음 한 번만 만들고, 이후 바로 열려요)</p>
                <button onClick={() => genExplain()} disabled={aiLoading}
                  className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-caption font-bold text-white ${isMath ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'} disabled:opacity-60`}>
                  {aiLoading ? 'AI가 시험지 해설을 쓰는 중이에요… (30초~1분)' : 'AI 해설 만들기'}
                </button>
                {aiErr && <p className="text-micro text-danger mt-1.5">{aiErr}</p>}
              </>
            ) : (
              <button onClick={upsell}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-primary-200 bg-primary-100 text-caption font-bold text-primary-600">
                🔒 AI 문제별 해설 (프리미엄)
              </button>
            )}
          </div>

          {/* 채점 · 점수 기록 */}
          <div className="mt-4 rounded-xl border border-line bg-primary-100 p-3">
            <p className="text-caption font-extrabold text-neutral-800 mb-2">📊 OMR 채점 · 점수 기록{best > 0 && <span className="ml-1.5 text-micro font-bold text-primary-800">최고 {best}점</span>}</p>
            <OmrGrader row={row} isUploader={canDelete} locked={!canViewAnswer} onUpsell={upsell} onSaved={loadAttempts} />

            {attempts.length > 0 && (
              <div className="mt-3 space-y-1">
                <p className="text-micro font-bold text-neutral-500">지난 기록 ({attempts.length}회)</p>
                {attempts.map(a => (
                    <div key={a.id} className="flex items-center gap-2 text-micro rounded-lg border border-line bg-paper px-2.5 py-1.5">
                      <span className="font-extrabold text-primary-800">{pctOf(a)}점</span>
                      <span className="text-neutral-600">{a.total_score && a.score != null ? `${a.score}/${a.total_score}점` : `${a.correct}/${a.total}`}</span>
                      {a.memo && <span className="text-neutral-500 truncate">· {a.memo}</span>}
                      <span className="ml-auto text-micro text-neutral-500 shrink-0">{new Date(a.created_at).toLocaleDateString('ko-KR')}</span>
                      <button onClick={() => delAttempt(a.id)} className="text-danger hover:text-danger shrink-0"><Trash2 size={12} /></button>
                    </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* (단일 문제) 정답 보기 전 — 내 답·근거 먼저 적기 */}
          {!reveal && (
            <div className="mt-3 rounded-xl border border-warning/30 bg-warning-soft p-3">
              <p className="text-caption font-bold text-warning mb-1.5">정답을 보기 전에 <b>내 답과 근거</b>를 먼저 적어 주세요.</p>
              <input value={myAnswer} onChange={e => setMyAnswer(e.target.value)} placeholder="내 답 (예: ③ 또는 서술형 답)"
                className="w-full border border-warning/30 rounded-lg px-2.5 py-2 text-caption outline-none focus:border-warning/60 bg-paper mb-1.5" />
              <textarea value={myReason} onChange={e => setMyReason(e.target.value)} rows={3} placeholder="왜 그렇게 풀었는지 근거를 적어 주세요"
                className="w-full border border-warning/30 rounded-lg px-2.5 py-2 text-caption outline-none focus:border-warning/60 bg-paper resize-y" />
              <div className="flex gap-2 mt-2">
                <button onClick={() => setReveal(true)} disabled={!myAnswer.trim() && !myReason.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-warning text-white text-caption font-bold hover:bg-warning/90 disabled:opacity-50 disabled:cursor-not-allowed">
                  <Eye size={15} /> 제출하고 정답·해설 보기
                </button>
                <button onClick={saveToNote} disabled={saved}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-line bg-paper text-caption font-bold text-neutral-600 hover:border-primary-500 disabled:opacity-60">
                  <BookmarkCheck size={15} /> {saved ? '저장됨' : '오답노트'}
                </button>
              </div>
            </div>
          )}
          {reveal && (
            <>
              <div className="mt-3 flex gap-2">
                <button onClick={() => setReveal(false)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-line bg-paper text-caption font-bold text-neutral-600 hover:border-primary-500">
                  <EyeOff size={15} /> 정답 가리기
                </button>
                <button onClick={saveToNote} disabled={saved}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-line bg-paper text-caption font-bold text-neutral-600 hover:border-primary-500 disabled:opacity-60">
                  <BookmarkCheck size={15} /> {saved ? '저장됨' : '오답노트'}
                </button>
              </div>
              {(myAnswer.trim() || myReason.trim()) && (
                <div className="mt-3 rounded-xl border border-primary-100 bg-primary-100 p-3">
                  {myAnswer.trim() && <p className="text-caption mb-0.5"><b className="text-primary-600">내 답:</b> {myAnswer}{row.answer ? <span className="text-neutral-500"> · 정답: {row.answer}</span> : ''}</p>}
                  {myReason.trim() && <p className="text-caption text-neutral-600 whitespace-pre-wrap"><b className="text-primary-600">내 근거:</b> {myReason}</p>}
                </div>
              )}
              <div className="mt-3 rounded-xl border border-line bg-neutral-50 p-3">
                {row.answer && <p className="text-body font-extrabold text-primary-800 mb-1">정답 {row.answer}</p>}
                {aiExp ? (
                  <div className="text-caption text-neutral-800">{T(aiExp)}</div>
                ) : (
                  <div>
                    <button onClick={() => genExplain()} disabled={aiLoading}
                      className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 disabled:opacity-60">
                      {aiLoading ? '🤖 AI가 해설 쓰는 중…' : '🤖 AI 해설 보기'}
                    </button>
                    <p className="text-micro text-neutral-500 mt-1.5">문제를 AI가 직접 풀어 해설을 써줘요 (최신 연도 무료).</p>
                    {aiErr && <p className="text-micro text-danger mt-1.5">{aiErr}</p>}
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ── OMR 채점 그리드 ─────────────────────────────
// 내 답안을 OMR처럼 마킹 → 정답표(저장돼 있으면 자동, 없으면 정답지 보고 직접)와 대조해 자동 채점.
function OmrGrader({ row, isUploader, locked, onUpsell, onSaved }: { row: ExamRow; isUploader: boolean; locked: boolean; onUpsell: () => void; onSaved: () => void }) {
  const { profile } = useAuth();
  // 저장된 정답표는 채점(무료)에 쓰되, 잠금(무료 사용자)이면 '정답표 보기' 탭에서 실제 정답은 못 봄
  const savedKey = Array.isArray(row.answer_key) ? row.answer_key.map(Number) : [];
  const savedPts = Array.isArray(row.points) ? row.points.map(Number) : [];
  const N0 = savedKey.length || savedPts.length || 50;
  const [choices, setChoices] = useState(5);
  const [numQ, setNumQ] = useState(N0);
  const [my, setMy] = useState<number[]>(() => Array(N0).fill(0));
  const [key, setKey] = useState<number[]>(() => (savedKey.length ? [...savedKey] : Array(N0).fill(0)));
  const [pts, setPts] = useState<number[]>(() => (savedPts.length ? [...savedPts] : Array(N0).fill(1)));
  const [tab, setTab] = useState<'my' | 'key'>('my');
  const [result, setResult] = useState<{ correct: number; total: number; earned: number; totalPts: number; wrong: number[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveKey, setSaveKey] = useState(false);
  // 배점 설정 패널
  const [ptsOpen, setPtsOpen] = useState(false);
  const [rs, setRs] = useState(''); const [re, setRe] = useState(''); const [rp, setRp] = useState('');

  const hasKey = key.slice(0, numQ).some(v => v > 0);
  const totalPtsAll = pts.slice(0, numQ).reduce((s, v) => s + (v || 0), 0);
  const weighted = pts.slice(0, numQ).some(v => v !== 1); // 배점이 균등(1점)이 아니면 가중
  const fit = (a: number[], n: number, f = 0) => { const b = a.slice(0, n); while (b.length < n) b.push(f); return b; };
  function setNum(n: number) { const nn = Math.max(1, Math.min(120, n || 1)); setNumQ(nn); setMy(a => fit(a, nn)); setKey(a => fit(a, nn)); setPts(a => fit(a, nn, 1)); setResult(null); }
  function mark(i: number, v: number) {
    setResult(null);
    const upd = (a: number[]) => { const b = [...a]; b[i] = b[i] === v ? 0 : v; return b; };
    if (tab === 'my') setMy(upd); else setKey(upd);
  }
  function applyRange() {
    const s = parseInt(rs, 10), e = parseInt(re, 10), p = parseFloat(rp);
    if (isNaN(s) || isNaN(e) || isNaN(p) || s < 1 || e < s) { toast('범위와 배점을 확인해 주세요. 예: 41 ~ 50 = 3'); return; }
    setPts(a => { const b = [...a]; for (let i = s - 1; i < Math.min(e, numQ); i++) b[i] = p; return b; });
    setResult(null); setRs(''); setRe(''); setRp('');
  }
  function applyEven(totalInput: string) {
    const t = parseFloat(totalInput); if (isNaN(t) || t <= 0) return;
    const per = Math.round((t / numQ) * 100) / 100;
    setPts(Array(numQ).fill(per)); setResult(null);
  }
  function grade() {
    let correct = 0, total = 0, earned = 0, totalPts = 0; const wrong: number[] = [];
    for (let i = 0; i < numQ; i++) if (key[i] > 0) {
      total++; totalPts += pts[i] || 0;
      if (my[i] === key[i]) { correct++; earned += pts[i] || 0; } else wrong.push(i + 1);
    }
    if (!total) {
      // 저장된 정답표가 없음: 무료 사용자는 정답지(유료) 필요, 프리미엄·업로더는 직접 입력
      if (locked) { onUpsell(); return; }
      toast('정답표가 아직 없어요. "정답표" 탭에서 정답지를 보고 마킹하면 자동으로 채점돼요.'); setTab('key'); return;
    }
    // 자동채점은 무료 — 저장된 정답표로 내 답만 채점(정답 자체는 안 보여줌)
    setResult({ correct, total, earned: Math.round(earned * 100) / 100, totalPts: Math.round(totalPts * 100) / 100, wrong });
  }
  async function save() {
    if (!result || !profile?.id) return;
    setSaving(true);
    await supabase.from('exam_attempts').insert({
      user_id: profile.id, exam_id: row.id, correct: result.correct, total: result.total,
      score: result.earned, total_score: result.totalPts, answers: my.slice(0, numQ),
      // 기출분석용 메타 스냅샷(시험지 수정/삭제와 무관하게 보존) + 틀린 문항 전체
      school: row.school, year: row.year, track: row.track, subject: row.subject, area: row.area,
      wrong_q: result.wrong,
      memo: result.wrong.length ? `틀림 ${result.wrong.length}개: ${result.wrong.slice(0, 20).join(',')}${result.wrong.length > 20 ? '…' : ''}` : '만점 🎉',
    });
    if (isUploader && saveKey && hasKey) await supabase.from('exam_bank').update({ answer_key: key.slice(0, numQ), points: pts.slice(0, numQ) }).eq('id', row.id);
    setSaving(false); setResult(null); onSaved();
  }

  const arr = tab === 'my' ? my : key;
  const inCls = 'w-[52px] border border-line rounded-lg px-2 py-1 text-caption outline-none focus:border-primary-500';
  return (
    <div>
      <div className="flex items-center gap-3 flex-wrap mb-2 text-micro">
        <label className="font-bold text-neutral-500">문항
          <input value={numQ} onChange={e => setNum(parseInt(e.target.value.replace(/\D/g, ''), 10))} inputMode="numeric" className={`ml-1 ${inCls}`} />
        </label>
        <label className="font-bold text-neutral-500">선택지
          <select value={choices} onChange={e => setChoices(Number(e.target.value))} className="ml-1 border border-line rounded-lg px-1.5 py-1 text-caption bg-paper outline-none">
            {[4, 5].map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <button onClick={() => setPtsOpen(o => !o)} className="ml-auto font-bold text-neutral-600 hover:text-primary-800">🎯 배점 {totalPtsAll % 1 === 0 ? totalPtsAll : totalPtsAll.toFixed(1)}점 {ptsOpen ? '▲' : '▼'}</button>
      </div>

      {ptsOpen && (
        <div className="mb-2 rounded-lg border border-line bg-primary-100 p-2.5 text-micro space-y-2">
          <div className="flex items-center gap-1 flex-wrap">
            <input value={rs} onChange={e => setRs(e.target.value.replace(/\D/g, ''))} placeholder="시작" inputMode="numeric" className="w-[48px] border border-line rounded-lg px-2 py-1 text-caption" />
            <span>~</span>
            <input value={re} onChange={e => setRe(e.target.value.replace(/\D/g, ''))} placeholder="끝" inputMode="numeric" className="w-[48px] border border-line rounded-lg px-2 py-1 text-caption" />
            <span>=</span>
            <input value={rp} onChange={e => setRp(e.target.value.replace(/[^\d.]/g, ''))} placeholder="배점" inputMode="decimal" className="w-[56px] border border-line rounded-lg px-2 py-1 text-caption" />
            <span>점</span>
            <button onClick={applyRange} className="ml-1 px-2.5 py-1 rounded-lg bg-primary-600 text-white font-bold">적용</button>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-neutral-500">전체 균등</span>
            <button onClick={() => applyEven('100')} className="px-2 py-0.5 rounded-lg border border-line bg-paper font-bold">100점</button>
            <button onClick={() => setPts(Array(numQ).fill(1))} className="px-2 py-0.5 rounded-lg border border-line bg-paper font-bold">1점씩</button>
            <span className="ml-auto text-neutral-500">현재 총점 <b className="text-neutral-600">{totalPtsAll % 1 === 0 ? totalPtsAll : totalPtsAll.toFixed(1)}</b>점</span>
          </div>
          <p className="text-micro text-neutral-500">예: 1~13=1점, 14~17=1.5점, 41~50=3점 (편입 배점표 그대로 입력)</p>
        </div>
      )}

      <div className="flex items-center gap-2 mb-2">
        <div className="inline-flex gap-1 p-0.5 rounded-lg bg-primary-100 border border-line">
          {([['my', '✍️ 내 답안'], ['key', locked ? '🔒 정답표' : '✅ 정답표']] as ['my' | 'key', string][]).map(([t, l]) => (
            <button key={t} onClick={() => { if (t === 'key' && locked) { onUpsell(); return; } setTab(t); }} className={`text-micro font-bold px-2.5 py-1 rounded-md ${tab === t ? (t === 'my' ? 'bg-paper text-primary-800 shadow-sm' : 'bg-paper text-primary-600 shadow-sm') : 'text-neutral-500'}`}>{l}</button>
          ))}
        </div>
        {tab === 'key' && !locked && <span className="text-micro text-neutral-500">정답지 보고 마킹{savedKey.length ? ' (저장된 정답표)' : ''}</span>}
        {locked && <span className="text-micro text-primary-600">채점은 무료 · 정답 확인은 프리미엄</span>}
      </div>

      <div className="max-h-[44vh] overflow-y-auto rounded-xl border border-line bg-paper p-2">
        <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
          {Array.from({ length: numQ }).map((_, i) => {
            const wrong = !!result && result.wrong.includes(i + 1);
            return (
              <div key={i} className={`flex items-center gap-1 rounded ${wrong ? 'bg-danger-soft' : ''}`}>
                <span className={`w-6 text-right text-micro font-bold shrink-0 ${wrong ? 'text-danger' : 'text-neutral-500'}`}>{i + 1}</span>
                {weighted && <span className="text-micro text-neutral-500 w-5 shrink-0 leading-none">{pts[i] % 1 === 0 ? pts[i] : (pts[i] || 0).toFixed(1)}점</span>}
                {Array.from({ length: choices }).map((_, c) => {
                  const v = c + 1; const on = arr[i] === v;
                  const fill = tab === 'my' ? 'bg-primary-600 text-white border-primary-600' : 'bg-primary-600 text-white border-primary-600';
                  return (
                    <button key={c} onClick={() => mark(i, v)} aria-label={`${i + 1}번 ${v}`}
                      className={`w-5 h-5 rounded-full border text-micro font-bold flex items-center justify-center transition-colors ${on ? fill : 'border-primary-200 text-neutral-500'}`}>{v}</button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {result && (
        <div className="mt-2 rounded-lg bg-primary-100 border border-primary-200 px-3 py-2">
          <p className="text-section font-extrabold text-primary-800">{result.earned}점 <span className="text-micro text-neutral-600">/ {result.totalPts}점 · {result.correct}/{result.total} 맞음</span></p>
          {result.wrong.length > 0 && <p className="text-micro text-neutral-600 mt-0.5">틀린 문항: {result.wrong.join(', ')}</p>}
        </div>
      )}

      <div className="flex gap-2 mt-2">
        <button onClick={grade} className="flex-1 py-2 rounded-lg bg-primary-600 text-white text-caption font-bold hover:bg-primary-600">채점하기</button>
        {result && <button onClick={save} disabled={saving} className="px-3 py-2 rounded-lg border border-line bg-paper text-caption font-bold text-neutral-600 hover:border-primary-500 disabled:opacity-50">{saving ? '저장…' : '기록 저장'}</button>}
      </div>
      {isUploader && hasKey && (
        <label className="mt-2 flex items-center gap-1.5 text-micro text-neutral-500">
          <input type="checkbox" checked={saveKey} onChange={e => setSaveKey(e.target.checked)} /> 이 정답표·배점을 시험지에 저장(멘티들도 자동채점)
        </label>
      )}
    </div>
  );
}
