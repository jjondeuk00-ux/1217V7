import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Subject } from '@/types';
import { PreviewThumb, SignedImg } from '@/components/ImageViewer';
import { signedUrl as noteSignedUrl } from '@/lib/storage';
import { WriteTab, type WriteInitial } from '@/components/WriteTab';
import { X, PenLine, Trash2, Search, Download, Check, ChevronRight } from 'lucide-react';
import { SubHeader } from '@/components/SubHeader';
import { LoadingCards } from '@/components/LoadingCards';
import { ExamPaper, paperText } from '@/components/ExamPaper';

// 기출 문항 브라우저: 학교·연도·과목으로 DB에 적재된 문항 크롭(exam_question_crops)을 훑어본다.
//  문항 클릭 → 지문+선지 이미지를 보고 → "오답노트 쓰기" 한 번으로 그 이미지가 자동 첨부된 오답노트 작성.
//  (사진·타이핑 불필요. 크롭은 exam-files 비공개 버킷, 로그인 유저만 서명URL로 열람.)

interface Crop {
  id: string;
  exam_id: string;
  school: string;
  year: number;
  subject: string;
  track: string | null;
  no: number;
  area: string | null;
  image_path: string;
  passage_group: string | null;
  question_text: string | null;
  reg_files?: string[]; // 학생이 직접 등록한 시험지 파일(note-images, 비공개)
}

// 이화여대는 시험지 원본(크롭)이 없어서, 꼬집이 가진 41~50번 텐블랭크(ewha_tenblank: 문장·보기 20개)를 텍스트 문항으로 보여 줘요
const TEN_TRACK = '텐블랭크 41~50';
const EWHA = '이화여대';
const REG = '내가 등록';
// 이화 41~50: 시험지 전체가 있는 해에도 텐블랭크 문항은 문장+보기 20개 텍스트로 보여 줘요
// 이화 1~10번(밑줄 친 단어의 동의어·반의어)은 글로 옮기면 밑줄이 사라져서 시험지 이미지를 먼저 보여 줘요
// 2015·2024처럼 문항별로 못 자른 해는 image_path가 시험지 페이지 통째(page-N.png)예요 → 문항 대신 페이지 전체가 뜨지 않게 텍스트를 먼저 보여 줘요
const isPageImg = (p?: string | null) => /\/page-\d+\.(png|jpe?g|webp)$/i.test(p || '');
const imgFirst = (c: Crop) => c.school === EWHA && c.no <= 10 && !!c.image_path && !isPageImg(c.image_path);
const isTenCrop = (c: Crop) => c.track === TEN_TRACK || (c.school === EWHA && c.no >= 41 && c.no <= 50);
interface TenRow { year: number; box: { no: number; w: string }[]; items: { no: number; sentence?: string }[] }
const tenCrops = (r: TenRow): Crop[] => (r.items || []).map((it) => ({
  id: `tb-${r.year}-${it.no}`, exam_id: '', school: EWHA, year: r.year, subject: 'english', track: TEN_TRACK, no: it.no, area: '어휘',
  image_path: '', passage_group: null,
  question_text: paperText(it.sentence || '', (r.box || []).map((b) => b.w)),
}));

// 표지 '수험생 유의사항'이 문항으로 잘못 들어온 경우 화면에서 빼요 (DB에서도 정리·차단함: 20261206150000)
const NOTICE_RE = /바랍니다|답안지|필기구|수험생|수험번호|감독관|문제지|OMR|유의\s*사항|주의\s*사항|퇴실|시험\s*시간|문제\s*유형|종료령|본령|선택하십시오|전자기기|수정테이프|문항입니다|총\s*\d+\s*문항|페이지로 구성/;
const isNotice = (c: Crop) => c.no <= 12 && NOTICE_RE.test(c.question_text || '');

async function signedUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('exam-files').createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

export function ExamCropBrowser() {
  const { session, profile } = useAuth();
  const userId = session?.user?.id ?? '';
  const isMentor = profile?.role === 'mentor';
  const [deleting, setDeleting] = useState(false);
  const [subject, setSubject] = useState<Subject>('english');
  const [index, setIndex] = useState<{ school: string; year: number; track: string; count: number }[]>([]);
  const [schoolSel, setSchoolSel] = useState<string | null>(null); // 1단계: 학교 선택
  const [sel, setSel] = useState<{ school: string; year: number; track: string } | null>(null); // 2단계: 연도·유형 선택
  const [crops, setCrops] = useState<Crop[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Crop | null>(null); // 상세(크롭 이미지) 모달
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const [showImg, setShowImg] = useState(false);
  // 시트가 열려 있는 동안 뒤 화면 스크롤 잠금 (휴대폰에서 시트 안쪽이 안 밀리고 뒤 화면이 밀리던 문제)
  useEffect(() => { if (!open) return; const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, [open]); // 텍스트 뷰에서 '원본 이미지' 토글
  const [write, setWrite] = useState<WriteInitial | null>(null); // 오답노트 작성 오버레이
  const [preparing, setPreparing] = useState(false);
  const [toast, setToast] = useState('');
  const [noted, setNoted] = useState<Set<string>>(new Set()); // 이미 오답노트한 문항 키 `${exam_id}|${no}`
  const [notedTick, setNotedTick] = useState(0); // 저장 후 갱신 트리거
  const [q, setQ] = useState(''); // 학교 검색어
  // 시험지 PDF 다운로드: 선택한 시험지의 exam_bank.pdf_url (시험지만, 정답·해설은 제외)
  const [paperPdf, setPaperPdf] = useState<string | null>(null);
  const [answerPdf, setAnswerPdf] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const examIdOfSel = sel && !sel.track.endsWith(REG) ? (crops.find(c => c.exam_id)?.exam_id ?? '') : '';
  useEffect(() => {
    setPaperPdf(null); setAnswerPdf(null);
    if (!examIdOfSel) return;
    let alive = true;
    (async () => {
      let r = await supabase.from('exam_bank').select('pdf_url, answer_pdf_url').eq('id', examIdOfSel).maybeSingle();
      if (r.error) r = await supabase.from('exam_bank').select('pdf_url').eq('id', examIdOfSel).maybeSingle();
      if (!alive) return;
      const d = r.data as { pdf_url?: string | null; answer_pdf_url?: string | null } | null;
      setPaperPdf(d?.pdf_url || null); setAnswerPdf(d?.answer_pdf_url || null);
    })();
    return () => { alive = false; };
  }, [examIdOfSel]);
  async function downloadPdf(kind: 'paper' | 'answer') {
    const path = kind === 'paper' ? paperPdf : answerPdf;
    if (!path || !sel || pdfBusy) return;
    setPdfBusy(true);
    const name = `${sel.school}_${sel.year}${sel.track ? '_' + sel.track : ''}_${kind === 'paper' ? '시험지' : '정답해설'}.pdf`;
    const { data } = await supabase.storage.from('exam-files').createSignedUrl(path, 60, { download: name });
    setPdfBusy(false);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank');
    else setToast('파일을 내려받지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  // 시험지별 '내 점수' (school·year·subject·track 키). 입력칸 겸 표시.
  const [score, setScore] = useState(''); // 받은 점수(또는 맞은 개수)
  const [total, setTotal] = useState(''); // 만점/총문항(선택)
  const [scoreSaving, setScoreSaving] = useState(false);
  const [scoreSaved, setScoreSaved] = useState(false);

  // 과목별 (학교·연도) 인덱스 로드
  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setSel(null);
      setSchoolSel(null);
      // 페이지네이션: PostgREST 기본 1000행 상한 때문에 전체 크롭을 1000개씩 끊어 받아 집계한다.
      const map = new Map<string, { school: string; year: number; track: string; count: number }>();
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from('exam_question_crops')
          .select('school, year, track')
          .eq('subject', subject)
          .range(from, from + PAGE - 1);
        if (error || !data) break;
        for (const r of data) {
          const tr = r.track ?? '';
          const k = `${r.school}|${r.year}|${tr}`;
          const e = map.get(k) ?? { school: r.school, year: r.year, track: tr, count: 0 };
          e.count += 1;
          map.set(k, e);
        }
        if (data.length < PAGE) break;
      }
      if (subject === 'english') {
        const { data: tb } = await supabase.from('ewha_tenblank').select('year, items');
        for (const r of (tb ?? []) as { year: number; items: unknown[] }[]) {
          if ([...map.keys()].some(k => k.startsWith(`${EWHA}|${r.year}|`))) continue; // 그 해 시험지 전체(1~50)가 있으면 따로 안 띄워요
          map.set(`${EWHA}|${r.year}|${TEN_TRACK}`, { school: EWHA, year: r.year, track: TEN_TRACK, count: Array.isArray(r.items) ? r.items.length : 10 });
        }
      }
      // 내가 직접 등록한 시험지 (기출분석 > 시험지 직접 등록하기)
      if (userId) {
        const { data: rb } = await supabase.from('exam_bank').select('school, year, track, answer_key, image_urls').eq('uploader_id', userId).eq('subject', subject);
        for (const r of (rb ?? []) as { school: string; year: string; track: string | null; answer_key: number[] | null; image_urls: string[] | null }[]) {
          if (!(r.image_urls || []).length) continue;
          const tr = `${r.track && r.track !== '공통' ? r.track + ' · ' : ''}${REG}`;
          map.set(`${r.school}|${r.year}|${tr}`, { school: r.school, year: Number(r.year), track: tr, count: (r.answer_key || []).length || 40 });
        }
      }
      if (!alive) return;
      const list = [...map.values()].sort((a, b) => a.school.localeCompare(b.school, 'ko') || b.year - a.year || a.track.localeCompare(b.track, 'ko'));
      setIndex(list);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [subject, userId]);

  // 선택한 시험지의 문항 로드
  useEffect(() => {
    if (!sel) { setCrops([]); return; }
    let alive = true;
    (async () => {
      if (sel.track.endsWith(REG)) {
        const trackDb = sel.track === REG ? '공통' : sel.track.replace(` · ${REG}`, '');
        const { data: rb } = await supabase.from('exam_bank').select('answer_key, image_urls, track').eq('uploader_id', userId).eq('subject', subject).eq('school', sel.school).eq('year', String(sel.year));
        const row = ((rb ?? []) as { answer_key: number[] | null; image_urls: string[] | null; track: string | null }[]).find(r => (r.track || '공통') === trackDb) || (rb ?? [])[0] as { answer_key: number[] | null; image_urls: string[] | null } | undefined;
        const n = (row?.answer_key || []).length || 40;
        const files = row?.image_urls || [];
        if (alive) setCrops(Array.from({ length: n }, (_, i) => ({ id: `reg-${sel.school}-${sel.year}-${i + 1}`, exam_id: '', school: sel.school, year: sel.year, subject, track: sel.track, no: i + 1, area: null, image_path: '', passage_group: null, question_text: null, reg_files: files })));
        return;
      }
      if (sel.school === EWHA && sel.track === TEN_TRACK) {
        const { data: tb } = await supabase.from('ewha_tenblank').select('year, box, items').eq('year', sel.year).maybeSingle();
        if (alive) setCrops(tb ? tenCrops(tb as TenRow) : []);
        return;
      }
      const { data } = await supabase
        .from('exam_question_crops')
        .select('*')
        .eq('subject', subject).eq('school', sel.school).eq('year', sel.year).eq('track', sel.track)
        .order('no');
      let list = ((data ?? []) as Crop[]).filter((c) => !isNotice(c));
      if (sel.school === EWHA) {
        const { data: tb } = await supabase.from('ewha_tenblank').select('year, box, items').eq('year', sel.year).maybeSingle();
        if (tb) {
          const tc = new Map(tenCrops(tb as TenRow).map(t => [t.no, t]));
          list = list.map(c => { const t = tc.get(c.no); return t ? { ...c, area: '논리', passage_group: null, question_text: t.question_text } : c; });
          for (const t of tc.values()) if (!list.some(c => c.no === t.no)) list.push({ ...t, track: sel.track });
          list.sort((a, b) => a.no - b.no);
        }
      }
      if (alive) setCrops(list);
    })();
    return () => { alive = false; };
  }, [sel, subject]);

  // 선택한 시험지의 내 점수 로드
  useEffect(() => {
    setScore(''); setTotal(''); setScoreSaved(false);
    if (!sel || !userId) return;
    let alive = true;
    (async () => {
      const { data } = await supabase
        .from('exam_scores')
        .select('score, total')
        .eq('user_id', userId).eq('school', sel.school).eq('year', sel.year).eq('subject', subject).eq('track', sel.track)
        .maybeSingle();
      if (!alive || !data) return;
      setScore(data.score != null ? String(data.score) : '');
      setTotal(data.total != null ? String(data.total) : '');
    })();
    return () => { alive = false; };
  }, [sel, subject, userId]);

  // 점수 저장(upsert)
  async function saveScore() {
    if (!sel || !userId) return;
    setScoreSaving(true);
    const row = {
      user_id: userId,
      school: sel.school,
      year: sel.year,
      subject,
      track: sel.track,
      score: score.trim() === '' ? null : Number(score),
      total: total.trim() === '' ? null : Number(total),
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('exam_scores').upsert(row, { onConflict: 'user_id,school,year,subject,track' });
    setScoreSaving(false);
    if (!error) {
      setScoreSaved(true);
      setToast('점수를 저장했어요');
      setTimeout(() => setToast(''), 1800);
    } else {
      setToast('점수 저장 실패: ' + error.message);
      setTimeout(() => setToast(''), 2600);
    }
  }

  // 내가 이미 오답노트한 문항 표시 — 보이는 시험지의 내 노트(exam_id + 문항번호)를 모은다
  useEffect(() => {
    if (!userId || crops.length === 0) { setNoted(new Set()); return; }
    let alive = true;
    (async () => {
      const examIds = [...new Set(crops.map(c => c.exam_id).filter(Boolean))];
      if (examIds.length === 0) { setNoted(new Set()); return; }
      const { data } = await supabase
        .from('notes').select('exam_id, source_page')
        .eq('user_id', userId).in('exam_id', examIds);
      if (!alive) return;
      const s = new Set<string>();
      for (const r of (data ?? []) as { exam_id: string; source_page: string | null }[]) {
        const num = parseInt(String(r.source_page ?? '').replace(/[^0-9]/g, ''), 10);
        if (r.exam_id && Number.isFinite(num)) s.add(`${r.exam_id}|${num}`);
      }
      setNoted(s);
    })();
    return () => { alive = false; };
  }, [crops, userId, notedTick]);

  // 상세 모달 열기 → 서명 URL
  async function openCrop(c: Crop) {
    setOpen(c);
    setShowImg(imgFirst(c));
    setOpenUrl(null);
    // 재구성 텍스트가 있으면 이미지는 토글 시에만 로드(불필요한 서명URL 요청 절약)
    if (c.reg_files) return; // 내가 등록한 시험지: 파일 목록을 보여 줘요
    if (imgFirst(c) || !c.question_text || !c.question_text.trim()) setOpenUrl(await signedUrl(c.image_path));
  }

  // "오답노트 쓰기": 크롭 이미지를 File 로 받아 WriteTab 에 자동 첨부 + 출처(기출·학교·연도)·문항번호 자동 기입.
  async function toNote(c: Crop) {
    setPreparing(true);
    try {
      const base = {
        subject: (c.subject === 'math' ? 'math' : 'english') as Subject,
        area: (isTenCrop(c) ? '논리' : c.passage_group ? '독해' : undefined) as WriteInitial['area'],
        sourceType: '기출' as const,
        examSchool: c.school,
        examYear: String(c.year),
        sourcePage: String(c.no),
        examId: c.exam_id || undefined,
      };
      // 내가 등록한 시험지는 문항 이미지가 없어요 → 출처만 채워서 열고, 사진은 오답노트에서 붙여요
      if (c.reg_files) { setOpen(null); setWrite({ ...base }); return; }
      // 재구성 텍스트가 있으면 '텍스트로 삽입'(선택·복사 가능) — 이미지 캡처 대신. 없으면 기존처럼 크롭 이미지 첨부.
      if (c.question_text && c.question_text.trim() && !imgFirst(c)) {
        setOpen(null);
        setWrite({ ...base, problem: c.question_text });
        return;
      }
      const url = await signedUrl(c.image_path);
      if (!url) { setToast('이미지를 불러오지 못했어요.'); return; }
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], `기출_${c.school}_${c.year}_${c.no}.png`, { type: blob.type || 'image/png' });
      // data URL 로 미리보기(ObjectURL 누수 방지 — WriteTab.applyImage 와 동일 방식)
      const preview = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.onerror = () => rej(new Error('미리보기 생성 실패'));
        r.readAsDataURL(blob);
      });
      setOpen(null);
      setWrite({ ...base, images: [{ file, preview }] });
    } catch (e) {
      setToast(`불러오기 실패: ${(e as Error).message}`);
    } finally {
      setPreparing(false);
    }
  }

  // 멘토: '문제 아님(주의사항 등)' 크롭 삭제
  async function delCrop(c: Crop) {
    if (deleting) return;
    if (!window.confirm(`${c.no}번을 '문제 아님'으로 삭제할까요?\n크롭 이미지까지 지워지고 되돌릴 수 없어요.`)) return;
    setDeleting(true);
    const { error } = await supabase.functions.invoke('delete-exam-crop', { body: { crop_id: c.id } });
    setDeleting(false);
    if (error) { setToast('삭제 실패 — 잠시 후 다시.'); return; }
    setCrops((prev) => prev.filter((x) => x.id !== c.id));
    setOpen(null);
    setToast(`${c.no}번 삭제됨`);
  }

  // 1단계: 학교 목록(시험지 수 포함), 2단계: 선택 학교의 연도·유형 시험지들
  const schools = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of index) m.set(it.school, (m.get(it.school) ?? 0) + 1);
    return [...m.entries()].map(([school, papers]) => ({ school, papers })).sort((a, b) => a.school.localeCompare(b.school, 'ko'));
  }, [index]);
  const papers = useMemo(() => index.filter((it) => it.school === schoolSel).sort((a, b) => b.year - a.year || a.track.localeCompare(b.track, 'ko')), [index, schoolSel]);

  const wrapTitle = (t: string) => <span className="block whitespace-normal break-keep">{t}</span>;
  const paperCount = (school: string, year: number, track: string) => {
    const e = index.find((x) => x.school === school && x.year === year && x.track === track);
    return e?.count ?? 0;
  };
  // 문항 번호를 영역(어휘·독해 등)별로 묶어요. 영역 정보가 2종류 이상일 때만 나눠요.
  const groups = useMemo(() => {
    const areaOf = (c: Crop) => (isTenCrop(c) ? '텐블랭크' : c.area || '');
    const kinds = new Set(crops.map(areaOf).filter(Boolean));
    if (!sel || sel.school !== EWHA || kinds.size < 2) return [{ label: '', items: crops }];
    const out: { label: string; items: Crop[] }[] = [];
    for (const c of crops) {
      const ar = areaOf(c);
      const last = out[out.length - 1];
      if (last && last.label.split(' ')[0] === (ar || '기타')) last.items.push(c);
      else out.push({ label: ar || '기타', items: [c] });
    }
    return out.map((g) => {
      const f = g.items[0].no, l = g.items[g.items.length - 1].no;
      return { label: `${g.label} ${f === l ? f : `${f}~${l}`}`, items: g.items };
    });
  }, [crops, sel]);

  // 작성 오버레이 (WriteTab 재사용)
  if (write) {
    return (
      <div className="fixed inset-0 z-50 bg-black/40 overflow-y-auto">
        <div className="min-h-full bg-primary-50 max-w-xl mx-auto">
          <div className="px-4 pt-4 pb-3">
            <SubHeader title={wrapTitle(`오답노트 ${write.examSchool} ${write.examYear}`)} sub={`${write.sourcePage}번 문항`} onBack={() => setWrite(null)} className="mb-0" />
          </div>
          <div className="px-3 pb-10">
            <WriteTab userId={userId} notes={[]} initial={write} onSaved={() => setNotedTick(t => t + 1)} onFinished={() => { setWrite(null); setToast('오답노트를 저장했어요'); }} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2">
      {toast && (
        <div className="mb-2 text-caption font-bold text-primary-800 bg-success-soft rounded-control px-3.5 py-2.5">{toast}</div>
      )}
      {(sel || schoolSel) && (
        <SubHeader
          title={wrapTitle(sel ? `${sel.school} ${sel.year}학년도` : schoolSel!)}
          sub={sel ? (sel.track || '기출 시험지') : '시험지를 고르세요'}
          onBack={() => (sel ? setSel(null) : setSchoolSel(null))}
          className="mb-4"
        />
      )}

      {loading ? (
        <LoadingCards />
      ) : !schoolSel && !sel ? (
        (() => {
          const kw = q.trim();
          const shown = kw ? schools.filter((s) => s.school.includes(kw)) : schools;
          return (
            <div>
              <p className="text-caption text-neutral-600 mb-3">학교를 고르고, 문항을 누르면 오답노트를 쓸 수 있어요</p>
              <div className="mb-3">
                <div className="inline-flex gap-1 p-1 rounded-control bg-primary-200">
                  {([['english', '영어'], ['math', '수학']] as [Subject, string][]).map(([s2, l]) => (
                    <button key={s2} onClick={() => { setSubject(s2); setSel(null); setSchoolSel(null); setQ(''); }}
                      className={`text-caption font-bold px-4 py-1.5 rounded-control transition-colors ${subject === s2 ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
                  ))}
                </div>
              </div>
              <div className="relative mb-3">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input aria-label="학교 검색"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="학교 검색 (예: 한양대)"
                  className="w-full bg-neutral-100 rounded-control pl-9 pr-9 py-3 text-body text-neutral-800 outline-none focus:ring-1 focus:ring-primary-400 placeholder:text-neutral-500"
                />
                {q && (
                  <button onClick={() => setQ('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-neutral-400 hover:text-primary-600"><X size={14} /></button>
                )}
              </div>
              {schools.length === 0 ? (
                <div className="text-center py-12 px-4">
                  <p className="text-body text-neutral-500">아직 등록된 {subject === 'math' ? '수학' : '영어'} 기출이 없어요.</p>
                  <p className="text-micro text-neutral-500 mt-1">기출이 올라오면 여기에 학교별로 보여요.</p>
                </div>
              ) : shown.length === 0 ? (
                <p className="text-caption text-neutral-500 text-center py-10">'{kw}' 학교가 없어요. 다른 이름으로 검색해 보세요.</p>
              ) : (
                <div className="bg-paper rounded-card overflow-hidden">
                  {shown.map((s, i) => {
                    const ys = index.filter((x) => x.school === s.school).map((x) => x.year);
                    const mn = Math.min(...ys), mx = Math.max(...ys);
                    const mine = index.some((x) => x.school === s.school && x.track.endsWith(REG));
                    return (
                      <button key={s.school} onClick={() => setSchoolSel(s.school)}
                        className={`w-full flex items-center gap-3 text-left px-4 py-3.5 ${i > 0 ? 'border-t border-line' : ''}`}>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-section font-bold text-neutral-900 leading-tight">{s.school}</span>
                            {mine && <span className="shrink-0 text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{REG}</span>}
                          </div>
                          <div className="text-caption text-neutral-500 mt-0.5">시험지 {s.papers}개 · {mn === mx ? mn : `${mn}~${mx}`}</div>
                        </div>
                        <ChevronRight size={18} className="shrink-0 text-neutral-500" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()
      ) : schoolSel && !sel ? (
        <div className="bg-paper rounded-card overflow-hidden">
          {papers.map((it, i) => {
            const isReg = it.track.endsWith(REG);
            const trackLabel = isReg ? it.track.replace(REG, '').replace(/ · $/, '') : it.track;
            return (
              <button key={`${it.year}|${it.track}`} onClick={() => setSel({ school: it.school, year: it.year, track: it.track })}
                className={`w-full flex items-center gap-3 text-left px-4 py-3.5 ${i > 0 ? 'border-t border-line' : ''}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-section font-bold text-neutral-900 leading-tight">{it.year}학년도</span>
                    {trackLabel && <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{trackLabel}</span>}
                    {isReg && <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{REG}</span>}
                  </div>
                  <div className="text-caption text-neutral-500 mt-0.5">{paperCount(it.school, it.year, it.track)}문항</div>
                </div>
                <ChevronRight size={18} className="shrink-0 text-neutral-500" />
              </button>
            );
          })}
        </div>
      ) : (
        <div>
          <div className="mb-3 bg-paper rounded-card px-4 py-3.5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-body font-bold text-neutral-900">내 점수</span>
                {(() => {
                  const sc = Number(score), tt = Number(total);
                  if (score.trim() !== '' && total.trim() !== '' && tt > 0 && Number.isFinite(sc) && Number.isFinite(tt)) {
                    const pct = Math.round((sc / tt) * 100);
                    return <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{sc} / {tt} · {pct}%</span>;
                  }
                  if (score.trim() !== '' && Number.isFinite(sc)) return <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{sc}점</span>;
                  return null;
                })()}
              </div>
              <div className="flex items-center gap-2">
                <input aria-label="내 점수" type="number" inputMode="decimal" value={score} onChange={(e) => { setScore(e.target.value); setScoreSaved(false); }}
                  placeholder="점수" className="w-20 text-body text-center bg-neutral-100 rounded-control px-2 py-2.5 outline-none focus:ring-1 focus:ring-primary-400" />
                <span className="text-body text-neutral-500" aria-hidden="true">/</span>
                <input aria-label="만점" type="number" inputMode="decimal" value={total} onChange={(e) => { setTotal(e.target.value); setScoreSaved(false); }}
                  placeholder="만점" className="w-20 text-body text-center bg-neutral-100 rounded-control px-2 py-2.5 outline-none focus:ring-1 focus:ring-primary-400" />
                <button onClick={saveScore} disabled={scoreSaving}
                  className={`text-body font-bold rounded-control px-4 py-2.5 transition ${scoreSaved ? 'bg-primary-100 text-primary-800' : 'bg-primary-600 text-white disabled:opacity-50'}`}>
                  {scoreSaving ? '저장 중' : scoreSaved ? '저장됨' : '저장'}
                </button>
              </div>
            </div>
          </div>
          {(paperPdf || answerPdf) && (
            <div className="mb-4 flex gap-2">
              {paperPdf && (
                <button onClick={() => downloadPdf('paper')} disabled={pdfBusy}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-3.5 rounded-card bg-primary-100 text-primary-800 text-body font-bold disabled:opacity-50">
                  <Download size={16} /> {pdfBusy ? '준비 중' : '시험지 PDF'}
                </button>
              )}
              {answerPdf && (
                <button onClick={() => downloadPdf('answer')} disabled={pdfBusy}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-3.5 rounded-card bg-primary-100 text-primary-800 text-body font-bold disabled:opacity-50">
                  <Download size={16} /> {pdfBusy ? '준비 중' : '정답·해설 PDF'}
                </button>
              )}
            </div>
          )}
          <div className="mb-3 px-0.5">
            <p className="text-body font-bold text-neutral-900">문항 {crops.length}개</p>
            <p className="text-micro text-neutral-500 mt-0.5">번호를 누르면 오답노트를 쓸 수 있어요</p>
          </div>
          <div className="space-y-4">
            {groups.map((g, gi) => (
              <div key={gi}>
                {g.label && <p className="text-micro font-bold text-neutral-600 mb-2 px-0.5">{g.label}</p>}
                <div className="grid grid-cols-8 gap-2">
                  {g.items.map((c) => {
                    const done = noted.has(`${c.exam_id}|${c.no}`);
                    return (
                      <button key={c.id} onClick={() => openCrop(c)} title={`${c.no}번${done ? ' · 오답노트함' : ''}`}
                        className="relative aspect-square rounded-control bg-paper text-body font-bold text-primary-800 flex items-center justify-center">
                        {c.no}
                        {done && <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-success text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {noted.size > 0 && (
            <p className="text-micro text-neutral-500 mt-4 flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-success text-white inline-flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>
              표시는 이미 오답노트를 쓴 문항이에요
            </p>
          )}
        </div>
      )}

      {/* 문항 상세 모달 */}
      {open && (
        <div className="fixed inset-0 z-50 bg-neutral-900/[0.32] flex items-end sm:items-center justify-center" onClick={() => setOpen(null)}>
          <div className="bg-paper w-full sm:max-w-md sm:rounded-card rounded-t-card max-h-[92vh] max-h-[92dvh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-line">
              <div className="flex items-center gap-2 min-w-0">
                <b className="text-section text-neutral-900">{open.school} {open.year} · {open.no}번</b>
                {noted.has(`${open.exam_id}|${open.no}`) && (
                  <span className="shrink-0 text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">오답노트함</span>
                )}
              </div>
              <button onClick={() => setOpen(null)} aria-label="닫기" className="p-1.5 rounded-control hover:bg-primary-100 text-primary-600"><X size={18} /></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 bg-primary-50 [-webkit-overflow-scrolling:touch]">
              {open.reg_files ? (
                <div className="space-y-2">
                  <p className="text-caption font-bold text-primary-600 px-0.5">내가 등록한 시험지 · {open.no}번을 찾아 보면서 써 주세요</p>
                  {open.reg_files.map(f => /\.pdf$/i.test(f)
                    ? <button key={f} onClick={async () => { const u = await noteSignedUrl(f); if (u) window.open(u, '_blank'); }} className="w-full rounded-control bg-paper px-4 py-3 text-left text-caption font-bold text-primary-600">PDF 시험지 열기</button>
                    : <SignedImg key={f} src={f} alt="내가 등록한 시험지" className="w-full rounded-control bg-paper" />)}
                </div>
              ) : open.question_text && open.question_text.trim() && !showImg ? (
                // 재구성 텍스트: 시험지처럼 보이는 종이 위에 드래그·복사 가능한 본문
                <ExamPaper text={open.question_text} no={open.no} label={isTenCrop(open) ? '텐블랭크 · 보기 20개 중 고르기' : open.passage_group ? '독해 지문' : undefined} footer={<>
                  {open.image_path && <button onClick={async () => { if (!openUrl) setOpenUrl(await signedUrl(open.image_path)); setShowImg(true); }}
                    className="mt-3 text-micro font-bold text-primary-600 underline decoration-primary-300 underline-offset-2 hover:decoration-primary-600">{isPageImg(open.image_path) ? '이 문항이 있는 시험지 페이지 보기' : '원본 이미지 보기'}</button>}
                {open.school === EWHA && open.no <= 10 && isPageImg(open.image_path) && !/\[밑줄\]/.test(open.question_text || '') && <p className="mt-2 text-micro text-neutral-500">밑줄 친 단어는 시험지 페이지에서 확인할 수 있어요.</p>}
                </>} />
              ) : openUrl ? (
                <div>
                  <PreviewThumb src={openUrl} alt={`${open.no}번 문항`} className="w-full rounded-control bg-paper" />
                  {open.question_text && open.question_text.trim() && (
                    <button onClick={() => setShowImg(false)}
                      className="mt-3 text-micro font-bold text-primary-600 underline decoration-primary-300 underline-offset-2 hover:decoration-primary-600">텍스트로 보기 (복사 가능)</button>
                  )}
                </div>
              ) : (
                <LoadingCards />
              )}
            </div>
            <div className="px-5 pt-3 pb-5 border-t border-primary-200">
              <button onClick={() => toNote(open)} disabled={preparing}
                className="w-full flex items-center justify-center gap-1.5 bg-primary-600 text-white font-bold text-section min-h-action py-3.5 rounded-control disabled:opacity-60">
                <PenLine size={16} /> {preparing ? '준비 중…' : '이 문항으로 오답노트 쓰기'}
              </button>
              <p className="text-micro text-neutral-500 text-center mt-2">{open.reg_files ? '학교, 연도, 문항 번호가 채워진 채로 열려요. 문제 사진은 직접 붙여 주세요.' : open.question_text && open.question_text.trim() && !imgFirst(open) ? '사진 없이 문항 텍스트가 그대로 들어가요. 복사하고 고칠 수 있어요.' : '사진이나 타이핑 없이 이 이미지가 문제로 자동 첨부돼요.'}</p>
              {isMentor && !open.reg_files && (
                <button onClick={() => delCrop(open)} disabled={deleting}
                  className="w-full flex items-center justify-center gap-1.5 mt-2 text-caption font-bold text-danger bg-danger-soft py-2.5 rounded-control disabled:opacity-60">
                  <Trash2 size={14} /> {deleting ? '삭제 중…' : '문제 아님 · 이 크롭 삭제 (멘토)'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
