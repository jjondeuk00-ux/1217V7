import { useState, useRef, useEffect } from 'react';
import type { Area, AreaField, Note, Subject } from '@/types';
import { AREA_CONFIG, MATH_CONFIG, MATH_UNITS } from '@/types';
import { supabase } from '@/lib/supabase';
import { uploadNoteImage } from '@/lib/storage';
import { CameraCapture } from '@/components/CameraCapture';
import { PhotoPickButton } from '@/components/PhotoPickButton';
import { enhancePhoto } from '@/lib/imageProcess';
import { PreviewThumb } from '@/components/ImageViewer';
import type { PhotoItem } from '@/components/MultiPhotoAttach';
import { DrawingPad } from '@/components/DrawingPad';
import { Camera, X, PenLine, Image as ImageIcon } from 'lucide-react';
import { OnboardingGuide } from '@/components/OnboardingGuide';
import { ExamPaper, EXAM_FONT } from '@/components/ExamPaper';
import { NoteHeader, ThoughtForm, CorrectionStep, SavedDone, NOTE_CAUSES, type SavedSummary } from '@/components/NoteSteps';
import { PhotoFail } from '@/components/PhotoFail';
import { isBlurry } from '@/lib/photoQuality';
import { ActionDock, AppButton } from '@/components/CommonControls';
import { scrollAppTop } from '@/lib/appViewport';

// 기출 문항 크롭 등에서 WriteTab을 열 때 미리 채워 넣는 값(사진·출처 자동기입 → 사진/타이핑 단계 생략).
export interface WriteInitial {
  subject?: Subject;
  area?: Area;
  sourceType?: '기출' | '인강' | '교재' | '기타';
  examSchool?: string;
  examYear?: string;
  sourcePage?: string;
  images?: PhotoItem[];
  examId?: string; // 기출 시험지(exam_bank.id) 연결 — '시험지별' 그룹에 묶임
  problem?: string; // 문제 본문 프리필(기출 크롭의 재구성 텍스트 → 선택·복사 가능)
  /** 오늘의 문법 퀴즈에서 틀린 문제: 이미 담긴 오답노트(noteId)에 사고과정을 채워 넣어요 (새로 만들지 않음) */
  quiz?: { noteId: string; label: string; source: string; sentence: string; choices: string[]; myPick: string; answer: string; qtype?: string; extraFields?: Record<string, string> };
}

interface WriteTabProps {
  /** 교정 단계(2·3)에 들어가면 true: 부모(오답노트 탭)가 작성하기/모아보기 탭을 숨겨 집중 모드로 보여요 */
  onFocusChange?: (focused: boolean) => void;
  userId: string;
  notes: Note[];
  onSaved: () => void;
  initial?: WriteInitial;
  /** 저장 완료 화면(WF 08)에서 '다 했어요'를 누르면 (없으면 새 오답노트 쓰기로) */
  onFinished?: () => void;
  /** 저장 완료 화면의 '지금 바로 복습하기' (없으면 버튼 숨김) */
  onGoReview?: () => void;
}

// 수학 풀이 설명칸에서 원터치로 넣는 자주 쓰는 수학 기호
const MATH_SYMBOLS = ['√', '∫', '∑', 'π', 'θ', '≤', '≥', '≠', '≈', '∞', '±', '×', '÷', '²', '³', '^', '→', '∂', '∇', '∈', '∴'];

// WF04 유형 칩 (영어 영역별 · 수학은 소단원으로 대체)
const QTYPES: Record<string, string[]> = {
  독해: ['주제·요지', '빈칸추론', '문장삭제', '순서배열', '문장삽입', '지칭추론', '내용일치', '어휘'],
  논리: ['빈칸추론', '연결사', '문장삽입', '논리흐름'],
  문법: ['어법', '영작', '어휘', '구조분석'],
};
const circ = (n: string) => ['①', '②', '③', '④', '⑤'][Number(n) - 1] ?? n;
const SOURCE_TYPES: ('기출' | '인강' | '교재' | '기타')[] = ['기출', '인강', '교재', '기타'];

/** "resilient, 회복력 있는" 또는 "ambiguous : 모호한" 형태를 줄 단위로 파싱.
 *  각 줄에서 첫 번째 , 또는 : 를 기준으로 영어 / 뜻 분리. */
function parseVocab(raw: string): { en: string; ko: string }[] {
  return raw
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map(line => {
      const idx = line.search(/[,:]/);
      if (idx === -1) return { en: line, ko: '' };
      return { en: line.slice(0, idx).trim(), ko: line.slice(idx + 1).trim() };
    })
    .filter(w => w.en || w.ko);
}

export function WriteTab({ userId, notes, onSaved, initial, onFinished, onGoReview, onFocusChange }: WriteTabProps) {
  const [writeStep, setWriteStep] = useState(1);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [subject] = useState<Subject>(initial?.subject ?? 'english');
  const [area, setArea] = useState<Area>(initial?.area ?? '독해');
  const [mathUnit, setMathUnit] = useState<string>(MATH_UNITS[0].unit);
  const [mathTopic, setMathTopic] = useState<string>('');
  // WF04 메커니즘: 출처(카테고리)·학교·연도·유형·내가 고른 오답·정답·오답 사고
  const [sourceType, setSourceType] = useState<'기출' | '인강' | '교재' | '기타' | ''>(initial?.sourceType ?? '');
  const [examSchool, setExamSchool] = useState(initial?.examSchool ?? '');
  const [examYear, setExamYear] = useState(initial?.examYear ?? '');
  const examId = initial?.examId; // 기출 문항 풀기에서 넘어온 시험지 연결(고정)
  // 기출 크롭에서 문제(텍스트/이미지)가 이미 채워져 넘어온 경우 — 맨 위에 시험지처럼 보여 주므로 '사진 찍기/직접 입력' 단계는 숨겨요
  const examPrefilled = !!examId && (!!initial?.problem || (initial?.images?.length ?? 0) > 0);
  const quiz = initial?.quiz; // 오늘의 문법 퀴즈 오답 (문제·내 답·정답이 이미 있어요)
  const choiceOpts = quiz?.choices?.length ? quiz.choices : ['1', '2', '3', '4', '5'];
  const ansLabel = (n: string) => (quiz ? n : circ(n));
  const [qtype, setQtype] = useState(quiz?.qtype ?? '');
  const [editMeta, setEditMeta] = useState(false); // 과목·영역·유형 고치기 펼침
  const [myPick, setMyPick] = useState(quiz?.myPick ?? ''); // 내가 고른 오답 번호 '1'~'5' (퀴즈는 O·X)
  const [answerNo, setAnswerNo] = useState(quiz?.answer ?? ''); // 정답 번호
  const [thought, setThought] = useState(''); // 오답을 고른 이유(사고)
  const [retryPick, setRetryPick] = useState(''); // 사고 전후 직면: 다시 골라본 답
  const [retryReason, setRetryReason] = useState(''); // 그 답을 고른 이유
  const [clues, setClues] = useState<string[]>([]); // 내가 본 단서: 문제에서 누르거나 드래그한 말
  const addClue = (w: string) => setClues(c => (c.includes(w) ? c.filter(x => x !== w) : [...c, w].slice(0, 12)));
  const [source, setSource] = useState('');
  const [sourcePage, setSourcePage] = useState(initial?.sourcePage ?? ''); // 문항 번호 (필수)
  const [pageNo, setPageNo] = useState(''); // 페이지 (선택)
  // 인강·교재: 플랜에 등록한 커리큘럼·교재(user_courses)를 드롭다운으로, 없으면 직접 입력
  const [courses, setCourses] = useState<{ id: string; title: string; kind: string | null }[]>([]);
  const [material, setMaterial] = useState(''); // 고른/입력한 인강·교재 이름
  const [materialId, setMaterialId] = useState<string>(''); // 등록한 것 고르면 id, 직접 입력이면 '__custom'
  useEffect(() => {
    if (!userId) return;
    supabase.from('user_courses').select('id, title, kind').eq('user_id', userId).order('created_at', { ascending: false })
      .then(({ data }) => setCourses(((data || []) as { id: string; title: string; kind: string | null }[]).filter(c => c.title?.trim())), () => {});
  }, [userId]);
  const courseOpts = courses.filter(c => (sourceType === '교재' ? c.kind === 'book' || c.kind === 'vocab' : sourceType === '인강' ? !c.kind || c.kind === 'lecture' : false));
  const [prob, setProb] = useState(initial?.problem ?? '');
  const [inputMode, setInputMode] = useState<'text' | 'photo' | 'draw'>('text');
  const [images, setImages] = useState<PhotoItem[]>(initial?.images ?? []); // 문제 사진 (여러 장 첨부 가능; 기출 크롭은 여기로 프리필)
  const [fields, setFields] = useState<Record<string, string>>({});
  const [vocabText, setVocabText] = useState(''); // 몰랐던 단어 → 단어장
  const [causes, setCauses] = useState<string[]>([]);
  const [oneLine, setOneLine] = useState('');
  const [syntaxText, setSyntaxText] = useState(''); // 해석 안 됐던 문장 → 구문 복습장
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgKind, setMsgKind] = useState<'ok' | 'err'>('ok');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const [explainNoteId, setExplainNoteId] = useState<string | null>(null); // 저장 후 WF05 맞춤해설 모달
  const [explainMath, setExplainMath] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  useEffect(() => { onFocusChange?.(step !== 1); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const [savedThought, setSavedThought] = useState('');
  const [savedCauses, setSavedCauses] = useState<string[]>([]);
  const [summary, setSummary] = useState<SavedSummary | null>(null);
  const [probMode, setProbMode] = useState<'photo' | 'text' | null>(initial?.images?.length ? 'photo' : initial?.problem ? 'text' : null);
  const [photoFail, setPhotoFail] = useState<{ preview: string } | null>(null);
  // 각 풀이 칸(a1/a2/a3)에 붙이는 손글씨·사진 이미지
  const [fieldImg, setFieldImg] = useState<Record<string, { file: File; preview: string }>>({});
  // 손글씨/파일 첨부가 어디로 갈지 대상 키 ('problem' 또는 필드 키)
  const [attachTarget, setAttachTarget] = useState<string>('problem');
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingPhoto = useRef<File | null>(null);

  const cfg = subject === 'math' ? MATH_CONFIG : AREA_CONFIG[area];
  const mathTopics = MATH_UNITS.find(u => u.unit === mathUnit)?.topics ?? [];
  // 과목별 색: 영어=초록, 수학=보라 (손글씨 버튼·틴트바 등 공통 요소에 사용)
  const isMathSubj = subject === 'math';
  const drawBtnCls = isMathSubj
    ? 'bg-primary-100 text-primary-800'
    : 'bg-primary-100 text-primary-800';
  const tintBarCls = 'border-primary-200';
  // 손글씨 그림을 넣을 수 있는 칸 목록 (문제 + 현재 과목의 각 풀이 칸)
  const drawTargets = [
    { key: 'problem', label: '문제' },
    ...cfg.fields.filter(f => f.type === 'ta').map(f => ({ key: f.k, label: f.label })),
  ];
  // 지금까지 등록된 문제 출처 (드롭다운 선택용)
  const sources = [...new Set(notes.map(n => n.source).filter(Boolean))].sort();

  function handleAreaChange(a: Area) {
    setArea(a);
    setFields({});
    setCauses([]);
    setMsg('');
  }

  function handleMathUnitChange(u: string) {
    setMathUnit(u);
    setMathTopic('');
    setMsg('');
  }

  // 대상(문제/각 풀이칸)에 이미지를 붙임. '문제'는 여러 장 추가(누적), 풀이칸은 한 장으로 교체.
  function applyImage(target: string, file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const preview = reader.result as string;
      if (target === 'problem') setImages(prev => [...prev, { file, preview }]);
      else setFieldImg(prev => ({ ...prev, [target]: { file, preview } }));
    };
    reader.readAsDataURL(file);
  }
  function removeImage(i: number) {
    setImages(prev => prev.filter((_, idx) => idx !== i));
  }

  // 카메라·앨범 사진은 문제 부분만 자동 크롭 + 선명화 후 붙임 (드로잉 손글씨는 원본 그대로)
  const [enhancing, setEnhancing] = useState(false);
  async function attachPhoto(target: string, file: File) {
    setEnhancing(true);
    try {
      // WF 75: 흐릿한 사진이면 다시 찍기/직접 입력을 권해요
      if (target === 'problem' && await isBlurry(file)) {
        const preview = URL.createObjectURL(file);
        setPhotoFail({ preview });
        pendingPhoto.current = file;
        return;
      }
      const out = await enhancePhoto(file);
      applyImage(target, out);
    } finally {
      setEnhancing(false);
    }
  }

  function pickFile(target: string) {
    setAttachTarget(target);
    fileRef.current?.click();
  }

  function openDraw(target: string) {
    setAttachTarget(target);
    setDrawOpen(true);
  }

  function handleImgChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    applyImage(attachTarget, file);
  }

  function handleCameraCapture(file: File) {
    setCameraOpen(false);
    attachPhoto(attachTarget, file);
  }

  function clearImg() {
    setImages([]);
    if (fileRef.current) fileRef.current.value = '';
  }

  function removeFieldImg(k: string) {
    setFieldImg(prev => { const n = { ...prev }; delete n[k]; return n; });
  }

  function toggleCause(c: string) {
    setCauses(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]);
  }

  // 임시저장: 적던 오답노트(글·선택값, 사진 제외)를 이 기기에 저장해요. 몇 초마다, 그리고 연결이 끊길 때.
  const draftKey = `ggozip.noteDraft.${userId}`;
  const [draftRestored, setDraftRestored] = useState(false);
  const draftSnap = { area, mathUnit, mathTopic, sourceType, examSchool, examYear, qtype, myPick, answerNo, thought, retryPick, retryReason, source, sourcePage, pageNo, material, materialId, prob, fields, vocabText, causes, oneLine, syntaxText, clues, writeStep };
  const [draftOffer, setDraftOffer] = useState<Partial<typeof draftSnap> | null>(() => {
    if (initial) return null;
    try { return JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { return null; }
  });
  const draftRef = useRef(draftSnap);
  draftRef.current = draftSnap;
  const draftOn = useRef(!initial && !draftOffer);
  function writeDraft() {
    if (!draftOn.current || step !== 1) return;
    try {
      const d = draftRef.current;
      const any = d.sourceType || d.myPick || d.answerNo || d.qtype || d.prob.trim() || d.thought.trim() || d.retryReason.trim() || d.oneLine.trim() || d.vocabText.trim() || d.syntaxText.trim() || d.sourcePage.trim() || d.material.trim() || d.causes.length || Object.values(d.fields).some(v => v && v.trim());
      if (!any) { localStorage.removeItem(draftKey); return; }
      localStorage.setItem(draftKey, JSON.stringify({ ...d, savedAt: Date.now() }));
    } catch { /* 저장 공간 부족 등은 무시 */ }
  }
  function clearDraft() { draftOn.current = false; try { localStorage.removeItem(draftKey); } catch { /* ignore */ } setDraftRestored(false); }
  function resumeDraft() {
      const d = draftOffer;
      if (!d) return;
      if (d.area) setArea(d.area);
      if (d.mathUnit) setMathUnit(d.mathUnit);
      if (d.mathTopic) setMathTopic(d.mathTopic);
      if (d.sourceType) setSourceType(d.sourceType);
      if (d.examSchool) setExamSchool(d.examSchool);
      if (d.examYear) setExamYear(d.examYear);
      if (d.qtype) setQtype(d.qtype);
      if (d.myPick) setMyPick(d.myPick);
      if (d.answerNo) setAnswerNo(d.answerNo);
      if (d.thought) setThought(d.thought);
      if (d.retryPick) setRetryPick(d.retryPick);
      if (d.retryReason) setRetryReason(d.retryReason);
      if (d.source) setSource(d.source);
      if (d.sourcePage) setSourcePage(d.sourcePage);
      if (d.pageNo) setPageNo(d.pageNo);
      if (d.material) setMaterial(d.material);
      if (d.materialId) setMaterialId(d.materialId);
      if (d.prob) { setProb(d.prob); setProbMode('text'); }
      if (d.fields) setFields(d.fields);
      if (d.vocabText) setVocabText(d.vocabText);
      if (Array.isArray(d.causes)) setCauses(d.causes);
      if (d.oneLine) setOneLine(d.oneLine);
      if (d.syntaxText) setSyntaxText(d.syntaxText);
      if (Array.isArray(d.clues)) setClues(d.clues);
      // 첨부 파일을 다시 선택해야 하는 초안은 첫 단계에서 시작해요.
      setWriteStep(d.prob && d.writeStep ? Math.max(1, Math.min(5, d.writeStep)) : 1);
      setDraftOffer(null);
      draftOn.current = true;
      setDraftRestored(true);
  }
  useEffect(() => {
    const id = window.setInterval(writeDraft, 4000);
    const onOff = () => writeDraft();
    window.addEventListener('offline', onOff);
    window.addEventListener('pagehide', onOff);
    return () => { writeDraft(); window.clearInterval(id); window.removeEventListener('offline', onOff); window.removeEventListener('pagehide', onOff); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, userId]);
  useEffect(() => { writeDraft(); });
  const changeWriteStep = (n: number) => {
    setWriteStep(n); setMsg('');
    scrollAppTop();
    requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
  };

  // 1 내 생각 쓰기 → 교정 받기: 노트를 먼저 저장하고 2 사고 교정·정리로 넘어가요
  async function handleSave() {
    if (quiz) return saveQuizNote();
    if (!sourceType) { setMsgKind('err'); setMsg('출처를 하나 골라 주세요. (기출/인강/교재/기타)'); return; }
    if ((sourceType === '인강' || sourceType === '교재') && !material.trim()) { setMsgKind('err'); setMsg(`어떤 ${sourceType}인지 골라 주거나 직접 입력해 주세요.`); return; }
    if (!sourcePage.trim()) { setMsgKind('err'); setMsg('문항 번호를 적어 주세요.'); return; }
    if (!prob.trim() && images.length === 0) { setMsgKind('err'); setMsg('사진을 찍거나 문제를 직접 입력해 주세요.'); return; }
    // 필수: 내 답 · 정답 · 풀 때 한 생각 (원인은 선택)
    const missing: string[] = [];
    if (!myPick) missing.push('내 답');
    if (!answerNo) missing.push('정답');
    if (!thought.trim()) missing.push('풀 때 한 생각');
    if (!retryPick) missing.push('다시 풀어보기');
    if (retryPick && !retryReason.trim()) missing.push('그 답을 고른 이유');
    if (missing.length) { setMsgKind('err'); setMsg(`필수 항목을 적어 주세요: ${missing.join(', ')}`); return; }
    setSaving(true);
    setMsg('');

    const imagePaths: string[] = [];
    for (const it of images) {
      const { path, error } = await uploadNoteImage(it.file, userId);
      if (error) { setSaving(false); setMsgKind('err'); setMsg('사진을 올리지 못했어요. 다시 시도해 주세요.'); return; }
      if (path) imagePaths.push(path);
    }

    // 입력값은 fields에 저장 (AI 교정·핵심복습이 읽어 활용)
    const fieldsToSave: Record<string, string | string[]> = {};
    if (clues.length) fieldsToSave.clues = clues;
    if (qtype) fieldsToSave.qtype = qtype;
    if (myPick) fieldsToSave.my_pick = myPick;
    if (answerNo) fieldsToSave.answer_no = answerNo;
    if (thought.trim()) fieldsToSave.thought = thought.trim();
    if (retryPick) fieldsToSave.retry_pick = retryPick;
    if (retryReason.trim()) fieldsToSave.retry_reason = retryReason.trim();
    for (const [k, v] of Object.entries(fields)) if (v && v.trim()) fieldsToSave[k] = v.trim();
    if (pageNo.trim()) fieldsToSave.page = pageNo.trim();
    if ((sourceType === '인강' || sourceType === '교재') && material.trim()) {
      fieldsToSave.material = material.trim();
      if (materialId && materialId !== '__custom') fieldsToSave.material_course_id = materialId;
    }

    // 출처 = 카테고리 (+ 기출이면 학교·연도)
    const srcParts = sourceType === '기출'
      ? [sourceType, [examSchool.trim(), examYear.trim() && `${examYear.trim()}학년도`].filter(Boolean).join(' ')].filter(Boolean)
      : sourceType === '인강' || sourceType === '교재'
        ? [sourceType, material.trim(), pageNo.trim() && `p.${pageNo.trim().replace(/^p\.?\s*/i, '')}`].filter(Boolean)
        : [sourceType, pageNo.trim() && `p.${pageNo.trim().replace(/^p\.?\s*/i, '')}`].filter(Boolean);
    const srcStr = srcParts.join(' · ');

    // 사고 교정까지 갔다가 '내 생각 쓰기'로 돌아와 고친 경우엔 새로 만들지 않고 그 노트를 고쳐요
    const row = {
      subject,
      area: subject === 'math' ? mathUnit : area,
      topic: subject === 'math' ? mathTopic : '',
      source: srcStr,
      source_page: sourcePage.trim(),
      problem_text: prob.trim(),
      image_url: imagePaths[0] ?? null,
      image_urls: imagePaths,
      fields: fieldsToSave,
      causes,
      one_line: oneLine.trim(),
      ...(examId ? { exam_id: examId } : {}),
    };
    const { data: inserted, error } = explainNoteId
      ? await supabase.from('notes').update(row).eq('id', explainNoteId).select('id').single()
      : await supabase.from('notes').insert(row).select('id').single();

    setSaving(false);
    if (error || !inserted?.id) { setMsgKind('err'); setMsg('저장하지 못했어요. 다시 시도해 주세요.'); return; }

    // 올린 문제(사진/타이핑)를 시험지처럼 자동 재구성해 캐시 (백그라운드, 실패 무시)
    supabase.functions.invoke('reconstruct-problem', { body: { note_id: inserted.id } }).catch(() => {});
    clearDraft();
    setSavedThought(thought.trim());
    setSavedCauses(causes);
    setExplainMath(subject === 'math');
    setExplainNoteId(inserted.id);
    setStep(2);
    onSaved();
  }

  // 문법 퀴즈 오답: 퀴즈가 이미 만든 오답노트에 사고과정을 채워 넣어요 (중복 노트 안 만듦)
  async function saveQuizNote() {
    if (!quiz) return;
    const missing: string[] = [];
    if (!thought.trim()) missing.push('풀 때 한 생각');
    if (!retryPick) missing.push('다시 풀어보기');
    if (retryPick && !retryReason.trim()) missing.push('그 답을 고른 이유');
    if (missing.length) { setMsgKind('err'); setMsg(`필수 항목을 적어 주세요: ${missing.join(', ')}`); return; }
    setSaving(true); setMsg('');
    const f: Record<string, string | string[]> = { ...(quiz.extraFields || {}) };
    if (clues.length) f.clues = clues;
    if (qtype) f.qtype = qtype;
    if (myPick) f.my_pick = myPick;
    if (answerNo) { f.answer_no = answerNo; f.answer = answerNo; }
    f.thought = thought.trim();
    if (retryPick) f.retry_pick = retryPick;
    if (retryReason.trim()) f.retry_reason = retryReason.trim();
    const { error } = await supabase.from('notes').update({
      area: '문법', topic: quiz.extraFields?.topic || '', source: quiz.source,
      problem_text: prob.trim(), fields: f, causes, one_line: oneLine.trim() || quiz.extraFields?.why || '',
    }).eq('id', quiz.noteId);
    setSaving(false);
    if (error) { setMsgKind('err'); setMsg('저장하지 못했어요. 다시 시도해 주세요.'); return; }
    setSavedThought(thought.trim());
    setSavedCauses(causes);
    setExplainMath(false);
    setExplainNoteId(quiz.noteId);
    setStep(2);
    onSaved();
  }

  function resetForm() {
    draftOn.current = true;
    setSourceType(''); setExamSchool(''); setExamYear(''); setQtype(''); setMyPick(''); setAnswerNo('');
    setThought(''); setRetryPick(''); setRetryReason(''); setClues([]); setVocabText(''); setSource(''); setSourcePage(''); setPageNo(''); setMaterial(''); setMaterialId(''); setProb(''); clearImg(); setFieldImg({});
    setFields({}); setCauses([]); setOneLine(''); setSyntaxText(''); setMathTopic(''); setMsg('');
    setExplainNoteId(null); setSummary(null); setProbMode(null); setStep(1); setWriteStep(1); setDraftOffer(null);
  }

  const inputCls = 'w-full border border-transparent rounded-control px-3.5 py-3 text-caption text-neutral-800 outline-none focus:border-primary-400 bg-neutral-100';
  const labelCls = 'block text-caption font-bold text-neutral-600 mt-4 mb-1.5';

  function renderField(f: AreaField) {
    if (f.type === 'causes') {
      return (
        <div key={f.k}>
          <label className={labelCls}>
            {f.label} <span className="text-danger">*</span> <span className="font-normal text-neutral-500">(해당 항목 체크)</span>
          </label>
          <div className="rounded-control bg-neutral-100 px-3 py-2.5 mt-1">
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {cfg.causes.map(c => (
                <label key={c} className="flex items-center gap-2 text-caption text-neutral-600 cursor-pointer select-none">
                  <input type="checkbox" checked={causes.includes(c)} onChange={() => toggleCause(c)} className="w-4 h-4 accent-primary-600 shrink-0" />
                  {c}
                </label>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (f.type === 'oneline') {
      return (
        <div key={f.k}>
          <label className={labelCls}>{f.label} <span className="font-normal text-neutral-500">(선택)</span></label>
          <input aria-label={f.label} type="text" value={oneLine} onChange={e => setOneLine(e.target.value)} placeholder={f.ph} className={inputCls} />
        </div>
      );
    }

    if (f.type === 'select') {
      const sel = fields[f.k] ?? '';
      return (
        <div key={f.k}>
          <label className={labelCls}>{f.label} <span className="text-danger">*</span></label>
          <select aria-label={f.label} value={sel} onChange={e => setFields(prev => ({ ...prev, [f.k]: e.target.value }))} className={inputCls}>
            <option value="">선택</option>
            {(f.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
            <option value="__etc__">기타 (직접 입력)</option>
          </select>
          {sel === '__etc__' && (
            <input aria-label={`${f.label} 직접 입력`}
              type="text"
              value={fields[`${f.k}__etc`] ?? ''}
              onChange={e => setFields(prev => ({ ...prev, [`${f.k}__etc`]: e.target.value }))}
              placeholder={f.ph}
              className={`${inputCls} mt-2`}
            />
          )}
        </div>
      );
    }

    if (f.type === 'vocab') {
      const preview = parseVocab(fields[f.k] ?? '');
      return (
        <div key={f.k}>
          <label className={labelCls}>
            {f.label} <span className="text-danger">*</span> <span className="font-normal text-neutral-500">(나중에 단어장에 자동 등록)</span>
          </label>
          <textarea aria-label={f.label}
            rows={4}
            value={fields[f.k] ?? ''}
            onChange={e => setFields(prev => ({ ...prev, [f.k]: e.target.value }))}
            placeholder={f.ph}
            className={`${inputCls} resize-y`}
          />
          {preview.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {preview.map((w, i) => (
                <span key={i} className="text-micro bg-primary-100 text-primary-800 rounded-full px-2 py-0.5">
                  {w.en}{w.ko ? ` · ${w.ko}` : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    }

    // input / ta
    return (
      <div key={f.k}>
        <label className={labelCls}>{f.label} {f.k === 'formula' ? <span className="font-normal text-neutral-500">(선택)</span> : <span className="text-danger">*</span>}</label>
        {f.type === 'input' ? (
          <input aria-label={f.label} type="text" value={fields[f.k] ?? ''} onChange={e => setFields(prev => ({ ...prev, [f.k]: e.target.value }))} placeholder={f.ph} className={inputCls} />
        ) : (
          // ta: 타이핑 + (수학이면 기호 팔레트) + 손글씨/카메라/앨범이 한 박스 안에
          <div className={`border border-transparent rounded-control bg-neutral-100 overflow-hidden transition-colors focus-within:border-primary-400`}>
            {subject === 'math' && (
              <div className="flex flex-wrap gap-1 px-2 pt-2">
                {MATH_SYMBOLS.map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setFields(prev => ({ ...prev, [f.k]: (prev[f.k] ?? '') + s }))}
                    className="w-7 h-7 text-caption rounded-md bg-paper text-primary-800 transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            <textarea aria-label={f.label}
              rows={3}
              value={fields[f.k] ?? ''}
              onChange={e => setFields(prev => ({ ...prev, [f.k]: e.target.value }))}
              placeholder={f.ph}
              className="w-full px-3 py-2 text-caption text-neutral-800 outline-none resize-y bg-transparent border-0"
            />
            {fieldImg[f.k] && (
              <div className="px-2 pb-2 relative inline-block">
                <PreviewThumb src={fieldImg[f.k].preview} alt="첨부한 손글씨/사진" className="max-h-56 rounded-lg bg-primary-100" />
                <button
                  type="button"
                  onClick={() => removeFieldImg(f.k)}
                  className="absolute top-1 right-3 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/70"
                  aria-label="첨부 제거"
                >
                  <X size={13} />
                </button>
              </div>
            )}
            <div className={`flex gap-2 flex-wrap px-2 py-2 border-t ${tintBarCls}`}>
              <button type="button" onClick={() => openDraw(f.k)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg ${drawBtnCls} text-micro font-bold transition-colors`}>
                <PenLine size={13} /> 손글씨
              </button>
              <button type="button" onClick={() => { setAttachTarget(f.k); setCameraOpen(true); }} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-paper text-primary-800 text-micro font-bold transition-colors">
                <Camera size={13} /> 카메라
              </button>
              <PhotoPickButton onPick={file => attachPhoto(f.k, file)} color={isMathSubj ? 'violet' : 'green'} />
            </div>
          </div>
        )}
      </div>
    );
  }

  const stepTitle = ['어떤 문제를 틀렸나요?', '내 답과 정답은 무엇인가요?', '왜 틀렸나요?', '풀 때 어떻게 생각했나요?', '지금 다시 풀면 어떤 답인가요?'][writeStep - 1];
  const blockers: Record<number, string> = {
    1: quiz ? '' : !sourceType ? '문제 출처를 골라 주세요.' : (sourceType === '인강' || sourceType === '교재') && !material.trim() ? `${sourceType} 이름을 적어 주세요.` : !sourcePage.trim() ? '문항 번호를 적어 주세요.' : !prob.trim() && !images.length ? '사진을 첨부하거나 문제를 입력해 주세요.' : '',
    2: !myPick || !answerNo ? '내 답과 정답을 모두 골라 주세요.' : '',
    3: '',
    4: thought.trim() ? '' : '풀 때 어떤 생각을 했는지 적어 주세요.',
    5: !retryPick ? '다시 풀고 답을 골라 주세요.' : !retryReason.trim() ? '그 답을 고른 이유를 적어 주세요.' : '',
  };
  if (draftOffer && step === 1) return <section className="kk-card kk-mount space-y-4">
    <h2 className="text-screen">작성하던 오답노트가 있어요</h2>
    <p className="text-caption text-neutral-600">이 브라우저에 저장한 입력에서 이어서 쓸 수 있어요. 사진은 필요한 경우 다시 첨부해 주세요.</p>
    <AppButton onClick={resumeDraft}>이어서 쓰기</AppButton>
    <AppButton variant="text" onClick={() => { clearDraft(); resetForm(); }}>새로 쓰기</AppButton>
  </section>;
  return (
    <div className="space-y-4">
      {step === 1 && <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          {writeStep > 1 ? <AppButton variant="text" onClick={() => changeWriteStep(writeStep - 1)}>이전 단계</AppButton> : <span className="text-caption font-bold text-primary-700">오답노트 작성</span>}
          <span className="whitespace-nowrap text-caption font-bold tabular-nums text-primary-700">{writeStep}/5</span>
        </div>
        <div role="progressbar" aria-label="오답노트 작성 단계" aria-valuemin={0} aria-valuemax={5} aria-valuenow={writeStep} className="grid grid-cols-5 gap-1">
          {[1, 2, 3, 4, 5].map(n => <span key={n} className={`h-1.5 rounded-pill ${n <= writeStep ? 'bg-primary-600' : 'bg-primary-100'}`} />)}
        </div>
        <h2 key={writeStep} ref={headingRef} tabIndex={-1} className="kk-mount pt-2 text-screen text-neutral-900">{stepTitle}</h2>
      </div>}
      {/* 기출: 문제를 맨 위에 시험지처럼 띄워두고(보면서) 아래 폼에서 오답노트 작성 — 스크롤해도 상단 고정 */}
      {step === 1 && [1, 4, 5].includes(writeStep) && sourceType === '기출' && (images.length > 0 ? !!examId : !!initial?.problem && !!prob.trim()) && (
        <div className="rounded-card bg-primary-50 px-3 py-2">
          <p className="text-caption font-bold text-primary-600 mb-1 px-0.5">이 문제를 보면서 아래에 오답노트를 써 주세요</p>
          {images.length > 0 ? (
            <div className="max-h-[42vh] overflow-y-auto overscroll-contain rounded-control bg-paper [-webkit-overflow-scrolling:touch]">
              {images.map((img, i) => (
                <img key={i} src={img.preview} alt={`문제 ${i + 1}`} className="w-full object-contain block" />
              ))}
            </div>
          ) : (
            <div className="max-h-[42vh] overflow-y-auto overscroll-contain rounded-lg [-webkit-overflow-scrolling:touch]">
              <ExamPaper text={prob} no={sourcePage || undefined} label={[examSchool, examYear].filter(Boolean).join(' ') || undefined} onWord={addClue} marked={clues} />
            </div>
          )}
        </div>
      )}
      {step === 1 && writeStep !== 3 && quiz && (
        <div className="rounded-card bg-primary-50">
          <div className="rounded-card bg-paper p-card">
            <p className="text-micro font-bold text-primary-600">{quiz.label} · 어법상 맞을까요?</p>
            <p className="mt-2 text-section leading-relaxed text-neutral-900">{quiz.sentence}</p>
            <p className="mt-2.5 text-caption text-neutral-600">내 답 <b className="text-danger">{quiz.myPick}</b> · 정답 <b className="text-success">{quiz.answer}</b></p>
          </div>
        </div>
      )}
      {step === 1 && writeStep === 1 && !quiz && <OnboardingGuide />}
      {step === 2 && <NoteHeader step={2} sub={quiz ? [quiz.label, ['문법', qtype].filter(Boolean).join(' ')].join(' · ') : [
          sourceType === '기출' ? [examSchool, examYear].filter(Boolean).join(' ') || '기출'
            : [material.trim() || sourceType, pageNo.trim() && `p.${pageNo.trim().replace(/^p\.?\s*/i, '')}`].filter(Boolean).join(' '),
          [subject === 'math' ? mathUnit : area, qtype].filter(Boolean).join(' '), '직접 추가한 문제'].filter(Boolean).join(' · ')}
        onBack={() => setStep(1)} />}
      {step === 1 && (<>
      {draftRestored && writeStep === 1 && (
        <div className="mb-3 flex items-center gap-2 rounded-control bg-primary-100 px-3 py-2.5 text-caption text-primary-800">
          <span className="flex-1">작성 중이던 오답노트를 불러왔어요</span>
          <button type="button" onClick={() => { clearDraft(); resetForm(); }} className="font-bold underline underline-offset-2">지우기</button>
        </div>
      )}

      {/* 01 출처·교재·문항 번호 (문법 퀴즈 오답은 출처가 정해져 있어 숨겨요) */}
      {!quiz && writeStep === 1 && (<div className="kk-card space-y-4">
        {/* 출처 · 하나 선택 */}
        <div>
          <label className="block text-caption font-bold text-neutral-600 mb-2">출처 · 하나 선택</label>
          <div className="grid grid-cols-4 gap-1 p-1 rounded-control bg-primary-200">
            {SOURCE_TYPES.map(st => (
              <button key={st} onClick={() => setSourceType(st === sourceType ? '' : st)}
                aria-pressed={sourceType === st} className={`min-h-touch text-caption font-bold rounded-control transition-colors ${sourceType === st ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{st}</button>
            ))}
          </div>
          {(sourceType === '인강' || sourceType === '교재') && (
            <div className="mt-2.5">
              <label className="block text-caption font-bold text-neutral-600 mb-1">어떤 {sourceType}인가요? <span className="text-danger">*</span></label>
              <p className="text-micro text-neutral-500 mb-1.5">플랜에 등록한 교재·커리큘럼이 목록에 떠요. 없으면 맨 아래 '직접 입력'으로 적어요.</p>
              {courseOpts.length > 0 && (
                <select aria-label="교재·커리큘럼" value={materialId} onChange={e => { const v = e.target.value; setMaterialId(v); if (v === '__custom') setMaterial(''); else setMaterial(courseOpts.find(c => c.id === v)?.title || ''); }}
                  className="w-full bg-neutral-100 border border-transparent rounded-control px-3 py-2.5 text-caption font-medium text-neutral-900 outline-none focus:border-primary-400">
                  <option value="">{sourceType === '인강' ? '등록한 커리큘럼에서 고르기' : '등록한 교재에서 고르기'}</option>
                  {courseOpts.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                  <option value="__custom">직접 입력</option>
                </select>
              )}
              {(courseOpts.length === 0 || materialId === '__custom') && (
                <input aria-label="출처 직접 입력" value={material} onChange={e => setMaterial(e.target.value)} placeholder={sourceType === '인강' ? '예: 김영편입 독해 기본 3강' : '예: 해커스 편입 보카'} className={`w-full bg-neutral-100 border border-transparent rounded-control px-3 py-2.5 text-caption font-medium text-neutral-900 outline-none focus:border-primary-400${courseOpts.length ? ' mt-2' : ''}`} />
              )}
              {courseOpts.length === 0 && <p className="text-micro text-neutral-500 mt-1">플랜에서 {sourceType === '인강' ? '커리큘럼' : '교재'}을 등록하면 여기서 고를 수 있어요.</p>}
            </div>
          )}
          {sourceType && (
            <div className="flex gap-2 mt-2.5">
              <div className="flex-1">
                <label className="block text-caption font-bold text-neutral-600 mb-1">문항 번호 <span className="text-danger">*</span></label>
                <input aria-label="문항 번호" value={sourcePage} onChange={e => setSourcePage(e.target.value.slice(0, 20))} inputMode="numeric" placeholder="예: 12" className="w-full bg-neutral-100 border border-transparent rounded-control px-3 py-2.5 text-caption font-medium text-neutral-900 outline-none focus:border-primary-400" />
              </div>
              {sourceType !== '기출' && (
                <div className="flex-1">
                  <label className="block text-caption font-bold text-neutral-600 mb-1">페이지 <span className="font-normal text-neutral-500">(선택)</span></label>
                  <input aria-label="페이지" value={pageNo} onChange={e => setPageNo(e.target.value.slice(0, 20))} inputMode="numeric" placeholder="예: 84" className="w-full bg-neutral-100 border border-transparent rounded-control px-3 py-2.5 text-caption font-medium text-neutral-900 outline-none focus:border-primary-400" />
                </div>
              )}
            </div>
          )}
          {sourceType === '기출' && (
            <div className="flex gap-2 mt-2.5">
              <div className="flex-1">
                <label className="block text-caption font-bold text-neutral-600 mb-1">학교 · 직접 입력</label>
                <input aria-label="학교" value={examSchool} onChange={e => setExamSchool(e.target.value)} placeholder="예: 한양대" className="w-full bg-neutral-100 border border-transparent rounded-control px-3 py-2.5 text-caption font-medium text-neutral-900 outline-none focus:border-primary-400" />
              </div>
              <div className="w-28">
                <label className="block text-caption font-bold text-neutral-600 mb-1">연도</label>
                <input aria-label="연도" value={examYear} onChange={e => setExamYear(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder="2024" className="w-full bg-neutral-100 border border-transparent rounded-control px-3 py-2.5 text-caption font-medium text-neutral-900 outline-none focus:border-primary-400" />
              </div>
            </div>
          )}
        </div>
      </div>)}

      {/* 02 문제 (영역·유형 태그 → 눌러서 고치기 / 문제 넣기 / 내 답·정답 한 줄 → 눌러서 고치기) */}
      {writeStep <= 2 && <div className="kk-card space-y-4">
        {writeStep === 1 && <>
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-body font-bold text-neutral-800">{subject === 'math' ? '단원' : '영역 · 유형'}</p>
          <button type="button" onClick={() => setEditMeta(v => !v)} aria-expanded={editMeta}
            className="text-micro font-bold px-2 py-1 rounded-lg bg-primary-100 text-primary-600">{subject === 'math' ? [mathUnit, mathTopic].filter(Boolean).join(' · ') : [area, qtype || '유형 선택'].join(' · ')}</button>
          <button type="button" onClick={() => setEditMeta(v => !v)} className="text-micro font-bold text-primary-600">{editMeta ? '접기' : '고치기'}</button>
        </div>

        {editMeta && (
          <div className="rounded-control bg-neutral-100 p-3 space-y-4">
          {/* 영역·유형 (영어) / 대단원·소단원 (수학) */}
          {subject === 'english' ? (
            <>
              <div>
                <label className="block text-caption font-bold text-neutral-600 mb-2">영역 · 하나 선택</label>
                <div className="flex gap-2 flex-wrap">
                  {(['독해', '논리', '문법'] as Area[]).map(a => (
                    <button key={a} onClick={() => { handleAreaChange(a); setQtype(''); }}
                      className={`text-caption font-semibold px-4 py-2 rounded-full transition-colors ${area === a ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{a}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-caption font-bold text-neutral-600 mb-2">유형 · 하나 선택</label>
                <div className="flex gap-2 flex-wrap">
                  {(QTYPES[area] ?? []).map(t => (
                    <button key={t} onClick={() => setQtype(t === qtype ? '' : t)}
                      className={`text-micro font-bold px-3 py-1.5 rounded-full transition-colors ${qtype === t ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{t}</button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-caption font-bold text-neutral-600 mb-2">대단원 · 하나 선택</label>
                <div className="flex gap-2 flex-wrap">
                  {MATH_UNITS.map(u => (
                    <button key={u.unit} onClick={() => handleMathUnitChange(u.unit)}
                      className={`text-caption font-semibold px-3 py-1.5 rounded-control border transition-colors ${mathUnit === u.unit ? 'bg-primary-600 text-white border-primary-600' : 'bg-primary-50 text-primary-600 border-primary-200'}`}>{u.unit}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-caption font-bold text-neutral-600 mb-1.5">소단원</label>
                <select aria-label="소단원" value={mathTopic} onChange={e => setMathTopic(e.target.value)} className="w-full bg-neutral-100 border border-transparent rounded-control px-3 py-2.5 text-caption text-neutral-900 outline-none focus:border-primary-400">
                  <option value="">선택 (선택 안 해도 저장 가능)</option>
                  {mathTopics.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </>
          )}
          </div>
        )}

        {/* 문제 입력 (입력 / 사진 / 필기) — 기출 크롭에서 이미 문제가 채워진 경우엔 맨 위 시험지로 대체되므로 숨김 */}
        {quiz ? null : examPrefilled ? (
          <div className="rounded-control bg-neutral-100 px-3.5 py-3">
            <p className="text-caption font-bold text-primary-600">{quiz ? '문제는 맨 위에 띄워 뒀어요' : '문제는 맨 위 시험지에 그대로 띄워 뒀어요'}</p>
            <p className="text-micro text-neutral-600 mt-0.5">{quiz ? '오늘의 문법 퀴즈에서 틀린 문장이라 따로 입력하지 않아도 돼요.' : '기출에서 불러온 문항이라 사진 찍기·직접 입력은 필요 없어요.'}</p>
          </div>
        ) : (
        <div>
          <label className="block text-caption font-bold text-neutral-600 mb-2">문제 <span className="text-danger">*</span></label>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <button type="button" onClick={() => { setProbMode('photo'); setAttachTarget('problem'); setCameraOpen(true); }} disabled={saving}
              className={`rounded-control p-3 text-left ${probMode === 'photo' ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-800'}`}>
              <Camera size={18} className={probMode === 'photo' ? 'text-white' : 'text-primary-600'} />
              <p className="text-body font-bold mt-1.5">사진 찍기</p>
              <p className={`text-micro mt-0.5 ${probMode === 'photo' ? 'text-white/80' : 'text-neutral-600'}`}>앨범에서 골라도 돼요</p>
            </button>
            <button type="button" onClick={() => setProbMode('text')} disabled={saving}
              className={`rounded-control p-3 text-left ${probMode === 'text' ? 'bg-primary-600 text-white' : 'bg-neutral-100 text-neutral-800'}`}>
              <PenLine size={18} className={probMode === 'text' ? 'text-white' : 'text-primary-600'} />
              <p className="text-body font-bold mt-1.5">직접 입력</p>
              <p className={`text-micro mt-0.5 ${probMode === 'text' ? 'text-white/80' : 'text-neutral-600'}`}>지문과 보기를 붙여 넣어요</p>
            </button>
          </div>
          {(probMode || prob || images.length > 0) && (<>
          <input ref={fileRef} type="file" accept="image/*" onChange={handleImgChange} className="hidden" />
          <div className="border border-transparent rounded-control bg-neutral-100 overflow-hidden focus-within:border-primary-400">
            {subject === 'math' && (
              <div className="flex flex-wrap gap-1 px-2 pt-2">
                {MATH_SYMBOLS.map(s => (
                  <button key={s} type="button" onClick={() => setProb(p => p + s)}
                    className="w-7 h-7 text-caption rounded-md bg-paper text-primary-800">{s}</button>
                ))}
              </div>
            )}
            <textarea aria-label="문항·지문" rows={3} value={prob} onChange={e => setProb(e.target.value)} placeholder="문항·지문을 붙여넣기"
              className="w-full px-3 py-2 text-caption text-neutral-800 outline-none resize-y bg-transparent border-0" />
            {images.length > 0 && (
              <div className="px-2 pb-2 grid grid-cols-3 gap-2">
                {images.map((img, i) => (
                  <div key={i} className="relative">
                    <PreviewThumb src={img.preview} alt={`첨부 사진 ${i + 1}`} className="w-full aspect-square object-cover rounded-lg bg-neutral-100" />
                    <button type="button" onClick={() => removeImage(i)} className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/70" aria-label="사진 제거"><X size={11} /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2 flex-wrap px-2 py-2 border-t border-primary-200">
              <button type="button" onClick={() => openDraw('problem')} disabled={saving}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary-100 text-primary-800 text-micro font-bold disabled:opacity-60"><PenLine size={13} /> 필기</button>
              <button type="button" onClick={() => { setAttachTarget('problem'); setCameraOpen(true); }} disabled={saving}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-paper text-primary-800 text-micro font-bold disabled:opacity-60"><Camera size={13} /> 카메라</button>
              <PhotoPickButton onPick={file => attachPhoto('problem', file)} disabled={saving} multiple color="violet" />
            </div>
          </div>
          {enhancing && <p className="text-micro text-primary-600 mt-1.5">사진에서 문제 부분만 잘라 선명하게 다듬는 중…</p>}
          {images.length > 0 && <p className="text-micro text-neutral-500 mt-1">사진 {images.length}장 첨부됨</p>}
          </>)}
        </div>
        )}

        {/* 내 답 · 정답 한 줄 */}
        </>}
        {writeStep === 2 && (
            <div className="space-y-4">
              <div>
                <p className="text-caption font-bold text-neutral-600 mb-1.5">내 답</p>
                <div className="flex flex-wrap gap-2">
                  {choiceOpts.map(n => (
                    <button key={n} type="button" onClick={() => setMyPick(n === myPick ? '' : n)} aria-label={quiz ? `내 답 ${n}` : `내 답 ${n}번`}
                      aria-pressed={myPick === n} className={`size-touch rounded-pill text-body font-bold ${myPick === n ? 'bg-danger text-white' : 'bg-neutral-100 text-primary-800'}`}>{ansLabel(n)}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-caption font-bold text-neutral-600 mb-1.5">정답</p>
                <div className="flex flex-wrap gap-2">
                  {choiceOpts.map(n => (
                    <button key={n} type="button" onClick={() => setAnswerNo(n === answerNo ? '' : n)} aria-label={quiz ? `정답 ${n}` : `정답 ${n}번`}
                      aria-pressed={answerNo === n} className={`size-touch rounded-pill text-body font-bold ${answerNo === n ? 'bg-success text-white' : 'bg-neutral-100 text-primary-800'}`}>{ansLabel(n)}</button>
                  ))}
                </div>
              </div>
            </div>
        )}
      </div>}

      {writeStep >= 3 && <ThoughtForm part={writeStep === 3 ? 'causes' : writeStep === 4 ? 'thought' : 'retry'} area={subject === 'math' ? '수학' : area} thought={thought} onThought={setThought} causes={causes} onCauses={setCauses}
        causeOptions={subject === 'math' ? cfg.causes : NOTE_CAUSES[area] || cfg.causes} busy={saving}
        myPick={myPick} retryPick={retryPick} onRetryPick={setRetryPick} retryReason={retryReason} onRetryReason={setRetryReason} choices={quiz ? choiceOpts : undefined}
        clues={clues} onClues={setClues} clueText={examPrefilled ? undefined : prob}
        onSubmit={handleSave} />}
      {writeStep === 3 && <p className="text-caption text-neutral-600">여러 개 골라도 돼요. 해당하는 항목이 없으면 넘어가세요.</p>}
      {/* 아래 고정 버튼(안내 문구 + 다음)에 마지막 입력칸이 가리지 않게 여백 */}
      <div className="h-28" aria-hidden="true" />
      <ActionDock>
        {(blockers[writeStep] || (msgKind === 'err' && msg)) && <p id="note-next-hint" role="status" className="mb-2 text-caption font-medium text-neutral-700">{blockers[writeStep] || msg}</p>}
        <AppButton disabled={!!blockers[writeStep]} busy={saving} aria-describedby={blockers[writeStep] || (msgKind === 'err' && msg) ? 'note-next-hint' : undefined}
          onClick={() => writeStep === 5 ? void handleSave() : changeWriteStep(writeStep + 1)}>{writeStep === 5 ? '교정 받기' : '다음'}</AppButton>
      </ActionDock>
      </>)}

      {step === 2 && explainNoteId && (
        <CorrectionStep noteId={explainNoteId} isMath={explainMath} thought={savedThought} causes={savedCauses}
          onSaved={s => { setSummary(s); setStep(3); onSaved(); }} />
      )}

      {step === 3 && summary && (
        <SavedDone summary={summary}
          primary={onFinished ? { label: quiz ? '문법 퀴즈로 돌아가기' : '오늘의 학습으로 돌아가기', onClick: () => { resetForm(); onFinished(); } } : { label: '오답노트 하나 더 쓰기', onClick: resetForm }}
          secondary={onGoReview ? { label: '지금 바로 복습하기', onClick: () => { resetForm(); onGoReview(); } } : undefined} />
      )}


      {cameraOpen && (
        <CameraCapture
          onCapture={handleCameraCapture}
          onClose={() => setCameraOpen(false)}
        />
      )}

      {drawOpen && (
        <DrawingPad
          targets={drawTargets}
          initialTarget={attachTarget}
          onCapture={(f, keys) => { setDrawOpen(false); keys.forEach(k => applyImage(k, f)); }}
          onClose={() => setDrawOpen(false)}
        />
      )}

      {photoFail && (
        <PhotoFail preview={photoFail.preview}
          onRetake={() => { URL.revokeObjectURL(photoFail.preview); setPhotoFail(null); pendingPhoto.current = null; setAttachTarget('problem'); setCameraOpen(true); }}
          onManual={() => { URL.revokeObjectURL(photoFail.preview); setPhotoFail(null); pendingPhoto.current = null; setProbMode('text'); }}
          onUseAnyway={() => { const f = pendingPhoto.current; URL.revokeObjectURL(photoFail.preview); setPhotoFail(null); pendingPhoto.current = null; if (f) enhancePhoto(f).then(out => applyImage('problem', out)); }} />
      )}
    </div>
  );
}
