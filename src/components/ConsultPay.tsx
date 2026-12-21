import { useCallback, useEffect, useState } from 'react';
import { Check, Clock } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { CopyAccount } from '@/components/PaymentConfirmSheet';
import { toast } from '@/lib/toast';

// 상담료 계좌이체 (학생 화면): 계좌 복사 → 입금자명 → '입금했어요' → 운영진 확인 → 상담방 약속.
// consult_payments 테이블이 없으면 예전처럼 계좌 안내만 보여요.
type PayStatus = 'none' | 'pending' | 'paid' | 'canceled' | 'unavailable';
export function ConsultPayBox({ reqId, priceLabel, className = 'rounded-xl bg-primary-50 px-3 py-2.5 space-y-2' }: { reqId: string; priceLabel: string; className?: string }) {
  const { profile } = useAuth();
  const [st, setSt] = useState<PayStatus | null>(null);
  const [name, setName] = useState(profile?.name || '');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('consult_payments').select('status').eq('request_id', reqId).maybeSingle();
    if (error) { setSt('unavailable'); return; }
    setSt(((data as { status?: PayStatus } | null)?.status) || 'none');
  }, [reqId]);
  useEffect(() => { load(); }, [load]);
  async function send() {
    if (!name.trim() || busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('consult_request_transfer', { p_req: reqId, p_depositor: name.trim() });
    setBusy(false);
    if (error || (data !== 'pending' && data !== 'paid')) { toast('입금 신청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.', 'error'); return; }
    setSt(data as PayStatus);
    toast('입금 신청을 보냈어요. 운영진이 확인하면 알려 드릴게요.');
    load();
  }
  if (st === null) return null;
  if (st === 'paid') {
    return (
      <div className={className}>
        <p className="text-caption font-bold text-success inline-flex items-center gap-1"><Check size={15} /> 상담료 입금이 확인됐어요</p>
        <p className="text-micro text-neutral-600">상담방에서 멘토와 약속 시간을 잡아 보세요.</p>
      </div>
    );
  }
  if (st === 'pending') {
    return (
      <div className={className}>
        <p className="text-caption font-bold text-primary-600 inline-flex items-center gap-1"><Clock size={15} /> 입금 확인 중이에요</p>
        <p className="text-micro text-neutral-600">운영진이 통장을 확인하면 알림으로 알려 드려요.</p>
      </div>
    );
  }
  return (
    <div className={className}>
      <p className="text-caption text-neutral-800">상담료 <b>{priceLabel}</b>은 상담 전에 아래 꼬집 계좌로 보내 주세요.{st === 'canceled' ? ' 지난 신청은 입금이 확인되지 않아 취소됐어요.' : ''}</p>
      <CopyAccount compact />
      {st !== 'unavailable' && (
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 30))} placeholder="입금자명" aria-label="입금자명"
            className="flex-1 min-w-0 rounded-control bg-paper px-3 py-2.5 text-body outline-none border border-primary-100 focus:border-primary-400" />
          <button onClick={send} disabled={!name.trim() || busy} className="shrink-0 px-4 rounded-control bg-primary-600 text-white text-body font-bold disabled:opacity-50">{busy ? '보내는 중…' : '입금했어요'}</button>
        </div>
      )}
    </div>
  );
}
