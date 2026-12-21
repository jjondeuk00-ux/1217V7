import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

// 상태·오프라인 — 인터넷 끊김 전체 화면 (프로토 그대로). navigator.onLine 기준, 연결되면 자동 해제.
export function OfflineGate() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  if (online) return null;

  return (
    <div className="fixed inset-0 z-[90] bg-primary-50 flex flex-col max-w-[460px] mx-auto">
      <div className="px-4 pt-4">
        <span className="text-section font-bold text-neutral-900">꼬집</span>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center px-8 -mt-16">
        <WifiOff size={56} className="text-primary-600 mb-5" strokeWidth={1.8} />
        <p className="text-screen font-bold text-neutral-900 text-center">인터넷 연결이 끊겼어요</p>
        <p className="text-caption text-neutral-600 text-center mt-2 leading-relaxed">
          와이파이나 데이터 연결을 확인해 주세요.<br />연결되면 이 화면은 자동으로 닫혀요.<br />적던 내용은 이 기기에 임시로 저장해 뒀어요. 연결되면 이어서 저장할 수 있어요.
        </p>
      </div>
      <div className="bg-paper/95 border-t border-primary-200 px-5 pt-3 pb-8">
        <button onClick={() => setOnline(navigator.onLine)}
          className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">
          다시 시도
        </button>
      </div>
    </div>
  );
}
