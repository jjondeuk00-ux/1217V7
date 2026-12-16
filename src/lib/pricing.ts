// 꼬집 판매 수수료 규칙 (2026-12 확정안) — 상담·자료 판매 정산 계산은 전부 여기서 해요.
//  - 기본 수수료: 판매가의 20% (카드 결제 수수료·부가세 포함). 구매자 수수료 없음.
//  - 출시 혜택: 출시 후 6개월 10%, 창립 멘토(처음 30명)는 그 뒤에도 15%.
//  - 앱 인앱결제(Apple·Google)로 팔린 자료: 마켓 수수료(기본 15%)를 먼저 빼고 남은 금액에서 꼬집 수수료를 떼요.
//  - 상담은 앱 밖 서비스라 인앱결제가 아니에요 → 항상 판매가 기준.
//  - 포도알(포인트) 할인은 꼬집이 부담, 결제 금액의 최대 30%. 멘토는 정가 기준으로 정산돼요.

export const FEE_BASE = 0.2;
export const FEE_LAUNCH = 0.1;
export const FEE_FOUNDING = 0.15;
export const STORE_FEE = 0.15;
export const POINT_MAX_RATE = 0.3;
export const WITHHOLDING = 0.033; // 개인 멘토 사업소득 원천징수

export type Channel = 'web' | 'iap';
export interface FeeOpts { launch?: boolean; founding?: boolean; channel?: Channel; individual?: boolean }

export function feeRate(o: FeeOpts = {}): number {
  if (o.launch) return FEE_LAUNCH;
  if (o.founding) return FEE_FOUNDING;
  return FEE_BASE;
}

/** 멘토 정산 내역 (원 단위, 소수점 버림) */
export function settlement(price: number, o: FeeOpts = {}) {
  const store = o.channel === 'iap' ? Math.round(price * STORE_FEE) : 0;
  const base = price - store;
  const rate = feeRate(o);
  const fee = Math.round(base * rate);
  const gross = base - fee;
  const tax = o.individual ? Math.floor(gross * WITHHOLDING / 10) * 10 : 0;
  return { price, store, rate, fee, gross, tax, payout: gross - tax };
}

/** 구매자가 쓸 수 있는 포도알 포인트 (결제 금액의 최대 30%, 보유량 이하) */
export function maxPoints(price: number, owned: number): number {
  return Math.max(0, Math.min(owned, Math.floor((price * POINT_MAX_RATE) / 10) * 10));
}

export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

// 지금 결제 방식: 꼬집 계좌로 계좌이체 → 운영진이 입금 확인 (PG 연동 전)
export const BANK = { bank: '토스뱅크', number: '1002-5651-2441', raw: '100256512441', holder: '김신혜' };
