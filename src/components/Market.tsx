import { scrollAppTop } from '@/lib/appViewport';
import { portalTarget } from '@/lib/appViewport';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Hand, Bookmark, ChevronLeft, FileText, Library, Loader2, Star, Upload, X, Check, Clock, Search } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import { AttachedFiles } from '@/components/FileDrop';
import { myBookmarkIds, setBookmark } from '@/lib/bookmarks';
import { settlement, won, BANK } from '@/lib/pricing';
import { logMarketDownload } from '@/lib/marketDownloads';
import { OpsMentors } from '@/components/OpsMentors';
import { OpsDownloads } from '@/components/OpsDownloads';
import { EmptyState } from '@/components/EmptyState';
import { PaymentConfirmSheet } from '@/components/PaymentConfirmSheet';
import { SubHeader } from '@/components/SubHeader';
import { LoadingCards } from '@/components/LoadingCards';
import { awardMission } from '@/lib/reviewStats';
import { MyStudyGroupsScreen, useMyStudyGroups } from '@/components/MyStudyGroups';
import { RequestsList, RequestWrite, MentorRequests, type RegisterPrefill } from '@/components/MarketRequests';
import { type MentorCard, loadMentorCards, MentorProfileBody, StoryCard, admitLine, Avatar, useVerifiedBadge } from '@/components/ConsultShared';

// 합격자 마켓 (피그마 v2: WF 멘토 마켓 · 자료 상세 · 79 주문 확인 · 79b 구매 완료 · 65 내 자료함 · M7 자료 등록 · M8 판매·정산)
// DB: market_items / market_purchases / market_reviews + market-files 비공개 버킷 (migration 20261205100000_market).
// 결제: 지금은 꼬집 계좌로 계좌이체 → 운영진 입금 확인(migration 20261205120000). 포인트 사용은 숨김(아직 안 됨).

export const MARKET_CATEGORIES = ['어휘', '문법', '논리', '독해', '오답노트', '학계서', '면접'] as const;
const MAX_BYTES = 50 * 1024 * 1024; // 파일 하나당
const MAX_FILES = 20;
// 올릴 수 있는 형식: PDF·이미지·한글·워드·PPT·엑셀·텍스트·ZIP (저장소 허용 형식과 같게: 20261207160000)
const FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.hwp,.hwpx,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip';
const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
  hwp: 'application/x-hwp', hwpx: 'application/vnd.hancom.hwpx', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain', zip: 'application/zip',
};
interface MFile { path: string; name: string; size: number }
const extOf = (name: string) => (name.split('.').pop() || '').toLowerCase();
const kindOf = (name: string) => { const e = extOf(name); return e === 'pdf' ? 'PDF' : ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'].includes(e) ? '이미지' : e === 'hwp' || e === 'hwpx' ? '한글' : e === 'doc' || e === 'docx' ? '워드' : e === 'ppt' || e === 'pptx' ? 'PPT' : e === 'xls' || e === 'xlsx' ? '엑셀' : e === 'zip' ? 'ZIP' : e === 'txt' ? '텍스트' : '파일'; };
const filesOf = (it: Pick<Item, 'file_path' | 'file_name' | 'file_size'> & { files?: MFile[] | null }): MFile[] => (it.files && it.files.length ? it.files : it.file_path ? [{ path: it.file_path, name: it.file_name || '자료', size: it.file_size || 0 }] : []);
// 'PDF · 한글 · 파일 3개' 같은 한 줄
const formatLine = (fs: MFile[]) => { const kinds = [...new Set(fs.map((f) => kindOf(f.name)))]; return [kinds.join(' · '), fs.length > 1 ? `파일 ${fs.length}개` : ''].filter(Boolean).join(' · '); };
const totalSize = (fs: MFile[]) => fs.reduce((a, f) => a + (f.size || 0), 0);
// 브라우저에서 볼 수 있는 형식(PDF·이미지·텍스트)은 새 탭으로 열고, 나머지(한글·워드 등)는 원래 이름으로 내려받아요
async function openMarketFile(f: MFile, itemId?: string): Promise<boolean> {
  const viewable = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'txt'].includes(extOf(f.name));
  const win = viewable ? window.open('', '_blank') : null;
  const { data, error } = await supabase.storage.from('market-files').createSignedUrl(f.path, 60 * 10, viewable ? undefined : { download: f.name });
  if (error || !data?.signedUrl) { win?.close(); return false; }
  if (itemId) logMarketDownload(itemId, f.name); // 다운로드 기록 (판매자 본인·검수 중 자료는 서버에서 안 세요)
  if (win) win.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  return true;
}

interface Item {
  id: string; seller_id: string; title: string; description: string; category: string; school: string | null;
  price: number; file_path: string; file_name: string; file_size: number; status: string; reject_reason: string | null;
  files?: MFile[] | null; // 여러 파일 (없으면 file_path 한 개)
  official?: boolean; // 운영진이 올린 꼬집 자체자료 (멘토 프로필 대신 '꼬집 자체자료'로 표시)
  sales_count: number; rating_sum: number; rating_count: number; created_at: string;
  download_count?: number | null; // 받은 사람 수 (회원 계정 + 비회원 기기, 판매자·운영진 제외) · 20261221 마이그레이션
}
// 무료 자료는 '다운로드 N'(링크로 받은 비회원 포함), 유료는 '판매 N'
const dlCount = (it: Pick<Item, 'sales_count' | 'download_count'>) => Math.max(it.download_count ?? 0, it.sales_count || 0);
interface Seller { mentor_id: string; name: string | null; school: string | null; department: string | null; consult_count: number }
interface Review { buyer_id: string; rating: number; body: string; created_at: string }

type DoneInfo = { price: number; depositor: string };
type View = { k: 'list' } | { k: 'detail'; id: string } | { k: 'library' } | { k: 'shelf' } | { k: 'register'; prefill?: RegisterPrefill } | { k: 'requests' } | { k: 'request-write' } | { k: 'mreq' } | { k: 'sales' } | { k: 'done'; title: string; pending?: boolean; info?: DoneInfo } | { k: 'transfers' } | { k: 'review' } | { k: 'payouts' } | { k: 'verify' };

const card = 'rounded-card bg-paper p-card';
const primaryBtn = 'w-full py-3.5 rounded-control bg-primary-600 text-white text-section font-bold disabled:opacity-50';
const rating = (it: Item) => (it.rating_count ? (it.rating_sum / it.rating_count).toFixed(1) : null);
const priceLabel = (p: number) => (p === 0 ? '무료' : won(p));
const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const sellerLine = (s?: Seller) => (s ? `${s.name || '멘토'} 멘토${s.school ? ` · ${s.school}` : ''}` : '멘토');

async function loadSellers(ids: string[]): Promise<Record<string, Seller>> {
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return {};
  const { data } = await supabase.rpc('get_mentor_cards', { mentor_ids: uniq });
  const map: Record<string, Seller> = {};
  for (const m of (data as Seller[]) || []) map[m.mentor_id] = m;
  return map;
}

function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return <SubHeader title={label} onBack={onClick} />;
}

function PdfIcon() {
  return <span className="w-10 h-10 rounded-xl bg-primary-100 text-primary-600 flex items-center justify-center shrink-0"><FileText size={18} /></span>;
}

export function Market({ onInner, openLibrary, openSales, onGoConsult, openItem }: { onInner?: (inner: boolean) => void; openLibrary?: number; openSales?: number; onGoConsult?: () => void; openItem?: { id: string; nonce: number } | null } = {}) {
  const { profile } = useAuth();
  const [view, setView] = useState<View>(() => (openItem ? { k: 'detail', id: openItem.id } : { k: 'list' }));
  // 링크(?item=)로 들어온 자료는 상세(무료로 받기·열기)로 바로
  useEffect(() => { if (openItem) setView({ k: 'detail', id: openItem.id }); }, [openItem]);
  const isMentorRole = profile?.role === 'mentor';
  // 멘토의 '내 자료함' = 내가 판매하는 자료 (피그마 M13). 준비생은 받은(구매한) 자료.
  useEffect(() => { if (openLibrary) setView({ k: isMentorRole ? 'shelf' : 'library' }); }, [openLibrary, isMentorRole]);
  useEffect(() => {
    const take = () => { try { const id = sessionStorage.getItem('kkojib:openItem'); if (id) { sessionStorage.removeItem('kkojib:openItem'); setView({ k: 'detail', id }); } } catch { /* ignore */ } };
    take();
    const h = () => setTimeout(take, 0);
    window.addEventListener('kkojib:go', h);
    return () => window.removeEventListener('kkojib:go', h);
  }, []);
  useEffect(() => { if (openSales) setView({ k: 'sales' }); }, [openSales]); // 멘토 홈 정산현황 카드 → 판매·정산
  useEffect(() => { onInner?.(view.k !== 'list'); scrollAppTop(); }, [view.k, onInner]);
  const isMentor = profile?.role === 'mentor';

  if (view.k === 'detail') return <Detail id={view.id} onBack={() => setView({ k: 'list' })} onDone={(title, pending, info) => setView({ k: 'done', title, pending, info })} onLibrary={() => setView({ k: 'library' })} onShelf={() => setView({ k: 'shelf' })} onOpen={(id) => setView({ k: 'detail', id })} onGoConsult={onGoConsult} />;
  if (view.k === 'requests') return <RequestsList onBack={() => setView({ k: 'list' })} onWrite={() => setView({ k: 'request-write' })} onOpenItem={(id) => setView({ k: 'detail', id })} />;
  if (view.k === 'request-write') return <RequestWrite onBack={() => setView({ k: 'requests' })} onDone={() => setView({ k: 'requests' })} />;
  if (view.k === 'mreq') return <MentorRequests onBack={() => setView({ k: 'shelf' })} onRegister={(prefill) => setView({ k: 'register', prefill })} />;
  if (view.k === 'shelf') return <SellerShelf onRequests={() => setView({ k: 'mreq' })} onBack={() => setView({ k: 'list' })} onSales={() => setView({ k: 'sales' })} onRegister={() => setView({ k: 'register' })} onLibrary={() => setView({ k: 'library' })} onOpen={(id) => setView({ k: 'detail', id })} />;
  if (view.k === 'transfers') return <Transfers onBack={() => setView({ k: 'list' })} />;
  if (view.k === 'review') return <ReviewQueue onBack={() => setView({ k: 'list' })} />;
  if (view.k === 'payouts') return <Payouts onBack={() => setView({ k: 'list' })} />;
  if (view.k === 'verify') return <VerifyQueue onBack={() => setView({ k: 'list' })} />;
  if (view.k === 'library') return <MyLibrary onBack={() => setView({ k: 'list' })} onOpen={(id) => setView({ k: 'detail', id })} />;
  if (view.k === 'register') return <Register prefill={view.prefill} onRequests={isMentor ? () => setView({ k: 'mreq' }) : undefined} onBack={() => setView({ k: isMentor ? 'shelf' : 'list' })} />;
  if (view.k === 'sales') return <Sales onBack={() => setView({ k: isMentor ? 'shelf' : 'list' })} onRegister={() => setView({ k: 'register' })} />;
  if (view.k === 'done') return <Done title={view.title} pending={view.pending} info={view.info} onMarket={() => setView({ k: 'list' })} onLibrary={() => setView({ k: 'library' })} />;
  return <MarketList onRequests={() => setView({ k: 'requests' })} onRegister={() => setView({ k: 'register' })} onGoConsult={onGoConsult} isMentor={isMentor} targetSchool={profile?.target_school || ''} onOpen={(id) => setView({ k: 'detail', id })} onLibrary={() => setView({ k: isMentor ? 'shelf' : 'library' })} onSales={() => setView({ k: 'sales' })} />;
}

// ───────── 목록 ─────────
function MarketList({ isMentor, targetSchool, onOpen, onLibrary, onRegister, onGoConsult, onRequests }: {
  onRequests: () => void; onRegister: () => void; onGoConsult?: () => void; isMentor: boolean; targetSchool: string; onOpen: (id: string) => void; onLibrary: () => void; onSales: () => void;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [sellers, setSellers] = useState<Record<string, Seller>>({});
  const [scope, setScope] = useState<'all' | 'school'>('all');
  const [sort, setSort] = useState<'popular' | 'new'>('popular');
  const [cat, setCat] = useState<string>('전체');
  const [q, setQ] = useState(''); // 검색: 제목·소개·학교·멘토 이름

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.from('market_items').select('*').eq('status', 'on_sale').limit(200);
      const list = (data as Item[]) || [];
      const s = await loadSellers(list.map((i) => i.seller_id));
      if (alive) { setItems(list); setSellers(s); }
    })();
    return () => { alive = false; };
  }, []);

  const schoolKey = targetSchool.replace(/(대학교|대학|학교).*$/, '').trim();
  const shown = useMemo(() => {
    let l = items || [];
    if (cat !== '전체') l = l.filter((i) => i.category === cat);
    const kw = q.trim().toLowerCase().replace(/\s+/g, '');
    if (kw) l = l.filter((i) => [i.title, i.description, i.school, i.category, sellers[i.seller_id]?.name, sellers[i.seller_id]?.school].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, '').includes(kw));
    if (scope === 'school' && schoolKey) l = l.filter((i) => (i.school || sellers[i.seller_id]?.school || '').includes(schoolKey));
    return [...l].sort((a, b) => (sort === 'new' ? b.created_at.localeCompare(a.created_at) : b.sales_count - a.sales_count || b.created_at.localeCompare(a.created_at)));
  }, [items, sellers, cat, scope, sort, schoolKey, q]);

  const chip = (on: boolean) => `shrink-0 text-caption font-bold px-3 py-1.5 rounded-full ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`;

  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        <div className="ml-auto flex gap-1.5">
          {/* 멘토: 내 자료함 = 내가 판매하는 자료(판매·정산은 그 안에서). 준비생: 받은 자료 */}
          <button onClick={onLibrary} className="inline-flex items-center gap-1 text-caption font-bold text-primary-600 px-1 py-1.5"><Library size={13} /> 내 자료함</button>
          {!isMentor && <button onClick={onRequests} className="inline-flex items-center gap-1 text-caption font-bold text-primary-600 px-1 py-1.5"><Hand size={13} /> 필요한 자료 요청하기</button>}
        </div>
      </div>
      <div className="relative mb-2.5">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="자료·학교·멘토 이름으로 검색" aria-label="마켓 검색"
          className="w-full rounded-control bg-neutral-100 pl-10 pr-9 py-2.5 text-body outline-none border border-transparent focus:border-primary-400" />
        {q && <button onClick={() => setQ('')} aria-label="검색어 지우기" className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500"><X size={15} /></button>}
      </div>
      <div className="flex items-center gap-1.5 mb-2">
        <button className={chip(scope === 'all')} onClick={() => setScope('all')}>전체</button>
        <button className={chip(scope === 'school')} onClick={() => setScope('school')} disabled={!schoolKey} title={schoolKey ? '' : '프로필에서 목표 학교를 정해 주세요'}>목표 학교</button>
        <div className="ml-auto flex gap-2 text-caption font-bold">
          {([['popular', '인기순'], ['new', '최신순']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setSort(k)} className={sort === k ? 'text-primary-800' : 'text-neutral-500'}>{l}</button>
          ))}
        </div>
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1 mb-3 -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {['전체', ...MARKET_CATEGORIES].map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`shrink-0 text-micro font-semibold px-2.5 py-1 rounded-lg ${cat === c ? 'bg-primary-100 text-primary-800' : 'text-neutral-600'}`}>{c}</button>
        ))}
      </div>
      <div className="flex items-center mb-2">
        <p className="text-body font-bold text-neutral-800">합격자 자료</p>
        {(cat !== '전체' || scope !== 'all' || !!q) && <button onClick={() => { setCat('전체'); setScope('all'); setQ(''); }} className="ml-auto text-caption font-bold text-primary-600">필터 해제</button>}
      </div>
      {items === null ? (
        <LoadingCards />
      ) : shown.length === 0 ? (
        items.length ? (
          <EmptyState title={q.trim() ? `'${q.trim()}' 검색 결과가 없어요` : '조건에 맞는 자료가 없어요'} desc={q.trim() ? '다른 단어로 찾아보거나 분류를 전체로 바꿔 보세요.' : '다른 분류나 전체로 바꿔 보세요.'} action={<button onClick={() => { setCat('전체'); setScope('all'); setQ(''); }} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">전체 자료 보기</button>} />
        ) : isMentor ? (
          <EmptyState title="첫 자료를 올려 보세요" desc="직접 만든 정리본·단어장·오답노트를 올리면 검수 후 마켓에 올라가요. 판매 금액의 80%를 정산해 드려요." action={<button onClick={onRegister} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">자료 올리기</button>} />
        ) : (
          <EmptyState title="아직 올라온 자료가 없어요" desc="합격 선배들이 직접 만든 자료가 검수를 거쳐 여기에 올라와요. 그동안 필요한 자료가 있으면 선배에게 요청해 보세요." action={<div className="flex flex-col items-center gap-2"><button onClick={onRequests} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">필요한 자료 요청하기</button>{onGoConsult && <button onClick={onGoConsult} className="text-caption font-bold text-primary-600">선배에게 상담 요청하기</button>}</div>} />
        )
      ) : (
        <div className="rounded-card bg-paper divide-y divide-line">
          {shown.map((it) => (
            <button key={it.id} onClick={() => onOpen(it.id)} className="w-full text-left flex gap-3 items-start px-4 py-3.5">
              <PdfIcon />
              <span className="min-w-0 flex-1">
                <span className="block text-section font-bold text-neutral-900 line-clamp-2 break-keep">{it.title}</span>
                <span className="block text-caption text-neutral-600 mt-0.5 truncate">{it.official ? '꼬집 자체자료' : sellerLine(sellers[it.seller_id])} · {it.category}</span>
                <span className="flex items-center gap-2 mt-1.5 text-micro">
                  <span className={`font-bold ${it.price === 0 ? 'text-success' : 'text-primary-600'}`}>{priceLabel(it.price)}</span>
                  {/* 0명일 땐 숫자를 빼서 '판매 0'이 눈에 띄지 않게 */}
                  {((it.price === 0 ? dlCount(it) : it.sales_count) > 0 || rating(it)) && <span className="text-neutral-500">{(it.price === 0 ? dlCount(it) : it.sales_count) > 0 ? `${it.price === 0 ? '다운로드' : '판매'} ${it.price === 0 ? dlCount(it) : it.sales_count}` : ''}{rating(it) ? `${it.sales_count > 0 ? ' · ' : ''}★${rating(it)}` : ''}</span>}
                  <span className="text-neutral-500">{formatLine(filesOf(it))}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────── 상세 ─────────
function Detail({ id, onBack, onDone, onLibrary, onShelf, onOpen, onGoConsult }: { id: string; onBack: () => void; onDone: (title: string, pending?: boolean, info?: DoneInfo) => void; onLibrary: () => void; onShelf: () => void; onOpen: (id: string) => void; onGoConsult?: () => void }) {
  const { profile } = useAuth();
  const [it, setIt] = useState<Item | null>(null);
  const [seller, setSeller] = useState<MentorCard | undefined>();
  const [others, setOthers] = useState<Item[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [owned, setOwned] = useState<'' | 'active' | 'pending'>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [order, setOrder] = useState(false);
  const [showMentor, setShowMentor] = useState(false); // 판매 멘토 프로필 전체 (피그마 WF 56)
  const verified = useVerifiedBadge(it?.seller_id);
  const [saved, setSaved] = useState(false);
  const [savingBm, setSavingBm] = useState(false);
  useEffect(() => {
    if (!profile?.id) return;
    let alive = true;
    myBookmarkIds(profile.id, 'market').then((ids) => { if (alive) setSaved(ids.includes(id)); });
    return () => { alive = false; };
  }, [id, profile?.id]);
  async function toggleSave() {
    if (!profile?.id || savingBm) return;
    const next = !saved;
    setSaved(next); setSavingBm(true);
    const ok = await setBookmark(profile.id, 'market', id, next);
    setSavingBm(false);
    if (!ok) { setSaved(!next); toast('저장을 바꾸지 못했어요. 잠시 후 다시 해 주세요.', 'error'); }
  }

  useEffect(() => {
    let alive = true;
    setShowMentor(false);
    (async () => {
      const [{ data: d }, { data: r }, { data: p }] = await Promise.all([
        supabase.from('market_items').select('*').eq('id', id).maybeSingle(),
        supabase.from('market_reviews').select('buyer_id, rating, body, created_at').eq('item_id', id).order('created_at', { ascending: false }).limit(20),
        supabase.from('market_purchases').select('status').eq('item_id', id).eq('buyer_id', profile?.id || '').neq('status', 'canceled').maybeSingle(),
      ]);
      if (!alive) return;
      const item = d as Item | null;
      setIt(item); setReviews((r as Review[]) || []); setOwned(((p as { status?: string } | null)?.status as 'active' | 'pending') || '');
      if (item) {
        const [cards, { data: o }] = await Promise.all([
          loadMentorCards([item.seller_id]),
          supabase.from('market_items').select('*').eq('seller_id', item.seller_id).eq('status', 'on_sale').neq('id', item.id).order('sales_count', { ascending: false }).limit(3),
        ]);
        if (alive) { setSeller(cards[0]); setOthers((o as Item[]) || []); }
      }
    })();
    return () => { alive = false; };
  }, [id, profile?.id]);

  async function claimFree() {
    if (!it) return;
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('market_claim_free', { p_item: it.id });
    setBusy(false);
    if (error || (data !== 'ok' && data !== 'owned')) { setErr('받지 못했어요. 잠시 후 다시 해 주세요.'); return; }
    logMarketDownload(it.id, null); // 앱에서 '무료로 받기' 누른 것도 다운로드 1명 (링크·CTA로 들어온 출처 같이 저장)
    onDone(it.title);
  }

  if (!it) return (<div><Back label="자료 상세보기" onClick={onBack} /><LoadingCards /></div>);
  const mine = it.seller_id === profile?.id;
  async function requestTransfer(depositor: string) {
    if (!it) return false;
    const { data, error } = await supabase.rpc('market_request_transfer', { p_item: it.id, p_depositor: depositor });
    if (error || (data !== 'pending' && data !== 'owned')) return false;
    setOrder(false); onDone(it.title, data === 'pending', { price: it.price, depositor }); return true;
  }

  // ── 판매 멘토 프로필 (자료 상세에서 '멘토 프로필 보기') ──
  if (showMentor && seller && !it.official) {
    return (
      <div className="pb-6">
        <Back label="멘토 프로필" onClick={() => setShowMentor(false)} />
        <MentorProfileBody m={seller} verified={verified} />
        {others.length > 0 && (
          <div className={`${card} mt-3`}>
            <p className="text-section font-bold text-neutral-800 mb-1">이 멘토의 다른 자료</p>
            {others.map((o) => (
              <button key={o.id} onClick={() => onOpen(o.id)} className="w-full flex items-center gap-3 py-2.5 border-t first:border-t-0 border-line text-left">
                <PdfIcon /><span className="flex-1 min-w-0 text-body font-bold text-neutral-900 truncate">{o.title}</span>
                <span className="shrink-0 text-caption font-bold text-primary-600">{priceLabel(o.price)}</span>
              </button>
            ))}
          </div>
        )}
        {!mine && onGoConsult && <button onClick={onGoConsult} className={`${primaryBtn} mt-4`}>이 멘토에게 필요한 자료 요청하기</button>}
      </div>
    );
  }

  const sName = seller?.name || '멘토';
  return (
    <div className="pb-28">
      <Back label="자료 상세보기" onClick={onBack} />
      <div className="rounded-card bg-primary-200 h-36 flex flex-col items-center justify-center text-center">
        <FileText size={26} className="text-primary-600" />
        <p className="text-caption font-bold text-primary-800 mt-1.5">{formatLine(filesOf(it))} · {mb(totalSize(filesOf(it)))}</p>
        <p className="text-micro text-neutral-600 mt-0.5">{it.price === 0 ? '받으면 내 자료함에서 바로 열 수 있어요' : '구매 후 내 자료함에서 열려요'}</p>
      </div>
      <div className={`${card} mt-2.5`}>
        <div className="flex items-start justify-between gap-2">
          <p className="text-section font-bold text-neutral-900">{it.title}</p>
          {!mine && (
            <button onClick={toggleSave} disabled={savingBm} aria-pressed={saved} aria-label={saved ? '저장 해제' : '저장'} className="shrink-0 flex flex-col items-center gap-0.5 px-1 text-micro font-bold text-primary-600">
              <Bookmark size={22} className={saved ? 'fill-primary-600 text-primary-600' : 'text-neutral-500'} />
              {saved ? '저장됨' : '저장'}
            </button>
          )}
        </div>
        <p className="flex items-center gap-1 text-micro text-neutral-600 mt-2">
          {rating(it) ? <><Star size={12} className="fill-primary-600 text-primary-600" /> {rating(it)} (리뷰 {it.rating_count})</> : <span className="ml-1">리뷰 없음</span>}
          <span>· {it.category} · {it.price === 0 ? `다운로드 ${dlCount(it)}` : `판매 ${it.sales_count}`}</span>
        </p>
      </div>
      {/* 자료 소개 (멘토가 등록할 때 쓴 소개글) */}
      <div className={`${card} mt-2.5`}>
        <p className="text-section font-bold text-neutral-800 mb-1.5">자료 소개</p>
        {it.description ? <p className="text-body text-neutral-800 leading-relaxed whitespace-pre-line">{it.description}</p> : <p className="text-caption text-neutral-500">멘토가 아직 소개글을 쓰지 않았어요.</p>}
      </div>
      {/* 판매 멘토 (꼬집 자체자료는 멘토 대신 꼬집으로) */}
      {it.official ? (
        <div className={`${card} mt-2.5`}>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center size-[46px] rounded-full bg-primary-600 text-white text-section font-black shrink-0">꼬집</span>
            <div className="min-w-0 flex-1">
              <span className="text-section font-bold text-neutral-900">꼬집 자체자료</span>
              <p className="text-micro text-neutral-600 mt-0.5">꼬집 운영진이 기출을 분석해 직접 만든 자료예요</p>
            </div>
          </div>
        </div>
      ) : (<>
      <div className={`${card} mt-2.5`}>
        <p className="text-micro text-neutral-500 mb-2">이 자료를 만든 멘토</p>
        <div className="flex items-center gap-3">
          <Avatar name={sName} size={46} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-section font-bold text-neutral-900">{sName} 멘토</span>
              {verified && <span className="text-micro font-bold text-success bg-success-soft rounded-lg px-2 py-1">합격자 인증</span>}
            </div>
            <p className="text-caption font-bold text-neutral-800 truncate">{[seller?.school, seller?.department].filter(Boolean).join(' ') || '학교 정보 없음'}</p>
            <p className="text-micro text-neutral-600">{[seller ? admitLine(seller) : '', `상담 ${seller?.consult_count ?? 0}회`].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        {seller?.mentor_intro && <p className="text-caption text-neutral-800 leading-relaxed bg-primary-50 rounded-control p-3 mt-3 line-clamp-3 whitespace-pre-wrap">{seller.mentor_intro}</p>}
        <button onClick={() => setShowMentor(true)} disabled={!seller} className="mt-3 w-full py-2.5 rounded-control bg-primary-100 text-primary-800 text-body font-bold disabled:opacity-50">멘토 프로필 보기</button>
      </div>
      {/* 합격 수기 */}
      {seller?.mentor_story ? <div className="mt-2.5"><StoryCard story={seller.mentor_story} title={`${sName} 멘토의 합격 수기`} /></div> : null}
      </>)}
      <div className={`${card} mt-2.5`}>
        <p className="text-body font-bold text-neutral-800 mb-1.5">후기</p>
        {reviews.length === 0 ? <p className="text-caption text-neutral-500">아직 후기가 없어요.</p> : reviews.map((r) => (
          <div key={r.buyer_id} className="py-1.5 border-t first:border-t-0 border-line">
            <p className="text-micro text-primary-700" role="img" aria-label={`별점 5점 중 ${r.rating}점`}><span aria-hidden="true">{'★'.repeat(r.rating)}<span className="text-neutral-300">{'★'.repeat(5 - r.rating)}</span></span></p>
            {r.body && <p className="text-caption text-neutral-800 mt-0.5">{r.body}</p>}
          </div>
        ))}
      </div>
      <p className="text-micro text-neutral-500 mt-2.5">본인 제작 자료만 판매돼요 · 기출 원문 재판매 금지</p>
      {err && <p className="text-caption text-danger mt-2">{err}</p>}

      <div className="fixed bottom-0 inset-x-0 z-40 bg-paper border-t border-primary-200 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        <div className="max-w-[560px] mx-auto flex items-center gap-3">
          <div className="shrink-0">
            <p className="text-section font-bold text-neutral-900">{priceLabel(it.price)}</p>
            {it.price > 0 && <p className="text-micro text-neutral-600">계좌이체</p>}
          </div>
          {owned === 'pending' ? (
            <button disabled className={primaryBtn}>입금 확인 중이에요</button>
          ) : mine ? (
            <button onClick={onShelf} className={primaryBtn}>내가 판매하는 자료예요</button>
          ) : owned ? (
            <button onClick={onLibrary} className={primaryBtn}>내 자료함에서 열기</button>
          ) : it.price === 0 ? (
            <button onClick={claimFree} disabled={busy} className={primaryBtn}>{busy ? '받는 중…' : '무료로 받기'}</button>
          ) : (
            <button onClick={() => setOrder(true)} className={primaryBtn}>구매하기</button>
          )}
        </div>
      </div>
      {order && <PaymentConfirmSheet item={{ title: it.title, subtitle: `${formatLine(filesOf(it))} · 입금 확인 후 내 자료함에서 열 수 있어요`, price: it.price }} seller={it.official ? { name: '꼬집 자체자료', sub: '꼬집 운영진 제작', canConsult: false, onViewProfile: undefined } : { name: `${sName} 멘토`, sub: [seller?.school, seller?.department].filter(Boolean).join(' ') || undefined, canConsult: !!onGoConsult && !mine, onViewProfile: seller ? () => { setOrder(false); setShowMentor(true); } : undefined }} defaultName={profile?.name || ''} onClose={() => setOrder(false)} onRequest={requestTransfer} />}
    </div>
  );
}

// 79b · 받기(구매) 완료
function Done({ title, pending, info, onMarket, onLibrary }: { title: string; pending?: boolean; info?: DoneInfo; onMarket: () => void; onLibrary: () => void }) {
  return (
    <div className="pt-6">
      <Back label={pending ? '입금 확인 중' : '받기 완료'} onClick={onMarket} />
      <span className="w-14 h-14 rounded-full border-[3px] border-primary-600 text-primary-600 mt-10 flex items-center justify-center">{pending ? <Clock size={26} /> : <Check size={26} />}</span>
      <p className="text-section font-bold text-neutral-900 mt-4">{pending ? '입금 확인 중이에요' : '받기 완료'}</p>
      <p className="text-body text-neutral-600 mt-2 leading-relaxed">{pending ? <>운영진이 입금을 확인하면 {title}이(가)<br />내 자료함에서 열려요. 보통 하루 안에 확인해요.</> : `${title}을(를) 내 자료함에 넣어 뒀어요.`}</p>
      {pending && info && (
        <div className={`${card} mt-6 text-left space-y-2`}>
          <div className="flex items-center"><span className="text-caption text-neutral-600">입금할 금액</span><span className="ml-auto text-section font-bold text-primary-800">{won(info.price)}</span></div>
          <div className="flex items-center"><span className="text-caption text-neutral-600">입금자명</span><span className="ml-auto text-body font-bold text-neutral-900">{info.depositor}</span></div>
          <div className="flex items-start"><span className="text-caption text-neutral-600 shrink-0">입금 계좌</span><span className="ml-auto pl-3 text-right text-body font-bold text-neutral-900">{BANK.bank} {BANK.number}{BANK.holder ? <><br /><span className="font-medium text-neutral-600">예금주 {BANK.holder}</span></> : null}</span></div>
        </div>
      )}
      <div className={`${pending && info ? 'mt-5' : 'mt-8'} space-y-2`}>
        <button onClick={onLibrary} className={primaryBtn}>{pending ? '내 자료함 보기' : '내 자료함에서 열기'}</button>
        <button onClick={onMarket} className="w-full py-3.5 rounded-control bg-primary-100 text-primary-800 text-section font-bold">마켓 둘러보기</button>
      </div>
    </div>
  );
}

// ───────── M13 · 내 자료함 (멘토) = 내가 판매하는 자료 ─────────
function SellerShelf({ onRequests, onBack, onSales, onRegister, onLibrary, onOpen }: { onBack: () => void; onSales: () => void; onRequests: () => void; onRegister: () => void; onLibrary: () => void; onOpen: (id: string) => void }) {
  const { profile } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [sum, setSum] = useState<Record<string, { sold: number; month_gross: number }>>({});
  const [tab, setTab] = useState<'on' | 'etc'>('on');
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState<Item | null>(null);
  const [busyId, setBusyId] = useState('');
  const load = useCallback(async () => {
    if (!profile?.id) return;
    const [{ data: d }, { data: s }] = await Promise.all([
      supabase.from('market_items').select('*').eq('seller_id', profile.id).order('created_at', { ascending: false }),
      supabase.rpc('market_seller_summary'),
    ]);
    setItems((d as Item[]) || []);
    const m: Record<string, { sold: number; month_gross: number }> = {};
    for (const r of (s as { item_id: string; sold: number; month_gross: number }[]) || []) m[r.item_id] = r;
    setSum(m);
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);
  async function remove(it: Item) {
    if (!confirm(`'${it.title}' 자료를 삭제할까요?\n이미 산 사람이 있으면 판매만 내려가고, 산 사람은 계속 열 수 있어요.`)) return;
    setBusyId(it.id); setMsg('');
    const { data, error } = await supabase.rpc('market_item_remove', { p_item: it.id });
    setBusyId('');
    if (error || (data !== 'deleted' && data !== 'hidden')) { toast('삭제하지 못했어요. 잠시 후 다시 해 주세요.', 'error'); return; }
    if (data === 'deleted') {
      const mine = filesOf(it).map((f) => f.path).filter((x) => x.startsWith(`${profile?.id}/`));
      if (mine.length) await supabase.storage.from('market-files').remove(mine);
      toast('자료를 삭제했어요');
    } else toast('산 사람이 있어서 판매만 내렸어요. 산 사람은 계속 열 수 있어요.');
    load();
  }
  async function relist(it: Item) {
    setBusyId(it.id);
    const { data, error } = await supabase.rpc('market_item_relist', { p_item: it.id });
    setBusyId('');
    if (error || (data !== 'on_sale' && data !== 'review')) { toast('다시 올리지 못했어요. 잠시 후 다시 해 주세요.', 'error'); return; }
    toast(data === 'on_sale' ? '다시 판매를 시작했어요' : '다시 검수 요청했어요');
    load();
  }
  const [sheet, setSheet] = useState<Item | null>(null);
  async function openFile(it: Item) {
    setMsg('');
    const fs = filesOf(it);
    if (fs.length > 1) { setSheet(it); return; }
    if (fs[0] && !(await openMarketFile(fs[0]))) setMsg('파일을 열지 못했어요. 잠시 후 다시 해 주세요.');
  }
  const on = (items || []).filter((i) => i.status === 'on_sale');
  const etc = (items || []).filter((i) => i.status !== 'on_sale');
  const list = tab === 'on' ? on : etc;
  const monthGross = Object.values(sum).reduce((a, r) => a + (r.month_gross || 0), 0);
  if (editing) return <EditItem item={editing} onBack={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />;
  return (
    <div>
      <Back label="내 자료함" onClick={onBack} />
      <p className="text-caption text-neutral-500 -mt-2 mb-3 px-0.5">내가 판매하는 자료예요</p>
      <div className="flex bg-primary-200 rounded-control p-1 mb-3">
        {([['on', `판매 중 ${on.length}`], ['etc', `검수 중·반려·내림 ${etc.length}`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 py-2 rounded-control text-caption font-bold ${tab === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
        ))}
      </div>
      {items === null ? <LoadingCards />
        : list.length === 0 ? (
          tab === 'on'
            ? <EmptyState title="판매 중인 자료가 없어요" desc="직접 만든 정리본·단어장·오답노트를 올리면 검수 후 마켓에 올라가요." action={<button onClick={onRegister} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">자료 올리기</button>} />
            : <div className={card}><p className="text-caption text-neutral-600">검수 중이거나 반려된 자료가 없어요.</p></div>
        ) : (
          <div className="rounded-card bg-paper divide-y divide-line">
            {list.map((it) => {
              const [lab, cls] = STATUS[it.status] || ['', ''];
              return (
                <div key={it.id} className="p-4">
                <div className="flex items-center gap-3">
                  <button onClick={() => it.status === 'on_sale' && onOpen(it.id)} className="flex items-center gap-3 min-w-0 flex-1 text-left">
                    <PdfIcon />
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-bold text-neutral-900 truncate">{it.title}</span>
                      <span className="block text-micro text-neutral-600 truncate">
                        {it.status === 'on_sale'
                          ? <>{it.price === 0 ? `다운로드 ${dlCount(it)}` : `판매 ${sum[it.id]?.sold ?? it.sales_count}`}{rating(it) ? ` · ★${rating(it)}` : ''} · {priceLabel(it.price)}</>
                          : <><span className={cls}>{lab}</span>{it.status === 'review' ? ' · 보통 1~2일' : ''}{it.status === 'rejected' && it.reject_reason ? ` · ${it.reject_reason}` : ''}</>}
                      </span>
                    </span>
                  </button>
                  <button onClick={() => openFile(it)} className="shrink-0 text-caption font-bold text-primary-600">열기</button>
                </div>
                <div className="flex gap-2 mt-2.5 pl-[52px]">
                  <button disabled={busyId === it.id} onClick={() => setEditing(it)} className="flex-1 py-2 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">수정</button>
                  {it.status === 'hidden'
                    ? <button disabled={busyId === it.id} onClick={() => relist(it)} className="flex-1 py-2 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">다시 올리기</button>
                    : null}
                  <button disabled={busyId === it.id} onClick={() => remove(it)} className="flex-1 py-2 rounded-control bg-danger-soft text-danger text-caption font-bold">{busyId === it.id ? '처리 중…' : '삭제'}</button>
                </div>
                </div>
              );
            })}
          </div>
        )}
      {msg && <p className="text-caption text-danger mt-2">{msg}</p>}
      {sheet && <FilesSheet title={sheet.title} files={filesOf(sheet)} onClose={() => setSheet(null)} />}
      <div className={`${card} mt-3`}>
        <p className="text-section font-bold text-neutral-900">이번 달 판매 {won(monthGross)} · 정산 예정 {won(settlement(monthGross).payout)}</p>
        <p className="text-caption text-neutral-600 mt-1">월 2회 정산 · 수수료율 20%</p>
        <button onClick={onSales} className="mt-3 w-full py-2.5 rounded-control bg-primary-100 text-primary-800 text-body font-bold">판매·정산 보기</button>
      </div>
      <div className="mt-4 px-1 text-caption text-neutral-600 space-y-1.5">
        <p>내가 올린 자료는 언제든 다시 열어 볼 수 있어요.</p>
        <p className="flex flex-wrap gap-x-3"><button onClick={onRegister} className="font-bold text-primary-600">+ 자료 등록</button><button onClick={onRequests} className="font-bold text-primary-600">자료 요청 참고</button><button onClick={onLibrary} className="font-bold text-primary-600">내가 받은 자료 보기</button></p>
      </div>
    </div>
  );
}

// 자료에 파일이 여러 개면 목록에서 하나씩 열거나 받아요
function FilesSheet({ title, files, onClose, onOpened, itemId }: { title: string; files: MFile[]; onClose: () => void; onOpened?: () => void; itemId?: string }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  return createPortal(
    <div className="fixed inset-0 z-[70] bg-[rgba(26,20,36,0.45)] flex items-end justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="자료 파일">
      <div className="w-full max-w-[560px] bg-paper rounded-t-3xl px-5 pt-4 pb-[calc(20px+env(safe-area-inset-bottom))] max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <p className="text-section font-bold text-neutral-900 truncate">{title}</p>
        <p className="text-caption text-neutral-600 mt-0.5">{formatLine(files)} · {mb(totalSize(files))} · PDF·이미지는 바로 열리고, 한글·워드 같은 파일은 내려받아요</p>
        <div className="mt-3 divide-y divide-line">
          {files.map((f) => (
            <div key={f.path} className="flex items-center gap-3 py-2.5">
              <PdfIcon />
              <span className="min-w-0 flex-1"><span className="block text-body font-bold text-neutral-900 truncate">{f.name}</span><span className="block text-micro text-neutral-600">{kindOf(f.name)} · {mb(f.size || 0)}</span></span>
              <button disabled={busy === f.path} onClick={async () => { setBusy(f.path); setErr(''); const ok = await openMarketFile(f, itemId); setBusy(''); if (ok) onOpened?.(); else setErr('파일을 열지 못했어요. 잠시 후 다시 해 주세요.'); }}
                className="shrink-0 text-caption font-bold text-primary-600 disabled:opacity-50">{['pdf', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'txt'].includes(extOf(f.name)) ? '열기' : '받기'}</button>
            </div>
          ))}
        </div>
        {err && <p className="text-caption text-danger mt-1">{err}</p>}
        <button onClick={onClose} className={`${primaryBtn} mt-3`}>닫기</button>
      </div>
    </div>, portalTarget());
}

// ───────── 65 · 내 자료함 ─────────
interface Owned { item_id: string; status: string; created_at: string; opened_at: string | null; market_items: Pick<Item, 'title' | 'seller_id' | 'file_path' | 'file_name' | 'file_size' | 'files' | 'official'> | null }
function MyLibrary({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const { profile } = useAuth();
  const [tab, setTab] = useState<'owned' | 'saved'>('owned');
  const [rows, setRows] = useState<Owned[] | null>(null);
  const [sellers, setSellers] = useState<Record<string, Seller>>({});
  const [msg, setMsg] = useState('');
  const [reviewing, setReviewing] = useState<Owned | null>(null);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!profile?.id) return;
    supabase.from('market_reviews').select('item_id').eq('buyer_id', profile.id).then(({ data, error }) => { if (!error && data) setReviewed(new Set((data as { item_id: string }[]).map((r) => r.item_id))); }, () => {});
    const { data } = await supabase.from('market_purchases')
      .select('item_id, status, created_at, opened_at, market_items(title, seller_id, file_path, file_name, file_size, files, official)')
      .eq('buyer_id', profile.id).neq('status', 'canceled').order('created_at', { ascending: false });
    const list = (data as unknown as Owned[]) || [];
    setRows(list);
    setSellers(await loadSellers(list.map((r) => r.market_items?.seller_id || '')));
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);

  const [sheet, setSheet] = useState<Owned | null>(null);
  const markOpened = (r: Owned) => { if (!r.opened_at) supabase.rpc('market_mark_opened', { p_item: r.item_id }).then(() => load()); };
  async function open(r: Owned) {
    if (!r.market_items) return;
    setMsg('');
    const fs = filesOf(r.market_items);
    if (fs.length > 1) { setSheet(r); return; }
    if (!fs[0] || !(await openMarketFile(fs[0], r.item_id))) { setMsg('파일을 열지 못했어요. 잠시 후 다시 해 주세요.'); return; }
    markOpened(r);
  }

  return (
    <div>
      <Back label="내 자료함" onClick={onBack} />
      <div className="flex rounded-2xl bg-primary-100 p-1 mb-3">
        {([['owned', '구매한 자료'], ['saved', '북마크']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 py-2 rounded-xl text-body font-bold ${tab === k ? 'bg-paper text-primary-600' : 'text-neutral-600'}`}>{l}</button>
        ))}
      </div>
      {tab === 'saved' ? <SavedItems onBack={onBack} onOpen={onOpen} /> : (<>
      {(() => {
        const toReview = (rows || []).find((r) => r.status === 'active' && r.market_items && !reviewed.has(r.item_id));
        return toReview ? (
          <div className="rounded-2xl bg-primary-100 p-4 mb-3">
            <p className="text-body font-bold text-neutral-800">후기를 남겨 주세요</p>
            <p className="text-caption text-neutral-600 mt-0.5">내 후기가 다른 준비생의 자료 선택에 도움이 돼요</p>
            <p className="text-micro text-neutral-500 mt-0.5 truncate">{toReview.market_items?.title}</p>
            <button onClick={() => setReviewing(toReview)} className="mt-2.5 px-4 py-2 rounded-xl bg-paper text-primary-800 text-caption font-bold">후기 작성하기</button>
          </div>
        ) : null;
      })()}
      {rows === null ? <LoadingCards />
        : rows.length === 0 ? <EmptyState title="받은 자료가 없어요" desc="마켓에서 합격자 자료를 받으면 여기에 모여요." action={<button onClick={onBack} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">마켓 둘러보기</button>} />
        : (
          <div className="rounded-card bg-paper divide-y divide-line">
            {rows.map((r) => (
              <div key={r.item_id} className="flex items-center gap-3 p-4">
                <PdfIcon />
                <div className="min-w-0 flex-1">
                  <p className="text-body font-bold text-neutral-900 truncate">{r.market_items?.title || '내려간 자료'}</p>
                  <p className="text-micro text-neutral-600 truncate">{r.market_items?.official ? '꼬집 자체자료' : sellerLine(sellers[r.market_items?.seller_id || ''])} {r.market_items ? ` · ${formatLine(filesOf(r.market_items))} ${mb(totalSize(filesOf(r.market_items)))}` : ''} · {new Date(r.created_at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} {r.status === 'pending' ? '신청' : '구매'}</p>
                </div>
                {r.status === 'pending' ? (
                  <span className="text-caption font-bold text-primary-600 shrink-0">입금 확인 중</span>
                ) : (<>
                  {reviewed.has(r.item_id) ? <span className="text-micro text-neutral-500">후기 완료</span> : <button onClick={() => setReviewing(r)} className="text-caption font-semibold text-neutral-600">후기</button>}
                  <button onClick={() => open(r)} className="text-caption font-bold text-primary-600">열기</button>
                </>)}
              </div>
            ))}
          </div>
        )}
      {msg && <p className="text-caption text-danger mt-2">{msg}</p>}
      {sheet?.market_items && <FilesSheet title={sheet.market_items.title} files={filesOf(sheet.market_items)} onClose={() => setSheet(null)} onOpened={() => markOpened(sheet)} itemId={sheet.item_id} />}
      <p className="text-micro text-neutral-500 mt-3 leading-relaxed">받은 자료는 언제든 다시 열 수 있어요. 열어 보지 않은 유료 자료는 구매 후 7일 안에 환불돼요.</p>
      </>)}
      {reviewing && <ReviewSheet row={reviewing} onClose={() => { setReviewing(null); load(); }} />}
    </div>
  );
}

// 내 자료함 > 북마크: 저장한 마켓 자료 (판매 중인 것만)
function SavedItems({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const { profile } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    if (!profile?.id) return;
    let alive = true;
    (async () => {
      const ids = await myBookmarkIds(profile.id, 'market');
      if (!ids.length) { if (alive) setItems([]); return; }
      const { data } = await supabase.from('market_items').select('*').in('id', ids).eq('status', 'on_sale');
      const byId = new Map(((data as Item[]) || []).map((x) => [x.id, x]));
      if (alive) setItems(ids.map((i) => byId.get(i)).filter((x): x is Item => !!x));
    })();
    return () => { alive = false; };
  }, [profile?.id]);
  if (items === null) return <LoadingCards />;
  if (items.length === 0) return <EmptyState title="저장한 자료가 없어요" desc="마음에 드는 자료에서 저장을 누르면 여기에 모여요." action={<button onClick={onBack} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">마켓 둘러보기</button>} />;
  return (
    <div className="rounded-card bg-paper divide-y divide-line">
      {items.map((x) => (
        <button key={x.id} onClick={() => onOpen(x.id)} className="flex items-center gap-3 p-4 w-full text-left">
          <PdfIcon />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-bold text-neutral-900 truncate">{x.title}</span>
            <span className="block text-micro text-neutral-600 truncate">{[x.category, x.school].filter(Boolean).join(' · ')} · {priceLabel(x.price)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function ReviewSheet({ row, onClose }: { row: Owned; onClose: () => void }) {
  const [stars, setStars] = useState(5);
  const [body, setBody] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'ok' | 'err'>('idle');
  async function save() {
    setState('saving');
    const { data, error } = await supabase.rpc('market_review', { p_item: row.item_id, p_rating: stars, p_body: body.trim() });
    setState(error || data !== 'ok' ? 'err' : 'ok');
    if (!error && data === 'ok') { awardMission('mission_review_market', row.item_id); setTimeout(onClose, 700); }
  }
  return createPortal(
    <div className="fixed inset-0 z-[70] bg-[rgba(26,20,36,0.45)] flex items-end justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="후기 쓰기">
      <div className="w-full max-w-[560px] bg-paper rounded-t-3xl px-5 pt-4 pb-[calc(20px+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
        <p className="text-section font-bold text-neutral-900">후기 쓰기</p>
        <p className="text-caption text-neutral-600 mt-0.5 truncate">{row.market_items?.title}</p>
        <div className="flex gap-1 mt-3">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} onClick={() => setStars(n)} aria-label={`${n}점`}><Star size={28} className={n <= stars ? 'fill-primary-600 text-primary-600' : 'text-primary-200'} /></button>
          ))}
        </div>
        <textarea aria-label="후기" value={body} onChange={(e) => setBody(e.target.value.slice(0, 300))} rows={3} placeholder="어떤 점이 도움이 됐나요? (선택)" className="w-full mt-3 rounded-xl bg-primary-50 p-3 text-body outline-none" />
        {state === 'err' && <p className="text-caption text-danger mt-1">저장하지 못했어요.</p>}
        <button onClick={save} disabled={state === 'saving'} className={`${primaryBtn} mt-3`}>{state === 'ok' ? '고마워요!' : state === 'saving' ? '저장 중…' : '후기 남기기'}</button>
      </div>
    </div>, portalTarget());
}

// ───────── M7 · 자료 등록 (멘토) ─────────
function Register({ onBack, prefill, onRequests }: { onBack: () => void; prefill?: RegisterPrefill; onRequests?: () => void }) {
  const { profile } = useAuth();
  const [files, setFiles] = useState<File[]>([]); // 여러 파일 · 여러 형식
  const [title, setTitle] = useState(prefill?.title || '');
  const [desc, setDesc] = useState('');
  const [cat, setCat] = useState<string>(prefill?.category || MARKET_CATEGORIES[0]);
  const [free, setFree] = useState(true);
  const [price, setPrice] = useState(4900);
  const [agree, setAgree] = useState(false);
  const [state, setState] = useState<'idle' | 'saving' | 'done'>('idle');
  const [err, setErr] = useState('');
  const p = free ? 0 : price;
  const st = settlement(p);
  const priceOk = free || (price >= 1000 && price <= 100000);
  const ok = files.length > 0 && title.trim().length >= 2 && agree && priceOk;
  // PDF 고르기 / 끌어다 놓기 공통 확인
  const [drag, setDrag] = useState(false);
  function pick(list: FileList | File[] | null | undefined) {
    setErr('');
    const all = Array.from(list || []);
    if (!all.length) return;
    const okExt = new Set(FILE_ACCEPT.split(',').map((s) => s.slice(1)));
    const bad = all.filter((f) => !okExt.has(extOf(f.name)));
    const big = all.filter((f) => okExt.has(extOf(f.name)) && f.size > MAX_BYTES);
    const good = all.filter((f) => okExt.has(extOf(f.name)) && f.size <= MAX_BYTES);
    const merged = [...files];
    for (const f of good) if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
    const added = merged.slice(0, MAX_FILES).length - files.length;
    setFiles(merged.slice(0, MAX_FILES));
    if (!title && good[0]) setTitle(good[0].name.replace(/\.[^.]+$/, '').slice(0, 60));
    const msgs: string[] = [];
    if (bad.length) msgs.push(`${bad.map((f) => f.name).join(', ')}: 올릴 수 없는 형식이에요`);
    if (big.length) msgs.push(`${big.map((f) => f.name).join(', ')}: 50MB가 넘어요`);
    if (merged.length > MAX_FILES) msgs.push(`파일은 ${MAX_FILES}개까지 올릴 수 있어요`);
    if (msgs.length) setErr(msgs.join(' · '));
    if (added > 0) toast(`파일 ${added}개를 첨부했어요`);
  }
  // 올리는 칸 밖에 떨어뜨려도 브라우저가 파일을 열어 버리지 않게 막아요
  useEffect(() => {
    const stop = (e: DragEvent) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); };
    window.addEventListener('dragover', stop); window.addEventListener('drop', stop);
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
  }, []);

  const [progress, setProgress] = useState('');
  async function submit() {
    if (!ok || !files.length || !profile?.id) return;
    setState('saving'); setErr('');
    const uploaded: MFile[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setProgress(`파일 올리는 중 ${i + 1}/${files.length}`);
      const ext = extOf(f.name) || 'bin';
      const path = `${profile.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const type = EXT_MIME[ext] || f.type || 'application/octet-stream';
      const up = await supabase.storage.from('market-files').upload(path, f, { contentType: type, upsert: false });
      if (up.error) {
        if (uploaded.length) await supabase.storage.from('market-files').remove(uploaded.map((u) => u.path));
        setState('idle'); setProgress(''); setErr(`${f.name}을(를) 올리지 못했어요. 형식과 크기(50MB 이하)를 확인해 주세요.`); return;
      }
      uploaded.push({ path, name: f.name, size: f.size });
    }
    setProgress('');
    const cards = await loadSellers([profile.id]);
    const { error } = await supabase.from('market_items').insert({
      title: title.trim(), description: desc.trim(), category: cat, price: p,
      school: cards[profile.id]?.school || null,
      file_path: uploaded[0].path, file_name: uploaded.length > 1 ? `${uploaded[0].name} 외 ${uploaded.length - 1}개` : uploaded[0].name,
      file_size: totalSize(uploaded), files: uploaded,
      ...(prefill?.requestId ? { request_id: prefill.requestId } : {}),
    });
    if (error) { await supabase.storage.from('market-files').remove(uploaded.map((u) => u.path)); setState('idle'); setErr('등록하지 못했어요. 멘토 계정인지 확인해 주세요.'); return; }
    setState('done');
  }

  if (state === 'done') return (
    <div className="pt-6">
      <Back label="검수 요청" onClick={onBack} />
      <span className="w-14 h-14 rounded-full border-[3px] border-primary-600 text-primary-600 mt-10 flex items-center justify-center"><Check size={26} /></span>
      <p className="text-section font-bold text-neutral-900 mt-4">검수 요청했어요</p>
      <p className="text-body text-neutral-600 mt-1.5">보통 1~2일 안에 확인하고, 통과하면 마켓에 올라가요.</p>
      <button onClick={onBack} className={`${primaryBtn} mt-8`}>확인</button>
    </div>
  );

  const label = 'text-caption font-bold text-neutral-800 mb-1.5 block';
  const input = 'w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body outline-none border border-transparent focus:border-primary-400';
  return (
    <div className="pb-28">
      <Back label="자료 등록" onClick={onBack} />
      <p className="text-caption text-neutral-600 -mt-1 mb-3">직접 만든 자료만 올릴 수 있어요. 기출 원문은 판매할 수 없어요.</p>
      {prefill ? <p className="text-caption font-bold text-primary-800 bg-primary-50 rounded-xl px-3.5 py-2.5 mb-3">학생 요청에 맞춰 올리는 자료예요. 검수를 통과하면 요청한 학생들에게 알림이 가요.</p>
        : onRequests && <button onClick={onRequests} className="inline-flex items-center gap-1 text-caption font-bold text-primary-600 px-1 py-1.5 mb-3"><Hand size={13} /> 자료 요청 참고</button>}
      <label
        onDragEnter={(e) => { e.preventDefault(); setDrag(true); }}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!drag) setDrag(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}
        className={`block rounded-card p-card cursor-pointer transition-colors ${drag ? 'bg-primary-200' : 'bg-primary-200'}`}>
        <input type="file" accept={FILE_ACCEPT} multiple className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
        {drag ? (
          <span className="flex items-center justify-center gap-2 py-2 text-section font-bold text-primary-600"><Upload size={17} /> 여기에 놓으면 올라가요</span>
        ) : (
          <>
            <span className="flex items-center gap-2 text-section font-bold text-primary-800"><Upload size={17} /> {files.length ? `파일 ${files.length}개 첨부됨 · 더 올리기` : '파일 올리기'}</span>
            <span className="block text-micro text-neutral-600 mt-1">여러 개를 한 번에 끌어다 놓거나 눌러서 골라 주세요 · PDF·이미지·한글·워드·PPT·엑셀·ZIP · 파일당 50MB · 최대 {MAX_FILES}개</span>
          </>
        )}
      </label>
      {files.length > 0 && (
        <AttachedFiles className="mt-2" items={files.map((f, i) => ({ id: `${i}-${f.name}-${f.size}`, name: f.name, size: f.size }))}
          onRemove={(id) => setFiles((a) => a.filter((f, i) => `${i}-${f.name}-${f.size}` !== id))} />
      )}
      {err && <p className="text-caption text-danger mt-1.5 px-1">{err}</p>}
      <div className={`${card} mt-3 space-y-4`}>
      <div><span className={label}>제목</span><input aria-label="자료 제목" className={input} value={title} onChange={(e) => setTitle(e.target.value.slice(0, 60))} placeholder="예: 한양대 영어 핵심 어휘 1200" /></div>
      <div><span className={label}>자료 설명</span><textarea aria-label="자료 설명" className={input} rows={3} value={desc} onChange={(e) => setDesc(e.target.value.slice(0, 1000))} placeholder="어떤 내용인지, 누구에게 도움이 되는지 적어 주세요" /></div>
      {/* 분류: 피그마 WF M7 드롭다운 (어휘·문법·논리·독해·오답노트·학계서·면접) */}
      <div><span className={label}>분류</span>
        <div className="relative w-1/2 min-w-[176px]">
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="분류"
            className="w-full appearance-none rounded-control bg-neutral-100 pl-3.5 pr-9 py-2.5 text-body font-semibold text-primary-600 outline-none border border-transparent focus:border-primary-400">
            {MARKET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <ChevronLeft size={15} className="absolute right-3 top-1/2 -translate-y-1/2 -rotate-90 text-primary-600 pointer-events-none" />
        </div>
      </div>
      <div><span className={label}>가격</span>
        <div className="flex gap-1.5 mb-2">
          {([[true, '무료'], [false, '유료']] as const).map(([v, l]) => (<button key={l} onClick={() => setFree(v)} className={`text-caption font-semibold px-3.5 py-1.5 rounded-full ${free === v ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{l}</button>))}
        </div>
        {!free && <input aria-label="가격" className={input} inputMode="numeric" value={price ? price.toLocaleString('ko-KR') : ''} onChange={(e) => setPrice(Number(e.target.value.replace(/[^0-9]/g, '')) || 0)} placeholder="1,000원 ~ 100,000원" />}
      </div>
      </div>
      <div className="mt-3 rounded-card bg-primary-200 p-card text-caption">
        {free ? <p className="text-primary-800 font-bold">무료 자료는 바로 받을 수 있어서 처음 이름을 알리기에 좋아요.</p> : (
          <>
            <p className="font-bold text-neutral-800">예상 정산액 {won(st.payout)} <span className="font-medium text-neutral-600">(판매가 {won(st.price)}, 수수료 {Math.round(st.rate * 100)}%)</span></p>
            <p className="text-neutral-600 mt-0.5">수수료에 결제 수수료·부가세가 포함돼요. 정산은 월 2회(1~15일분은 말일, 16일~말일분은 다음 달 15일), 1만원부터 지급해요. 지금 구매는 꼬집 계좌로 계좌이체를 받고, 입금이 확인되면 판매로 잡혀요.</p>
            {!priceOk && <p className="text-danger mt-1">가격은 1,000원~100,000원으로 정해 주세요.</p>}
          </>
        )}
      </div>
      <button onClick={() => setAgree((v) => !v)} className="mt-3 w-full rounded-card bg-paper p-card flex items-start gap-2.5 text-left">
        <span className={`w-5 h-5 mt-0.5 rounded-md shrink-0 flex items-center justify-center ${agree ? 'bg-primary-600 text-white' : 'bg-primary-200'}`}>{agree && <Check size={13} />}</span>
        <span className="text-caption text-neutral-800">직접 만든 자료이며, 기출 원문을 그대로 담지 않았어요.</span>
      </button>
      <div className="fixed bottom-0 inset-x-0 z-40 bg-paper/95 border-t border-primary-200 px-5 pt-3 pb-[calc(30px+env(safe-area-inset-bottom))]"><div className="max-w-[560px] mx-auto"><button onClick={submit} disabled={!ok || state === 'saving'} className={primaryBtn}>{state === 'saving' ? (progress || '올리는 중…') : '검수 요청하기'}</button></div></div>
    </div>
  );
}

// ───────── M8 · 판매·정산 (멘토) ─────────
// ───────── 내 자료 수정 ─────────
function EditItem({ item, onBack, onSaved }: { item: Item; onBack: () => void; onSaved: () => void }) {
  const { profile } = useAuth();
  const [title, setTitle] = useState(item.title);
  const [desc, setDesc] = useState(item.description || '');
  const [cat, setCat] = useState<string>(item.category || MARKET_CATEGORIES[0]);
  const [free, setFree] = useState(item.price === 0);
  const [price, setPrice] = useState(item.price || 4900);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState('');
  const [err, setErr] = useState('');
  const isOp = !!item.official || !!(profile as unknown as { is_operator?: boolean } | null)?.is_operator;
  const p = free ? 0 : price;
  const priceOk = free || (price >= 1000 && price <= 100000);
  const ok = title.trim().length >= 2 && priceOk && !saving;
  function pick(list: FileList | null) {
    setErr('');
    const okExt = new Set(FILE_ACCEPT.split(',').map((x) => x.slice(1)));
    const all = Array.from(list || []);
    const good = all.filter((f) => okExt.has(extOf(f.name)) && f.size <= MAX_BYTES).slice(0, MAX_FILES);
    if (good.length < all.length) setErr('올릴 수 없는 형식이거나 50MB가 넘는 파일은 뺐어요.');
    setNewFiles(good);
  }
  async function save() {
    if (!ok || !profile?.id) return;
    setSaving(true); setErr('');
    let files: MFile[] | null = null;
    if (newFiles.length) {
      const uploaded: MFile[] = [];
      for (let i = 0; i < newFiles.length; i++) {
        const f = newFiles[i];
        setProgress(`파일 올리는 중 ${i + 1}/${newFiles.length}`);
        const ext = extOf(f.name) || 'bin';
        const path = `${profile.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const up = await supabase.storage.from('market-files').upload(path, f, { contentType: EXT_MIME[ext] || f.type || 'application/octet-stream', upsert: false });
        if (up.error) {
          if (uploaded.length) await supabase.storage.from('market-files').remove(uploaded.map((u) => u.path));
          setSaving(false); setProgress(''); setErr(`${f.name}을(를) 올리지 못했어요.`); return;
        }
        uploaded.push({ path, name: f.name, size: f.size });
      }
      files = uploaded;
      setProgress('');
    }
    const { data, error } = await supabase.rpc('market_item_edit', { p_item: item.id, p_title: title.trim(), p_desc: desc.trim(), p_category: cat, p_price: p, p_files: files });
    setSaving(false);
    if (error || (data !== 'ok' && data !== 'review')) {
      if (files) await supabase.storage.from('market-files').remove(files.map((f) => f.path));
      setErr(data === 'bad_price' ? '가격은 무료 또는 1,000원~100,000원이에요.' : data === 'bad_title' ? '제목을 2자 이상 써 주세요.' : '저장하지 못했어요. 잠시 후 다시 해 주세요.'); return;
    }
    toast(data === 'review' ? '수정했어요. 다시 검수 후 마켓에 올라가요.' : '수정했어요');
    onSaved();
  }
  const label = 'text-caption font-bold text-neutral-800 mb-1.5 block';
  const input = 'w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body outline-none border border-transparent focus:border-primary-400';
  const cur = filesOf(item);
  return (
    <div className="pb-28">
      <Back label="자료 수정" onClick={onBack} />
      {!isOp && item.status === 'on_sale' && <p className="text-caption text-neutral-600 -mt-1 mb-3">파일을 바꾸면 다시 검수를 받아요. 제목·소개·가격만 고치면 바로 반영돼요.</p>}
      <div className={`${card} space-y-4`}>
        <div>
          <span className={label}>제목</span>
          <input aria-label="자료 제목" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 60))} className={input} />
        </div>
        <div>
          <span className={label}>자료 소개</span>
          <textarea aria-label="자료 소개" value={desc} onChange={(e) => setDesc(e.target.value.slice(0, 1000))} rows={5} className={`${input} resize-none`} />
        </div>
        <div>
          <span className={label}>분류</span>
          <div className="flex flex-wrap gap-1.5">
            {MARKET_CATEGORIES.map((c) => (
              <button key={c} onClick={() => setCat(c)} className={`text-caption font-semibold px-3 py-1.5 rounded-xl ${cat === c ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>{c}</button>
            ))}
          </div>
        </div>
        <div>
          <span className={label}>가격</span>
          <div className="flex gap-2 mb-2">
            <button onClick={() => setFree(true)} className={`flex-1 py-2.5 rounded-xl text-caption font-bold ${free ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>무료</button>
            <button onClick={() => setFree(false)} className={`flex-1 py-2.5 rounded-xl text-caption font-bold ${!free ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>유료</button>
          </div>
          {!free && <input aria-label="가격" type="number" inputMode="numeric" value={price} onChange={(e) => setPrice(Number(e.target.value) || 0)} className={input} />}
          {!priceOk && <p className="text-micro text-danger mt-1">1,000원~100,000원 사이로 정해 주세요.</p>}
        </div>
        <div>
          <span className={label}>파일</span>
          <div className="space-y-1.5">
            {(newFiles.length ? newFiles.map((f) => ({ name: f.name, size: f.size })) : cur).map((f) => (
              <div key={f.name + f.size} className="flex items-center gap-2 rounded-xl bg-neutral-100 px-3 py-2.5">
                <FileText size={15} className="text-primary-600 shrink-0" />
                <span className="text-caption text-neutral-800 truncate">{f.name}</span>
                <span className="ml-auto text-micro text-neutral-500 shrink-0">{mb(f.size)}</span>
              </div>
            ))}
          </div>
          <label className="mt-2 inline-flex items-center gap-1.5 text-caption font-bold text-primary-600 cursor-pointer">
            <Upload size={14} /> {newFiles.length ? '다른 파일로 다시 고르기' : '파일 바꾸기'}
            <input type="file" multiple accept={FILE_ACCEPT} className="hidden" onChange={(e) => pick(e.target.files)} />
          </label>
          {newFiles.length > 0 && <button onClick={() => setNewFiles([])} className="ml-3 text-caption font-bold text-neutral-500">바꾸기 취소</button>}
        </div>
      </div>
      {err && <p className="text-caption text-danger mt-2">{err}</p>}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-paper border-t border-primary-200 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        <div className="max-w-[560px] mx-auto">
          <button onClick={save} disabled={!ok} className={primaryBtn}>{saving ? (progress || '저장 중…') : '저장하기'}</button>
        </div>
      </div>
    </div>
  );
}

const STATUS: Record<string, [string, string]> = {
  review: ['검수 중', 'text-primary-600'], on_sale: ['판매 중', 'text-success'], rejected: ['반려', 'text-danger'], hidden: ['내림', 'text-neutral-500'],
};
function Sales({ onBack, onRegister }: { onBack: () => void; onRegister: () => void }) {
  const { profile } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [sum, setSum] = useState<Record<string, { sold: number; gross: number; month_sold: number; month_gross: number }>>({});

  useEffect(() => {
    if (!profile?.id) return;
    (async () => {
      const [{ data: d }, { data: s }] = await Promise.all([
        supabase.from('market_items').select('*').eq('seller_id', profile.id).order('created_at', { ascending: false }),
        supabase.rpc('market_seller_summary'),
      ]);
      setItems((d as Item[]) || []);
      const m: typeof sum = {};
      for (const r of (s as { item_id: string; sold: number; gross: number; month_sold: number; month_gross: number }[]) || []) m[r.item_id] = r;
      setSum(m);
    })();
  }, [profile?.id]);

  const [payouts, setPayouts] = useState<{ id: string; amount: number; gross: number; paid_at: string; memo: string | null }[]>([]);
  const [consult, setConsult] = useState<{ n: number; gross: number } | null>(null);
  useEffect(() => {
    if (!profile?.id) return;
    const ms = new Date(); ms.setDate(1); ms.setHours(0, 0, 0, 0);
    supabase.from('consult_payments').select('amount, confirmed_at').eq('mentor_id', profile.id).eq('status', 'paid').gte('confirmed_at', ms.toISOString())
      .then(({ data, error }) => { if (!error) { const rows = (data as { amount: number }[]) || []; setConsult({ n: rows.length, gross: rows.reduce((a, r) => a + (r.amount || 0), 0) }); } });
  }, [profile?.id]);
  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('mentor_payouts').select('id, amount, gross, paid_at, memo').eq('mentor_id', profile.id).order('paid_at', { ascending: false }).limit(24)
      .then(({ data }) => setPayouts((data as typeof payouts) || []));
  }, [profile?.id]);
  const monthGross = Object.values(sum).reduce((a, r) => a + r.month_gross, 0);
  const monthPayout = settlement(monthGross).payout;

  return (
    <div>
      <Back label="판매·정산" onClick={onBack} />
      <div className="grid grid-cols-2 gap-2">
        <div className={card}><p className="text-screen font-bold text-neutral-900">{won(monthGross)}</p><p className="text-micro text-neutral-600 mt-0.5">이번 달 판매</p></div>
        <div className={card}><p className="text-screen font-bold text-neutral-900">{won(monthPayout)}</p><p className="text-micro text-neutral-600 mt-0.5">정산 예정 (수수료 뺀 금액)</p></div>
      </div>
      <div className="flex items-center mt-5 mb-2 px-1"><p className="text-body font-bold text-neutral-800">내 자료</p><button onClick={onRegister} className="ml-auto text-caption font-bold text-primary-600">+ 자료 등록</button></div>
      {items === null ? <LoadingCards />
        : items.length === 0 ? <EmptyState title="아직 올린 자료가 없어요" desc="직접 만든 정리본·단어장·오답노트를 올려 보세요." action={<button onClick={onRegister} className="px-5 py-3 rounded-control bg-primary-600 text-white text-body font-bold">자료 올리기</button>} />
        : (
          <div className="rounded-card bg-paper divide-y divide-line">
            {items.map((it) => {
              const [lab, cls] = STATUS[it.status] || ['', ''];
              return (
                <div key={it.id} className="flex items-center gap-3 p-4">
                  <PdfIcon />
                  <div className="min-w-0 flex-1">
                    <p className="text-body font-bold text-neutral-900 truncate">{it.title}</p>
                    <p className="text-micro text-neutral-600 truncate">받은 사람 {sum[it.id]?.sold ?? it.sales_count} · 다운로드 {dlCount(it)}{rating(it) ? ` · ★${rating(it)}` : ''} · <span className={cls}>{lab}</span>{it.status === 'review' ? ' · 보통 1~2일' : ''}{it.status === 'rejected' && it.reject_reason ? ` · ${it.reject_reason}` : ''}</p>
                  </div>
                  <span className="text-caption font-bold text-primary-600 shrink-0">{priceLabel(it.price)}</span>
                </div>
              );
            })}
          </div>
        )}
      <p className="text-body font-bold text-neutral-800 mt-5 mb-2 px-1">상담 수익</p>
      <div className={card}>
        {consult && consult.n > 0 ? (
          <div className="flex items-center"><div><p className="text-body font-bold text-neutral-900">이번 달 상담 {consult.n}건</p><p className="text-micro text-neutral-600">입금 확인된 상담료 · 정산 때 수수료를 빼고 보내 드려요</p></div><span className="ml-auto text-body font-bold text-primary-600">{won(consult.gross)}</span></div>
        ) : <p className="text-caption text-neutral-600">학생이 꼬집 계좌로 상담료를 보내고 운영진이 확인하면 여기에 쌓여요. 정산할 때 수수료를 빼고 같이 보내 드려요.</p>}
      </div>
      <p className="text-body font-bold text-neutral-800 mt-5 mb-2 px-1">정산 내역</p>
      {payouts.length === 0 ? <div className={card}><p className="text-caption text-neutral-600">아직 받은 정산금이 없어요.</p></div> : (
        <div className="rounded-card bg-paper divide-y divide-line">
          {payouts.map((p) => (
            <div key={p.id} className="flex items-center px-4 py-3">
              <div><p className="text-body font-bold text-neutral-900">{new Date(p.paid_at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })} 정산</p><p className="text-micro text-neutral-600">판매 {won(p.gross)}{p.memo ? ` · ${p.memo}` : ''}</p></div>
              <span className="ml-auto text-body font-bold text-success">{won(p.amount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ───────── 운영진 · 입금 확인 (계좌이체) ─────────
interface Pending { id: string; item_title: string; price: number; depositor: string | null; buyer_name: string | null; created_at: string; guest?: boolean; code?: string; contact?: string | null }
interface GuestPending { id: string; item_title: string; price: number; depositor: string; contact: string | null; code: string; created_at: string }
function Transfers({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<Pending[] | null>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const [m, g] = await Promise.all([supabase.rpc('market_pending_transfers'), supabase.rpc('market_guest_pending')]);
    const guests: Pending[] = ((g.data as GuestPending[]) || []).map((r) => ({ id: r.id, item_title: r.item_title, price: r.price, depositor: r.depositor, buyer_name: null, created_at: r.created_at, guest: true, code: r.code, contact: r.contact }));
    setRows([...((m.data as Pending[]) || []), ...guests].sort((a, b) => a.created_at.localeCompare(b.created_at)));
  }, []);
  useEffect(() => { load(); }, [load]);
  async function decide(r: Pending, ok: boolean) {
    if (!ok && !confirm('이 신청을 취소할까요? 입금이 안 된 경우에만 취소해 주세요.')) return;
    setBusy(r.id);
    if (r.guest) await supabase.rpc('market_guest_confirm', { p_order: r.id, p_ok: ok, p_urls: [] });
    else await supabase.rpc('market_confirm_transfer', { p_purchase: r.id, p_ok: ok });
    setBusy(''); load();
  }
  return (
    <div>
      <Back label="입금 확인" onClick={onBack} />
      <p className="text-caption text-neutral-600 -mt-1 mb-3">입금자명·금액이 맞는 입금은 자동으로 확인돼요. 여기 남은 건 자동으로 못 맞춘 신청이에요. 통장에서 확인하고 눌러 주세요.</p>
      {rows === null ? <LoadingCards />
        : rows.length === 0 ? <EmptyState title="확인할 입금이 없어요" desc="새 신청이 들어오면 여기에 보여요." />
        : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className={card}>
                <p className="text-body font-bold text-neutral-900">{r.item_title}</p>
                <p className="text-caption text-neutral-600 mt-0.5">입금자명 <b className="text-neutral-800">{r.depositor || '-'}</b> · {won(r.price)} · {r.guest ? <>비회원 · 확인코드 <b className="text-neutral-800">{r.code}</b>{r.contact ? ` · ${r.contact}` : ''}</> : <>회원 {r.buyer_name || '-'}</>}</p>
                <p className="text-micro text-neutral-500 mt-0.5">{new Date(r.created_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 신청</p>
                <div className="flex gap-2 mt-2.5">
                  <button disabled={busy === r.id} onClick={() => decide(r, false)} className="flex-1 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">취소</button>
                  <button disabled={busy === r.id} onClick={() => decide(r, true)} className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold">입금 확인</button>
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

// ───────── 운영진 · 자료 검수 ─────────
const REJECT_REASONS = ['기출 원문이 그대로 들어 있어요', '직접 만든 자료로 보기 어려워요', '내용이 너무 적거나 읽기 어려워요', '개인정보가 들어 있어요'];
function ReviewQueue({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<Item[] | null>(null);
  const [sellers, setSellers] = useState<Record<string, Seller>>({});
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState<Item | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('market_items').select('*').eq('status', 'review').order('created_at');
    const list = (data as Item[]) || [];
    setRows(list); setSellers(await loadSellers(list.map((i) => i.seller_id)));
  }, []);
  useEffect(() => { load(); }, [load]);
  const [sheet, setSheet] = useState<Item | null>(null);
  async function openFile(it: Item) {
    const fs = filesOf(it);
    if (fs.length > 1) { setSheet(it); return; }
    if (fs[0]) await openMarketFile(fs[0]);
  }
  async function decide(it: Item, status: 'on_sale' | 'rejected', reason?: string) {
    setBusy(it.id);
    await supabase.from('market_items').update({ status, reject_reason: reason || null }).eq('id', it.id);
    setBusy(''); setRejecting(null); load();
  }
  return (
    <div>
      <Back label="자료 검수" onClick={onBack} />
      {sheet && <FilesSheet title={sheet.title} files={filesOf(sheet)} onClose={() => setSheet(null)} />}
      <p className="text-caption text-neutral-600 -mt-1 mb-3">파일을 열어 보고 직접 만든 자료인지, 기출 원문을 그대로 옮기지 않았는지 확인해 주세요. 결과는 판매자에게 알림으로 가요.</p>
      {rows === null ? <LoadingCards />
        : rows.length === 0 ? <EmptyState title="검수할 자료가 없어요" desc="멘토가 새 자료를 올리면 여기에 보여요." />
        : (
          <div className="space-y-2">
            {rows.map((it) => (
              <div key={it.id} className={card}>
                <p className="text-body font-bold text-neutral-900">{it.title}</p>
                <p className="text-caption text-neutral-600 mt-0.5">{it.official ? '꼬집 자체자료' : sellerLine(sellers[it.seller_id])} · {it.category} · {priceLabel(it.price)} · {formatLine(filesOf(it))} {mb(totalSize(filesOf(it)))}</p>
                {it.description && <p className="text-caption text-neutral-600 mt-1 whitespace-pre-line">{it.description}</p>}
                <div className="flex gap-2 mt-2.5">
                  <button onClick={() => openFile(it)} className="flex-1 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">{filesOf(it).length > 1 ? `파일 ${filesOf(it).length}개 보기` : '파일 열기'}</button>
                  <button disabled={busy === it.id} onClick={() => setRejecting(it)} className="flex-1 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">반려</button>
                  <button disabled={busy === it.id} onClick={() => decide(it, 'on_sale')} className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold">승인</button>
                </div>
                {rejecting?.id === it.id && (
                  <div className="mt-2.5 rounded-xl bg-primary-50 p-2.5 space-y-1.5">
                    <p className="text-caption font-bold text-neutral-800">반려 사유를 골라 주세요</p>
                    {REJECT_REASONS.map((r) => (
                      <button key={r} onClick={() => decide(it, 'rejected', r)} className="block w-full text-left text-caption text-neutral-800 bg-paper rounded-lg px-3 py-2">{r}</button>
                    ))}
                    <button onClick={() => setRejecting(null)} className="text-micro text-neutral-600 px-1">취소</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

// ───────── 운영진 · 멘토 정산 ─────────
interface Due { mentor_id: string; mentor_name: string | null; market_n: number; market_gross: number; consult_n: number; consult_gross: number; since: string | null }
const dueGross = (r: Due) => (r.market_gross || 0) + (r.consult_gross || 0);
function Payouts({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<Due[] | null>(null);
  const [individual, setIndividual] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('mentor_payout_due');
    setRows((data as Due[]) || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  async function pay(r: Due) {
    const st = settlement(dueGross(r), { individual: individual[r.mentor_id] !== false });
    if (!confirm(`${r.mentor_name || '멘토'}님께 ${won(st.payout)}을 보냈나요? 기록하면 멘토에게 알림이 가요.`)) return;
    setBusy(r.mentor_id);
    const { data } = await supabase.rpc('market_record_payout', { p_mentor: r.mentor_id, p_gross: st.price, p_fee: st.fee, p_tax: st.tax, p_amount: st.payout, p_memo: [r.market_n ? `자료 ${r.market_n}건` : '', r.consult_n ? `상담 ${r.consult_n}건` : ''].filter(Boolean).join(' · ') });
    setBusy(''); if (data === 'ok') { setDone(r.mentor_name || '멘토'); load(); }
  }
  return (
    <div>
      <Back label="멘토 정산" onClick={onBack} />
      <p className="text-caption text-neutral-600 -mt-1 mb-3">지난 정산 뒤로 입금이 확인된 자료 판매와 상담료예요. 멘토에게 계좌이체한 다음 '이체했어요'를 눌러 기록해 주세요.</p>
      {done && <p className="text-caption text-success mb-2">{done}님 정산을 기록했어요.</p>}
      {rows === null ? <LoadingCards />
        : rows.length === 0 ? <EmptyState title="정산할 금액이 없어요" desc="입금이 확인된 자료 판매나 상담료가 생기면 여기에 보여요." />
        : (
          <div className="space-y-2">
            {rows.map((r) => {
              const ind = individual[r.mentor_id] !== false;
              const st = settlement(dueGross(r), { individual: ind });
              return (
                <div key={r.mentor_id} className={card}>
                  <p className="text-body font-bold text-neutral-900">{r.mentor_name || '멘토'} <span className="text-micro font-medium text-neutral-600">· {[r.market_n ? `자료 ${r.market_n}건` : '', r.consult_n ? `상담 ${r.consult_n}건` : ''].filter(Boolean).join(' · ')}{r.since ? ` · ${new Date(r.since).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} 정산 이후` : ''}</span></p>
                  <div className="mt-2 text-caption space-y-1">
                    {r.market_gross > 0 && <p className="flex text-neutral-600"><span>자료 판매</span><span className="ml-auto">{won(r.market_gross)}</span></p>}
                    {r.consult_gross > 0 && <p className="flex text-neutral-600"><span>상담료</span><span className="ml-auto">{won(r.consult_gross)}</span></p>}
                    <p className="flex text-neutral-600"><span>꼬집 수수료 {Math.round(st.rate * 100)}%</span><span className="ml-auto">−{won(st.fee)}</span></p>
                    {ind && <p className="flex text-neutral-600"><span>원천징수 3.3%</span><span className="ml-auto">−{won(st.tax)}</span></p>}
                    <p className="flex font-bold text-primary-800"><span>보낼 금액</span><span className="ml-auto">{won(st.payout)}</span></p>
                  </div>
                  <label className="flex items-center gap-2 mt-2 text-micro text-neutral-600">
                    <input type="checkbox" checked={ind} onChange={(e) => setIndividual((m) => ({ ...m, [r.mentor_id]: e.target.checked }))} /> 개인(사업자 아님) · 3.3% 떼기
                  </label>
                  <button disabled={busy === r.mentor_id} onClick={() => pay(r)} className="w-full mt-2.5 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold">이체했어요</button>
                </div>
              );
            })}
          </div>
        )}
    </div>
  );
}

// ───────── 운영진 · 멘토 합격자 인증 (WF 55·58) ─────────
interface Verif { id: string; mentor_id: string; school_dept: string; admit_year: number | null; admission_type: string | null; prev_school_type: string | null; doc_path: string; created_at: string }
const VERIFY_REJECT = ['서류에서 합격 사실을 확인할 수 없어요', '이름이나 학교가 서류와 달라요', '서류가 흐려서 읽을 수 없어요'];
function VerifyQueue({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<Verif[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('mentor_verifications').select('id, mentor_id, school_dept, admit_year, admission_type, prev_school_type, doc_path, created_at').eq('status', 'pending').order('created_at');
    if (error) { setRows([]); return; }
    const list = (data as Verif[]) || [];
    setRows(list);
    const ids = [...new Set(list.map((r) => r.mentor_id))];
    if (ids.length) {
      const { data: ps } = await supabase.from('profiles').select('id, name').in('id', ids);
      const m: Record<string, string> = {}; for (const p of (ps as { id: string; name: string }[]) || []) m[p.id] = p.name; setNames(m);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  async function openDoc(r: Verif) {
    const win = window.open('', '_blank');
    const { data } = await supabase.storage.from('note-images').createSignedUrl(r.doc_path, 600);
    if (data?.signedUrl && win) win.location.href = data.signedUrl; else win?.close();
  }
  async function decide(r: Verif, ok: boolean, reason?: string) {
    setBusy(r.id);
    await supabase.from('mentor_verifications').update({ status: ok ? 'approved' : 'rejected', reject_reason: reason || null, reviewed_at: new Date().toISOString() }).eq('id', r.id);
    setBusy(''); setRejecting(''); load();
  }
  return (
    <div>
      <Back label="멘토 인증" onClick={onBack} />
      <p className="text-caption text-neutral-600 -mt-1 mb-3">합격증·학생증 같은 서류를 열어 보고 이름·학교가 맞는지 확인해 주세요. 결과는 멘토에게 알림으로 가요.</p>
      {rows === null ? <LoadingCards />
        : rows.length === 0 ? <EmptyState title="확인할 인증 요청이 없어요" desc="합격자가 서류를 올리면 여기에 보여요." />
        : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className={card}>
                <p className="text-body font-bold text-neutral-900">{names[r.mentor_id] || '멘토'} · {r.school_dept}</p>
                <p className="text-caption text-neutral-600 mt-0.5">{[r.admit_year ? `${r.admit_year}학년도` : '', r.admission_type, r.prev_school_type].filter(Boolean).join(' · ')}</p>
                <div className="flex gap-2 mt-2.5">
                  <button onClick={() => openDoc(r)} className="flex-1 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">서류 열기</button>
                  <button disabled={busy === r.id} onClick={() => setRejecting(r.id)} className="flex-1 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">보완 요청</button>
                  <button disabled={busy === r.id} onClick={() => decide(r, true)} className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold">승인</button>
                </div>
                {rejecting === r.id && (
                  <div className="mt-2.5 rounded-xl bg-primary-50 p-2.5 space-y-1.5">
                    {VERIFY_REJECT.map((x) => <button key={x} onClick={() => decide(r, false, x)} className="block w-full text-left text-caption text-neutral-800 bg-paper rounded-lg px-3 py-2">{x}</button>)}
                    <button onClick={() => setRejecting('')} className="text-micro text-neutral-600 px-1">취소</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

// ───────── 운영진 도구 (피그마 WF 66) · 프로필 > 운영진 도구에서 열어요 ─────────
export type OpsView = 'menu' | 'transfers' | 'consult' | 'review' | 'verify' | 'payouts' | 'groups' | 'mentors' | 'downloads';
export function OperatorTools({ onClose, initial = 'menu' }: { onClose: () => void; initial?: OpsView }) {
  const [k, setK] = useState<OpsView>(initial);
  const [counts, setCounts] = useState<{ t: number; c: number; r: number; v: number } | null>(null);
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);
  useEffect(() => {
    if (k !== 'menu') return;
    (async () => {
      const [t, c, r, v, g] = await Promise.all([
        supabase.rpc('market_pending_transfers'),
        supabase.rpc('consult_pending_transfers'),
        supabase.from('market_items').select('id', { count: 'exact', head: true }).eq('status', 'review'),
        supabase.from('mentor_verifications').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.rpc('market_guest_pending'),
      ]);
      setCounts({ t: (Array.isArray(t.data) ? t.data.length : 0) + (Array.isArray(g.data) ? g.data.length : 0), c: Array.isArray(c.data) ? c.data.length : 0, r: r.count || 0, v: v.error ? 0 : v.count || 0 });
    })();
  }, [k]);
  const back = () => setK('menu');
  const items: [typeof k, string, string, number | undefined][] = [
    ['transfers', '자료 입금 확인', '계좌이체 신청 · 입금자명·금액 확인 후 처리', counts?.t],
    ['consult', '상담료 확인', '상담료 계좌이체 · 확인하면 학생·멘토에게 알림', counts?.c],
    ['review', '자료 검수', '멘토가 올린 PDF 승인·반려', counts?.r],
    ['verify', '멘토 인증', '합격 서류 확인 · 승인하면 멘토 계정으로 전환', counts?.v],
    ['mentors', '가입한 멘토', '멘토 계정 목록 · 인증 상태 · 프로필 · 상담 내역', undefined],
    ['payouts', '멘토 정산', '판매 금액 − 수수료 20% − 3.3% · 이체 후 기록', undefined],
    ['groups', '스터디그룹 전체', '모든 스터디그룹의 멤버 · 멤버별 학습현황(오답노트·기출·단어)', undefined],
    ['downloads', '유입·다운로드', '인스타 DM(CTA)·스레드·카톡으로 들어온 방문 · 받은 사람 · 가입', undefined],
  ];
  return createPortal(
    <div className="fixed inset-0 z-[65] bg-primary-100 overflow-y-auto" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-[480px] mx-auto px-4 pt-4 pb-10">
        {k === 'menu' ? (
          <>
            <Back label="운영진 도구" onClick={onClose} />
            <p className="text-caption text-neutral-600 -mt-1 mb-3">운영진 계정에만 보이는 메뉴예요. 처리하면 당사자에게 알림이 가요.</p>
            <div className="rounded-card bg-paper">
              {items.map(([key, t, d, n]) => (
                <button key={key} onClick={() => setK(key)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left border-b last:border-b-0 border-line">
                  <span className="flex-1 min-w-0"><span className="block text-body font-bold text-neutral-900">{t}</span><span className="block text-micro text-neutral-600 mt-0.5">{d}</span></span>
                  {!!n && <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-danger text-white text-micro font-bold flex items-center justify-center">{n}</span>}
                  <ChevronLeft size={17} className="rotate-180 text-neutral-500 shrink-0" />
                </button>
              ))}
            </div>
          </>
        ) : k === 'transfers' ? <Transfers onBack={back} /> : k === 'consult' ? <ConsultTransfers onBack={back} /> : k === 'review' ? <ReviewQueue onBack={back} /> : k === 'verify' ? <VerifyQueue onBack={back} /> : k === 'groups' ? <AllGroups onBack={back} /> : k === 'mentors' ? <OpsMentors onBack={back} onVerify={() => setK('verify')} /> : k === 'downloads' ? <OpsDownloads onBack={back} /> : <Payouts onBack={back} />}
      </div>
    </div>, portalTarget());
}

// ───────── 운영진 · 스터디그룹 전체 (운영진은 모든 그룹·멤버 기록을 읽을 수 있어요: 20261207120000) ─────────
function AllGroups({ onBack }: { onBack: () => void }) {
  const { groups } = useMyStudyGroups(true);
  return <MyStudyGroupsScreen groups={groups} onBack={onBack} all />;
}

// ───────── 운영진 · 상담료 입금 확인 ─────────
interface CPending { id: string; title: string; amount: number; depositor: string | null; student_name: string | null; mentor_name: string | null; created_at: string }
function ConsultTransfers({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<CPending[] | null>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('consult_pending_transfers');
    setRows(error ? [] : ((data as CPending[]) || []));
  }, []);
  useEffect(() => { load(); }, [load]);
  async function decide(id: string, ok: boolean) {
    if (!ok && !confirm('이 신청을 취소할까요? 입금이 안 된 경우에만 취소해 주세요.')) return;
    setBusy(id);
    await supabase.rpc('consult_confirm_transfer', { p_id: id, p_ok: ok });
    setBusy(''); load();
  }
  return (
    <div>
      <Back label="상담료 확인" onClick={onBack} />
      <p className="text-caption text-neutral-600 -mt-1 mb-3">통장에서 입금자명과 금액을 확인하고 눌러 주세요. 확인하면 학생과 멘토에게 알림이 가고, 멘토 정산에 상담료가 잡혀요.</p>
      {rows === null ? <LoadingCards />
        : rows.length === 0 ? <EmptyState title="확인할 상담료가 없어요" desc="학생이 '입금했어요'를 누르면 여기에 보여요." />
        : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className={card}>
                <p className="text-body font-bold text-neutral-900 truncate">{r.title || '멘토 상담'}</p>
                <p className="text-caption text-neutral-600 mt-0.5">입금자명 <b className="text-neutral-800">{r.depositor || '-'}</b> · {won(r.amount)} · 학생 {r.student_name || '-'} · 멘토 {r.mentor_name || '-'}</p>
                <p className="text-micro text-neutral-500 mt-0.5">{new Date(r.created_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 신청</p>
                <div className="flex gap-2 mt-2.5">
                  <button disabled={busy === r.id} onClick={() => decide(r.id, false)} className="flex-1 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">취소</button>
                  <button disabled={busy === r.id} onClick={() => decide(r.id, true)} className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold">입금 확인</button>
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  );
}
