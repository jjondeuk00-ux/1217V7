import { useEffect, useRef, useState } from 'react';
import type { Note } from '@/types';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Search, Layers, PenLine, Quote, Keyboard, Mic, BookOpen, Trash2, Sparkles, Loader2, GraduationCap, X, Check, ChevronDown, ChevronRight, ChevronLeft, FolderInput, MessageCircle, Folder, Library, Shuffle, ListOrdered, Plus, MoreHorizontal } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { WordRow } from '@/components/vocab/WordRow';
import { AddWordsSheet } from '@/components/vocab/AddWordsSheet';
import { FolderMenuSheet } from '@/components/vocab/FolderMenuSheet';
import { TargetSheet, type Target } from '@/components/vocab/TargetSheet';
import { FolderEditView, type EditItem } from '@/components/vocab/FolderEditView';
import { BottomSheet, Segmented, ScreenHeader, Divider } from '@/components/vocab/Sheet';
import { EmptyState } from '@/components/EmptyState';
import * as XLSX from 'xlsx';
import { toast } from '@/lib/toast';
import { LoadingCards } from '@/components/LoadingCards';
import { AppButton, CountUp } from '@/components/CommonControls';

interface VocabRow {
  id: string;
  user_id: string;
  en: string;
  ko: string;
  folder_id: string | null;
  group_code?: string | null;
  // 무거운 부가정보 3종은 리스트 로딩에서 제외하고, 단어를 펼칠 때 지연 로딩한다(성능).
  collocations?: string;
  synonyms?: string;
  derivatives?: string;
  ipa?: string | null;
  etymology?: string | null;
  mnemonic?: string;
  example: string;
  enriched: boolean;
  wrong_count: number;
  attempt_count: number;
  learned: boolean; // true = 아는 단어, false = 모르는 단어
  created_at?: string;
  reviewed_at?: string | null;
}
interface Folder { id: string; name: string; user_id: string; parent_id?: string | null; group_code?: string | null; sort_order?: number | null; mentor_note?: string | null; }

// "resilient, 회복력" / "ambiguous : 모호한" / "resilient 회복력 있는" 모두 처리.
// 구분자(, :)가 없으면 영어→한글로 바뀌는 지점에서 나눈다.
function parseVocab(raw: string): { en: string; ko: string }[] {
  const out: { en: string; ko: string }[] = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    let en = t;
    let ko = '';
    const m = t.match(/^(.*?)\s*[,:]\s*(.*)$/);
    if (m) {
      en = m[1].trim();
      ko = m[2].trim();
    } else {
      // 첫 한글(가~힣) 위치에서 영어/한글 분리
      const idx = t.search(/[가-힣]/);
      if (idx > 0) {
        en = t.slice(0, idx).replace(/[([{\-\s]+$/, '').trim();
        ko = t.slice(idx).trim();
      }
    }
    if (en) out.push({ en, ko });
  }
  return out;
}
const keyOf = (en: string) => en.trim().toLowerCase();
// 리스트 로딩은 가볍게 — collocations/synonyms/derivatives 는 펼칠 때 지연 로딩
const SELECT = 'id, user_id, en, ko, folder_id, group_code, example, enriched, wrong_count, attempt_count, learned, created_at, reviewed_at';
const NONE = '__none__'; // 미분류를 나타내는 키
const WRONG = '__wrong__'; // '모르는 단어'(시험에서 틀린 · 아직 못 외운) 가상 폴더 키
// exam_vocab 에 기출 어휘가 있는 학교(가져오기 대상). n=고유 단어 수(대략).
const EXAM_SCHOOLS: { k: string; l: string; n: number }[] = [
  { k: '경희', l: '경희대', n: 461 }, { k: '한국외국어', l: '한국외대', n: 386 }, { k: '한양', l: '한양대', n: 381 },
  { k: '홍익', l: '홍익대', n: 304 }, { k: '서강', l: '서강대', n: 251 }, { k: '성균관', l: '성균관대', n: 224 },
  { k: '서울시립', l: '서울시립대', n: 151 }, { k: '중앙', l: '중앙대', n: 132 }, { k: '건국', l: '건국대', n: 73 },
];

// viewUserId가 있으면 그 학생의 단어장을 읽기 전용으로 보여줌 (멘토용)
// 단어장 허브(VocabHub)가 요약·폴더 목록을 그릴 수 있게 불러온 데이터를 넘겨줘요.
// 성능: 단어 전량(rows) 대신 폴더별 집계(counts)만 넘긴다. 미분류(폴더 없음)는 NONE 키.
export interface VocabCounts { total: number; wrong: number; known: number; due: number; noKo: number; lastCreated: string }
export interface VocabData { folders: Folder[]; hidden: Set<string>; myId?: string; loading: boolean; counts: Map<string, VocabCounts>; recent: VocabRow[] }
export type { VocabRow, Folder as VocabFolder };
export function VocabTab({ notes, viewUserId, collapsed, focus, reloadKey, editKey, onBack, onData }: {
  notes: Note[];
  viewUserId?: string;
  collapsed?: boolean;                 // true면 화면엔 안 그리고 데이터만 불러와요(노트 단어 동기화 포함)
  focus?: { id: string; n: number };   // 허브에서 폴더를 누르면 그 폴더를 열어요 (n이 바뀔 때마다)
  reloadKey?: number;                  // 바뀌면 다시 불러오기 (복습 후 등)
  editKey?: number;                    // 바뀌면 '폴더 편집' 화면 열기 (허브의 '편집')
  onBack?: () => void;                 // 허브에서 열렸을 때: 맨 위 폴더에서 뒤로가기 = 허브로
  onData?: (d: VocabData) => void;
}) {
  const { profile } = useAuth();
  const readOnly = !!viewUserId;
  const myId = profile?.id;
  const mine = (uid: string) => !readOnly && uid === myId;
  // 멘토끼리 단어장은 공유 → 멘토는 다른 멘토의 단어장(🎓)에도 단어를 넣을 수 있다.
  // (폴더 자체의 이름변경·삭제는 여전히 주인만 — mine() 가드는 그쪽에 유지)
  const isMentorViewer = !readOnly && profile?.role === 'mentor';
  const canAddTo = (uid: string) => mine(uid) || isMentorViewer;
  // 멘토가 단어장을 등록할 대상 그룹 (여러 반을 담당하면 다중 선택 가능). 우측상단 활성그룹과 별개.
  const [mentorGroups, setMentorGroups] = useState<string[]>([]);
  const [regGroups, setRegGroups] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!isMentorViewer || !myId) return;
    supabase.from('group_memberships').select('group_code').eq('user_id', myId)
      .then(({ data }) => {
        const gs = [...new Set((data || []).map(r => r.group_code as string))];
        setMentorGroups(gs);
        // 기본값: 담당 그룹 전체 선택 (직접 해제하지 않으면 모든 반에 공유)
        setRegGroups(prev => (prev.size ? prev : new Set(gs.filter(Boolean))));
      });
  }, [isMentorViewer, myId, profile?.group_code]);
  // 최소 1개는 선택된 상태를 유지 (다 꺼버리면 등록 그룹이 없어짐)
  function toggleRegGroup(g: string) {
    setRegGroups(prev => {
      const n = new Set(prev);
      if (n.has(g)) { if (n.size > 1) n.delete(g); } else n.add(g);
      return n;
    });
  }
  // rows = 지금 보는 '세트 화면'의 단어 전체 (Day 목록 등 리스트 화면이면 빈 배열 — 지연 로딩)
  const [rows, setRows] = useState<VocabRow[]>([]);
  const [counts, setCounts] = useState<Map<string, VocabCounts>>(new Map()); // 폴더별 집계(널=미분류는 NONE 키)
  const [recent, setRecent] = useState<VocabRow[]>([]);                      // 허브 '최근 추가' (내 단어 3개)
  const [searchHits, setSearchHits] = useState<VocabRow[]>([]);              // Day 목록에서 단어 검색 결과(서버)
  const [rowsLoading, setRowsLoading] = useState(false);                     // 세트 화면 단어를 서버에서 받는 중
  const [folders, setFolders] = useState<Folder[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set()); // 멘티가 숨긴 (멘토) 단어장 id
  const [active, setActive] = useState<'all' | typeof NONE | string>('all'); // 선택된 단어장(폴더)
  // 책꽂이 드릴다운 경로 (상위→하위폴더 이동). 빈 배열이면 최상위 책꽂이.
  const [shelfPath, setShelfPath] = useState<string[]>([]);
  // 상위 분류: 내 단어장 / 기출 단어장
  const [vocabMode, setVocabMode] = useState<'my' | 'exam'>('my');
  // 꾹 누르면 정렬 모드 → 그대로 눌러서 끌면(드래그) 같은 책꽂이 안에서 자리이동
  const [sortMode, setSortMode] = useState(false);
  const lpTimer = useRef<number | null>(null);
  const lpStart = useRef<{ x: number; y: number } | null>(null);
  const didLongPress = useRef(false);
  const [draggingId, setDraggingId] = useState<string | null>(null); // 지금 손가락/마우스로 끌고 있는 책
  const [dragOverId, setDragOverId] = useState<string | null>(null); // 끌어서 올라가 있는 자리(시각 피드백용)
  // 화면에 실제로 그릴 단어 수 (수천 개를 한 번에 렌더하면 느려서 윈도잉). 폴더 바꾸면 리셋.
  // 단어 목록 페이지네이션 (20개/페이지). 폴더 바꾸면 1페이지로.
  const VOCAB_PER_PAGE = 20;
  const [vocabPage, setVocabPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [subTab, setSubTab] = useState<string | null>(null);        // 하위폴더 탭 (null = 전체)
  const [seg, setSeg] = useState<'unknown' | 'known'>('unknown');  // 모르는 단어 / 아는 단어
  useEffect(() => { setVocabPage(1); }, [active, subTab]);
  const [forceSet, setForceSet] = useState(false);                   // Day 목록에서 '전체 단어로 공부하기'
  const [q, setQ] = useState('');                                    // Day·단어 검색
  const [kidSort, setKidSort] = useState<'num' | 'name' | 'recent'>('num');
  const [wsort, setWsort] = useState<'orig' | 'abc' | 'due'>('orig');
  const [shown, setShown] = useState({ unknown: 50, known: 50 });
  const [cardIdx, setCardIdx] = useState(0);
  const [cardFlip, setCardFlip] = useState(false);
  const swipeX = useRef<number | null>(null);
  const [sheet, setSheet] = useState<null | 'add' | 'menu' | 'moveWords' | 'moveFolders' | 'hidden' | 'card' | 'example'>(null);
  const [editing, setEditing] = useState(false);                     // 폴더 편집 화면
  const editFromHub = useRef(false);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  // 앱 공용 확인 창 (window.confirm 대신)
  const askRef = useRef<((v: boolean) => void) | null>(null);
  const [askCfg, setAskCfg] = useState<{ title: string; desc?: string; okLabel: string; danger?: boolean } | null>(null);
  function ask(title: string, okLabel: string, desc?: string, danger = true): Promise<boolean> {
    return new Promise(res => { askRef.current = res; setAskCfg({ title, desc, okLabel, danger }); });
  }
  function answer(v: boolean) { askRef.current?.(v); askRef.current = null; setAskCfg(null); }
  const [enrichingIds, setEnrichingIds] = useState<Set<string>>(new Set());
  const [enrichErrs, setEnrichErrs] = useState<Record<string, string>>({});
  const [bulkEnriching, setBulkEnriching] = useState<{ done: number; total: number } | null>(null);
  // 뜻(ko) 없는 단어에 한국어 뜻 자동 채우기
  const [fillingKo, setFillingKo] = useState<{ remaining: number } | null>(null);
  async function fillMissingKo() {
    if (fillingKo) return;
    setFillingKo({ remaining: 0 });
    try {
      for (let guard = 0; guard < 200; guard++) {
        const { data, error } = await supabase.functions.invoke('fill-vocab-meanings', { body: { limit: 60 } });
        if (error || !data) break;
        setFillingKo({ remaining: data.remaining ?? 0 });
        if (!data.remaining || data.remaining <= 0) break;
        if (!data.filled) break; // 진전 없으면 중단 (무한루프 방지)
      }
    } finally {
      setFillingKo(null);
      await refreshCounts(); await refreshView();
    }
  }
  const stopEnrichRef = useRef(false); // 생성 중 다시 누르면 멈춤
  const [stopping, setStopping] = useState(false);
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolder, setNewFolder] = useState('');
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null); // 하위폴더 생성 시 상위 폴더 id
  const [bulkAdding, setBulkAdding] = useState(false);
  const [bulkName, setBulkName] = useState('');
  // 단어 직접 추가 (멘토가 단어장 등록할 때도 사용)
  const [addingWords, setAddingWords] = useState(false);
  const [wordsText, setWordsText] = useState('');
  const [savingWords, setSavingWords] = useState(false);
  // 학교별 기출 단어 가져오기
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState('');
  const [pickSchool, setPickSchool] = useState<string | null>(null); // 연도 고르는 중인 학교 key
  const [pickYear, setPickYear] = useState<number | null>(null);     // 계열 고르는 중인 연도
  // 학교/연도/계열 카탈로그 (기출 단어장)
  const [examCat, setExamCat] = useState<{ school: string; school_label: string; year: number; track: string; n: number }[]>([]);
  useEffect(() => {
    supabase.rpc('exam_vocab_catalog').then(({ data }) => setExamCat((Array.isArray(data) ? data : []) as typeof examCat));
  }, []);
  const examSchools = [...new Map(examCat.map(r => [r.school, r.school_label])).entries()]; // [ [key,label], ... ]
  const yearsOf = (sk: string) => [...new Set(examCat.filter(r => r.school === sk).map(r => r.year))].sort((a, b) => b - a);
  const tracksOf = (sk: string, yr: number) => examCat.filter(r => r.school === sk && r.year === yr);
  // 시험
  const [setupOpen, setSetupOpen] = useState(false);
  const [quiz, setQuiz] = useState<{ words: VocabRow[]; shuffle: boolean; mode: 'meaning' | 'example'; answer: QuizAnswer } | null>(null);
  // 낱말카드: 답하는 방법(입력/말)과 순서 섞기 — 마지막 선택을 기억해요
  const [cardAnswer, setCardAnswer] = useState<'type' | 'voice'>(() => { try { return localStorage.getItem('kk_card_answer') === 'voice' ? 'voice' : 'type'; } catch { return 'type'; } });
  const [cardShuffle, setCardShuffle] = useState<boolean>(() => { try { return localStorage.getItem('kk_card_shuffle') !== '0'; } catch { return true; } });
  // 예문퀴즈: 예문 없는 단어가 있을 때 고르는 시트 + 예문 만드는 진행
  const [exPrep, setExPrep] = useState<{ words: VocabRow[]; shuffle: boolean } | null>(null);
  const [exMaking, setExMaking] = useState<{ done: number; total: number } | null>(null);
  const inited = useRef(false);

  // 멘토가 학생 단어장을 조회할 땐 그 학생 것만.
  // 멘토 단어장 탭은 그룹 상관없이 전체 멘토(본인 포함)가 등록한 걸 다 보여준다 — 멘토 단어장은 전역 공유.
  // 학생 본인 화면은 필터 없이(RLS로 본인 + 전체 멘토 단어 🎓).
  const scopeIdsRef = useRef<{ resolved: boolean; ids: string[] | undefined }>({ resolved: false, ids: undefined });
  async function getScopeIds(): Promise<string[] | undefined> {
    if (scopeIdsRef.current.resolved) return scopeIdsRef.current.ids;
    let ids: string[] | undefined;
    if (viewUserId) {
      ids = [viewUserId];
    } else if (profile?.role === 'mentor') {
      // 멘토 단어장은 그룹 상관없이 전체 멘토가 등록한 걸 다 보여준다(전역 공유).
      const { data } = await supabase.rpc('all_mentor_ids');
      const mentorIds = (data || []) as string[];
      ids = mentorIds.length ? mentorIds : (myId ? [myId] : undefined);
    }
    scopeIdsRef.current = { resolved: true, ids };
    return ids;
  }
  // Supabase(PostgREST)는 요청 하나당 최대 1000행만 돌려주므로, 단어가 1000개를 넘는
  // 계정(멘토가 챕터를 여러 개 등록하는 경우 등)에서는 최신 단어가 안 보일 수 있다.
  // range()로 다음 페이지가 남지 않을 때까지 계속 가져온다.
  async function fetchAll<T>(table: string, select: string): Promise<T[]> {
    const ids = await getScopeIds();
    const PAGE = 1000;

    // 총 개수를 먼저 구해 필요한 페이지 수를 알아낸 뒤, 모든 페이지를 병렬로 가져온다.
    // (기존엔 페이지를 순차로 하나씩 기다려서, 단어 수천 개인 계정에서 로딩이 매우 느렸다.)
    // 이 요청이 실패하면 개수를 0으로 착각해 뒷부분을 통째로 놓칠 수 있으니 여기도 재시도한다.
    let count: number | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 800));
      let cq = supabase.from(table).select('id', { count: 'exact', head: true });
      if (ids) cq = cq.in('user_id', ids);
      const res = await cq;
      if (!res.error) { count = res.count; break; }
      console.error(`fetchAll(${table}) count attempt ${attempt + 1} failed`, res.error);
      if (attempt === 2) throw res.error;
    }
    const pageCount = Math.max(1, Math.ceil((count ?? 0) / PAGE));

    // 네트워크 오류로 한 페이지를 못 가져온 걸 "없음"으로 착각해 뒷부분이 통째로 빠지는 일이 없게 재시도한다.
    // 순간적인 접속 끊김일 수 있으니 재시도 사이에 짧게 텀을 둬서 회복할 시간을 준다(즉시 3연타로 재시도하면
    // 잠깐의 네트워크 끊김에도 그대로 다 실패해서 "인터넷 연결을 확인해줘" 오류가 너무 쉽게 뜸).
    async function fetchPage(from: number): Promise<T[]> {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 800));
        // created_at만으로 정렬하면 대량 일괄삽입으로 값이 동일한 행들이 페이지 경계에서
        // 순서가 흔들려 일부가 누락된다. 고유값 id를 2차 정렬키로 넣어 안정 정렬(전순서) 보장.
        let q = supabase.from(table).select(select).order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
        if (ids) q = q.in('user_id', ids);
        const { data, error } = await q;
        if (!error) return (data || []) as T[];
        console.error(`fetchAll(${table}) range ${from} attempt ${attempt + 1} failed`, error);
        if (attempt === 2) throw error;
      }
      return [];
    }

    const pages = await Promise.all(Array.from({ length: pageCount }, (_, i) => fetchPage(i * PAGE)));
    return pages.flat();
  }
  async function fetchFolders(): Promise<Folder[]> {
    return fetchAll<Folder>('vocab_folders', 'id, name, user_id, parent_id, group_code, sort_order, mentor_note');
  }
  // 명시적으로 뺀 단어 목록(en, 소문자키) — 노트에 남아있어도 다시 자동 추가되지 않게 막는다.
  async function fetchExcluded(): Promise<Set<string>> {
    if (!myId) return new Set();
    const { data } = await supabase.from('vocab_excluded').select('en').eq('user_id', myId);
    return new Set((data || []).map(r => r.en as string));
  }
  async function excludeWords(ens: string[]) {
    if (!ens.length || !myId) return;
    const toExclude = [...new Set(ens.map(keyOf))].map(en => ({ user_id: myId, en }));
    await supabase.from('vocab_excluded').upsert(toExclude, { onConflict: 'user_id,en', ignoreDuplicates: true });
  }

  // ── 서버 집계 + 지연 로딩 (단어 전량 다운로드 제거) ──
  // 멘토가 학생 조회 중이면 그 학생 progress 미적용(현행과 동일). 아니면 공유 단어는 내 progress로 '외움' 덮어씀.
  const applyProgress = !readOnly;
  const mapRow = (r: Record<string, unknown>): VocabRow => ({ ...(r as unknown as VocabRow), learned: r.effective_learned as boolean });
  // 폴더별 집계(널=미분류는 NONE 키). known=외운 수, lastCreated=최근 추가. 뮤테이션 후에도 다시 부름.
  async function fetchCounts(): Promise<Map<string, VocabCounts>> {
    const ids = await getScopeIds();
    const { data, error } = await supabase.rpc('vocab_counts', { p_scope_ids: ids ?? null, p_apply_progress: applyProgress });
    if (error) throw error;
    const m = new Map<string, VocabCounts>();
    for (const r of (data || []) as Record<string, unknown>[]) {
      m.set((r.folder_id as string) ?? NONE, {
        total: Number(r.total) || 0, wrong: Number(r.wrong) || 0, known: Number(r.known) || 0,
        due: Number(r.mine_due) || 0, noKo: Number(r.mine_no_ko) || 0, lastCreated: (r.last_created as string) ?? '',
      });
    }
    return m;
  }
  // 허브 '최근 추가한 단어' (내 단어 3개)
  async function fetchRecent(): Promise<VocabRow[]> {
    if (readOnly || !myId) return [];
    const { data } = await supabase.from('vocabulary')
      .select(SELECT).eq('user_id', myId).order('created_at', { ascending: false }).limit(3);
    return (data || []) as VocabRow[];
  }
  // active(또는 넘겨준 값) → vocab_page RPC 인자. examTree/hidden은 넘겨준 folders/hidden으로 계산.
  function pageArgsFor(activeVal: typeof active, fs: Folder[], hid: Set<string>) {
    const tree = (id: string) => { const out = [id]; for (let i = 0; i < out.length; i++) for (const f of fs) if (f.parent_id === out[i] && !out.includes(f.id)) out.push(f.id); return out; };
    if (activeVal === 'all') {
      // 기출에서 가져온 단어도 '전체 단어'에 같이 들어가요(학교 이름 폴더 = 일반 폴더). 숨긴 폴더만 빼요.
      const exclude = new Set<string>();
      for (const h of hid) for (const t of tree(h)) exclude.add(t);
      return { view: 'all', folderIds: null as string[] | null, excludeIds: [...exclude] as string[] | null };
    }
    if (activeVal === WRONG) return { view: 'wrong', folderIds: null as string[] | null, excludeIds: null as string[] | null };
    if (activeVal === NONE) return { view: 'none', folderIds: null as string[] | null, excludeIds: null as string[] | null };
    return { view: 'folder', folderIds: tree(activeVal as string), excludeIds: null as string[] | null };
  }
  // 현재 뷰(active)의 단어 전체(큰 limit). 세트 화면 rows·시험 생성용. 서버가 '모르는 단어 먼저'로 정렬.
  async function fetchViewRows(activeVal: typeof active): Promise<VocabRow[]> {
    const ids = await getScopeIds();
    const { view, folderIds, excludeIds } = pageArgsFor(activeVal, folders, hidden);
    const { data, error } = await supabase.rpc('vocab_page', {
      p_scope_ids: ids ?? null, p_apply_progress: applyProgress,
      p_view: view, p_folder_ids: folderIds, p_exclude_folder_ids: excludeIds,
      p_search: null, p_limit: 100000, p_offset: 0,
    });
    if (error) throw error;
    return ((data || []) as Record<string, unknown>[]).map(mapRow);
  }
  // Day 목록에서 단어 검색 — 현재 뷰 안에서 en·ko ILIKE (서버 처리, 상위 30개).
  async function fetchSearchHits(activeVal: typeof active, term: string): Promise<VocabRow[]> {
    const ids = await getScopeIds();
    const { view, folderIds, excludeIds } = pageArgsFor(activeVal, folders, hidden);
    const { data } = await supabase.rpc('vocab_page', {
      p_scope_ids: ids ?? null, p_apply_progress: applyProgress,
      p_view: view, p_folder_ids: folderIds, p_exclude_folder_ids: excludeIds,
      p_search: term, p_limit: 30, p_offset: 0,
    });
    return ((data || []) as Record<string, unknown>[]).map(mapRow);
  }
  // 시험 설정에서 고른 폴더 키들(NONE=미분류 포함)의 단어를 모아온다.
  async function fetchWordsForQuiz(keys: string[]): Promise<VocabRow[]> {
    const ids = await getScopeIds();
    const folderIds = keys.filter(k => k !== NONE);
    const out: VocabRow[] = [];
    const pull = async (view: string, p_folder_ids: string[] | null) => {
      const { data } = await supabase.rpc('vocab_page', {
        p_scope_ids: ids ?? null, p_apply_progress: applyProgress,
        p_view: view, p_folder_ids, p_exclude_folder_ids: null, p_search: null, p_limit: 100000, p_offset: 0,
      });
      out.push(...((data || []) as Record<string, unknown>[]).map(mapRow));
    };
    if (folderIds.length) await pull('folder', folderIds);
    if (keys.includes(NONE)) await pull('none', null);
    return out;
  }
  // 특정 폴더+그룹 안의 내 단어 키(소문자 en) — 추가 중복판단용(전량 X, 해당 폴더만).
  async function existingKeysIn(folderId: string | null, group: string | null): Promise<Set<string>> {
    if (!myId) return new Set();
    let qy = supabase.from('vocabulary').select('en').eq('user_id', myId);
    qy = folderId === null ? qy.is('folder_id', null) : qy.eq('folder_id', folderId);
    qy = group === null ? qy.is('group_code', null) : qy.eq('group_code', group);
    const { data } = await qy;
    return new Set(((data || []) as { en: string }[]).map(r => keyOf(r.en)));
  }
  // 노트에 적힌 단어를 내 단어장에 자동으로 담는다. 전량 조회 대신 노트 단어 수만큼만 중복 확인(RPC).
  async function syncFromNotes(): Promise<boolean> {
    const wanted = new Map<string, { en: string; ko: string }>();
    for (const n of notes) {
      const raw = n.fields?.vocab;
      if (!raw) continue;
      for (const w of parseVocab(raw)) { const k = keyOf(w.en); if (!wanted.has(k)) wanted.set(k, w); }
    }
    if (!wanted.size || !myId) return false;
    const keys = [...wanted.keys()];
    const seen = new Set<string>();
    for (let i = 0; i < keys.length; i += 500) {
      const { data } = await supabase.rpc('vocab_existing_en_keys', { p_keys: keys.slice(i, i + 500) });
      for (const k of (data || []) as string[]) seen.add(k);
    }
    const excluded = await fetchExcluded(); // 예전에 뺀 단어는 다시 넣지 않음
    const missing = [...wanted.values()].filter(w => { const k = keyOf(w.en); return !seen.has(k) && !excluded.has(k); });
    if (!missing.length) return false;
    const { error } = await supabase.from('vocabulary').insert(missing);
    return !error;
  }

  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);
  // 뮤테이션 후 집계/세트단어 새로고침 (전량 재조회 대신).
  async function refreshCounts() { try { setCounts(await fetchCounts()); } catch { /* 실패해도 기존 값 유지 */ } }
  async function refreshView() { try { setRows(await fetchViewRows(active)); } catch { /* 실패해도 기존 값 유지 */ } }
  async function loadAll(cancelledRef: { current: boolean }) {
    setLoading(true); setLoadErr(false);
    try {
      // 폴더 + 숨김 폴더 (서로 독립) 병렬
      const [fs, hid] = await Promise.all([
        fetchFolders(),
        (async () => {
          if (!myId) return new Set<string>();
          const { data: hf } = await supabase.from('vocab_hidden_folders').select('folder_id').eq('user_id', myId);
          return new Set((hf || []).map(r => r.folder_id as string));
        })(),
      ]);
      if (cancelledRef.current) return;
      setFolders(fs); setHidden(hid);
      // 노트 단어 자동 담기(학생 조회=멘토는 안 함) → 생기면 카운트에 반영되게 먼저
      if (!readOnly) await syncFromNotes();
      // 카운트 + 최근 병렬 (단어 전량은 안 받음 — 세트 화면에서만 지연 로딩)
      const [cnt, rec] = await Promise.all([fetchCounts(), fetchRecent()]);
      if (cancelledRef.current) return;
      setCounts(cnt); setRecent(rec);
    } catch (e) {
      console.error('vocab load failed', e);
      if (!cancelledRef.current) setLoadErr(true);
    } finally {
      if (!cancelledRef.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (inited.current) return;
    inited.current = true;
    const cancelledRef = { current: false };
    loadAll(cancelledRef);
    return () => { cancelledRef.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);

  // ── 단어장 허브 연동 ── (단어 전량 대신 폴더별 집계 counts + 최근 recent 만 넘김)
  useEffect(() => { onData?.({ folders, hidden, myId, loading, counts, recent }); }, [folders, hidden, myId, loading, counts, recent]); // eslint-disable-line react-hooks/exhaustive-deps
  const focusDone = useRef(0);
  useEffect(() => {
    if (!focus || focus.n === focusDone.current) return;
    const special = focus.id === 'all' || focus.id === NONE || focus.id === WRONG;
    if (!special && !folders.some(f => f.id === focus.id)) return; // 폴더 목록을 불러온 뒤 적용
    focusDone.current = focus.n;
    setEditing(false); editFromHub.current = false;
    selectFolder(focus.id);
    setVocabPage(1);
  }, [focus?.n, folders]); // eslint-disable-line react-hooks/exhaustive-deps
  const reloadSeen = useRef(reloadKey);
  useEffect(() => {
    if (reloadKey === undefined || reloadKey === reloadSeen.current) return;
    reloadSeen.current = reloadKey;
    loadAll({ current: false });
  }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const editSeen = useRef(editKey);
  useEffect(() => {
    if (editKey === undefined || editKey === editSeen.current) return;
    editSeen.current = editKey;
    editFromHub.current = true; setEditing(true); setSelFolders(new Set());
  }, [editKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function pickActive(id: 'all' | typeof NONE | string) {
    setActive(id);
  }
  // 폴더 화면 열기 (하위폴더 탭·선택 상태는 초기화)
  function selectFolder(id: 'all' | typeof NONE | string) {
    setActive(id); setSubTab(null); setSeg('unknown'); setSelected(new Set());
    setForceSet(false); setQ(''); setShown({ unknown: 50, known: 50 }); setCardFlip(false);
  }

  // 폴더 + 그 하위(내부) 폴더 id 전부
  function folderTree(id: string): string[] {
    const out = [id];
    for (let i = 0; i < out.length; i++) {
      for (const f of folders) if (f.parent_id === out[i] && !out.includes(f.id)) out.push(f.id);
    }
    return out;
  }
  // sort_order 우선(꾹 눌러 정렬한 순서), 없으면 생성순(folders는 created_at 오름차순 로드 → 안정정렬로 유지).
  const byOrder = (a: Folder, b: Folder) => (a.sort_order ?? 1e9) - (b.sort_order ?? 1e9);
  const childrenOf = (id: string) => folders.filter(f => f.parent_id === id).sort(byOrder);
  const topFolders = folders.filter(f => !f.parent_id).sort(byOrder);
  // 예전 방식의 기출 서재(📚 기출 단어장). 이제는 학교 폴더를 맨 위 일반 폴더처럼 보여 주고, 서재 자체는 거치지 않아요.
  const examShelf = topFolders.find(f => f.name === '📚 기출 단어장' && mine(f.user_id));

  // 숨긴 단어장(+그 하위 전체) — 책꽂이/목록/카운트에서 제외
  const hiddenTree = new Set<string>();
  for (const id of hidden) for (const t of folderTree(id)) hiddenTree.add(t);
  const isHidden = (id: string) => hiddenTree.has(id);
  async function hideFolder(id: string) {
    if (!myId) return;
    setHidden(prev => new Set(prev).add(id));
    if (active === id) pickActive('all');
    await supabase.from('vocab_hidden_folders').upsert({ user_id: myId, folder_id: id }, { onConflict: 'user_id,folder_id' });
  }
  async function unhideFolder(id: string) {
    if (!myId) return;
    setHidden(prev => { const n = new Set(prev); n.delete(id); return n; });
    await supabase.from('vocab_hidden_folders').delete().eq('user_id', myId).eq('folder_id', id);
  }
  const hiddenTopFolders = topFolders.filter(f => hidden.has(f.id));

  // 폴더 '이동' 대상: 내 폴더 전체를 트리 순서(들여쓰기)로. 자기 자신과 자기 하위폴더는 제외(순환 방지).
  function moveTargetsFor(id: string): { id: string; label: string }[] {
    const blocked = new Set(folderTree(id));
    const out: { id: string; label: string }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      folders.filter(f => (f.parent_id ?? null) === parentId && mine(f.user_id)).forEach(f => {
        if (!blocked.has(f.id)) out.push({ id: f.id, label: `${'　'.repeat(depth)}${f.name}` });
        walk(f.id, depth + 1);
      });
    };
    walk(null, 0);
    return out;
  }

  async function createFolder(name: string, parentId: string | null = null, groupCode?: string | null): Promise<Folder | null> {
    const nm = name.trim();
    if (!nm) return null;
    // 하위폴더는 상위 폴더의 그룹을 그대로 물려받는다. 최상위 폴더는 지정된 그룹(없으면 선택된 등록 그룹 중 하나).
    const gc = groupCode !== undefined ? groupCode : (parentId ? (folders.find(f => f.id === parentId)?.group_code ?? null) : ([...regGroups][0] ?? null));
    const { data, error } = await supabase.from('vocab_folders').insert({ name: nm, user_id: myId, parent_id: parentId, group_code: gc }).select('id, name, user_id, parent_id, group_code').single();
    if (error) { toast(`단어장을 만들지 못했어요: ${error.message}`); return null; }
    if (data) setFolders(f => [...f, data as Folder]);
    return (data as Folder) ?? null;
  }
  // 학교별 기출 단어를 가져온다. year/track 지정 시 그것만, 없으면 전체.
  // 가져온 단어는 '학교 이름' 그대로의 일반 폴더(맨 위)에 들어가고 '전체 단어'에도 같이 세요. (따로 '기출 서재'를 만들지 않아요)
  const EXAM_SHELF = '📚 기출 단어장'; // 예전에 쓰던 상위 서재 이름 — 안에 같은 학교 폴더가 있으면 그대로 이어서 써요
  async function importSchool(schoolKey: string, label: string, year?: number, track?: string) {
    if (importing) return;
    setImporting(schoolKey + (year ? `:${year}` : '') + (track ? `:${track}` : ''));
    try {
      const grp = [...regGroups][0] ?? null;
      const shelf = folders.find(f => f.name === EXAM_SHELF && !f.parent_id && mine(f.user_id));
      const folder = folders.find(f => f.name === label && !f.parent_id && mine(f.user_id))
        ?? (shelf ? folders.find(f => f.name === label && f.parent_id === shelf.id && mine(f.user_id)) : undefined)
        ?? await createFolder(label, null, grp);
      if (!folder) { setImporting(''); return; }
      const { data, error } = await supabase.rpc('import_school_vocab', {
        p_school: schoolKey, p_folder: folder.id, p_group: folder.group_code ?? '', p_year: year ?? null, p_track: track ?? null,
      });
      if (error) { toast(`가져오기 실패: ${error.message}`); setImporting(''); return; }
      setImportOpen(false); setPickSchool(null); setPickYear(null); setSheet(null);
      toast(`'${label}' 폴더에 단어 ${data ?? 0}개를 담았어요.\n뜻이 비어 있으면 'AI로 채우기'로 채울 수 있어요.`);
      await loadAll({ current: false });
    } catch {
      toast('가져오는 중 오류가 났어요. 다시 시도해 주세요.');
    } finally {
      setImporting('');
    }
  }
  // 수동으로 만드는 빈 단어장은 항상 하나만. (여러 그룹 공유 복제는 파일 가져오기에서만 함 — 빈 폴더를 그룹마다 만들면 같은 이름이 여러 개 생겨 혼란)
  function submitNewFolder() {
    createFolder(newFolder, newFolderParent);
    setNewFolder(''); setAddingFolder(false);
  }
  async function deleteFolder(id: string): Promise<boolean> {
    const f = folders.find(x => x.id === id);
    if (f && !mine(f.user_id)) return false; // 멘토 단어장은 삭제 불가
    const ids = folderTree(id); // 이 단어장 + 내부 폴더 전부
    if (!(await ask('폴더를 삭제할까요?', '삭제', '폴더와 안의 폴더·단어가 모두 지워져요. 되돌릴 수 없어요.'))) return false;
    // 제외목록용으로 내 단어 en만 조회(전량 X).
    const enSet = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase.from('vocabulary').select('en').in('folder_id', ids.slice(i, i + 200)).eq('user_id', myId);
      for (const r of (data || []) as { en: string }[]) enSet.add(r.en);
    }
    await supabase.from('vocabulary').delete().in('folder_id', ids); // 안의 단어 삭제
    await supabase.from('vocab_folders').delete().eq('id', id); // 자식 폴더는 연쇄삭제
    setFolders(fs => fs.filter(x => !ids.includes(x.id)));
    setRows(prev => prev.filter(r => !(r.folder_id && ids.includes(r.folder_id))));
    if (typeof active === 'string' && ids.includes(active)) setActive('all');
    await excludeWords([...enSet]);
    await refreshCounts();
    return true;
  }
  // 단어장 이름 수정
  async function renameFolder(id: string, name: string) {
    const nm = name.trim();
    const f = folders.find(x => x.id === id);
    if (!nm || !f || !mine(f.user_id) || nm === f.name) return;
    setFolders(fs => fs.map(x => (x.id === id ? { ...x, name: nm } : x)));
    await supabase.from('vocab_folders').update({ name: nm }).eq('id', id);
  }

  // 멘토가 단어장에 다는 짧은 코멘트 (학생들이 그 단어장을 볼 때 함께 보임)
  async function saveMentorNote(id: string, text: string) {
    const f = folders.find(x => x.id === id);
    if (!f || !mine(f.user_id)) return;
    const t = text.trim();
    setFolders(fs => fs.map(x => (x.id === id ? { ...x, mentor_note: t || null } : x)));
    await supabase.from('vocab_folders').update({ mentor_note: t || null }).eq('id', id);
  }

  // 단어장(폴더) 자체를 다른 단어장 밑으로 옮기기 (최상위로 빼는 것도 포함)
  async function moveFolder(id: string, newParentId: string | null) {
    const f = folders.find(x => x.id === id);
    if (!f || !mine(f.user_id)) return;
    if ((f.parent_id ?? null) === newParentId) return;
    setFolders(fs => fs.map(x => (x.id === id ? { ...x, parent_id: newParentId } : x)));
    await supabase.from('vocab_folders').update({ parent_id: newParentId }).eq('id', id);
  }

  // ids 순서대로 sort_order를 0,1,2…로 다시 매겨 로컬 상태 + DB에 반영.
  async function persistOrder(ids: string[]) {
    setFolders(fs => fs.map(f => { const i = ids.indexOf(f.id); return i >= 0 ? { ...f, sort_order: i } : f; }));
    await Promise.all(ids.map((id, i) => supabase.from('vocab_folders').update({ sort_order: i }).eq('id', id)));
  }
  // 같은 책꽂이 안의 내 폴더들을 이름순으로 자동 정렬(오름차순/내림차순).
  function autoSortLevel(levelFolderList: Folder[], dir: 'asc' | 'desc') {
    const mineHere = levelFolderList.filter(f => mine(f.user_id));
    const sorted = [...mineHere].sort((a, b) => dir === 'asc' ? a.name.localeCompare(b.name, 'ko') : b.name.localeCompare(a.name, 'ko'));
    return persistOrder(sorted.map(f => f.id));
  }

  // 선택한 폴더들을 다른 단어장/폴더(또는 최상위)로 한 번에 이동. 부모도 함께 선택됐으면 부모만 이동(하위는 따라감).
  async function moveSelectedFolders(target: string | null) {
    const picked = new Set([...selFolders].filter(id => folders.some(f => f.id === id && mine(f.user_id))));
    const roots = [...picked].filter(id => {
      const f = folders.find(x => x.id === id);
      return !(f?.parent_id && picked.has(f.parent_id));
    });
    const moveNone = selFolders.has(NONE); // 미분류(폴더 없는) 단어들도 함께 옮기기
    if (!roots.length && !moveNone) return;
    if (target && roots.some(id => folderTree(id).includes(target))) { toast('선택한 폴더(또는 그 하위) 안으로는 옮길 수 없어요.'); return; }
    for (const id of roots) {
      setFolders(fs => fs.map(x => (x.id === id ? { ...x, parent_id: target } : x)));
      await supabase.from('vocab_folders').update({ parent_id: target }).eq('id', id);
    }
    // 미분류 단어를 폴더로 이동(대상 폴더의 그룹으로 맞춰 공유 일관성 유지). '최상위로 빼기'는 이미 미분류라 무시.
    if (moveNone && target) {
      const tf = folders.find(f => f.id === target);
      const { data } = await supabase.from('vocabulary').select('id').is('folder_id', null).eq('user_id', myId);
      const ids = ((data || []) as { id: string }[]).map(r => r.id);
      const idset = new Set(ids);
      if (ids.length) {
        setRows(prev => prev.map(r => (idset.has(r.id) ? { ...r, folder_id: target, group_code: tf?.group_code ?? r.group_code } : r)));
        for (let i = 0; i < ids.length; i += 200) {
          await supabase.from('vocabulary').update({ folder_id: target, group_code: tf?.group_code ?? null }).in('id', ids.slice(i, i + 200));
        }
      }
    }
    setSelFolders(new Set()); setManageOpen(false); setSheet(null);
    await refreshCounts();
  }

  // 폴더 다중 선택 (이동/삭제)
  const [manageOpen, setManageOpen] = useState(false);
  const [selFolders, setSelFolders] = useState<Set<string>>(new Set());
  function toggleSelFolder(id: string) {
    const ids = folderTree(id); // 상위폴더를 누르면 하위폴더까지 함께 켜고 끔
    setSelFolders(prev => {
      const n = new Set(prev);
      const on = n.has(id);
      ids.forEach(x => (on ? n.delete(x) : n.add(x)));
      return n;
    });
  }
  async function deleteSelectedFolders() {
    const picked = [...selFolders].filter(id => folders.some(f => f.id === id && mine(f.user_id)));
    const delNone = selFolders.has(NONE); // 미분류(폴더 없는) 단어도 삭제
    if (!picked.length && !delNone) { toast('삭제할 내 폴더를 먼저 골라 주세요.'); return; }
    const ids = [...new Set(picked.flatMap(id => folderTree(id)))]; // 선택 폴더 + 내부 폴더 전부
    if (!(await ask(`선택한 ${picked.length + (delNone ? 1 : 0)}개를 삭제할까요?`, '삭제', `폴더와 안의 폴더·단어${delNone ? ', 미분류 단어' : ''}가 모두 지워져요. 되돌릴 수 없어요.`))) return;
    // 제외목록용으로 내 단어 en만 조회(전량 X).
    const enSet = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase.from('vocabulary').select('en').in('folder_id', ids.slice(i, i + 200)).eq('user_id', myId);
      for (const r of (data || []) as { en: string }[]) enSet.add(r.en);
    }
    if (delNone) {
      const { data } = await supabase.from('vocabulary').select('en').is('folder_id', null).eq('user_id', myId);
      for (const r of (data || []) as { en: string }[]) enSet.add(r.en);
    }
    const words = [...enSet].map(en => ({ en }));
    try {
      // 1) 폴더 안 단어 먼저 삭제 (폴더 삭제 시 folder_id가 SET NULL 되면 단어가 미분류로 남기 때문)
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await supabase.from('vocabulary').delete().in('folder_id', ids.slice(i, i + 200));
        if (error) throw new Error(`단어 삭제 실패: ${error.message}`);
      }
      // 1-1) 미분류 단어 삭제
      if (delNone) {
        const { error } = await supabase.from('vocabulary').delete().is('folder_id', null).eq('user_id', myId);
        if (error) throw new Error(`미분류 단어 삭제 실패: ${error.message}`);
      }
      // 2) 폴더 삭제 (parent_id는 CASCADE라 자식도 함께 지워지지만, 명시적으로 전부 지정)
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await supabase.from('vocab_folders').delete().in('id', ids.slice(i, i + 200));
        if (error) throw new Error(`폴더 삭제 실패: ${error.message}`);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '삭제 중 오류가 났어요.');
      setFolders(await fetchFolders());
      await refreshCounts();
      return;
    }
    if (typeof active === 'string' && (ids.includes(active) || (delNone && active === NONE))) { setActive('all'); setShelfPath([]); }
    setSelFolders(new Set());
    setManageOpen(false);
    try { await excludeWords(words.map(r => r.en)); } catch { /* 제외목록 실패해도 삭제/새로고침은 진행 */ }
    // DB 실제 상태로 동기화(낙관적 업데이트 대신 확실하게)
    setFolders(await fetchFolders());
    await refreshCounts();
  }
  async function assignMany(folderId: string | null) {
    const ids = [...selected];
    if (!ids.length) return;
    setRows(prev => prev.map(r => (selected.has(r.id) ? { ...r, folder_id: folderId } : r)));
    setSelected(new Set());
    await supabase.from('vocabulary').update({ folder_id: folderId }).in('id', ids);
    // 공유 단어는 RLS로 실제 이동 안 될 수 있어, 서버 기준으로 다시 집계·세트단어 로드.
    await refreshCounts(); await refreshView();
  }
  async function bulkToNewFolder(name: string) {
    const f = await createFolder(name);
    if (f) await assignMany(f.id);
  }
  async function setKnown(row: VocabRow, learned: boolean) {
    if (readOnly) return;                       // 멘토가 학생 조회 중이면 변경 불가
    if (row.learned === learned) return;
    setRows(prev => prev.map(r => (r.id === row.id ? { ...r, learned } : r)));
    if (row.user_id === myId) {
      await supabase.from('vocabulary').update({ learned }).eq('id', row.id);
    } else {
      // 공유(멘토·다른 이) 단어는 내 진행상태를 per-user로 따로 저장
      await supabase.from('vocab_progress').upsert({ user_id: myId, vocab_id: row.id, learned }, { onConflict: 'user_id,vocab_id' });
    }
    await refreshCounts(); // 외운/모르는/복습 집계 갱신 (세트 화면 rows는 위에서 낙관적 반영)
  }
  async function removeWord(id: string) {
    const row = rows.find(r => r.id === id);
    if (row && !mine(row.user_id)) return; // 멘토 단어는 삭제 불가
    if (!(await ask('이 단어를 삭제할까요?', '삭제'))) return;
    setRows(prev => prev.filter(r => r.id !== id));
    setSelected(prev => { const n = new Set(prev); n.delete(id); return n; });
    await supabase.from('vocabulary').delete().eq('id', id);
    if (row) await excludeWords([row.en]); // 노트에 남아있어도 다시 자동으로 안 채워지게
    await refreshCounts();
  }
  // 선택한 단어들 일괄 삭제 (내 단어만)
  async function deleteSelectedWords() {
    const targets = rows.filter(r => selected.has(r.id) && mine(r.user_id));
    if (!targets.length) return;
    if (!(await ask(`${targets.length}개 단어를 삭제할까요?`, '삭제', '되돌릴 수 없어요.'))) return;
    const ids = targets.map(r => r.id);
    setRows(prev => prev.filter(r => !ids.includes(r.id)));
    setSelected(new Set());
    for (let i = 0; i < ids.length; i += 200) await supabase.from('vocabulary').delete().in('id', ids.slice(i, i + 200));
    await excludeWords(targets.map(r => r.en));
    await refreshCounts();
  }
  async function recordAnswer(row: VocabRow, correct: boolean) {
    if (!mine(row.user_id)) return; // 멘토 단어 시험 결과는 기록 안 함
    const attempt_count = row.attempt_count + 1;
    const wrong_count = row.wrong_count + (correct ? 0 : 1);
    // 틀리면 '모르는 단어'로 모이고(learned=false) 3일 뒤 복습퀴즈에 다시 뜨게 reviewed_at 갱신
    const patch = correct
      ? { attempt_count, wrong_count }
      : { attempt_count, wrong_count, learned: false, reviewed_at: new Date().toISOString() };
    setRows(prev => prev.map(r => (r.id === row.id ? { ...r, ...patch } : r)));
    await supabase.from('vocabulary').update(patch).eq('id', row.id);
  }

  // 단어 시험 세션 저장(부분 포함): 시작할 때 세션 만들고, 답할 때마다 결과 즉시 저장
  const [quizSessionId, setQuizSessionId] = useState<string | null>(null);
  const [quizResults, setQuizResults] = useState<Record<string, boolean>>({});
  const [pastQuizzes, setPastQuizzes] = useState<{ id: string; total: number; words: { id: string; en: string; ko: string }[]; results: Record<string, boolean>; created_at: string }[]>([]);
  const [viewQuiz, setViewQuiz] = useState<{ id: string; total: number; words: { id: string; en: string; ko: string }[]; results: Record<string, boolean>; created_at: string } | null>(null);
  async function loadPastQuizzes() {
    if (!myId) return;
    const { data } = await supabase.from('vocab_quiz_sessions').select('id, total, words, results, created_at').order('updated_at', { ascending: false }).limit(20);
    setPastQuizzes((data || []) as typeof pastQuizzes);
  }
  useEffect(() => { loadPastQuizzes(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [myId]);
  async function startQuizSession(words: VocabRow[]) {
    setQuizResults({});
    if (!myId) { setQuizSessionId(null); return; }
    const wlist = words.map(w => ({ id: w.id, en: w.en, ko: w.ko, example: w.example ?? null }));
    const { data } = await supabase.from('vocab_quiz_sessions').insert({ user_id: myId, total: words.length, words: wlist, results: {} }).select('id').single();
    setQuizSessionId(data?.id ?? null);
  }
  function quizAnswer(row: VocabRow, correct: boolean) {
    recordAnswer(row, correct);
    setQuizResults(prev => {
      const next = { ...prev, [row.id]: correct };
      if (quizSessionId) supabase.from('vocab_quiz_sessions').update({ results: next, updated_at: new Date().toISOString() }).eq('id', quizSessionId).then(() => {});
      return next;
    });
  }
  function toggleSelect(id: string) {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  // 붙여넣은 텍스트를 파싱해 단어를 직접 추가 (현재 선택된 내 폴더로 · 같은 폴더 안 중복만 건너뜀)
  // 단어를 넣을 폴더: 하위폴더 탭을 골랐으면 그 폴더, 아니면 보고 있는 폴더
  const addTarget = subTab ?? active;
  async function addWords() {
    if (savingWords) return; // 요청 진행 중 중복 클릭 방지 (연타하면 같은 단어가 여러 번 등록되던 버그)
    const parsed = parseVocab(wordsText);
    if (!parsed.length) { toast('추가할 단어를 찾지 못했어요. 한 줄에 한 단어씩, 영어와 뜻을 , 또는 : 로 나눠 주세요.'); return; }
    setSavingWords(true);
    try {
      const folderId = (typeof addTarget === 'string' && addTarget !== 'all' && addTarget !== NONE && folders.some(f => f.id === addTarget && canAddTo(f.user_id))) ? addTarget : null;
      const targetFolder = folderId ? folders.find(f => f.id === folderId) : null;
      // 기존 폴더에 넣는 거면 그 폴더의 그룹 하나로. 폴더 없이(미분류) 등록하는 거면 체크한 등록 그룹마다 각각 등록.
      const wordGroups: (string | null)[] = targetFolder ? [targetFolder.group_code ?? null] : (regGroups.size ? [...regGroups] : [null]);
      // 다른 폴더/그룹에 같은 단어가 있어도 그냥 등록. 같은 폴더+그룹 조합 안 중복만 제외. (붙여넣은 텍스트 안의 중복도 제거)
      const toAdd: { en: string; ko: string; folder_id: string | null; group_code: string | null }[] = [];
      let dup = 0;
      for (const g of wordGroups) {
        const seen = await existingKeysIn(folderId, g); // 같은 폴더+그룹 안 내 단어만 조회(전량 X)
        for (const w of parsed) {
          const k = keyOf(w.en);
          if (seen.has(k)) { dup++; continue; }
          seen.add(k);
          toAdd.push({ en: w.en, ko: w.ko, folder_id: folderId, group_code: g });
        }
      }
      if (toAdd.length) {
        const { error } = await supabase.from('vocabulary').insert(toAdd);
        if (error) { toast(`단어를 추가하지 못했어요: ${error.message}`); return; }
        await refreshCounts(); await refreshView();
        setWordsText(''); setSheet(null);
        const groupNote = wordGroups.length > 1 ? ` · ${wordGroups.length}개 그룹에 등록` : '';
        if (dup || wordGroups.length > 1) toast(`${toAdd.length}개 추가${dup ? ` (이미 있는 조합 ${dup}개는 건너뜀)` : ''}${groupNote}`);
      } else {
        toast('이미 이 단어장에 있는 단어라서 추가하지 않았어요.');
      }
    } finally {
      setSavingWords(false);
    }
  }

  // 엑셀(.xlsx/.xls)·CSV → 단어 자동 등록. 탭이 여러 개면 탭별 폴더로 나눔.
  // 'Day 5', 'Week 6', 번호 같은 섹션/헤더 셀은 단어로 인식하지 않음.
  // importing/setImporting 상태는 위(학교별 가져오기)에서 이미 선언됨 — 엑셀/CSV 가져오기도 같은 상태를 공유(동시 사용 안 됨)
  // 섹션/구분 셀 (숫자 동반): Day 5, Week6, 3강, 단원 2 ...
  const SECTION = /^(day|week|unit|chapter|lesson|part|round|test|no|번호|순번|주차|단원|강|과|일차)\s*[.\-#]?\s*\d+\s*[.\-~]?\s*\d*$/i;
  const HEADER = /^(단어|영어\s*단어|word|english|뜻|의미|meaning|한글|kor(ean)?|스펠|발음|no|번호|순번)$/i;
  const hasKo = (s: string) => /[가-힣]/.test(s);
  const isEnWord = (s: string) => /[a-zA-Z]/.test(s) && !hasKo(s) && !SECTION.test(s) && !HEADER.test(s);

  // 이름(+상위폴더)로 폴더 찾거나 생성. parentId 지정 시 그 안의 내부 폴더로.
  async function ensureFolder(name: string, parentId: string | null, cache: Map<string, string | null>, groupCode?: string | null): Promise<string | null> {
    const nm = name.trim();
    if (!nm) return parentId;
    // 그룹을 지정하면 같은 이름이라도 그룹별로 별도 폴더(그룹마다 공유본 하나씩)
    const gc = groupCode !== undefined ? groupCode : (parentId ? (folders.find(f => f.id === parentId)?.group_code ?? null) : ([...regGroups][0] ?? null));
    const key = `${gc ?? ''}|${parentId ?? ''}|${nm}`;
    if (cache.has(key)) return cache.get(key)!;
    const existing = folders.find(f => f.name === nm && (f.parent_id ?? null) === parentId && mine(f.user_id) && (f.group_code ?? null) === (gc ?? null));
    if (existing) { cache.set(key, existing.id); return existing.id; }
    const { data, error } = await supabase.from('vocab_folders').insert({ name: nm, parent_id: parentId, user_id: myId, group_code: gc }).select('id').single();
    if (error) throw new Error(`단어장 "${nm}" 생성에 실패했어: ${error.message}`);
    const id = (data?.id as string) ?? null;
    cache.set(key, id);
    return id;
  }

  async function importFile(file: File) {
    setImporting('파일 읽는 중…');
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const multi = wb.SheetNames.length > 1;
      const fileBase = file.name.replace(/\.[^.]+$/, '').trim() || '가져온 단어';
      // 현재 선택된 '내 단어장'이 있으면 그 안(이름 앞에 붙여)에 Day별로 정리
      const parentFolder = (typeof addTarget === 'string' && addTarget !== 'all' && addTarget !== NONE)
        ? folders.find(f => f.id === addTarget && canAddTo(f.user_id)) : undefined;
      // 이 파일이 공유될 그룹들 — 선택한 폴더 안이면 그 폴더의 그룹만, 아니면 선택된 등록 그룹 전부(각 그룹마다 공유본 하나씩).
      const targetGroups: (string | null)[] = parentFolder
        ? [parentFolder.group_code ?? null]
        : (regGroups.size ? [...regGroups] : [null]);
      let added = 0, dup = 0;

      // 그룹: 내부 폴더 이름(childName) → 단어들. childName이 비면 top 단어장에 바로. (그룹과 무관하게 한 번만 파싱)
      const groups = new Map<string, { childName: string; words: { en: string; ko: string }[] }>();
      let sawSection = false;

      for (const sheetName of wb.SheetNames) {
        const grid = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[sheetName], { header: 1, blankrows: false });
        let section = '';
        for (const row of grid) {
          if (!row || !row.length) continue;
          const cells = row.map(c => String(c ?? '').trim());
          const en = cells.find(isEnWord);
          // 'Day 5' 같은 구분 표시가 있고 영단어가 없는 행 → 내부 폴더 경계로 사용
          const secCell = cells.find(c => SECTION.test(c));
          if (secCell && !en) { section = secCell.replace(/\s+/g, ' '); sawSection = true; continue; }
          if (!en) continue;
          const ko = cells.find(hasKo) ?? '';
          // 내부 하위폴더 이름: 탭이 여러 개면 '탭 이름'(=Day별 탭). 탭 안에 Day n 섹션이 또 있으면 '탭 · Day n'.
          const cp: string[] = [];
          if (multi) cp.push(sheetName);
          if (section) cp.push(section);
          // 선택한 단어장 안에 단어를 바로 붓지 않는다 — 구분이 없으면 파일명으로 하위폴더를 만든다.
          if (parentFolder && cp.length === 0) cp.push(fileBase);
          const childName = cp.join(' · ');
          if (childName) sawSection = true;
          if (!groups.has(childName)) groups.set(childName, { childName, words: [] });
          groups.get(childName)!.words.push({ en, ko });
        }
      }

      let madeFolders = 0;
      // 각 그룹마다 폴더트리+단어를 따로 만들어 공유 (KIM2027, 2KIM2027 둘 다 선택 시 각각 복제)
      for (const g of targetGroups) {
        const folderCache = new Map<string, string | null>();
        // 최상위 단어장 id: 선택된 폴더가 있으면 그 안에, 없으면 파일명으로 그룹별 단어장 하나씩.
        const topId = parentFolder ? parentFolder.id : await ensureFolder(fileBase, null, folderCache, g);
        for (const { childName, words } of groups.values()) {
          const folderId = childName ? await ensureFolder(childName, topId, folderCache, g) : topId;
          if (childName && g === targetGroups[0]) madeFolders++;
          // 같은 그룹·같은 폴더 안 중복만 제외. (해당 폴더+그룹 안 내 단어만 조회 — 전량 X)
          const folderSeen = await existingKeysIn(folderId, g);
          const toAdd: { en: string; ko: string; folder_id: string | null; group_code: string | null }[] = [];
          for (const w of words) {
            const k = keyOf(w.en);
            if (folderSeen.has(k)) { dup++; continue; }
            folderSeen.add(k);
            toAdd.push({ en: w.en, ko: w.ko, folder_id: folderId, group_code: g });
          }
          for (let i = 0; i < toAdd.length; i += 500) {
            const { error } = await supabase.from('vocabulary').insert(toAdd.slice(i, i + 500));
            if (error) throw new Error(`단어 등록에 실패했어: ${error.message}`);
          }
          added += toAdd.length;
        }
      }

      setFolders(await fetchFolders());
      await refreshCounts();
      setImporting(''); setSheet(null);
      if (!added && !dup) { toast('단어를 찾지 못했어요. 영단어 열과 뜻 열이 있는지 확인해 주세요.'); return; }
      const groupNote = targetGroups.length > 1 ? ` · ${targetGroups.length}개 그룹(${targetGroups.map(g => g || '전체').join(', ')})에 공유` : '';
      toast(`${added}개 등록${dup ? ` (같은 폴더 중복 ${dup}개만 제외)` : ''}${(sawSection || multi) ? ` · ${madeFolders}개 폴더로 나눴어요` : ''}${groupNote}.`);
    } catch (e) {
      setImporting('');
      toast(e instanceof Error ? e.message : '파일을 읽지 못했어요. .xlsx / .xls / .csv 파일인지 확인해 주세요.');
    }
  }
  // 선택한 단어들만 AI 확장정보 생성 → DB(vocabulary 행)에 저장.
  // 이미 생성된(enriched) 단어는 건너뛰어 크레딧을 아낀다. 생성 전에 몇 개·저장 여부를 확인받는다.
  async function enrichSelected() {
    if (selected.size === 0) { toast('먼저 단어 앞 네모를 체크해 주세요.'); return; }
    // 공유(멘토) 단어는 내가 확장정보를 저장할 수 없으니(RLS) 내 단어만 대상
    const targets = rows.filter(r => selected.has(r.id) && !r.enriched && mine(r.user_id));
    const skip = selected.size - targets.length;
    if (targets.length === 0) { toast('선택한 단어는 이미 모두 만들어져 있어요.'); return; }
    const ok = await ask(
      `${targets.length}개 단어의 확장 정보를 만들까요?`, '만들기',
      `콜로케이션·동의어·파생어·예문을 만들어 저장해요.${skip ? ` 이미 만든 ${skip}개는 건너뛰어요.` : ''} 처음 보는 단어만 AI 크레딧을 써요 (최대 ${targets.length}회).`, false,
    );
    if (!ok) return;

    stopEnrichRef.current = false; setStopping(false);
    setBulkEnriching({ done: 0, total: targets.length });
    for (let i = 0; i < targets.length; i++) {
      if (stopEnrichRef.current) break; // 다시 눌러 멈춤 — 여기까지 만든 건 이미 저장됨
      const row = targets[i];
      setEnrichingIds(prev => new Set(prev).add(row.id));
      // rate-limit(429)로 실패하면 잠깐 쉬고 재시도 → 이미 만든 건 서버가 바로 저장하므로, 최대한 많이 완료·저장되게.
      let res: { data?: Record<string, unknown> } | null = null;
      let lastErr: { context?: Response } | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data, error } = await supabase.functions.invoke('enrich-vocab', { body: { vocab_id: row.id } });
        if (!error && data?.data) { res = data; lastErr = null; break; }
        lastErr = error as { context?: Response } | null;
        const status = (lastErr?.context as Response | undefined)?.status ?? 0;
        if (status === 429 && attempt < 2) { await new Promise(r => setTimeout(r, 2000 * (attempt + 1))); continue; }
        break;
      }
      setEnrichingIds(prev => { const n = new Set(prev); n.delete(row.id); return n; });
      if (res?.data) {
        setRows(prev => prev.map(x => (x.id === row.id ? { ...x, ...res!.data, enriched: true } : x)));
        setEnrichErrs(prev => { const n = { ...prev }; delete n[row.id]; return n; });
      } else {
        let msg = '정보를 만들지 못했어요.';
        try {
          const ctx = lastErr?.context;
          if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
        } catch { /* 기본 메시지 유지 */ }
        setEnrichErrs(prev => ({ ...prev, [row.id]: msg }));
      }
      setBulkEnriching({ done: i + 1, total: targets.length });
      await new Promise(r => setTimeout(r, 250)); // 호출 간 간격(rate-limit 완화)
    }
    setBulkEnriching(null); setStopping(false); stopEnrichRef.current = false;
  }

  // ── 집계(counts) 기반 파생값 — 단어 전량 없이 폴더별 집계로 계산 ──
  const cTotal = (key: string) => counts.get(key)?.total ?? 0;
  // active(또는 키)의 트리 합(하위 폴더 포함). pick으로 total/known/due/noKo 중 고름.
  const aggregate = (key: 'all' | typeof NONE | string, pick: (c: VocabCounts) => number): number => {
    if (key === 'all') {
      // '전체'는 숨긴 폴더만 빼고 모두(기출에서 가져온 학교 폴더 포함) + 미분류.
      let s = counts.get(NONE) ? pick(counts.get(NONE)!) : 0;
      for (const [fid, c] of counts) if (fid !== NONE && !hiddenTree.has(fid)) s += pick(c);
      return s;
    }
    if (key === WRONG) { let s = 0; for (const c of counts.values()) s += pick(c); return s; } // 전역(기출/숨김 포함)
    if (key === NONE) return counts.get(NONE) ? pick(counts.get(NONE)!) : 0;
    let s = 0; for (const id of folderTree(key)) { const c = counts.get(id); if (c) s += pick(c); } return s;
  };
  // 폴더 카운트(단어 수) — 하위(내부) 폴더까지 포함.
  const countIn = (key: 'all' | typeof NONE | string) =>
    key === WRONG ? aggregate(WRONG, c => c.wrong) : aggregate(key, c => c.total);
  // 전체 단어가 하나라도 있는지(빈 상태 판단) — 모든 폴더 total 합(기출/숨김 포함).
  const totalAll = (() => { let s = 0; for (const c of counts.values()) s += c.total; return s; })();

  const activeIds = typeof active === 'string' && active !== 'all' && active !== NONE && active !== WRONG ? new Set(folderTree(active)) : null;
  const inFolder = rows.filter(r =>
    active === 'all' ? !(r.folder_id && hiddenTree.has(r.folder_id))
      : active === WRONG ? (r.wrong_count > 0 && !r.learned)
        : active === NONE ? !r.folder_id
          : !!(r.folder_id && activeIds!.has(r.folder_id)));
  // 세트 화면 낱말카드는 아직 못 외운 첫 단어에서 시작해요
  useEffect(() => {
    if (loading) return;
    const ws = inFolder;
    const i = ws.findIndex(r => !r.learned);
    setCardIdx(i < 0 ? 0 : i); setCardFlip(false);
  }, [active, loading, forceSet]); // eslint-disable-line react-hooks/exhaustive-deps

  // rows = '지금 보는 세트 화면'의 단어 전체 (지연 로딩). Day 목록 등 리스트 화면이면 비운다.
  //  · 리스트 판정은 render 의 kidFolders/isList 와 동일하게 계산한다(책꽂이에 보이는 하위 폴더가 있으면 리스트).
  useEffect(() => {
    if (loading || collapsed) return; // 허브에서 숨겨진 동안엔 세트 단어를 받지 않음(열 때만)
    const standalone = !onBack;
    const isRealF = typeof active === 'string' && active !== 'all' && active !== NONE && active !== WRONG;
    const kidCount = isRealF
      ? childrenOf(active as string).filter(f => !isHidden(f.id)).length
      : (standalone && active === 'all'
          ? topFolders.filter(f => !isHidden(f.id) && f.id !== examShelf?.id).length + (countIn(NONE) > 0 ? 1 : 0) + (examShelf ? 1 : 0)
          : 0);
    const listScreen = kidCount > 0 && !forceSet;
    if (listScreen) { setRows([]); setRowsLoading(false); return; }
    // 폴더를 열 때의 짧은 전이(active가 아직 안 바뀐 순간)에 '전체'를 받는 낭비를 막으려 살짝 지연.
    let cancelled = false;
    setRowsLoading(true);
    const t = window.setTimeout(() => {
      fetchViewRows(active)
        .then(r => { if (!cancelled) { setRows(r); setRowsLoading(false); } })
        .catch(() => { if (!cancelled) { setRows([]); setRowsLoading(false); } });
    }, 60);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [active, forceSet, folders, hidden, loading, collapsed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Day 목록 검색: 입력하면 현재 뷰 안에서 서버 검색(en·ko). 비면 비운다.
  useEffect(() => {
    const term = q.trim();
    if (!term) { setSearchHits([]); return; }
    let cancelled = false;
    const t = window.setTimeout(() => {
      fetchSearchHits(active, term).then(r => { if (!cancelled) setSearchHits(r); }).catch(() => { if (!cancelled) setSearchHits([]); });
    }, 200);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [q, active, folders, hidden]); // eslint-disable-line react-hooks/exhaustive-deps

  if (collapsed) return null;
  if (viewQuiz) {
    return <PastQuizView session={viewQuiz} onExit={() => setViewQuiz(null)} />;
  }
  if (quiz) {
    return <QuizView words={quiz.words} shuffle={quiz.shuffle} mode={quiz.mode} answer={quiz.answer} onExit={() => { setQuiz(null); loadPastQuizzes(); refreshCounts(); refreshView(); }} record={quizAnswer} />;
  }
  if (setupOpen) {
    return (
      <QuizSetup
        counts={counts}
        folders={folders}
        initialActive={subTab ?? active}
        picked={rows.filter(r => selected.has(r.id))}
        loadWords={fetchWordsForQuiz}
        onCancel={() => setSetupOpen(false)}
        onStart={async (words, shuffle, mode) => { setSetupOpen(false); if (mode === 'example') { await openExampleQuiz(words, shuffle); return; } await startQuizSession(words); setQuiz({ words, shuffle, mode, answer: 'flip' }); }}
      />
    );
  }

  // ── 화면 계산 ──
  const standalone = !onBack; // 허브 없이 단독으로 쓰일 때(멘토 화면): 맨 위에서 뒤로가기 대신 폴더 탭으로 이동
  const isReal = typeof active === 'string' && active !== 'all' && active !== NONE && active !== WRONG;
  const activeFolder = isReal ? folders.find(f => f.id === active) : undefined;
  const isExamShelf = !!activeFolder && activeFolder.id === examShelf?.id;
  const activeShared = !!activeFolder && !mine(activeFolder.user_id);
  const displayName = (f: Folder) => (f.id === examShelf?.id ? '가져온 기출' : f.name);
  const title = active === 'all' ? '전체 단어' : active === NONE ? '미분류' : active === WRONG ? '모르는 단어' : activeFolder ? displayName(activeFolder) : '폴더';
  const dueCount = aggregate(active, c => c.due); // 오늘 복습(내 단어) — 집계 기반
  const showBack = !standalone || active !== 'all';
  const stickyBase = onBack ? 'sticky bottom-[calc(68px+env(safe-area-inset-bottom))]' : 'sticky bottom-3';
  const stickyCls = `${stickyBase} mt-4`;

  function resetSelect() { setSelected(new Set()); }
  function goBack() {
    resetSelect();
    if (forceSet && kidFolders.length > 0) { setForceSet(false); return; }
    if (activeFolder?.parent_id && !(onBack && activeFolder.parent_id === examShelf?.id)) { selectFolder(activeFolder.parent_id); return; }
    if (standalone) { if (active !== 'all') selectFolder('all'); return; }
    onBack?.();
  }
  function exitEdit() {
    setEditing(false); setSelFolders(new Set()); setSheet(null);
    if (editFromHub.current) { editFromHub.current = false; onBack?.(); }
  }

  // ── 하위 폴더(Day) 목록 · 세트 화면 계산 ──
  const kidFolders: { id: string; name: string }[] = isReal
    ? childrenOf(active).filter(f => !isHidden(f.id)).map(f => ({ id: f.id, name: displayName(f) }))
    : (standalone && active === 'all'
      ? [...topFolders.filter(f => !isHidden(f.id) && f.id !== examShelf?.id).map(f => ({ id: f.id, name: f.name })),
        ...(countIn(NONE) > 0 ? [{ id: NONE, name: '미분류' }] : []),
        ...(examShelf ? [{ id: examShelf.id, name: '가져온 기출' }] : [])]
      : []);
  const labelFor = (id: string) => { const cs = childrenOf(id).filter(c => !isHidden(c.id)); return cs.filter(c => /^day/i.test(c.name.trim())).length * 2 > cs.length ? 'Day' : '폴더'; };
  const kidLabel = kidFolders.filter(k => /^day/i.test(k.name.trim())).length * 2 > kidFolders.length ? 'Day' : '폴더';
  const isList = kidFolders.length > 0 && !forceSet;
  type Kid = { id: string; name: string; n: number; known: number; subs: number; recent: string };
  const kids: Kid[] = isList ? kidFolders.map(k => {
    // 집계(counts) 기반: n=total 합, known=known 합, recent=lastCreated 최댓값 (하위 폴더까지)
    if (k.id === NONE) { const c = counts.get(NONE); return { id: k.id, name: k.name, n: c?.total ?? 0, known: c?.known ?? 0, subs: 0, recent: c?.lastCreated ?? '' }; }
    let n = 0, known = 0, recent = '';
    for (const id of folderTree(k.id)) { const c = counts.get(id); if (!c) continue; n += c.total; known += c.known; if ((c.lastCreated || '') > recent) recent = c.lastCreated || ''; }
    return { id: k.id, name: k.name, n, known, subs: childrenOf(k.id).filter(c => !isHidden(c.id)).length, recent };
  }) : [];
  const numOf = (s: string) => { const m = s.match(/\d+/); return m ? parseInt(m[0], 10) : null; };
  const byName = (a: Kid, b: Kid) => a.name.localeCompare(b.name, 'ko', { numeric: true });
  const qq = q.trim().toLowerCase();
  const shownKids = kids.filter(k => !qq || k.name.toLowerCase().includes(qq)).sort(
    kidSort === 'num' ? (a, b) => { const na = numOf(a.name), nb = numOf(b.name); if (na !== null && nb !== null && na !== nb) return na - nb; if (na !== null && nb === null) return -1; if (na === null && nb !== null) return 1; return byName(a, b); }
      : kidSort === 'name' ? byName
        : (a, b) => b.recent.localeCompare(a.recent) || byName(a, b));
  const wordHits = qq ? searchHits : []; // Day 목록 단어 검색은 서버에서(현재 뷰 안)
  const knownTotal = active === WRONG ? 0 : aggregate(active, c => c.known); // 외운 단어 수 — 집계 기반
  const parentFolder = activeFolder?.parent_id ? folders.find(f => f.id === activeFolder.parent_id) : undefined;

  // 세트 화면 단어
  const deck = inFolder;
  // 체크한 단어가 있으면 시험(낱말카드 · 예문퀴즈)은 그 단어들만, 없으면 이 세트 전체로 봐요.
  const checkedWords = selected.size ? deck.filter(r => selected.has(r.id)) : [];
  const quizDeck = checkedWords.length ? checkedWords : deck;
  const unknownAll = deck.filter(r => !r.learned);
  const knownAll = deck.filter(r => r.learned);
  const dueBase = (r: VocabRow) => r.reviewed_at || r.created_at || '';
  const unknownSorted = wsort === 'orig' ? unknownAll : [...unknownAll].sort(wsort === 'abc' ? (a, b) => a.en.localeCompare(b.en) : (a, b) => dueBase(a).localeCompare(dueBase(b)));
  const viewWords = deck;
  const ci = Math.min(cardIdx, Math.max(0, deck.length - 1));
  const cardWord = deck[ci];
  // 뜻이 빈 내 단어 수 — 집계 기반(모르는단어 뷰는 집계에 없어 현재 세트에서 직접 셈)
  const emptyKoCount = active === WRONG ? viewWords.filter(r => mine(r.user_id) && !(r.ko && r.ko.trim())).length : aggregate(active, c => c.noKo);
  const WSORT_LABEL = { orig: '원래 순서', abc: '가나다순', due: '복습 빠른 순' } as const;
  const KSORT_LABEL = { num: '번호순', name: '이름순', recent: '최근 추가순' } as const;
  async function launchQuiz(words: VocabRow[], shuffle: boolean, mode: 'meaning' | 'example', answer: QuizAnswer = 'flip') {
    if (!words.length) { toast('시험 볼 단어가 없어요.'); return; }
    await startQuizSession(words); setQuiz({ words, shuffle, mode, answer });
  }
  // 예문퀴즈: 예문이 있는 단어로만 봐요. 예문 없는 단어가 있으면 바로 시작하지 않고 '만들고 시작 / 있는 것만' 시트를 띄워요.
  //  (예전에는 예문 없는 단어가 그냥 단어 카드로 나와서 예문퀴즈가 아니라 낱말카드처럼 보였어요)
  function hasExample(r: VocabRow) { return !!(r.example && splitExample(r.example).en); }
  async function openExampleQuiz(words: VocabRow[], shuffle: boolean) {
    if (!words.length) { toast('시험 볼 단어가 없어요.'); return; }
    if (words.every(hasExample)) { await launchQuiz(words, shuffle, 'example'); return; }
    setExPrep({ words, shuffle }); setSheet('example');
  }
  async function makeExamplesAndStart() {
    if (!exPrep || exMaking) return;
    const { words, shuffle } = exPrep;
    const targets = words.filter(r => !hasExample(r) && mine(r.user_id));
    const got = new Map<string, Partial<VocabRow>>();
    setExMaking({ done: 0, total: targets.length });
    for (let i = 0; i < targets.length; i++) {
      const row = targets[i];
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const { data, error } = await supabase.functions.invoke('enrich-vocab', { body: { vocab_id: row.id } });
          if (!error && data?.data) { got.set(row.id, { ...(data.data as Partial<VocabRow>), enriched: true }); break; }
          const status = ((error as { context?: Response } | null)?.context as Response | undefined)?.status ?? 0;
          if (status === 429 && attempt < 2) { await new Promise(r => setTimeout(r, 2000 * (attempt + 1))); continue; }
          break;
        }
      } catch { /* 이 단어는 건너뛰어요 */ }
      setExMaking({ done: i + 1, total: targets.length });
    }
    if (got.size) setRows(prev => prev.map(x => (got.has(x.id) ? ({ ...x, ...got.get(x.id) } as VocabRow) : x)));
    const ready = words.map(r => (got.has(r.id) ? ({ ...r, ...got.get(r.id) } as VocabRow) : r)).filter(hasExample);
    setExMaking(null); setSheet(null); setExPrep(null);
    if (!ready.length) { toast('예문을 만들지 못했어요. 잠시 뒤 다시 해 주세요.'); return; }
    if (ready.length < words.length) toast(`예문이 있는 ${ready.length}단어로 시작해요.`);
    await launchQuiz(ready, shuffle, 'example');
  }
  function startCards() {
    try { localStorage.setItem('kk_card_answer', cardAnswer); localStorage.setItem('kk_card_shuffle', cardShuffle ? '1' : '0'); } catch { /* ignore */ }
    setSheet(null);
    launchQuiz(quizDeck, cardShuffle, 'meaning', cardAnswer);
  }
  const moveCard = (d: number) => { if (!deck.length) return; setCardIdx(Math.max(0, Math.min(deck.length - 1, ci + d))); setCardFlip(false); };

  // 단어를 넣을 폴더 이름 (하위폴더 탭을 골랐으면 그 폴더)
  const addFolder = (() => {
    const id = addTarget;
    const f = typeof id === 'string' && id !== 'all' && id !== NONE && id !== WRONG ? folders.find(x => x.id === id && canAddTo(x.user_id)) : undefined;
    return f ? displayName(f) : '미분류';
  })();

  // 폴더 이동 대상(들여쓴 트리)
  function treeTargets(filter: (f: Folder) => boolean, blocked?: Set<string>): Target[] {
    const out: Target[] = [];
    const walk = (pid: string | null, d: number) => {
      folders.filter(f => (f.parent_id ?? null) === pid && !isHidden(f.id)).sort(byOrder).forEach(f => {
        if (blocked?.has(f.id)) return;
        const ok = filter(f);
        if (ok) out.push({ id: f.id, label: displayName(f), depth: d, shared: !mine(f.user_id) });
        walk(f.id, ok ? d + 1 : d);
      });
    };
    walk(null, 0);
    return out;
  }

  // 폴더 순서 끌기 (같은 상위 폴더 안의 내 폴더끼리)
  const siblingIds = (id: string) => {
    const a = folders.find(f => f.id === id);
    return folders.filter(f => (f.parent_id ?? null) === (a?.parent_id ?? null) && mine(f.user_id)).sort(byOrder).map(f => f.id);
  };
  const dragApi = {
    draggingId,
    canDrag: (id: string) => { const f = folders.find(x => x.id === id); return !!f && mine(f.user_id) && siblingIds(id).length > 1; },
    start: (e: React.PointerEvent, id: string) => {
      setDraggingId(id);
      try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* 캡처 실패해도 대부분 pointermove는 와요 */ }
    },
    move: (e: React.PointerEvent) => {
      if (!draggingId) return;
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const targetId = el?.closest('[data-fid]')?.getAttribute('data-fid') ?? null;
      if (!targetId || targetId === draggingId) return;
      const a = folders.find(f => f.id === draggingId); const b = folders.find(f => f.id === targetId);
      if (!a || !b || !mine(b.user_id) || (a.parent_id ?? null) !== (b.parent_id ?? null)) return;
      setFolders(fs => {
        const cur = fs.filter(f => (f.parent_id ?? null) === (a.parent_id ?? null) && mine(f.user_id)).sort(byOrder).map(f => f.id);
        const from = cur.indexOf(draggingId), to = cur.indexOf(targetId);
        if (from < 0 || to < 0 || from === to) return fs;
        cur.splice(from, 1); cur.splice(to, 0, draggingId);
        return fs.map(f => { const i = cur.indexOf(f.id); return i >= 0 ? { ...f, sort_order: i } : f; });
      });
    },
    end: () => { if (draggingId) persistOrder(siblingIds(draggingId)); setDraggingId(null); setDragOverId(null); },
  };
  function sortAllLevels() {
    const groups = new Map<string | null, Folder[]>();
    folders.filter(f => mine(f.user_id)).forEach(f => { const k = f.parent_id ?? null; groups.set(k, [...(groups.get(k) ?? []), f]); });
    groups.forEach(list => autoSortLevel(list, sortDir));
    setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
  }

  const confirmEl = askCfg && (
    <ConfirmDialog title={askCfg.title} desc={askCfg.desc} okLabel={askCfg.okLabel} danger={askCfg.danger} onOk={() => answer(true)} onCancel={() => answer(false)} />
  );

  // ── 폴더 편집 화면 ──
  if (editing) {
    const items: EditItem[] = [];
    const walkE = (pid: string | null, d: number) => {
      folders.filter(f => (f.parent_id ?? null) === pid && !isHidden(f.id)).sort(byOrder).forEach(f => {
        if (pid !== null && !mine(f.user_id)) return;
        items.push({ id: f.id, name: displayName(f), depth: d, shared: !mine(f.user_id), count: countIn(f.id) });
        if (mine(f.user_id)) walkE(f.id, d + 1);
      });
    };
    walkE(null, 0);
    if (countIn(NONE) > 0) items.push({ id: NONE, name: '미분류', depth: 0, shared: false, count: countIn(NONE), none: true });
    return (
      <>
        <FolderEditView items={items} selected={selFolders} onToggle={toggleSelFolder} onCreate={n => { createFolder(n, null); }}
          sortDir={sortDir} onSort={sortAllLevels} drag={dragApi} hiddenCount={hiddenTopFolders.length} onShowHidden={() => setSheet('hidden')}
          onBack={exitEdit} onDone={exitEdit} onMove={() => setSheet('moveFolders')} onDelete={deleteSelectedFolders}
          stickyClass={stickyCls} hideTopBar={!standalone} />
        {sheet === 'moveFolders' && (
          <TargetSheet title="다른 폴더로 옮기기" sub={`${selFolders.size}개를 옮길 곳을 골라 주세요`}
            targets={treeTargets(f => mine(f.user_id), new Set([...selFolders].flatMap(id => folderTree(id))))}
            topOptions={[{ id: '__top__', label: '최상위로 빼기' }]}
            onPick={id => { moveSelectedFolders(id === '__top__' ? null : id); setSheet(null); }} onClose={() => setSheet(null)} />
        )}
        {sheet === 'hidden' && (
          <BottomSheet title="숨긴 폴더" sub={`${hiddenTopFolders.length}개`} onClose={() => setSheet(null)}>
            {hiddenTopFolders.map((f, i) => (
              <div key={f.id}>
                {i > 0 && <Divider inset={0} />}
                <div className="flex items-center gap-3 min-h-action">
                  <Folder size={20} strokeWidth={1.8} className="shrink-0 text-primary-700" />
                  <span className="flex-1 text-section text-neutral-900 truncate">{f.name}</span>
                  <button onClick={() => { unhideFolder(f.id); if (hiddenTopFolders.length <= 1) setSheet(null); }} className="min-h-[36px] px-2 text-body font-bold text-primary-600">다시 보기</button>
                </div>
              </div>
            ))}
          </BottomSheet>
        )}
        {confirmEl}
      </>
    );
  }

  // ── 화면 ──
  const menuKind: 'mine' | 'shared' | 'virtual' = readOnly || !activeFolder || isExamShelf ? 'virtual' : activeShared ? 'shared' : 'mine';
  const metaText = isList
    ? `${countIn(active)}단어 · ${kidLabel} ${kids.length}개 · 오늘 복습 ${dueCount}`
    : `${parentFolder && parentFolder.id !== examShelf?.id ? `${displayName(parentFolder)} · ` : ''}${countIn(active)}단어 · 외운 ${knownTotal}`;
  const hbtn = 'shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-neutral-700 hover:bg-primary-100 active:bg-primary-100 transition-colors';
  const setTotal = countIn(active);
  const setPct = setTotal ? Math.round((knownTotal / setTotal) * 100) : 0;
  const sectionHead = (label: string, n: number, list: VocabRow[], right?: React.ReactNode) => {
    const all = list.length > 0 && list.every(r => selected.has(r.id));
    return (
      <div className="flex items-center mt-6 mb-2 px-0.5">
        <p className="text-body font-bold text-neutral-900">{label} <span className="text-neutral-500 font-medium">{n}</span></p>
        <div className="ml-auto flex items-center gap-3">
          {right}
          {!readOnly && (
            <button onClick={() => setSelected(prev => { const nx = new Set(prev); list.forEach(r => (all ? nx.delete(r.id) : nx.add(r.id))); return nx; })} className="min-h-[36px] px-1 text-caption font-bold text-primary-600">{all ? '전체 해제' : '전체 체크'}</button>
          )}
        </div>
      </div>
    );
  };
  const wordCard = (list: VocabRow[], key: 'unknown' | 'known') => {
    const lim = shown[key];
    return (
      <>
        <div className="rounded-card bg-paper overflow-hidden">
          {list.slice(0, lim).map((r, i) => (
            <div key={r.id}>
              {i > 0 && <Divider />}
              <WordRow row={r} shared={!mine(r.user_id)} canMark={!readOnly} selectable={!readOnly} selected={selected.has(r.id)}
                enriching={enrichingIds.has(r.id)} enrichErr={enrichErrs[r.id]} onToggleSelect={() => toggleSelect(r.id)}
                onSetKnown={learned => setKnown(r, learned)} onRemove={removeWord} />
            </div>
          ))}
        </div>
        {list.length > lim && (
          <button onClick={() => setShown(s => ({ ...s, [key]: s[key] + 50 }))} className="mt-2 w-full min-h-[40px] text-caption font-bold text-primary-600">더 보기 ({list.length - lim})</button>
        )}
      </>
    );
  };

  return (
    <div className="mt-1">
      <ScreenHeader hideTopBar={!standalone}>
          <>
            <div className="flex items-center gap-2">
              {showBack && <button onClick={goBack} aria-label="뒤로" className="-ml-2 w-10 h-10 shrink-0 flex items-center justify-center text-neutral-900"><ChevronLeft size={22} /></button>}
              <h2 className={`flex-1 min-w-0 truncate text-screen font-bold text-neutral-900 tracking-[-0.01em] ${showBack ? '-ml-2' : ''}`}>{title}</h2>
              <div className="-mr-2 flex items-center">
                {!readOnly && <button onClick={() => setSheet('add')} aria-label="단어 추가" className={hbtn}><Plus size={22} /></button>}
                <button onClick={() => setSheet('menu')} aria-label="폴더 메뉴" className={hbtn}><MoreHorizontal size={22} /></button>
              </div>
            </div>
            <p className={`text-caption text-neutral-500 mt-0.5 ${showBack ? 'pl-8' : ''}`}>{metaText}</p>
            {!isList && setTotal > 0 && (
              <div className={`mt-2.5 flex items-center gap-2.5 ${showBack ? 'pl-8' : ''}`} aria-label={`외운 단어 ${knownTotal}개 / ${setTotal}개`}>
                <span className="h-1.5 flex-1 max-w-[200px] rounded-full bg-primary-200 overflow-hidden"><span className="block h-full rounded-full bg-primary-600 transition-[width] duration-500" style={{ width: `${setPct}%` }} /></span>
                <span className="text-micro font-bold text-primary-700">{setPct}%</span>
              </div>
            )}
            {activeFolder?.mentor_note && (
              <p className={`flex items-start gap-1.5 mt-1.5 text-caption text-neutral-600 leading-relaxed ${showBack ? 'pl-8' : ''}`}>
                <MessageCircle size={13} className="shrink-0 mt-[3px] text-primary-600" /><span className="whitespace-pre-wrap break-words">{activeFolder.mentor_note}</span>
              </p>
            )}
          </>
      </ScreenHeader>

      {loading ? (
        <div className="mt-4"><LoadingCards /></div>
      ) : loadErr ? (
        <div className="text-center py-8">
          <p className="text-caption text-danger mb-2">단어를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</p>
          <button onClick={() => loadAll({ current: false })} className="min-h-[36px] text-caption font-bold text-white bg-primary-600 rounded-control px-4">다시 시도</button>
        </div>
      ) : isList ? (
        /* ── Day 목록 ── */
        <div>
          <div className="mt-4 flex items-center gap-2 rounded-control bg-paper px-4 min-h-[46px]">
            <Search size={18} className="shrink-0 text-neutral-500" />
            <input aria-label={`${kidLabel}나 단어 찾기`} value={q} onChange={e => setQ(e.target.value)} placeholder={`${kidLabel}나 단어 찾기`} className="flex-1 min-w-0 bg-transparent outline-none text-section text-neutral-900 placeholder:text-[#b8b1c8]" />
            {q && <button onClick={() => setQ('')} aria-label="지우기" className="shrink-0 -mr-2 w-9 h-9 flex items-center justify-center text-neutral-500"><X size={16} /></button>}
          </div>

          {wordHits.length > 0 && (
            <>
              <p className="mt-5 mb-2 px-0.5 text-body font-bold text-neutral-900">단어 <span className="text-neutral-500 font-medium">{wordHits.length}</span></p>
              <div className="rounded-card bg-paper overflow-hidden">
                {wordHits.map((r, i) => (
                  <div key={r.id}>
                    {i > 0 && <Divider />}
                    <button onClick={() => selectFolder(r.folder_id || NONE)} className="w-full text-left px-4 py-3 min-h-[56px]">
                      <span className="flex items-baseline gap-2 min-w-0"><span className="text-section font-bold text-neutral-900 truncate">{r.en}</span>{r.ko && <span className="text-caption text-neutral-600 truncate">{r.ko}</span>}</span>
                      <span className="block text-micro text-neutral-500 mt-0.5">{r.folder_id ? (folders.find(f => f.id === r.folder_id)?.name ?? '') : '미분류'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {!qq && (
            <button onClick={() => setForceSet(true)} className="mt-4 w-full rounded-card bg-paper px-4 py-3.5 flex items-center gap-3.5 text-left">
              <span className="shrink-0 w-10 h-10 rounded-control bg-primary-600 flex items-center justify-center"><GraduationCap size={22} className="text-white" /></span>
              <span className="flex-1 min-w-0">
                <span className="block text-section font-bold text-neutral-900">전체 단어로 공부하기</span>
                <span className="block text-caption text-neutral-500 mt-0.5">{countIn(active)}단어 · 외운 {knownTotal}</span>
              </span>
              <ChevronRight size={18} className="shrink-0 text-neutral-500" />
            </button>
          )}

          <div className="flex items-center mt-6 mb-2 px-0.5">
            <p className="text-body font-bold text-neutral-900">{kidLabel} <span className="text-neutral-500 font-medium">{shownKids.length}</span></p>
            <button onClick={() => setKidSort(s => (s === 'num' ? 'name' : s === 'name' ? 'recent' : 'num'))} className="ml-auto min-h-[36px] px-1 inline-flex items-center gap-0.5 text-caption font-bold text-primary-600">{KSORT_LABEL[kidSort]} <ChevronDown size={14} /></button>
          </div>
          <div className="rounded-card bg-paper overflow-hidden">
            {shownKids.length === 0 && <p className="py-8 text-center text-body text-neutral-500">{qq ? '찾는 이름이 없어요' : '아직 없어요'}</p>}
            {shownKids.map((k, i) => (
              <div key={k.id}>
                {i > 0 && <Divider />}
                <button onClick={() => selectFolder(k.id)} className="w-full text-left px-4 py-3.5 min-h-[68px] flex items-center gap-3">
                  <span className="flex-1 min-w-0">
                    <span className="block text-section font-bold text-neutral-900 truncate">{k.name}</span>
                    <span className="block text-caption text-neutral-500 mt-0.5">{k.subs > 0 ? `${labelFor(k.id)} ${k.subs}개 · ` : ''}{k.n}단어 · 외운 {k.known}</span>
                    <span className="block mt-2 h-1 w-[120px] rounded-full bg-primary-200 overflow-hidden"><span className="block h-full rounded-full bg-primary-600" style={{ width: `${k.n ? Math.round((k.known / k.n) * 100) : 0}%` }} /></span>
                  </span>
                  {k.n > 0 && k.known === k.n && <span className="shrink-0 text-micro font-bold text-primary-600">완료</span>}
                  <ChevronRight size={18} className="shrink-0 text-neutral-500" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : rowsLoading && deck.length === 0 ? (
        <div className="mt-4"><LoadingCards /></div>
      ) : deck.length === 0 ? (
        <div className="mt-4"><EmptyState title={totalAll === 0 ? '아직 단어가 없어요' : '이 폴더엔 단어가 없어요'} desc={readOnly ? undefined : '위의 + 버튼으로 단어를 넣어 보세요.'} /></div>
      ) : (
        /* ── 세트 ── */
        <div>
          {deck.length > 0 && (
            <div className="mt-4 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {([
                  { icon: <Layers size={22} />, t: '낱말카드', s: checkedWords.length ? `체크한 ${checkedWords.length}단어로` : '입력·말로 맞히기', go: () => setSheet('card') },
                  { icon: <Quote size={20} />, t: '예문퀴즈', s: checkedWords.length ? `체크한 ${checkedWords.length}단어로` : '예문으로 맞히기', go: () => openExampleQuiz(quizDeck, cardShuffle) },
                ]).map(t => (
                  <button key={t.t} onClick={t.go} className="flex min-h-[112px] flex-col items-start gap-2.5 rounded-card bg-paper p-4 text-left shadow-card transition-colors active:bg-primary-50">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-100 text-primary-700" aria-hidden="true">{t.icon}</span>
                    <span className="block">
                      <span className="block text-section font-bold text-neutral-900">{t.t}</span>
                      <span className="block mt-0.5 text-caption leading-snug text-neutral-500">{t.s}</span>
                    </span>
                  </button>
                ))}
              </div>
              {!readOnly && !checkedWords.length && (
                <p className="px-0.5 text-caption text-neutral-500">단어 앞 네모를 체크하면 그 단어로만 시험 볼 수 있어요.</p>
              )}
            </div>
          )}

          {!readOnly && emptyKoCount > 0 && (
            <div className="mt-5 flex items-center gap-2 rounded-control bg-primary-200/55 px-4 py-3">
              <p className="flex-1 text-body font-bold text-neutral-900">뜻이 빈 단어 {emptyKoCount}개</p>
              <button onClick={fillMissingKo} disabled={!!fillingKo} className="min-h-[36px] px-1 text-body font-bold text-primary-600 disabled:opacity-70">
                {fillingKo ? <span className="inline-flex items-center gap-1.5"><Loader2 size={14} className="animate-spin" /> 채우는 중…{fillingKo.remaining > 0 ? ` 남은 ${fillingKo.remaining}` : ''}</span> : 'AI로 채우기'}
              </button>
            </div>
          )}

          {unknownAll.length > 0 && (
            <>
              {sectionHead('외우는 중', unknownAll.length, unknownAll,
                unknownAll.length > 1 ? <button onClick={() => setWsort(s => (s === 'orig' ? 'abc' : s === 'abc' ? 'due' : 'orig'))} className="min-h-[36px] px-1 inline-flex items-center gap-0.5 text-caption font-bold text-primary-600">{WSORT_LABEL[wsort]} <ChevronDown size={14} /></button> : null)}
              {wordCard(unknownSorted, 'unknown')}
            </>
          )}
          {knownAll.length > 0 && (
            <>
              {sectionHead('외운 단어', knownAll.length, knownAll)}
              {wordCard(knownAll, 'known')}
            </>
          )}
        </div>
      )}

      {/* 체크한 단어가 있을 때 아래 바: 시험(낱말카드 · 예문퀴즈) · 옮기기 · 이것도 알자 · 삭제 */}
      {checkedWords.length > 0 && !isList && !readOnly && (
        <div className={`${stickyCls} z-20`}>
          <div className="rounded-[22px] bg-paper shadow-[0_4px_20px_rgba(75,44,131,0.14)] px-1.5 pt-1.5 pb-1">
          <div className="flex items-center px-3 min-h-[32px]">
            <p className="text-caption font-bold text-neutral-900" aria-live="polite">{checkedWords.length}단어 체크함</p>
            <button onClick={resetSelect} className="ml-auto min-h-[32px] px-1 text-caption font-bold text-primary-600">체크 해제</button>
          </div>
          <div className="grid grid-cols-5">
            {([
              { key: 'card', icon: <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-600 text-white"><Layers size={19} /></span>, label: '낱말카드', color: '#4b2c83', onClick: () => setSheet('card') },
              { key: 'example', icon: <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-600 text-white"><Quote size={17} /></span>, label: '예문퀴즈', color: '#4b2c83', onClick: () => openExampleQuiz(checkedWords, cardShuffle) },
              { key: 'move', icon: <span className="flex h-9 w-9 items-center justify-center"><FolderInput size={22} /></span>, label: '옮기기', color: '#4b2c83', onClick: () => setSheet('moveWords') },
              { key: 'enrich', icon: <span className="flex h-9 w-9 items-center justify-center">{bulkEnriching ? (stopping ? <Loader2 size={22} className="animate-spin" /> : <X size={22} />) : <Sparkles size={22} />}</span>, label: bulkEnriching ? (stopping ? '멈추는 중' : `멈추기 ${bulkEnriching.done}/${bulkEnriching.total}`) : '이것도 알자', color: '#4b2c83', disabled: stopping, onClick: () => { if (bulkEnriching) { setStopping(true); stopEnrichRef.current = true; } else enrichSelected(); } },
              { key: 'del', icon: <span className="flex h-9 w-9 items-center justify-center"><Trash2 size={22} /></span>, label: '삭제', color: '#d65454', onClick: () => { if (!checkedWords.some(r => mine(r.user_id))) { toast('멘토가 공유한 단어는 삭제할 수 없어요.'); return; } deleteSelectedWords(); } },
            ]).map(b => (
              <button key={b.key} onClick={b.onClick} disabled={b.disabled} className="flex flex-col items-center justify-center gap-0.5 min-h-[60px] disabled:opacity-60" style={{ color: b.color }}>
                {b.icon}<span className="text-micro font-bold whitespace-nowrap">{b.label}</span>
              </button>
            ))}
          </div>
          </div>
        </div>
      )}

      {/* 낱말카드 시트: 답하는 방법 고르기 */}
      {sheet === 'card' && (
        <BottomSheet title="낱말카드" sub={`${checkedWords.length ? '체크한 ' : ''}${quizDeck.length}단어 · 어떻게 답할까요?`} onClose={() => setSheet(null)}>
          <div className="space-y-2" role="radiogroup" aria-label="답하는 방법">
            {([
              { k: 'type', icon: <Keyboard size={22} />, t: '입력해서 답하기', s: '뜻을 직접 써서 맞혀요' },
              { k: 'voice', icon: <Mic size={22} />, t: '말로 답하기', s: '뜻을 소리 내어 말하면 알아들어요' },
            ] as const).map(o => (
              <button key={o.k} role="radio" aria-checked={cardAnswer === o.k} onClick={() => setCardAnswer(o.k)}
                className={`flex w-full items-center gap-3 rounded-control border-[1.5px] px-4 py-3 text-left transition-colors ${cardAnswer === o.k ? 'border-primary-600 bg-primary-50' : 'border-line bg-paper'}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${cardAnswer === o.k ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-700'}`} aria-hidden="true">{o.icon}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-body font-bold text-neutral-900">{o.t}</span>
                  <span className="block text-caption text-neutral-600">{o.s}</span>
                </span>
                <span className={`h-5 w-5 shrink-0 rounded-full border-2 ${cardAnswer === o.k ? 'border-primary-600 bg-primary-600 shadow-[inset_0_0_0_3px_white]' : 'border-neutral-300'}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          <button role="switch" aria-checked={cardShuffle} onClick={() => setCardShuffle(v => !v)} className="mt-2 flex w-full items-center justify-between px-1 text-left">
            <span className="text-body font-bold text-neutral-800">순서 섞기</span>
            <span className={`relative h-7 w-12 rounded-pill transition-colors ${cardShuffle ? 'bg-primary-600' : 'bg-neutral-300'}`} aria-hidden="true">
              <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left] ${cardShuffle ? 'left-6' : 'left-1'}`} />
            </span>
          </button>
          <AppButton className="mt-3" onClick={startCards}>시작하기 · {quizDeck.length}단어</AppButton>
        </BottomSheet>
      )}

      {/* 예문퀴즈 시트: 예문 없는 단어가 있을 때 */}
      {sheet === 'example' && exPrep && (() => {
        const withEx = exPrep.words.filter(hasExample).length;
        const canMake = exPrep.words.filter(r => !hasExample(r) && mine(r.user_id)).length;
        const missing = exPrep.words.length - withEx;
        return (
          <BottomSheet title="예문퀴즈" sub={withEx ? `${exPrep.words.length}단어 중 ${missing}단어는 아직 예문이 없어요.` : '이 단어들은 아직 예문이 없어요.'} onClose={() => { if (!exMaking) { setSheet(null); setExPrep(null); } }}>
            <div className="space-y-2">
              {canMake > 0 && (
                <AppButton busy={!!exMaking} onClick={makeExamplesAndStart}>
                  {exMaking ? `예문 만드는 중 ${exMaking.done}/${exMaking.total}` : `예문 만들고 시작 · ${withEx + canMake}단어`}
                </AppButton>
              )}
              {withEx > 0 && (
                <AppButton variant="secondary" className="w-full" disabled={!!exMaking}
                  onClick={() => { const w = exPrep.words.filter(hasExample); const sh = exPrep.shuffle; setSheet(null); setExPrep(null); launchQuiz(w, sh, 'example'); }}>
                  예문 있는 {withEx}단어만 시작
                </AppButton>
              )}
              {canMake === 0 && withEx === 0 && (
                <p className="rounded-control bg-neutral-50 px-4 py-3 text-caption text-neutral-700">멘토가 공유한 단어는 예문을 만들 수 없어요. 낱말카드로 공부해 보세요.</p>
              )}
            </div>
            {canMake > 0 && <p className="mt-3 text-micro text-neutral-500">AI가 편입 수준 예문을 만들어 단어에 저장해요. 한 번 만든 예문은 다음부터 바로 나와요.</p>}
          </BottomSheet>
        );
      })()}

      {/* 단어 추가 시트 */}
      {sheet === 'add' && !readOnly && (
        <AddWordsSheet
          folderLabel={addFolder} onClose={() => setSheet(null)}
          wordsText={wordsText} setWordsText={setWordsText} parsedCount={parseVocab(wordsText).length} saving={savingWords} onAdd={addWords}
          importing={importing} onFile={importFile}
          examSchools={examSchools} pickSchool={pickSchool} setPickSchool={setPickSchool} pickYear={pickYear} setPickYear={setPickYear}
          yearsOf={yearsOf} tracksOf={tracksOf} onImportExam={(sk, label, yr, tr) => importSchool(sk, label, yr, tr)}
          mentorGroups={isMentorViewer ? mentorGroups : undefined} regGroups={regGroups} toggleRegGroup={toggleRegGroup}
        />
      )}

      {/* 선택한 단어 옮기기 시트 */}
      {sheet === 'moveWords' && (
        <TargetSheet title="단어 옮기기" sub={`${selected.size}개를 옮길 곳을 골라 주세요`}
          targets={treeTargets(f => canAddTo(f.user_id))}
          topOptions={[{ id: NONE, label: '미분류' }]}
          onPick={async id => { setSheet(null); await assignMany(id === NONE ? null : id); }}
          onNewFolder={async name => { setSheet(null); await bulkToNewFolder(name); }}
          onClose={() => setSheet(null)} />
      )}

      {/* ⋯ 폴더 메뉴 */}
      {sheet === 'menu' && (
        <FolderMenuSheet
          name={title}
          meta={menuKind === 'mine' && childrenOf(active).length > 0 ? `${countIn(active)}단어 · ${kidLabel === 'Day' ? 'Day' : '하위 폴더'} ${childrenOf(active).length}개` : `${countIn(active)}단어`}
          kind={menuKind} isMentor={isMentorViewer} note={activeFolder?.mentor_note}
          quizzes={pastQuizzes}
          moveTargets={activeFolder ? treeTargets(f => mine(f.user_id), new Set(folderTree(activeFolder.id))) : []}
          canMoveTop={!!activeFolder?.parent_id}
          onRename={v => { if (activeFolder) renameFolder(activeFolder.id, v); setSheet(null); }}
          onCreateSub={async v => { if (activeFolder) await createFolder(v, activeFolder.id); setSheet(null); }}
          onMove={async parent => { if (activeFolder) await moveFolder(activeFolder.id, parent); setSheet(null); goBack(); }}
          onOpenQuiz={q => { setSheet(null); setViewQuiz(q); }}
          onDelete={async () => { if (!activeFolder) return; setSheet(null); if (await deleteFolder(activeFolder.id)) goBack(); }}
          onHide={() => { if (activeFolder) { hideFolder(activeFolder.id); setSheet(null); goBack(); } }}
          onSaveNote={v => { if (activeFolder) saveMentorNote(activeFolder.id, v); setSheet(null); }}
          subLabel={isList && kidLabel === 'Day' ? 'Day 추가' : '하위 폴더 추가'}
          onEditFolders={standalone && !readOnly ? () => { setSheet(null); editFromHub.current = false; setEditing(true); } : undefined}
          onClose={() => setSheet(null)}
        />
      )}
      {confirmEl}
    </div>
  );
}

function QuizSetup({ counts, folders, initialActive, picked = [], loadWords, onCancel, onStart }: {
  counts: Map<string, VocabCounts>;
  folders: Folder[];
  initialActive: 'all' | string;
  picked?: VocabRow[]; // 단어 목록에서 '선택' 체크한 단어
  loadWords: (keys: string[]) => Promise<VocabRow[]>; // 고른 폴더(키)의 단어를 서버에서 가져옴
  onCancel: () => void;
  onStart: (words: VocabRow[], shuffle: boolean, mode: 'meaning' | 'example') => void;
}) {
  // 폴더 트리 헬퍼 (폴더 + 내부 폴더)
  const tree = (id: string): string[] => {
    const out = [id];
    for (let i = 0; i < out.length; i++) for (const f of folders) if (f.parent_id === out[i] && !out.includes(f.id)) out.push(f.id);
    return out;
  };
  const kids = (id: string) => folders.filter(f => f.parent_id === id);
  const tops = folders.filter(f => !f.parent_id);

  // 선택된 폴더 키 집합 (NONE = 미분류, folder.id = 폴더)
  const [pick, setPick] = useState<Set<string>>(() => {
    if (initialActive === 'all') return new Set([NONE, ...folders.map(f => f.id)]);
    return new Set(tree(initialActive)); // 부모를 시작하면 내부 Day 폴더까지
  });
  const [order, setOrder] = useState<'random' | 'seq'>('random');
  const [testMode, setTestMode] = useState<'meaning' | 'example'>('meaning');
  // 지금 폴더를 고르는 중인 단어장 (null이면 단어장 목록 단계)
  const [openBook, setOpenBook] = useState<string | null>(() => {
    if (initialActive === 'all' || initialActive === NONE) return null;
    const f = folders.find(x => x.id === initialActive);
    if (!f) return null;
    if (f.parent_id) return f.parent_id;
    return kids(f.id).length > 0 ? f.id : null;
  });

  const cntOf = (id: string) => {
    if (id === NONE) return counts.get(NONE)?.total ?? 0;
    let s = 0; for (const t of tree(id)) s += counts.get(t)?.total ?? 0;
    return s;
  };
  // 부모를 켜고 끄면 내부 폴더도 같이
  function toggle(id: string) {
    const ids = id === NONE ? [NONE] : tree(id);
    setPick(prev => { const n = new Set(prev); const on = n.has(id); ids.forEach(x => on ? n.delete(x) : n.add(x)); return n; });
    setChosen(null);
  }
  // 시험 볼 단어 고르기: 목록에서 체크한 단어로 / 단어장으로 고른 뒤 단어별로 체크 해제
  const [usePicked, setUsePicked] = useState(picked.length > 0);
  const [chosen, setChosen] = useState<Set<string> | null>(null); // null = 전부
  const [listOpen, setListOpen] = useState(true); // 프로토타입(WF57d)처럼 단어 체크리스트를 처음부터 펼쳐 둬요
  // 단어장으로 고른 경우, 고른 폴더(pick)의 단어를 서버에서 가져온다(전량 다운로드 대신).
  const [folderWords, setFolderWords] = useState<VocabRow[]>([]);
  const [loadingWords, setLoadingWords] = useState(false);
  useEffect(() => {
    if (usePicked) return;
    let cancelled = false;
    setLoadingWords(true);
    loadWords([...pick]).then(ws => { if (!cancelled) setFolderWords(ws); }).catch(() => { if (!cancelled) setFolderWords([]); }).finally(() => { if (!cancelled) setLoadingWords(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, usePicked]);
  const base = usePicked ? picked : folderWords;
  const words = chosen ? base.filter(r => chosen.has(r.id)) : base;
  const isOn = (id: string) => (chosen ? chosen.has(id) : true);
  const flip = (id: string) => setChosen(prev => { const n = new Set(prev ?? base.map(r => r.id)); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const fullyPicked = (id: string) => tree(id).every(x => pick.has(x));
  const partlyPicked = (id: string) => !fullyPicked(id) && tree(id).some(x => pick.has(x));
  const currentBook = openBook ? tops.find(f => f.id === openBook) ?? null : null;
  const currentKids = openBook ? kids(openBook) : [];

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-screen font-bold text-neutral-900">시험 설정</h2>
        <button onClick={onCancel} className="inline-flex items-center gap-1 text-caption font-bold text-neutral-600 hover:text-neutral-600"><X size={14} /> 닫기</button>
      </div>

      <div className="bg-paper border border-line rounded-2xl p-4 space-y-4">
        {picked.length > 0 && (
          <div>
            <p className="text-micro font-bold text-neutral-600 mb-2">시험 범위</p>
            <div className="flex gap-2">
              {([[true, `고른 단어 ${picked.length}개`], [false, '단어장으로 고르기']] as const).map(([v, label]) => (
                <button key={String(v)} onClick={() => { setUsePicked(v); setChosen(null); }}
                  className={`flex-1 text-caption font-bold py-2.5 rounded-xl border transition-colors ${usePicked === v ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}>{label}</button>
              ))}
            </div>
          </div>
        )}
        {!usePicked && <div>
          <p className="text-micro font-bold text-neutral-600 mb-2">시험 볼 단어장 (여러 개 선택 가능)</p>
          {openBook === null ? (
            <div className="space-y-1.5">
              {(counts.get(NONE)?.total ?? 0) > 0 && (
                <button
                  onClick={() => toggle(NONE)}
                  className={`w-full flex items-center justify-between text-left text-caption font-bold px-3 py-2 rounded-xl border transition-colors ${pick.has(NONE) ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}
                >
                  <span className="inline-flex items-center gap-1"><Folder size={13} /> 미분류</span>
                  <span className="text-micro font-normal opacity-70">{cntOf(NONE)}개</span>
                </button>
              )}
              {tops.map(f => {
                const full = fullyPicked(f.id);
                const partial = partlyPicked(f.id);
                const hasKids = kids(f.id).length > 0;
                return (
                  <div key={f.id} className="flex items-center gap-1.5">
                    <button
                      onClick={() => toggle(f.id)}
                      className={`flex-1 flex items-center justify-between text-left text-caption font-bold px-3 py-2 rounded-xl border transition-colors ${full ? 'bg-primary-100 text-primary-600 border-primary-200' : partial ? 'bg-primary-50 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}
                    >
                      <span className="inline-flex items-center gap-1"><BookOpen size={13} /> {f.name}</span>
                      <span className="text-micro font-normal opacity-70">{cntOf(f.id)}개</span>
                    </button>
                    {hasKids && (
                      <button
                        onClick={() => setOpenBook(f.id)}
                        className="shrink-0 inline-flex items-center gap-0.5 text-micro font-bold text-neutral-600 border border-line rounded-xl px-2.5 py-2 hover:border-primary-400"
                      >
                        폴더 <ChevronRight size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1.5">
              <button onClick={() => setOpenBook(null)} className="inline-flex items-center gap-1 text-micro font-bold text-neutral-600 hover:text-primary-600 mb-1">
                <ChevronLeft size={13} /> 단어장 목록
              </button>
              <p className="inline-flex items-center gap-1 text-micro text-neutral-600 mb-1"><BookOpen size={12} /> {currentBook?.name} <ChevronRight size={11} className="inline" /> 폴더 선택</p>
              {currentBook && (
                <button
                  onClick={() => toggle(currentBook.id)}
                  className={`w-full flex items-center justify-between text-left text-caption font-bold px-3 py-2 rounded-xl border transition-colors ${fullyPicked(currentBook.id) ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}
                >
                  <span>전체 챕터</span>
                  <span className="text-micro font-normal opacity-70">{cntOf(currentBook.id)}개</span>
                </button>
              )}
              {currentKids.map(c => {
                const on = pick.has(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => toggle(c.id)}
                    className={`w-full flex items-center justify-between text-left text-caption font-bold px-3 py-2 rounded-xl border transition-colors ${on ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}
                  >
                    <span>└ {c.name}</span>
                    <span className="text-micro font-normal opacity-70">{cntOf(c.id)}개</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>}

        {/* 단어별 선택 표시: 체크한 단어만 시험 봐요 */}
        {base.length > 0 && (
          <div>
            <button onClick={() => setListOpen(v => !v)} className="w-full flex items-center justify-between text-left">
              <span className="text-micro font-bold text-neutral-600">시험 볼 단어 <span className="text-primary-600">{words.length}</span> / {base.length}개</span>
              <span className="inline-flex items-center gap-0.5 text-micro font-bold text-primary-600">단어 고르기 {listOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</span>
            </button>
            {listOpen && (
              <div className="mt-2 rounded-xl border border-line">
                <div className="flex items-center gap-3 px-3 py-2 border-b border-primary-100 text-micro font-bold">
                  <button onClick={() => setChosen(null)} className="text-primary-600">전체 선택</button>
                  <button onClick={() => setChosen(new Set())} className="text-neutral-600">전체 해제</button>
                  <button onClick={() => setChosen(new Set(base.filter(r => !r.learned).map(r => r.id)))} className="text-neutral-600">모르는 단어만</button>
                  <button onClick={() => setChosen(new Set(base.filter(r => (r.wrong_count ?? 0) > 0).map(r => r.id)))} className="text-neutral-600">틀린 단어만</button>
                </div>
                <div className="max-h-[300px] overflow-y-auto divide-y divide-neutral-100">
                  {base.map(r => (
                    <label key={r.id} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer">
                      <input type="checkbox" checked={isOn(r.id)} onChange={() => flip(r.id)} className="accent-primary-600 w-4 h-4 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="flex items-baseline gap-2 min-w-0">
                          <span className="text-caption font-bold text-neutral-800 truncate">{r.en}</span>
                          <span className="text-micro text-neutral-600 truncate">{r.ko}</span>
                        </span>
                        <span className="block text-micro text-neutral-500 mt-0.5">{r.learned ? '외운 단어' : (r.wrong_count ?? 0) > 0 ? `틀린 적 ${r.wrong_count}회` : '아직 외우는 중'}</span>
                      </span>
                      {r.learned && <span className="text-micro font-bold text-success shrink-0">외움</span>}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div>
          <p className="text-micro font-bold text-neutral-600 mb-2">출제 순서</p>
          <div className="flex gap-2">
            {([['random', '랜덤', Shuffle], ['seq', '순서대로', ListOrdered]] as const).map(([v, label, Icon]) => (
              <button
                key={v}
                onClick={() => setOrder(v)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 text-caption font-bold py-2.5 rounded-xl border transition-colors ${order === v ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}
              >
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3">
          <p className="text-micro font-bold text-neutral-600 mb-2">시험 유형</p>
          <div className="flex gap-2">
            {([['meaning', '뜻 맞히기'], ['example', '예문퀴즈']] as ['meaning' | 'example', string][]).map(([v, label]) => (
              <button key={v} onClick={() => setTestMode(v)}
                className={`flex-1 text-caption font-bold py-2.5 rounded-xl border transition-colors ${testMode === v ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-paper text-neutral-600 border-line'}`}>
                {label}
              </button>
            ))}
          </div>
          {testMode === 'example' && <p className="text-micro text-neutral-600 mt-1.5">예문 속 그 단어에 밑줄이 쳐져 나와요. 예문이 없는 단어는 시작할 때 예문을 만들 수 있어요.</p>}
        </div>

        <button
          onClick={() => onStart(words, order === 'random', testMode)}
          disabled={words.length === 0}
          className="w-full py-3 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-800 transition-colors disabled:opacity-40"
        >
          {words.length > 0 ? `${words.length}개 단어로 시험 시작` : '고른 단어가 없어요'}
        </button>
      </div>
    </div>
  );
}

// 낱말카드 답하는 방법: flip=스스로 뒤집어 채점, type=뜻 입력, voice=뜻 말하기(음성 인식)
export type QuizAnswer = 'flip' | 'type' | 'voice';

// 뜻 채점: 괄호·기호·띄어쓰기를 무시하고, 쉼표 등으로 나뉜 뜻 중 하나와 비슷하면 정답
//  (예: '정체된, 변화 없는' → '정체된' '변화없음' '정체' 모두 정답). 헷갈리면 화면에서 직접 바꿀 수 있어요.
const normKo = (s: string) => s.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]|<[^>]*>/g, '').replace(/[^0-9a-z가-힣]/g, '');
// 어미를 떼고 줄기만 남겨요: '줄이는 것'·'줄이다'·'줄임' → '줄이', '비참한'·'비참하다' → '비참'
const KO_ENDS = ['입니다', '이에요', '시키다', '스러운', '스럽다', '스럽게', '스러움', '적으로', '에요', '하다', '하는', '하게', '하기', '했다', '되다', '되는', '되게', '적인', '있는', '있다', '있음', '없는', '없다', '없음', '한', '된', '함', '것', '기', '음', '다', '는', '은', '의', '게', '히', '요'];
const stripKoEnd = (s: string) => {
  let out = s;
  for (let pass = 0; pass < 3; pass++) {
    const e = KO_ENDS.find(x => out.endsWith(x) && out.length - x.length >= 1);
    if (!e) break;
    out = out.slice(0, -e.length);
  }
  // 끝 글자의 받침 ㄴ·ㄹ·ㅁ(관형형·명사형)을 떼요: '버림' → '버리', '줄인' → '줄이'
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) { const fin = (last - 0xac00) % 28; if (fin === 4 || fin === 8 || fin === 16) out = out.slice(0, -1) + String.fromCharCode(last - fin); }
  return out;
};
function koSim(a: string, b: string) {
  if (a === b) return 1;
  const m = a.length, n = b.length; if (!m || !n) return 0;
  const d = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= n; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } }
  return 1 - d[n] / Math.max(m, n);
}
export function gradeMeaning(answers: string[], ko: string): boolean {
  const cands = (ko || '').split(/[,;/·\n]|\d+[.)]/).map(normKo).filter(Boolean);
  if (!cands.length) return false;
  return answers.some(raw => {
    const a = normKo(raw || ''); if (!a) return false;
    const sa = stripKoEnd(a) || a;
    return cands.some(c => {
      const sc = stripKoEnd(c) || c;
      if (a === c || sa === sc) return true;
      if (sa.length >= 2 && sc.length >= 2 && (sc.includes(sa) || sa.includes(sc))) return true;
      return koSim(sa, sc) >= 0.7;
    });
  });
}
// 예문에서 영어 문장과 한국어 해석을 나눠요. 문제(앞면)에는 영어만, 해석은 답한 뒤(뒷면)에만 보여요.
//  '문장 (해석)' · '문장\n해석' · '문장 / 해석' · '문장 - 해석' 모두 처리(첫 한글이 나오는 곳에서 나눔)
const splitExample = (ex: string) => {
  const s = (ex || '').trim();
  const m = s.match(/^([\s\S]*?)\s*[(（]([^()（）]*[가-힣][^()（）]*)[)）]\s*$/);
  if (m && !/[가-힣]/.test(m[1])) return { en: m[1].trim(), ko: m[2].trim() };
  const i = s.search(/[가-힣]/);
  if (i < 0) return { en: s, ko: '' };
  return {
    en: s.slice(0, i).replace(/[\s(（[【/|:→·\-–—]+$/, '').trim(),
    ko: s.slice(i).replace(/[)）\]】]+\s*$/, '').trim(),
  };
};
// 브라우저 음성 인식(Chrome·Safari의 webkitSpeechRecognition)
type SRecResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type SRec = {
  lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((e: { results: ArrayLike<SRecResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
const getSpeechRec = (): (new () => SRec) | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => SRec; webkitSpeechRecognition?: new () => SRec };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

function QuizView({ words, shuffle, onExit, record, mode, answer = 'flip' }: {
  words: VocabRow[];
  shuffle: boolean;
  onExit: () => void;
  record: (r: VocabRow, correct: boolean) => void;
  mode: 'meaning' | 'example';
  answer?: QuizAnswer;
}) {
  // 예문퀴즈는 밑줄 친 단어의 뜻을 입력해서 답해요. 낱말카드는 고른 방법(입력/말/뒤집기)대로.
  const ans: QuizAnswer = mode === 'example' ? 'type' : answer;
  const inputMode = ans !== 'flip';
  // 예문 모드: 예문 속 해당 단어(어형변화 포함)에 밑줄을 쳐 보여주고, 그 단어의 '뜻'을 해석하게 한다
  //  (편입 단어는 영어를 보고 뜻을 아는 게 핵심 — 뜻을 보고 영어를 떠올리는 방향이 아님)
  const underlineWord = (ex: string, en: string) => {
    if (!ex) return '';
    if (!en) return ex;
    try {
      const esc = en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const parts = ex.split(new RegExp('(\\b' + esc + '\\w*)', 'gi'));
      const isHit = new RegExp('^' + esc + '\\w*$', 'i');
      return parts.map((p, i) => (isHit.test(p)
        ? <u key={i} className="font-extrabold text-primary-600 decoration-2 underline-offset-4">{p}</u>
        : <span key={i}>{p}</span>));
    } catch { return ex; }
  };
  const [order] = useState(() => {
    const idx = words.map((_, i) => i);
    if (shuffle) {
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
    }
    return idx;
  });
  const [step, setStep] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [correctCnt, setCorrectCnt] = useState(0);
  const [wrongWords, setWrongWords] = useState<VocabRow[]>([]);

  const done = step >= order.length;
  const cur = !done ? words[order[step]] : null;
  const [askExit, setAskExit] = useState(false); // 푸는 도중 '나가기'를 누르면 한 번 물어봐요
  // 예문퀴즈 앞면: 영어 문장만(해석 숨김). 문장 안에서 단어를 못 찾으면(불규칙 변화 등) 어떤 단어인지 따로 알려줘요.
  const exEn = mode === 'example' && cur?.example ? splitExample(cur.example).en : '';
  const exHit = !!exEn && !!cur && (() => { try { return new RegExp('\\b' + cur.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\w*', 'i').test(exEn); } catch { return true; } })();

  // 입력·말하기 상태
  const [typed, setTyped] = useState('');
  const [verdict, setVerdict] = useState<null | { ok: boolean; said: string }>(null);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [voiceMsg, setVoiceMsg] = useState('');
  const [srOk] = useState(() => !!getSpeechRec());
  const [showType, setShowType] = useState(false);
  const recRef = useRef<SRec | null>(null);
  const stopRec = () => { try { recRef.current?.abort(); } catch { /* ignore */ } recRef.current = null; setListening(false); };
  useEffect(() => () => { try { recRef.current?.abort(); } catch { /* ignore */ } }, []);

  function mark(correct: boolean) {
    if (!cur) return;
    record(cur, correct);
    if (correct) setCorrectCnt(c => c + 1);
    else setWrongWords(w => [...w, cur]);
    setFlipped(false);
    stopRec(); setTyped(''); setVerdict(null); setHeard(''); setVoiceMsg(''); setShowType(false);
    setStep(s => s + 1);
  }
  function submit(answers: string[]) {
    if (!cur || verdict) return;
    const said = (answers.find(a => a && a.trim()) || '').trim();
    if (!said) return;
    setVerdict({ ok: cur.ko ? gradeMeaning(answers, cur.ko) : false, said });
    setFlipped(true);
  }
  function reveal() { if (!cur || verdict) return; stopRec(); setVerdict({ ok: false, said: '' }); setFlipped(true); }
  function listen() {
    const SR = getSpeechRec(); if (!SR || !cur || verdict) return;
    stopRec();
    const rec = new SR(); recRef.current = rec;
    rec.lang = 'ko-KR'; rec.interimResults = true; rec.maxAlternatives = 3; rec.continuous = false;
    let finalDone = false;
    rec.onresult = (e) => {
      const res = e.results[e.results.length - 1]; if (!res) return;
      const alts = Array.from(res).map(x => (x.transcript || '').trim()).filter(Boolean);
      if (alts[0]) setHeard(alts[0]);
      if (res.isFinal && !finalDone && alts.length) { finalDone = true; submit(alts); }
    };
    rec.onerror = (e) => {
      setListening(false);
      setVoiceMsg(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '마이크 사용을 허용해 주세요. 입력으로도 답할 수 있어요.' : e.error === 'no-speech' ? '말소리가 들리지 않았어요. 다시 눌러 말해 주세요.' : e.error === 'aborted' ? '' : '잘 못 알아들었어요. 다시 말해 주세요.');
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setShowType(true);
    };
    rec.onend = () => setListening(false);
    setHeard(''); setVoiceMsg('');
    try { rec.start(); setListening(true); } catch { setVoiceMsg('음성 인식을 시작하지 못했어요. 입력으로 답해 주세요.'); setShowType(true); }
  }

  // 스와이프: 왼쪽=모르는 단어, 오른쪽=아는 단어. 탭=카드 뒤집기.
  const [drag, setDrag] = useState(0);
  const startX = useRef<number | null>(null);
  const dragRef = useRef(0);
  const movedRef = useRef(false);
  function onDown(e: React.PointerEvent) {
    startX.current = e.clientX; dragRef.current = 0; movedRef.current = false;
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  function onMove(e: React.PointerEvent) {
    if (startX.current == null) return;
    const dx = e.clientX - startX.current;
    if (Math.abs(dx) > 6) movedRef.current = true;
    dragRef.current = dx; setDrag(dx);
  }
  function onUp() {
    if (startX.current == null) return;
    const dx = dragRef.current;
    startX.current = null; dragRef.current = 0; setDrag(0);
    if (inputMode) { if (verdict && !movedRef.current) setFlipped(f => !f); return; } // 입력·말하기: 밀어서 채점 없음, 답한 뒤에만 뒤집기
    if (Math.abs(dx) > 90) { mark(dx > 0); return; }
    if (!movedRef.current) setFlipped(f => !f);
  }
  const typeForm = (
    <form onSubmit={e => { e.preventDefault(); submit([typed]); }} className="mt-3 flex gap-2">
      <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="뜻을 입력하세요" aria-label="뜻 입력" autoFocus={ans === 'type'}
        enterKeyHint="done" autoComplete="off" className="min-w-0 flex-1 border-[1.5px] border-line bg-paper px-4 text-body text-neutral-900 focus:border-primary-600 focus:outline-none" />
      <button type="submit" disabled={!typed.trim()} className="kk-primary !w-auto shrink-0 px-5">확인</button>
    </form>
  );

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-screen font-bold text-neutral-900">{mode === 'example' ? '예문퀴즈' : '낱말카드'}</h2>
        <button onClick={() => (step > 0 && !done ? setAskExit(true) : onExit())} className="inline-flex items-center gap-1 text-caption font-bold text-neutral-600 hover:text-neutral-800"><X size={14} /> 나가기</button>
      </div>
      {askExit && <ConfirmDialog title="그만할까요?" desc={`지금까지 푼 ${step}단어의 기록은 저장돼요.`} okLabel="그만하기" cancelLabel="계속 풀기" onOk={() => { setAskExit(false); onExit(); }} onCancel={() => setAskExit(false)} />}

      {done ? (
        <div>
          <div className="bg-paper border border-line rounded-card p-5 text-center">
            <p className="kk-number text-hero font-bold text-primary-800"><CountUp value={correctCnt} /> / {order.length}</p>
            <p className="text-caption text-neutral-600 mt-1">맞힌 개수</p>
            {wrongWords.length > 0 && (
              <details className="mt-3 text-left">
                <summary className="min-h-touch cursor-pointer py-2 text-caption font-bold text-primary-800">틀린 단어 다시 보기 ({wrongWords.length})</summary>
                <div className="divide-y divide-line">
                  {wrongWords.map(w => (
                    <div key={w.id} className="py-2 text-body"><b className="text-neutral-800">{w.en}</b> <span className="text-neutral-700">— {w.ko || '뜻 없음'}</span></div>
                  ))}
                </div>
              </details>
            )}
            <AppButton onClick={onExit} className="mt-4">단어장으로 돌아가기</AppButton>
          </div>
        </div>
      ) : cur ? (
        <div>
          <p className="text-caption text-neutral-600 font-bold mb-2 text-center">{step + 1} / {order.length}</p>
          <div className="h-[6px] rounded-full bg-primary-200 overflow-hidden mb-4"><div className="h-full rounded-full bg-primary-600 transition-all" style={{ width: `${(step / Math.max(1, order.length)) * 100}%` }} /></div>

          <div className="relative select-none">
            {!inputMode && drag < -30 && (
              <div className="absolute inset-0 z-20 flex items-center justify-start pl-4 pointer-events-none">
                <span className="text-danger font-extrabold text-section border-2 border-danger/60 rounded-lg px-2 py-1 -rotate-[8deg] bg-paper/80">모르는 ✕</span>
              </div>
            )}
            {!inputMode && drag > 30 && (
              <div className="absolute inset-0 z-20 flex items-center justify-end pr-4 pointer-events-none">
                <span className="text-primary-600 font-extrabold text-section border-2 border-primary-600 rounded-lg px-2 py-1 rotate-[8deg] bg-paper/80">아는 ✓</span>
              </div>
            )}
            <div
              className="[perspective:1200px]"
              role="button" tabIndex={0} aria-pressed={flipped}
              aria-label={flipped ? `${cur.en} · ${cur.ko || '뜻 없음'} · 단어 보기` : `${cur.en} · 뜻 보기`}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFlipped(f => !f); } }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => { startX.current = null; dragRef.current = 0; setDrag(0); }}
              style={{ transform: `translateX(${drag}px) rotate(${drag * 0.03}deg)`, transition: startX.current == null ? 'transform .18s ease' : 'none', touchAction: 'pan-y' }}
            >
              <div
                className="grid min-h-64 w-full cursor-grab active:cursor-grabbing"
                style={{ transformStyle: 'preserve-3d', transition: 'transform 0.5s', transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
              >
                <div aria-hidden={flipped} className="col-start-1 row-start-1 flex flex-col items-center justify-center rounded-card border border-line bg-paper px-card py-5 shadow-card" style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}>
                  {mode === 'example' && exEn ? (
                    <>
                      <p className="text-section font-semibold text-neutral-800 text-center leading-relaxed whitespace-pre-wrap">{underlineWord(exEn, cur.en)}</p>
                      {!exHit && <p className="mt-2 rounded-pill bg-primary-100 px-3 py-1 text-caption font-bold text-primary-700">밑줄 단어: {cur.en}</p>}
                      <p className="text-micro text-neutral-500 mt-3 text-center">밑줄 친 단어의 뜻을 입력해 보세요</p>
                    </>
                  ) : (
                    <>
                      <p className="text-display font-bold text-neutral-800 text-center break-words max-w-full">{cur.en}</p>
                      <p className="text-micro text-neutral-500 mt-4 text-center">{mode === 'example' ? '예문이 없는 단어예요. 이 단어의 뜻을 입력해 보세요' : ans === 'type' ? '이 단어의 뜻을 입력해 보세요' : ans === 'voice' ? '이 단어의 뜻을 말해 보세요' : '뜻을 소리 내어 말한 뒤, 카드를 눌러 확인하세요'}</p>
                    </>
                  )}
                </div>
                <div aria-hidden={!flipped} className="col-start-1 row-start-1 flex flex-col items-center justify-center rounded-card border border-primary-200 bg-primary-100 px-card py-5 shadow-card" style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}>
                  {mode === 'example' ? (
                    <>
                      <p className="text-screen font-bold text-primary-600 text-center">{cur.en}</p>
                      {cur.ko && <p className="text-body font-bold text-neutral-800 mt-1 text-center">{cur.ko}</p>}
                      {cur.example && (() => { const ex = splitExample(cur.example); return (
                        <div className="mt-3 text-center">
                          <p className="text-caption text-neutral-700 whitespace-pre-wrap">{underlineWord(ex.en, cur.en)}</p>
                          {ex.ko && <p className="mt-1 text-caption text-neutral-500 whitespace-pre-wrap">{ex.ko}</p>}
                        </div>
                      ); })()}
                    </>
                  ) : (
                    <>
                      <p className="text-screen font-bold text-neutral-800 text-center leading-relaxed">{cur.ko || '(뜻 없음)'}</p>
                      {cur.example && (() => { const ex = splitExample(cur.example); return (
                        <div className="mt-3 text-center">
                          <p className="text-caption text-neutral-700 whitespace-pre-wrap">{underlineWord(ex.en, cur.en)}</p>
                          {ex.ko && <p className="mt-1 text-caption text-neutral-500 whitespace-pre-wrap">{ex.ko}</p>}
                        </div>
                      ); })()}
                    </>
                  )}
                </div>
              </div>
            </div>

          </div>
          {!inputMode ? (
            <>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <AppButton variant="secondary" onClick={() => mark(false)}><X size={18} aria-hidden="true" /> 못 외움</AppButton>
                <AppButton variant="secondary" onClick={() => mark(true)}><Check size={18} aria-hidden="true" /> 외움</AppButton>
              </div>
              <p className="mt-3 text-center text-caption text-neutral-600">누르면 뒤집혀요. 왼쪽으로 밀면 못 외움, 오른쪽은 외움이에요.</p>
            </>
          ) : verdict ? (
            cur.ko ? (
              <div className="mt-3">
                <div className={`rounded-control px-4 py-3 ${verdict.ok ? 'bg-success-soft' : 'bg-danger-soft'}`} aria-live="polite">
                  <p className={`flex items-center gap-1.5 text-body font-bold ${verdict.ok ? 'text-success' : 'text-danger'}`}>
                    {verdict.ok ? <Check size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
                    {verdict.ok ? '정답이에요' : verdict.said ? '아쉬워요' : '정답을 확인해 보세요'}
                  </p>
                  {verdict.said && <p className="mt-0.5 text-caption text-neutral-700">내 답: <b className="font-bold">{verdict.said}</b></p>}
                  {verdict.said && (
                    <button onClick={() => setVerdict(v => (v ? { ...v, ok: !v.ok } : v))} className="mt-1 min-h-[32px] text-caption font-bold text-primary-700 underline underline-offset-2">
                      {verdict.ok ? '틀린 걸로 할게요' : '맞은 걸로 할게요'}
                    </button>
                  )}
                </div>
                <AppButton className="mt-3" onClick={() => mark(verdict.ok)}>{step + 1 < order.length ? '다음 단어' : '결과 보기'} <ChevronRight size={18} aria-hidden="true" /></AppButton>
              </div>
            ) : (
              <div className="mt-3">
                <p className="rounded-control bg-neutral-50 px-4 py-3 text-caption text-neutral-700">뜻이 비어 있어 자동 채점을 못 했어요. 직접 골라 주세요.</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <AppButton variant="secondary" onClick={() => mark(false)}><X size={18} aria-hidden="true" /> 못 외움</AppButton>
                  <AppButton variant="secondary" onClick={() => mark(true)}><Check size={18} aria-hidden="true" /> 외움</AppButton>
                </div>
              </div>
            )
          ) : ans === 'voice' && srOk && !showType ? (
            <div className="mt-5 flex flex-col items-center">
              <button onClick={listening ? stopRec : listen} aria-label={listening ? '듣는 중 · 눌러서 멈추기' : '눌러서 말하기'}
                className={`relative flex h-[76px] w-[76px] items-center justify-center rounded-full text-white shadow-floating ${listening ? 'bg-danger' : 'bg-primary-600'}`}>
                {listening && <span className="absolute inset-0 rounded-full bg-danger/40 animate-ping motion-reduce:animate-none" aria-hidden="true" />}
                <Mic size={32} className="relative" />
              </button>
              <p className="mt-3 min-h-[24px] text-center text-body font-bold text-neutral-800" aria-live="polite">
                {listening ? (heard || '듣고 있어요…') : (voiceMsg || '누르고 뜻을 말해 보세요')}
              </p>
              <div className="mt-2 flex items-center gap-4">
                <button onClick={() => { stopRec(); setShowType(true); }} className="min-h-touch px-1 text-caption font-bold text-neutral-600">입력으로 답하기</button>
                <span className="h-3 w-px bg-line" aria-hidden="true" />
                <button onClick={reveal} className="min-h-touch px-1 text-caption font-bold text-neutral-600">모르겠어요</button>
              </div>
            </div>
          ) : (
            <div>
              {ans === 'voice' && !srOk && <p className="mt-3 rounded-control bg-warning-soft px-4 py-2.5 text-caption text-warning">이 브라우저는 말로 답하기를 지원하지 않아요. 입력으로 답해 주세요.</p>}
              {ans === 'voice' && srOk && voiceMsg && <p className="mt-3 text-center text-caption text-neutral-600">{voiceMsg}</p>}
              {typeForm}
              <div className="mt-1 flex items-center justify-center gap-4">
                {ans === 'voice' && srOk && <><button onClick={() => { setShowType(false); setVoiceMsg(''); }} className="min-h-touch px-1 text-caption font-bold text-neutral-600">말로 답하기</button><span className="h-3 w-px bg-line" aria-hidden="true" /></>}
                <button onClick={reveal} className="min-h-touch px-1 text-caption font-bold text-neutral-600">모르겠어요 · 정답 보기</button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

// 지난 시험 결과 보기 (단어별 정오 그대로)
function PastQuizView({ session, onExit }: {
  session: { id: string; total: number; words: { id: string; en: string; ko: string }[]; results: Record<string, boolean>; created_at: string };
  onExit: () => void;
}) {
  const words = session.words || [];
  const results = session.results || {};
  const done = Object.keys(results).length;
  const correct = Object.values(results).filter(Boolean).length;
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-screen font-bold text-neutral-900">지난 시험 결과</h2>
        <button onClick={onExit} className="inline-flex items-center gap-1 text-caption font-bold text-neutral-600 hover:text-neutral-600"><ChevronLeft size={14} /> 목록</button>
      </div>
      <div className="bg-paper border border-line rounded-card p-5">
        <p className="text-display font-bold text-primary-600 text-center">{correct} / {done || session.total}</p>
        <p className="text-caption text-center text-neutral-600 mt-1">맞힌 개수{done < session.total ? ` · 응답 ${done}/${session.total}` : ''}</p>
        {(() => {
          const wrongW = words.filter(w => results[w.id] === false);
          const rightW = words.filter(w => results[w.id] === true);
          const skipW = words.filter(w => results[w.id] === undefined);
          const Row = ({ w, tone }: { w: { id: string; en: string; ko: string }; tone: 'wrong' | 'right' | 'skip' }) => (
            <div key={w.id} className={`flex items-center gap-2 text-body rounded-control px-3 py-2 ${tone === 'wrong' ? 'bg-neutral-50' : tone === 'right' ? 'bg-primary-100' : 'bg-neutral-50'}`}>
              <span className={`font-bold w-4 shrink-0 text-center ${tone === 'wrong' ? 'text-danger' : tone === 'right' ? 'text-primary-600' : 'text-neutral-500'}`}>{tone === 'wrong' ? '✕' : tone === 'right' ? '✓' : '·'}</span>
              <b className="text-neutral-800">{w.en}</b>
              <span className="text-neutral-600 truncate">— {w.ko}</span>
            </div>
          );
          return (
            <div className="mt-4 space-y-3">
              {wrongW.length > 0 && (
                <div>
                  <p className="text-micro font-bold text-danger mb-1.5">✕ 몰랐던 단어 ({wrongW.length})</p>
                  <div className="space-y-1">{wrongW.map(w => <Row key={w.id} w={w} tone="wrong" />)}</div>
                </div>
              )}
              {rightW.length > 0 && (
                <div>
                  <p className="text-micro font-bold text-primary-600 mb-1.5">✓ 맞춘 단어 ({rightW.length})</p>
                  <div className="space-y-1">{rightW.map(w => <Row key={w.id} w={w} tone="right" />)}</div>
                </div>
              )}
              {skipW.length > 0 && (
                <div>
                  <p className="text-micro font-bold text-neutral-500 mb-1.5">· 응답 안 함 ({skipW.length})</p>
                  <div className="space-y-1">{skipW.map(w => <Row key={w.id} w={w} tone="skip" />)}</div>
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
