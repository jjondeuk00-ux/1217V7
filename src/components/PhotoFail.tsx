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
    <div className="fixed inset-0 z-[70] bg-[#f4f0fb] overflow-y-auto">
      <div className="max-w-[460px] mx-auto px-4 pt-5 pb-8 space-y-4">
        <button onClick={onBack || onManual} className="inline-flex items-center gap-1.5 text-[24px] font-bold text-[#1a1721]"><ChevronLeft size={24} className="shrink-0" />오답노트</button>
        <div className="rounded-[20px] bg-white p-3">
          <img src={preview} alt="흐릿하게 찍힌 사진" className="w-full max-h-[40vh] object-contain rounded-[12px] blur-[1px] opacity-80" />
          <p className="text-[12px] text-[#6f6a80] text-center mt-2">흐릿하게 찍힌 사진</p>
        </div>
        <div className="text-center">
          <p className="text-[20px] font-bold text-[#30253f]">문제를 잘 읽지 못했어요</p>
          <p className="text-[14px] text-[#6f6a80] mt-1">이렇게 찍으면 더 잘 인식돼요.</p>
        </div>
        <div className="rounded-[20px] bg-white p-4 space-y-2.5">
          {tips.map((t, i) => (
            <p key={t} className="flex items-start gap-2.5 text-[14px] text-[#1a1721]">
              <span className="w-5 h-5 rounded-full bg-[#f1ecfa] text-[#734db8] text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>{t}
            </p>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onManual} className="py-[15px] rounded-[16px] bg-[#f1ecfa] text-[#4b2c83] text-[16px] font-bold">직접 입력하기</button>
          <button onClick={onRetake} className="py-[15px] rounded-[16px] bg-[#734db8] text-white text-[16px] font-bold">다시 찍기</button>
        </div>
        {onUseAnyway && <button onClick={onUseAnyway} className="w-full text-[13px] font-bold text-[#6f6a80] py-1">이 사진 그대로 쓰기</button>}
      </div>
    </div>
  );
}
