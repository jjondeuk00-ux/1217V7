import { portalTarget } from '@/lib/appViewport';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { enablePush, getPushState } from '@/lib/push';
import { toast } from '@/lib/toast';

// 피그마 WF 76 · 알림 받기: 정해둔 시간(매시 정각, 한국 시간)에 오늘 복습할 게 있으면 알림을 보내요.
// 서버: profiles.review_remind_hour + 크론 review-remind (migration 20261206140000).
export const hourLabel = (h: number) => `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시`;
export async function loadRemindHour(uid: string): Promise<number | null | 'unavailable'> {
  const { data, error } = await supabase.from('profiles').select('review_remind_hour').eq('id', uid).maybeSingle();
  if (error) return 'unavailable';
  const h = (data as { review_remind_hour?: number | null } | null)?.review_remind_hour;
  return typeof h === 'number' ? h : null;
}

export function ReviewReminderSheet({ initial, onClose, onSaved }: { initial?: number | null; onClose: () => void; onSaved?: (h: number | null) => void }) {
  const { profile } = useAuth();
  const [hour, setHour] = useState<number>(initial ?? 21);
  const [custom, setCustom] = useState(initial == null || (initial !== 9 && initial !== 23));
  const [busy, setBusy] = useState(false);
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);
  async function save(h: number | null) {
    if (!profile?.id) return;
    setBusy(true);
    if (h != null) {
      const st = await getPushState();
      if (st === 'off') {
        const res = await enablePush(profile.id);
        if (!res.ok && res.reason === 'denied') toast('브라우저에서 알림이 막혀 있어요. 사이트 설정에서 알림을 허용해 주세요.', 'error');
      } else if (st === 'need-install') {
        toast('아이폰은 공유 버튼에서 홈 화면에 추가한 뒤, 그 아이콘으로 열면 알림을 받을 수 있어요.');
      } else if (st === 'denied') {
        toast('브라우저에서 알림이 막혀 있어요. 사이트 설정에서 알림을 허용해 주세요.', 'error');
      }
    }
    const { error } = await supabase.from('profiles').update({ review_remind_hour: h }).eq('id', profile.id);
    setBusy(false);
    if (error) { toast('저장하지 못했어요. 잠시 후 다시 시도해 주세요.', 'error'); return; }
    toast(h == null ? '복습 알림을 껐어요.' : `매일 ${hourLabel(h)}에 알려 드릴게요.`);
    onSaved?.(h); onClose();
  }
  const chip = (on: boolean) => `px-4 py-2.5 rounded-full text-body font-bold ${on ? 'bg-primary-600 text-white' : 'bg-primary-100 text-neutral-600'}`;
  return createPortal(
    <div className="fixed inset-0 z-[75] bg-[rgba(26,23,33,0.32)] flex items-end justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="복습 알림 받기">
      <div className="w-full max-w-[480px] bg-paper rounded-t-card px-5 pt-3 pb-[calc(20px+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
        <div className="w-9 h-1 rounded-full bg-primary-200 mx-auto mb-5" />
        <span className="w-10 h-10 rounded-control bg-primary-100 text-primary-600 flex items-center justify-center"><Bell size={20} /></span>
        <p className="text-screen font-bold text-neutral-900 mt-3">복습할 시간을 알려 드릴까요?</p>
        <p className="text-body text-neutral-600 mt-1.5 leading-relaxed">잊기 직전에 다시 보는 게 복습의 핵심이에요. 정해둔 시간에 오늘 복습할 것을 띄워 드릴게요.</p>
        <p className="text-body font-bold text-neutral-800 mt-5 mb-2">언제 알려 드릴까요?</p>
        <div className="flex flex-wrap gap-2">
          {[9, 23].map((h) => <button key={h} onClick={() => { setHour(h); setCustom(false); }} className={chip(!custom && hour === h)}>{hourLabel(h)}</button>)}
          <button onClick={() => setCustom(true)} className={chip(custom)}>직접 입력</button>
        </div>
        {custom && (
          <select value={hour} onChange={(e) => setHour(Number(e.target.value))} aria-label="알림 시간" className="mt-3 w-full rounded-control bg-neutral-100 px-3.5 py-3 text-section outline-none focus:ring-1 focus:ring-primary-400">
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>
        )}
        <button disabled={busy} onClick={() => save(hour)} className="w-full mt-5 min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold disabled:opacity-50">{busy ? '저장 중…' : '알림 받기'}</button>
        {initial != null
          ? <button disabled={busy} onClick={() => save(null)} className="w-full mt-2 py-2.5 text-body font-bold text-danger">복습 알림 끄기</button>
          : <button onClick={onClose} className="w-full mt-2 py-2.5 text-body font-medium text-neutral-600">나중에 할게요</button>}
      </div>
    </div>, portalTarget());
}
