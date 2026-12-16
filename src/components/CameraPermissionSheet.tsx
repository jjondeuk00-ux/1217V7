import { Camera } from 'lucide-react';
import { AppButton } from '@/components/CommonControls';
import { BottomSheet } from '@/components/vocab/Sheet';

// WF74 카메라 권한 안내 — OS 권한 팝업 전에 왜 필요한지 먼저 설명하는 사전 안내 (앱스토어 권장)
export function CameraPermissionSheet({ onAllow, onLater }: { onAllow: () => void; onLater: () => void }) {
  return (
    <BottomSheet title="틀린 문제를 찍으려면 카메라가 필요해요" sub="찍은 사진으로 문제를 인식합니다." onClose={onLater}>
      <span className="grid size-touch place-items-center rounded-control bg-primary-100 text-primary-600" aria-hidden="true"><Camera size={20} /></span>
      <div className="mt-5 flex gap-2.5">
        <AppButton variant="secondary" onClick={onLater} className="flex-1">나중에</AppButton>
        <AppButton onClick={onAllow} className="flex-1">허용하기</AppButton>
      </div>
    </BottomSheet>
  );
}
