interface ReviewDotsProps {
  count: number;
  onChange?: (n: number) => void;
  readOnly?: boolean;
}

export function ReviewDots({ count, onChange, readOnly }: ReviewDotsProps) {
  return (
    <span className="inline-flex gap-1 items-center">
      {Array.from({ length: 5 }, (_, i) => {
        const cls = `w-4 h-4 rounded-full border-2 border-primary-600 transition-colors ${
          i < count ? 'bg-primary-600' : 'bg-paper'
        }`;
        // 읽기 전용(복습 횟수에 따라 자동으로 채워짐) — 클릭 편집 불가
        if (readOnly || !onChange) {
          return <span key={i} className={cls} aria-label={`복습 ${i + 1}회`} />;
        }
        return (
          <button
            key={i}
            onClick={() => onChange(count === i + 1 ? i : i + 1)}
            className={cls}
            aria-label={`복습 ${i + 1}회`}
          />
        );
      })}
    </span>
  );
}
