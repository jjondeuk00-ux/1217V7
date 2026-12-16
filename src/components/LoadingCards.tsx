// 불러오는 중 뼈대 화면 (피그마 · 상태 · 불러오는 중 / 00 화면 규칙). 스피너 대신 연보라 막대 카드.
// 3초가 넘으면 '조금만 기다려 주세요' 문구를 같이 보여 줘요.
export function LoadingCards({ n = 3, label = '불러오는 중이에요' }: { n?: number; label?: string }) {
  return (
    <div className="space-y-2.5 py-2" role="status" aria-label={label}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="kk-card">
          <div className="kk-skeleton h-4 w-2/3" />
          <div className="kk-skeleton mt-3 h-3 w-5/6" />
          <div className="kk-skeleton mt-2 h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}
