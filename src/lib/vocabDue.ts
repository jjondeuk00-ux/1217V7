// 단어 복습 카드(VocabReview)와 같은 규칙: 등록(또는 마지막 복습) 3일 뒤에 복습할 차례가 돼요.
const DAY_MS = 24 * 60 * 60 * 1000;
export function isVocabDue(r: { learned: boolean; created_at?: string; reviewed_at?: string | null }): boolean {
  if (r.learned) return false;
  const base = r.reviewed_at || r.created_at;
  if (!base) return false;
  return Date.now() - new Date(base).getTime() >= 3 * DAY_MS;
}
export function nextReviewLabel(r: { learned: boolean; created_at?: string; reviewed_at?: string | null }): string {
  if (r.learned) return '외움';
  const base = r.reviewed_at || r.created_at;
  if (!base) return '오늘';
  const left = Math.ceil((new Date(base).getTime() + 3 * DAY_MS - Date.now()) / DAY_MS);
  return left <= 0 ? '오늘' : `D-${left}`;
}

