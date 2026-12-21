import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { getPushState, enablePush, disablePush, type PushState } from '@/lib/push';
import { toast } from '@/lib/toast';

// 채팅 알림을 폰/PC 알림창에 실제로 뜨게 하는 작은 토글.
export function PushToggle() {
  const { profile } = useAuth();
  const [state, setState] = useState<PushState | 'loading'>('loading');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setState(await getPushState());
  }
  useEffect(() => { refresh(); }, []);

  if (!profile) return null;
  if (state === 'unsupported' || state === 'loading') return null;

  async function turnOn() {
    setBusy(true);
    const res = await enablePush(profile!.id);
    setBusy(false);
    if (!res.ok) {
      if (res.reason === 'denied') {
        toast('브라우저에서 알림이 막혀 있어요. 사이트 설정에서 "알림"을 허용으로 바꿔 주세요.');
      } else if (res.reason !== 'dismissed' && res.reason !== 'need-install') {
        toast('알림을 켜지 못했어요: ' + (res.reason || '알 수 없는 오류'));
      }
    }
    await refresh();
  }

  async function turnOff() {
    setBusy(true);
    await disablePush();
    setBusy(false);
    await refresh();
  }

  // 아이폰 미설치 안내 — 작게 한 줄
  if (state === 'need-install') {
    return (
      <div className="mx-1 mb-1.5 rounded-lg border border-warning/30 bg-warning-soft px-2.5 py-1.5 text-micro leading-snug text-warning">
        아이폰은 공유 버튼에서 <b>홈 화면에 추가</b>를 한 뒤, 그 아이콘으로 열면 켤 수 있어요
      </div>
    );
  }

  if (state === 'denied') {
    return (
      <div className="mx-1 mb-1.5 flex items-center gap-1.5 rounded-lg border border-line bg-primary-100 px-2.5 py-1.5 text-micro text-neutral-500">
        <Bell size={12} /> 알림 차단됨 · 사이트 설정에서 허용
      </div>
    );
  }

  const on = state === 'on';
  return (
    <div className="mx-1 mb-1.5 flex items-center justify-between rounded-lg border border-line bg-paper px-2.5 py-1.5">
      <span className="flex items-center gap-1.5 text-micro font-semibold text-neutral-600">
        <Bell size={13} className={on ? 'text-primary-800' : 'text-neutral-500'} />
        채팅 알림
      </span>
      <button
        onClick={on ? turnOff : turnOn}
        disabled={busy}
        role="switch" aria-checked={on}
        aria-label="채팅 알림"
        className={`relative shrink-0 w-[46px] h-[28px] rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-primary-600' : 'bg-primary-200'}`}
      >
        <span className={`absolute top-[3px] left-[3px] h-[22px] w-[22px] rounded-full bg-paper shadow transition-transform ${on ? 'translate-x-[18px]' : ''}`} />
      </button>
    </div>
  );
}
