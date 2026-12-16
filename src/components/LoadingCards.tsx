import { useEffect, useState } from 'react';

// 불러오는 중 뼈대 화면 (피그마 · 상태 · 불러오는 중 / 00 화면 규칙). 스피너 대신 연보라 막대 카드.
// 3초가 넘으면 '조금만 기다려 주세요' 문구를 같이 보여 줘요.
export function LoadingCards({ n = 3, label = '불러오는 중이에요' }: { n?: number; label?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 3000); return () => clearTimeout(t); }, []);
  return (
    <div className="space-y-2.5 py-2" role="status" aria-label={label}>
      {slow && <p className="text-[13px] font-bold text-[#734db8] text-center py-1">조금만 기다려 주세요</p>}
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="rounded-[20px] bg-white p-4 animate-pulse">
          <div className="h-3.5 rounded-full bg-[#f1ecfa]" style={{ width: `${[62, 78, 54][i % 3]}%` }} />
          <div className="h-3 rounded-full bg-[#f4f0fb] mt-2.5" style={{ width: `${[88, 70, 80][i % 3]}%` }} />
          <div className="h-3 rounded-full bg-[#f4f0fb] mt-2" style={{ width: `${[40, 52, 34][i % 3]}%` }} />
        </div>
      ))}
    </div>
  );
}
