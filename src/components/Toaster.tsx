import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { onToast, type ToastMsg } from '@/lib/toast';

// 앱 맨 아래(하단 탭 위)에 2.5초 동안 떠요. 여러 개면 위로 쌓여요.
export function Toaster() {
  const [list, setList] = useState<ToastMsg[]>([]);
  useEffect(() => onToast((m) => {
    setList((l) => [...l.slice(-2), m]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== m.id)), m.text.length > 40 ? 4000 : 2500);
  }), []);
  if (!list.length) return null;
  return createPortal(
    <div className="fixed inset-x-0 z-[100] flex flex-col items-center gap-2 px-4 pointer-events-none" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }} role="status" aria-live="polite">
      {list.map((m) => (
        <div key={m.id} className={`max-w-[440px] w-fit rounded-[14px] px-4 py-3 text-[14px] font-medium text-white whitespace-pre-line shadow-[0_8px_24px_rgba(26,20,36,0.25)] ${m.tone === 'error' ? 'bg-[#d65454]' : 'bg-[#30253f]'}`}>{m.text}</div>
      ))}
    </div>, document.body);
}
