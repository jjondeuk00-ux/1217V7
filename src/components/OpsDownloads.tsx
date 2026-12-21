import { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { EmptyState } from '@/components/EmptyState';
import { LoadingCards } from '@/components/LoadingCards';
import { Card, ScreenHeader } from '@/components/ConsultShared';

// 운영진 도구 > 유입·다운로드 (2026-12-21)
// 인스타 DM(CTA)·프로필 링크·스레드·카톡으로 들어온 사람을 전부 세요: 방문 → CTA 누름 → 받은 사람 → 새로 가입
// 데이터: RPC ops_inflow(기간) (운영진만), market_downloads 최근 기록, market_items.download_count (전체 기간 받은 사람 수)

type Row = { scope: 'item' | 'total'; item_id: string | null; label: string; visitors: number; cta: number; downloads: number; signups: number };
type It = { id: string; title: string; price: number; status: string; download_count?: number | null };
type Dl = { item_id: string; user_id: string | null; channel: string; ref: string | null; src: string | null; file_name: string | null; created_at: string };

const PERIODS: [number | null, string][] = [[7, '최근 7일'], [30, '최근 30일'], [null, '전체']];
const ORDER = ['인스타 DM(CTA)', '인스타그램', '스레드', '카카오톡', '바로 들어옴'];
const byLabel = (a: Row, b: Row) => { const x = ORDER.indexOf(a.label), y = ORDER.indexOf(b.label); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || b.visitors + b.downloads - (a.visitors + a.downloads); };
const sum = (rs: Row[], k: 'visitors' | 'cta' | 'downloads' | 'signups') => rs.reduce((n, r) => n + (r[k] || 0), 0);
const when = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const srcName = (ref: string | null, src: string | null) => {
  if (ref === 'backfill') return '이전 기록';
  if (src === 'threads') return '스레드';
  if (src === 'instagram_dm' || (ref && /dm|cta|forcreator|manychat/i.test(ref))) return '인스타 DM(CTA)';
  if (src === 'instagram' || (ref && /^ig|^insta/i.test(ref))) return '인스타그램';
  if (src === 'kakao') return '카카오톡';
  return ref || (src && src !== 'web' ? src : '바로 들어옴');
};

// 방문 · CTA · 받은 사람 · 가입 네 칸
function Nums({ r, big }: { r: Pick<Row, 'visitors' | 'cta' | 'downloads' | 'signups'>; big?: boolean }) {
  const cells: [string, number][] = [['방문', r.visitors], ['CTA', r.cta], ['받은 사람', r.downloads], ['가입', r.signups]];
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {cells.map(([l, v]) => (
        <div key={l} className={`rounded-xl bg-primary-100 px-2 ${big ? 'py-2.5' : 'py-1.5'} text-center`}>
          <p className={`${big ? 'text-section' : 'text-body'} font-bold ${l === '받은 사람' ? 'text-primary-700' : 'text-neutral-900'}`}>{v}</p>
          <p className="text-micro text-neutral-600">{l}</p>
        </div>
      ))}
    </div>
  );
}

function SourceTable({ rows }: { rows: Row[] }) {
  return (
    <div className="mt-2">
      <div className="grid grid-cols-[1fr_40px_40px_52px_36px] gap-1 text-micro text-neutral-500 px-0.5 pb-1 border-b border-line">
        <span>출처</span><span className="text-right">방문</span><span className="text-right">CTA</span><span className="text-right">받은 사람</span><span className="text-right">가입</span>
      </div>
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[1fr_40px_40px_52px_36px] gap-1 text-caption py-1.5 px-0.5 border-b border-line last:border-0">
          <span className="font-bold text-neutral-800 truncate">{r.label}</span>
          <span className="text-right text-neutral-800">{r.visitors}</span>
          <span className="text-right text-neutral-800">{r.cta}</span>
          <span className="text-right font-bold text-primary-700">{r.downloads}</span>
          <span className="text-right text-neutral-800">{r.signups}</span>
        </div>
      ))}
    </div>
  );
}

export function OpsDownloads({ onBack }: { onBack: () => void }) {
  const [days, setDays] = useState<number | null>(30);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [items, setItems] = useState<It[]>([]);
  const [logs, setLogs] = useState<Dl[]>([]);
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setRows(null);
    (async () => {
      const [a, b, c] = await Promise.all([
        supabase.rpc('ops_inflow', { p_days: days }),
        supabase.from('market_items').select('id, title, price, status, download_count').order('created_at', { ascending: false }),
        supabase.from('market_downloads').select('item_id, user_id, channel, ref, src, file_name, created_at').order('created_at', { ascending: false }).limit(300),
      ]);
      if (!alive) return;
      setMissing(!!a.error);
      setRows(a.error ? [] : ((a.data as Row[]) || []));
      setItems(((b.data as It[]) || []));
      setLogs(c.error ? [] : ((c.data as Dl[]) || []));
    })();
    return () => { alive = false; };
  }, [days]);

  const totals = useMemo(() => (rows || []).filter((r) => r.scope === 'total').sort(byLabel), [rows]);
  const perItem = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of rows || []) if (r.scope === 'item') { const k = r.item_id || ''; m.set(k, [...(m.get(k) || []), r]); }
    return m;
  }, [rows]);
  const list = useMemo(() => {
    const ids = new Set([...perItem.keys()].filter(Boolean));
    for (const it of items) if (it.status === 'on_sale') ids.add(it.id);
    return [...ids].map((id) => ({ it: items.find((x) => x.id === id), rs: (perItem.get(id) || []).sort(byLabel) }))
      .filter((x) => x.it)
      .sort((a, b) => sum(b.rs, 'downloads') - sum(a.rs, 'downloads') || sum(b.rs, 'visitors') - sum(a.rs, 'visitors'));
  }, [perItem, items]);
  const nonItem = (perItem.get('') || []).sort(byLabel);
  const ig = totals.filter((r) => r.label === '인스타 DM(CTA)' || r.label === '인스타그램' || r.label === '스레드');
  const all = { visitors: sum(totals, 'visitors'), cta: sum(totals, 'cta'), downloads: sum(totals, 'downloads'), signups: sum(totals, 'signups') };

  return (
    <div>
      <ScreenHeader title="유입·다운로드" sub="인스타 DM(CTA)·프로필 링크·스레드·카톡으로 들어온 사람" onBack={onBack} />
      <div className="flex gap-1.5 mb-3">
        {PERIODS.map(([d, l]) => (
          <button key={l} onClick={() => setDays(d)} className={`h-9 px-3.5 rounded-full text-caption font-bold ${days === d ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-700'}`}>{l}</button>
        ))}
      </div>
      {rows === null ? <LoadingCards />
        : missing ? <EmptyState title="유입 기록을 아직 못 읽어요" desc="DB에 유입·다운로드 기록 기능(20261221 마이그레이션)이 적용되면 여기에 보여요." />
        : (
          <div className="space-y-2">
            <Card>
              <p className="text-section font-bold text-neutral-900">전체</p>
              <p className="text-micro text-neutral-600 mt-0.5 mb-2">같은 사람은 한 번만 세요. 회원은 계정, 비회원은 기기 기준이에요. 판매자·운영진은 빼요.</p>
              <Nums r={all} big />
              {ig.length > 0 && <p className="text-caption text-neutral-800 mt-2.5">인스타·스레드에서 온 사람: 방문 <b>{sum(ig, 'visitors')}</b> · 받은 사람 <b className="text-primary-700">{sum(ig, 'downloads')}</b> · 가입 <b>{sum(ig, 'signups')}</b></p>}
              {totals.length > 0 ? <SourceTable rows={totals} /> : <p className="text-caption text-neutral-600 mt-2">이 기간에 기록이 없어요.</p>}
            </Card>
            <p className="text-micro text-neutral-500 px-1 pt-1">CTA는 비회원 자료 화면에서 가입·로그인 버튼(기출분석·단어장·합격자 상담·더 많은 자료·로그인)을 누른 사람이에요. 가입은 그 출처로 들어와 새로 계정을 만든 사람이에요.</p>
            <p className="text-body font-bold text-neutral-800 px-1 pt-2">자료별</p>
            {list.length === 0 ? <EmptyState title="판매 중인 자료가 없어요" desc="자료가 올라오면 여기에 보여요." /> : list.map(({ it, rs }) => {
              const isOpen = open === it!.id;
              const lg = logs.filter((l) => l.item_id === it!.id).slice(0, 12);
              return (
                <Card key={it!.id}>
                  <button onClick={() => setOpen(isOpen ? null : it!.id)} aria-expanded={isOpen} className="w-full flex items-center gap-3 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-bold text-neutral-900 truncate">{it!.title}</span>
                      <span className="block text-micro text-neutral-600 mt-0.5">{it!.price === 0 ? '무료' : `${it!.price.toLocaleString('ko-KR')}원`} · 전체 기간 받은 사람 {it!.download_count ?? 0}명</span>
                    </span>
                    <ChevronRight size={16} className={`text-neutral-500 shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                  </button>
                  <div className="mt-2.5"><Nums r={{ visitors: sum(rs, 'visitors'), cta: sum(rs, 'cta'), downloads: sum(rs, 'downloads'), signups: sum(rs, 'signups') }} /></div>
                  {isOpen && (
                    <div className="mt-2">
                      {rs.length > 0 ? <SourceTable rows={rs} /> : <p className="text-caption text-neutral-600">이 기간에 기록이 없어요.</p>}
                      {lg.length > 0 && (
                        <div className="mt-2.5">
                          <p className="text-caption font-bold text-neutral-800 mb-1">최근 받은 기록</p>
                          {lg.map((r, i) => (
                            <p key={i} className="text-micro text-neutral-600 py-0.5 truncate">{when(r.created_at)} · {r.user_id ? '회원' : '비회원'} · {srcName(r.ref, r.src)}{r.file_name ? ` · ${r.file_name}` : ''}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
            {nonItem.length > 0 && (
              <Card>
                <p className="text-body font-bold text-neutral-900">자료 링크 말고 들어온 사람</p>
                <p className="text-micro text-neutral-600 mt-0.5">홈·인스타 랜딩 링크로 들어온 방문과 가입이에요.</p>
                <SourceTable rows={nonItem} />
              </Card>
            )}
          </div>
        )}
    </div>
  );
}
