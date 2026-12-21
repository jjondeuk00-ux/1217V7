import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, FileText, Loader2, BarChart3, BookOpen, MessagesSquare, ChevronRight, ChevronLeft, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { logMarketDownload } from '@/lib/marketDownloads';
import { won, BANK } from '@/lib/pricing';
import { trackVisit, setGoIntent, type GoIntent } from '@/lib/track';

// 비회원 자료 구매 화면 (?item=<자료 id>)
//  - 무료 자료: 로그인 없이 바로 받기
//  - 유료 자료: 입금자명 입력 → 계좌 안내 → 운영진이 입금 확인하면 받기 버튼이 열려요(입금 알림 자동 매칭을 연결하면 자동)
//  - 주문은 이 기기에 저장되고, 주소(?order=&code=)로도 다시 열 수 있어요.

interface GFile { path: string; name: string; size: number }
interface GItem { id: string; title: string; description: string; price: number; school: string | null; category: string; files: GFile[] | null; file_path: string | null; file_name: string | null; file_size: number | null; sales_count: number }
interface GOrder { order: string; code: string; item: string; depositor: string; price: number; t: number }
interface DFile { name: string; size: number; url: string }
interface GListItem { id: string; title: string; price: number; school: string | null; category: string; sales_count: number; rating_sum: number; rating_count: number; file_count: number; created_at: string }

const ORDERS_KEY = 'guest_orders';
const KAKAO_ROOM = 'https://open.kakao.com/o/pz3kBBEi';

function loadOrders(): GOrder[] {
  try { return (JSON.parse(localStorage.getItem(ORDERS_KEY) || '[]') as GOrder[]).filter((o) => Date.now() - o.t < 90 * 86400_000); } catch { return []; }
}
function saveOrder(o: GOrder) {
  try { localStorage.setItem(ORDERS_KEY, JSON.stringify([o, ...loadOrders().filter((x) => x.order !== o.order)].slice(0, 20))); } catch { /* ignore */ }
}
const filesOf = (it: GItem): GFile[] => (it.files && it.files.length ? it.files : it.file_path ? [{ path: it.file_path, name: it.file_name || '자료', size: it.file_size || 0 }] : []);
const mb = (n: number) => (n > 0 ? `${(n / 1024 / 1024).toFixed(1)}MB` : '');
const card = 'rounded-card bg-paper p-card';
const btn = 'w-full py-3.5 rounded-2xl bg-primary-600 text-white text-body font-bold disabled:opacity-50';

export function GuestMarket({ onLogin, onSignup }: { onLogin: () => void; onSignup: () => void }) {
  const params = new URLSearchParams(window.location.search);
  const itemId = params.get('item') || '';
  const urlOrder = params.get('order') || '';
  const urlCode = params.get('code') || '';
  // 보던 자료(없으면 '' = 목록 둘러보기). ?item= 로 들어오면 그 자료부터, 아니면 카탈로그.
  const [activeId, setActiveId] = useState(itemId);
  const [item, setItem] = useState<GItem | null | undefined>(undefined);
  const [order, setOrder] = useState<GOrder | null>(() => {
    const all = loadOrders();
    if (urlOrder && urlCode) return all.find((o) => o.order === urlOrder) || { order: urlOrder, code: urlCode, item: itemId, depositor: '', price: 0, t: Date.now() };
    return all.find((o) => o.item === itemId) || null;
  });

  useEffect(() => { trackVisit(); }, []);
  useEffect(() => {
    const id = activeId || order?.item;
    if (!id) { setItem(null); return; }
    setItem(undefined);
    supabase.rpc('market_guest_item', { p_item: id }).then(({ data }) => setItem(((data as GItem[]) || [])[0] || null), () => setItem(null));
  }, [activeId, order?.item]);

  const openItem = (id: string) => { setActiveId(id); history.replaceState(null, '', `?item=${id}`); window.scrollTo(0, 0); };
  const backToList = () => { setActiveId(''); setOrder(null); history.replaceState(null, '', '?market'); window.scrollTo(0, 0); };
  const detail = !!activeId || !!order; // 특정 자료/주문 화면 vs 카탈로그

  return (
    <div className="min-h-screen bg-primary-100">
      <div className="max-w-[480px] mx-auto px-4 pt-5 pb-16">
        <div className="flex items-center mb-4">
          {detail && !order ? <button onClick={backToList} className="mr-1.5 -ml-1 text-primary-600" aria-label="목록으로"><ChevronLeft size={22} /></button> : null}
          <span className="text-section font-black text-neutral-900">꼬집 <span className="text-primary-600">자료 마켓</span></span>
          <button onClick={() => { trackVisit('cta', 'login'); onLogin(); }} className="ml-auto text-caption font-bold text-primary-600">로그인</button>
        </div>
        {!detail ? (
          <CatalogView onOpen={openItem} />
        ) : item === undefined ? (
          <div className="py-24 flex justify-center"><Loader2 className="animate-spin text-primary-600" /></div>
        ) : item === null && !order ? (
          <div className={card}>
            <p className="text-body font-bold text-neutral-900">자료를 찾을 수 없어요</p>
            <p className="text-caption text-neutral-600 mt-1">판매가 끝났거나 주소가 잘못됐어요.</p>
            <button onClick={backToList} className="mt-3 text-caption font-bold text-primary-600">다른 자료 둘러보기</button>
          </div>
        ) : order ? (
          <OrderView order={order} item={item || null} />
        ) : item ? (
          item.price === 0 ? <FreeView item={item} /> : <BuyView item={item} onOrdered={(o) => { saveOrder(o); setOrder(o); history.replaceState(null, '', `?item=${o.item}&order=${o.order}&code=${o.code}`); }} />
        ) : null}
        {detail && item ? <MoreInKkojib onGo={(to) => { trackVisit('cta', to); setGoIntent(to); onSignup(); }} onBrowse={backToList} /> : null}
      </div>
    </div>
  );
}

// 비회원 카탈로그 — 판매 중 자료를 로그인 없이 둘러봐요 (market_guest_list)
function CatalogView({ onOpen }: { onOpen: (id: string) => void }) {
  const [list, setList] = useState<GListItem[] | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'popular' | 'new'>('popular');
  useEffect(() => {
    supabase.rpc('market_guest_list').then(({ data }) => setList((data as GListItem[]) || []), () => setList([]));
  }, []);
  const shown = (list || [])
    .filter((i) => {
      const kw = q.trim().toLowerCase().replace(/\s+/g, '');
      return !kw || [i.title, i.school, i.category].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, '').includes(kw);
    })
    .sort((a, b) => (sort === 'new' ? b.created_at.localeCompare(a.created_at) : b.sales_count - a.sales_count || b.created_at.localeCompare(a.created_at)));
  return (
    <div>
      <div className={card + ' mb-3'}>
        <p className="text-[16px] font-black text-neutral-900">합격 선배들이 만든 자료</p>
        <p className="text-[12px] text-[#6f6a80] mt-1 leading-[1.6]">로그인 없이 둘러보고, 계좌이체로 바로 받을 수 있어요.</p>
      </div>
      <div className="relative mb-2.5">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="자료·학교로 검색" aria-label="자료 검색" className="w-full rounded-[14px] bg-white pl-10 pr-3 py-2.5 text-[14px] outline-none border border-transparent focus:border-primary-400" />
      </div>
      <div className="flex items-center gap-2 mb-2 px-1 text-[13px] font-bold">
        {([['popular', '인기순'], ['new', '최신순']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setSort(k)} className={sort === k ? 'text-primary-700' : 'text-neutral-400'}>{l}</button>
        ))}
      </div>
      {list === null ? (
        <div className="py-20 flex justify-center"><Loader2 className="animate-spin text-primary-600" /></div>
      ) : shown.length === 0 ? (
        <div className={card}>
          <p className="text-[14px] font-bold text-neutral-900">{q.trim() ? '검색 결과가 없어요' : '아직 올라온 자료가 없어요'}</p>
          <p className="text-[13px] text-[#6f6a80] mt-1">{q.trim() ? '다른 단어로 찾아보세요.' : '합격 선배들의 자료가 곧 올라와요.'}</p>
        </div>
      ) : (
        <div className="rounded-[20px] bg-white divide-y divide-neutral-200">
          {shown.map((it) => <GCard key={it.id} it={it} onOpen={onOpen} />)}
        </div>
      )}
    </div>
  );
}

function GCard({ it, onOpen }: { it: GListItem; onOpen: (id: string) => void }) {
  const rating = it.rating_count > 0 ? (it.rating_sum / it.rating_count).toFixed(1) : '';
  return (
    <button onClick={() => onOpen(it.id)} className="w-full text-left flex gap-3 items-start px-4 py-3.5">
      <span className="inline-flex items-center justify-center size-9 rounded-control bg-primary-100 text-primary-600 shrink-0 mt-0.5"><FileText size={18} /></span>
      <span className="min-w-0 flex-1">
        {it.school ? <span className="inline-block text-[11px] font-bold text-primary-600 bg-primary-100 rounded-full px-2 py-0.5 mb-1">{it.school}</span> : null}
        <span className="block text-[15px] font-bold text-neutral-900 truncate">{it.title}</span>
        <span className="flex flex-wrap items-center gap-x-2 mt-1 text-[12px]">
          <span className={`font-bold ${it.price === 0 ? 'text-[#3d8f61]' : 'text-primary-600'}`}>{it.price === 0 ? '무료' : won(it.price)}</span>
          <span className="text-neutral-400">{it.category}</span>
          <span className="text-neutral-400">{it.price === 0 ? '받은 사람' : '판매'} {it.sales_count}{rating ? ` · ★${rating}` : ''}</span>
          {it.file_count > 0 ? <span className="text-neutral-400">· 파일 {it.file_count}개</span> : null}
        </span>
      </span>
      <ChevronRight size={18} className="text-primary-300 shrink-0 mt-1.5" />
    </button>
  );
}

function ItemHead({ item }: { item: GItem }) {
  const fs = filesOf(item);
  return (
    <div className={card}>
      {item.school ? <span className="inline-block text-micro font-bold text-primary-600 bg-primary-100 rounded-full px-2.5 py-1 mb-2">{item.school}</span> : null}
      <p className="text-section font-black text-neutral-900 leading-snug">{item.title}</p>
      <p className="text-screen font-black text-primary-600 mt-2">{item.price === 0 ? '무료' : won(item.price)}</p>
      {item.description ? <p className="text-caption text-neutral-600 mt-3 whitespace-pre-line leading-[1.65]">{item.description}</p> : null}
      {fs.length ? (
        <div className="mt-3 space-y-1.5">
          {fs.map((f) => (
            <div key={f.path} className="flex items-center gap-2 rounded-xl bg-primary-50 px-3 py-2.5">
              <FileText size={16} className="text-primary-600 shrink-0" />
              <span className="text-caption text-neutral-800 truncate">{f.name}</span>
              <span className="ml-auto text-micro text-neutral-500 shrink-0">{mb(f.size)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function FreeView({ item }: { item: GItem }) {
  const [busy, setBusy] = useState('');
  async function open(f: GFile) {
    setBusy(f.path);
    const viewable = /\.(pdf|jpe?g|png|webp|gif|txt)$/i.test(f.name);
    const win = viewable ? window.open('', '_blank') : null;
    const { data } = await supabase.functions.invoke('market-guest', { body: { action: 'free', item: item.id } });
    const url = ((data as { files?: DFile[] })?.files || []).find((x) => x.name === f.name)?.url;
    setBusy('');
    if (!url) { win?.close(); alert('파일을 열지 못했어요. 잠시 후 다시 해 주세요.'); return; }
    logMarketDownload(item.id, f.name); // 링크로 들어온 비회원 받기 기록 · 다운로드 수
    if (win) win.location.href = url; else window.location.href = url;
  }
  return (
    <div className="space-y-3">
      <ItemHead item={item} />
      <div className="space-y-2">
        {filesOf(item).map((f) => (
          <button key={f.path} disabled={busy === f.path} onClick={() => open(f)} className={btn + ' flex items-center justify-center gap-2'}>
            {busy === f.path ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />} {filesOf(item).length > 1 ? `${f.name} 받기` : '무료로 받기'}
          </button>
        ))}
      </div>
      <p className="text-micro text-neutral-500 text-center">로그인 없이 바로 받을 수 있어요</p>
    </div>
  );
}

function BuyView({ item, onOrdered }: { item: GItem; onOrdered: (o: GOrder) => void }) {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit() {
    const n = name.trim();
    if (n.length < 2) { setErr('입금하실 때 쓰는 이름을 적어 주세요.'); return; }
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('market_guest_order', { p_item: item.id, p_depositor: n, p_contact: contact.trim() });
    setBusy(false);
    const row = ((data as { order_id: string; code: string }[]) || [])[0];
    if (error || !row) { setErr(error?.message.includes('too_many') ? '지금 주문이 몰렸어요. 잠시 후 다시 해 주세요.' : '주문을 만들지 못했어요. 잠시 후 다시 해 주세요.'); return; }
    onOrdered({ order: row.order_id, code: row.code, item: item.id, depositor: n, price: item.price, t: Date.now() });
  }
  return (
    <div className="space-y-3">
      <ItemHead item={item} />
      <div className={card}>
        <p className="text-body font-bold text-neutral-900">로그인 없이 계좌이체로 구매</p>
        <p className="text-micro text-neutral-600 mt-1 leading-[1.6]">입금이 확인되면 이 화면에 받기 버튼이 열려요.</p>
        <label className="block text-caption font-bold text-neutral-800 mt-4 mb-1.5">입금자명</label>
        <input aria-label="입금자명" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="통장에 찍힐 이름 (예: 홍길동)" className="w-full rounded-xl border border-neutral-300 px-3.5 py-3 text-body outline-none focus:border-primary-600" />
        <label className="block text-caption font-bold text-neutral-800 mt-3 mb-1.5">연락처 <span className="font-normal text-neutral-500">(선택, 문제 생길 때만 연락드려요)</span></label>
        <input aria-label="연락처" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={60} placeholder="전화번호 또는 이메일" className="w-full rounded-xl border border-neutral-300 px-3.5 py-3 text-body outline-none focus:border-primary-600" />
        {err ? <p className="text-micro text-danger mt-2">{err}</p> : null}
        <button disabled={busy} onClick={submit} className={btn + ' mt-4'}>{busy ? '잠시만요...' : `${won(item.price)} 구매하기`}</button>
      </div>
    </div>
  );
}

function OrderView({ order, item }: { order: GOrder; item: GItem | null }) {
  const [status, setStatus] = useState<string>('pending');
  const [info, setInfo] = useState<{ title: string; price: number; depositor: string } | null>(item ? { title: item.title, price: order.price || item.price, depositor: order.depositor } : null);
  const [files, setFiles] = useState<DFile[] | null>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  const check = useCallback(async () => {
    const { data } = await supabase.rpc('market_guest_order_status', { p_order: order.order, p_code: order.code });
    const row = ((data as { status: string; item_title: string; price: number; depositor: string }[]) || [])[0];
    if (!row) { setStatus('not_found'); return 'not_found'; }
    setInfo({ title: row.item_title, price: row.price, depositor: row.depositor });
    setStatus(row.status);
    if (row.status === 'active') {
      const { data: d } = await supabase.functions.invoke('market-guest', { body: { action: 'files', order: order.order, code: order.code } });
      setFiles(((d as { files?: DFile[] })?.files) || []);
    }
    return row.status;
  }, [order.order, order.code]);

  useEffect(() => {
    let stop = false;
    const loop = async () => {
      const s = await check();
      if (stop || s !== 'pending') return;
      timer.current = window.setTimeout(loop, 4000);
    };
    loop();
    return () => { stop = true; if (timer.current) clearTimeout(timer.current); };
  }, [check]);

  async function copy() {
    try { await navigator.clipboard.writeText(BANK.raw); } catch { /* ignore */ }
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  }
  async function reopen(f: DFile) {
    // 받기 링크는 30분짜리라 오래되면 새로 받아요
    const { data: d } = await supabase.functions.invoke('market-guest', { body: { action: 'files', order: order.order, code: order.code } });
    const fresh = ((d as { files?: DFile[] })?.files || []).find((x) => x.name === f.name);
    logMarketDownload(order.item, f.name, { order: order.order, code: order.code });
    window.location.href = (fresh || f).url;
  }

  if (status === 'not_found') return (
    <div className={card}><p className="text-body font-bold text-neutral-900">주문을 찾을 수 없어요</p><p className="text-caption text-neutral-600 mt-1">주소가 잘렸을 수 있어요. 카톡방으로 문의해 주세요.</p></div>
  );
  if (status === 'canceled') return (
    <div className={card}><p className="text-body font-bold text-neutral-900">취소된 주문이에요</p><p className="text-caption text-neutral-600 mt-1">입금하셨는데 취소로 보이면 카톡방으로 알려 주세요.</p></div>
  );

  if (status === 'active') return (
    <div className="space-y-3">
      <div className={card + ' text-center'}>
        <span className="inline-flex items-center justify-center size-12 rounded-full bg-primary-600 text-white"><Check size={24} /></span>
        <p className="text-section font-black text-neutral-900 mt-3">입금이 확인됐어요</p>
        <p className="text-caption text-neutral-600 mt-1">{info?.title}</p>
      </div>
      <div className="space-y-2">
        {files === null ? <div className="py-6 flex justify-center"><Loader2 className="animate-spin text-primary-600" /></div>
          : files.length === 0 ? <p className="text-caption text-neutral-600 text-center">파일을 준비하고 있어요. 잠시 후 새로고침해 주세요.</p>
          : files.map((f) => (
            <button key={f.name} onClick={() => reopen(f)} className={btn + ' flex items-center justify-center gap-2'}><Download size={18} /> {f.name} 받기</button>
          ))}
      </div>
      <p className="text-micro text-neutral-500 text-center leading-[1.6]">이 화면 주소를 저장해 두면 나중에도 다시 받을 수 있어요.<br />확인코드 <b className="text-neutral-800">{order.code}</b></p>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className={card}>
        <p className="text-caption text-neutral-600">{info?.title}</p>
        <p className="text-section font-black text-neutral-900 mt-1 leading-snug"><span className="text-primary-600">{info?.depositor || order.depositor}</span> 이름으로<br />{won(info?.price || order.price)}을 보내 주세요</p>
        <div className="mt-4 rounded-2xl bg-primary-50 p-4">
          <p className="text-micro text-neutral-600">{BANK.bank} · 예금주 {BANK.holder}</p>
          <div className="flex items-center mt-1">
            <span className="text-section font-black text-neutral-900 tracking-tight">{BANK.number}</span>
            <button onClick={copy} className="ml-auto inline-flex items-center gap-1 rounded-full bg-paper px-3 py-1.5 text-micro font-bold text-primary-600">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? '복사됨' : '복사'}</button>
          </div>
        </div>
        <ul className="mt-3 space-y-1 text-micro text-neutral-600 leading-[1.6]">
          <li>· 입금자명과 금액을 정확히 맞춰 보내 주세요. 확인되는 대로 받기 버튼이 열려요.</li>
          <li>· 다른 이름으로 보내셨거나 오래 걸리면 카톡방으로 확인코드를 알려 주세요.</li>
        </ul>
      </div>
      <div className={card + ' flex items-center gap-3'}>
        <Loader2 size={20} className="animate-spin text-primary-600 shrink-0" />
        <div>
          <p className="text-body font-bold text-neutral-900">입금을 기다리고 있어요</p>
          <p className="text-micro text-neutral-600">확인되면 이 화면에 받기 버튼이 나타나요. 창을 닫았다면 같은 링크를 다시 열어 주세요.</p>
        </div>
      </div>
      <p className="text-micro text-neutral-500 text-center leading-[1.6]">확인코드 <b className="text-neutral-800">{order.code}</b> · 창을 닫아도 같은 기기에서 링크를 다시 열면 이어져요.<br /><a href={KAKAO_ROOM} target="_blank" rel="noreferrer" className="underline">카톡방 문의</a></p>
    </div>
  );
}

// 자료 화면 아래 · 꼬집에서 더 할 수 있는 것 (누르면 가입/로그인 후 그 화면으로 바로 이동)
function MoreInKkojib({ onGo, onBrowse }: { onGo: (to: GoIntent) => void; onBrowse: () => void }) {
  const tiles: { to: GoIntent; icon: typeof BarChart3; t: string; d: string }[] = [
    { to: 'exam', icon: BarChart3, t: '기출분석', d: 'OMR 자동채점 · 학교별 분석' },
    { to: 'word', icon: BookOpen, t: '단어장', d: '기출 어휘 외우고 복습하기' },
    { to: 'consult', icon: MessagesSquare, t: '합격자 상담', d: '먼저 붙은 선배에게 물어보기' },
  ];
  return (
    <div className="mt-6">
      <p className="text-body font-bold text-neutral-900 px-1">꼬집에서 이어서 준비해요</p>
      <div className="grid grid-cols-3 gap-2 mt-2.5">
        {tiles.map(({ to, icon: Icon, t, d }) => (
          <button key={to} onClick={() => onGo(to)} className="rounded-card bg-paper p-3 text-left">
            <span className="inline-flex items-center justify-center size-9 rounded-control bg-primary-100 text-primary-600"><Icon size={18} /></span>
            <p className="text-body font-bold text-neutral-900 mt-2">{t}</p>
            <p className="text-micro text-neutral-600 mt-0.5 leading-[1.4]">{d}</p>
          </button>
        ))}
      </div>
      <button onClick={onBrowse} className="mt-2 w-full flex items-center rounded-card bg-primary-600 px-4 py-3.5 text-white">
        <span className="text-body font-bold">더 많은 자료 보러가기</span>
        <ChevronRight size={18} className="ml-auto" />
      </button>
      <p className="text-micro text-neutral-500 text-center mt-2">자료 더보기는 로그인 없이, 학습 기능은 가입 후 이어져요</p>
    </div>
  );
}
