import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { BANK, won } from '@/lib/pricing';
import { BottomSheet } from '@/components/vocab/Sheet';
import { AppButton } from '@/components/CommonControls';

// WF79 주문 확인 — 지금은 계좌이체로 받아요(PG 연동 전).
// 꼬집 계좌로 입금 → '입금했어요' → 운영진이 입금 확인하면 내 자료함에서 열려요.

export type MarketItem = { title: string; subtitle: string; price: number };
// 판매자 정보 (선택). 없으면 섹션을 보여 주지 않아요.
export type SellerInfo = { name: string; sub?: string; canConsult?: boolean; onViewProfile?: () => void };

export function CopyAccount({ compact }: { compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(BANK.raw); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  }
  return (
    <div className={`rounded-2xl bg-primary-100 ${compact ? 'px-3 py-2.5' : 'px-4 py-3'} flex items-center gap-2`}>
      <div className="min-w-0">
        <p className="text-micro text-neutral-600">{BANK.bank}{BANK.holder ? ` · 예금주 ${BANK.holder}` : ''}</p>
        <p className={`${compact ? 'text-body' : 'text-section'} font-bold text-neutral-800 tracking-wide`}>{BANK.number}</p>
      </div>
      <button onClick={copy} className="kk-text ml-auto shrink-0">
        {copied ? <><Check size={13} /> 복사됨</> : <><Copy size={13} /> 복사</>}
      </button>
    </div>
  );
}

export function PaymentConfirmSheet({
  item, seller, defaultName = '', onClose, onRequest,
}: { item: MarketItem; seller?: SellerInfo; defaultName?: string; onClose: () => void; onRequest: (depositor: string) => Promise<boolean> }) {
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function send() {
    if (!name.trim() || busy) return;
    setBusy(true); setErr('');
    const ok = await onRequest(name.trim());
    setBusy(false);
    if (!ok) setErr('신청하지 못했어요. 잠시 후 다시 해 주세요.');
  }
  return (
    <BottomSheet title="주문 확인" onClose={onClose}>
        <div className="flex items-start mt-3">
          <div className="min-w-0"><p className="text-body font-bold text-neutral-900">{item.title}</p><p className="text-micro text-neutral-600">{item.subtitle}</p></div>
          <p className="ml-auto pl-3 text-section font-bold text-neutral-900 shrink-0">{won(item.price)}</p>
        </div>
        {seller && (
          <div className="mt-3 border-t border-line pt-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-body font-bold text-neutral-900 truncate">{seller.name}</p>
                {seller.sub && <p className="text-micro text-neutral-600 truncate">{seller.sub}</p>}
              </div>
              {seller.onViewProfile && <button onClick={seller.onViewProfile} className="shrink-0 text-caption font-bold text-primary-800 bg-primary-100 rounded-control px-3 py-1.5">판매자 프로필 보기</button>}
            </div>
            {seller.canConsult && <p className="text-micro text-primary-800 mt-2">이 멘토에게 상담도 받을 수 있어요</p>}
          </div>
        )}
        <div className="flex items-center mt-3.5"><p className="text-section font-bold text-neutral-900">입금할 금액</p><p className="ml-auto text-screen font-bold text-primary-600">{won(item.price)}</p></div>
        <p className="text-caption font-bold text-neutral-600 mt-3 mb-2">계좌이체로 보내 주세요</p>
        <CopyAccount />
        <label className="block mt-3">
          <span className="text-caption font-bold text-neutral-800">입금자명</span>
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 30))} placeholder="통장에 찍히는 이름" className="mt-1.5 w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body outline-none border border-transparent focus:border-primary-400" />
        </label>
        <p className="text-micro text-neutral-600 mt-3 leading-relaxed">입금 후 '입금했어요'를 눌러 주세요. 운영진이 입금을 확인하면 내 자료함에서 바로 열 수 있어요. 자료를 열기 전이라면 7일 안에 환불해 드려요.</p>
        {err && <p role="alert" className="text-caption text-danger mt-2">{err}</p>}
        <AppButton disabled={!name.trim()} busy={busy} onClick={send} className="mt-3">{busy ? '보내는 중…' : '입금했어요'}</AppButton>
    </BottomSheet>
  );
}
