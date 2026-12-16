import { Camera } from 'lucide-react';

// WF74 카메라 권한 안내 — OS 권한 팝업 전에 왜 필요한지 먼저 설명하는 사전 안내 (앱스토어 권장)
export function CameraPermissionSheet({ onAllow, onLater }: { onAllow: () => void; onLater: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#1a1721]/[0.32]" onClick={onLater}>
      <div className="w-full max-w-[460px] bg-white rounded-t-[28px] px-5 pt-3 pb-[30px]" onClick={e => e.stopPropagation()}>
        <div className="w-9 h-1 rounded-full bg-[#ddd5ec] mx-auto mb-5" />
        <span className="inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-[#f1ecfa] text-[#734db8] mb-3">
          <Camera size={20} />
        </span>
        <p className="text-[18px] font-bold text-[#1a1721]">틀린 문제를 찍으려면 카메라가 필요해요</p>
        <p className="text-[13px] text-[#6f6a80] mt-1.5">찍은 사진으로 문제를 인식합니다.</p>
        <div className="flex gap-2.5 mt-5">
          <button onClick={onLater}
            className="flex-1 py-[15px] rounded-[16px] bg-[#f1ecfa] text-[#4b2c83] text-[16px] font-bold">나중에</button>
          <button onClick={onAllow}
            className="flex-1 py-[15px] rounded-[16px] bg-[#734db8] text-white text-[16px] font-bold">허용하기</button>
        </div>
      </div>
    </div>
  );
}
