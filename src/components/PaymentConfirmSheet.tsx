import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Check, X } from 'lucide-react';
import { BANK, won } from '@/lib/pricing';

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
    <div className={`rounded-2xl bg-[#f1ecfa] ${compact ? 'px-3 py-2.5' : 'px-4 py-3'} flex items-center gap-2`}>
      <div className="min-w-0">
        <p className="text-[12px] text-[#6f6a80]">{BANK.bank}{BANK.holder ? ` · 예금주 ${BANK.holder}` : ''}</p>
        <p className={`${compact ? 'text-[14px]' : 'text-[16px]'} font-bold text-[#30253f] tracking-wide`}>{BANK.number}</p>
      </div>
      <button onClick={copy} className="ml-auto shrink-0 inline-flex items-center gap-1 text-[13px] font-bold text-[#734db8] px-1 py-1.5">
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
  return createPortal(
    <div className="fixed inset-0 z-[70] bg-[rgba(26,20,36,0.45)] flex items-end justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="주문 확인">
      <div className="w-full max-w-[560px] bg-white rounded-t-3xl px-5 pt-3 pb-[calc(20px+env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="w-10 h-1 rounded-full bg-[#ddd4ee] mx-auto mb-3" />
        <div className="flex items-center"><p className="text-[18px] font-bold text-[#1a1721]">주문 확인</p><button onClick={onClose} className="ml-auto text-[#a39bb5]" aria-label="닫기"><X size={20} /></button></div>
        <div className="flex items-start mt-3">
          <div className="min-w-0"><p className="text-[14px] font-bold text-[#1a1721]">{item.title}</p><p className="text-[12px] text-[#6f6a80]">{item.subtitle}</p></div>
          <p className="ml-auto pl-3 text-[16px] font-bold text-[#1a1721] shrink-0">{won(item.price)}</p>
        </div>
        {seller && (
          <div className="mt-3 border-t border-[#f0ebf7] pt-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-bold text-[#1a1721] truncate">{seller.name}</p>
                {seller.sub && <p className="text-[12px] text-[#6f6a80] truncate">{seller.sub}</p>}
              </div>
              {seller.onViewProfile && <button onClick={seller.onViewProfile} className="shrink-0 text-[13px] font-bold text-[#4b2c83] bg-[#f1ecfa] rounded-[10px] px-3 py-1.5">판매자 프로필 보기</button>}
            </div>
            {seller.canConsult && <p className="text-[12px] text-[#4b2c83] mt-2">이 멘토에게 상담도 받을 수 있어요</p>}
          </div>
        )}
        <div className="flex items-center mt-3.5"><p className="text-[16px] font-bold text-[#1a1721]">입금할 금액</p><p className="ml-auto text-[20px] font-bold text-[#734db8]">{won(item.price)}</p></div>
        <p className="text-[13px] font-bold text-[#6f6a80] mt-3 mb-2">계좌이체로 보내 주세요</p>
        <CopyAccount />
        <label className="block mt-3">
          <span className="text-[13px] font-bold text-[#30253f]">입금자명</span>
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 30))} placeholder="통장에 찍히는 이름" className="mt-1.5 w-full rounded-[14px] bg-[#f6f3fb] px-3.5 py-3 text-[14px] outline-none border border-transparent focus:border-[#a58ad6]" />
        </label>
        <p className="text-[12px] text-[#6f6a80] mt-3 leading-relaxed">입금 후 '입금했어요'를 눌러 주세요. 운영진이 입금을 확인하면 내 자료함에서 바로 열 수 있어요. 자료를 열기 전이라면 7일 안에 환불해 드려요.</p>
        {err && <p className="text-[13px] text-[#d65454] mt-2">{err}</p>}
        <button disabled={!name.trim() || busy} onClick={send} className="w-full mt-3 py-3.5 rounded-[14px] bg-[#734db8] text-white text-[16px] font-bold disabled:opacity-50">{busy ? '보내는 중…' : '입금했어요'}</button>
      </div>
    </div>, document.body);
}
