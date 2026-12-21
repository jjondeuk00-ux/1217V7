import { ChevronLeft } from 'lucide-react';
// WF 75 사진 인식 실패 — 흐릿한 사진이면 다시 찍기 / 직접 입력을 권해요.
export function PhotoFail({ preview, onRetake, onManual, onUseAnyway, onBack }: {
  preview: string; onRetake: () => void; onManual: () => void; onUseAnyway?: () => void; onBack?: () => void;
}) {
  const tips = [
    '한 번에 한 문제만, 지문과 보기가 다 들어오게',
    '빛이 반사되지 않게 조금 기울여서',
    '글자가 작으면 가까이 대고 초점을 맞춘 뒤',
  ];
  return (
    <div className="fixed inset-0 z-[70] bg-primary-50 overflow-y-auto">
      <div className="max-w-[460px] mx-auto px-4 pt-5 pb-8 space-y-4">
        <button onClick={onBack || onManual} className="inline-flex items-center gap-1.5 text-screen font-bold text-neutral-900"><ChevronLeft size={24} className="shrink-0" />오답노트</button>
        <div className="rounded-card bg-paper p-3">
          <img src={preview} alt="흐릿하게 찍힌 사진" className="w-full max-h-[40vh] object-contain rounded-control blur-[1px] opacity-80" />
          <p className="text-micro text-neutral-600 text-center mt-2">흐릿하게 찍힌 사진</p>
        </div>
        <div className="text-center">
          <p className="text-screen font-bold text-neutral-800">문제를 잘 읽지 못했어요</p>
          <p className="text-body text-neutral-600 mt-1">이렇게 찍으면 더 잘 인식돼요.</p>
        </div>
        <div className="rounded-card bg-paper p-4 space-y-2.5">
          {tips.map((t, i) => (
            <p key={t} className="flex items-start gap-2.5 text-body text-neutral-900">
              <span className="w-5 h-5 rounded-full bg-primary-100 text-primary-600 text-micro font-bold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>{t}
            </p>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onManual} className="min-h-action py-3.5 rounded-card bg-primary-100 text-primary-800 text-section font-bold">직접 입력하기</button>
          <button onClick={onRetake} className="min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">다시 찍기</button>
        </div>
        {onUseAnyway && <button onClick={onUseAnyway} className="w-full text-caption font-bold text-neutral-600 py-1">이 사진 그대로 쓰기</button>}
      </div>
    </div>
  );
}
