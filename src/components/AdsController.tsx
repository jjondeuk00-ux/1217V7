import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { showBottomBanner, removeBottomBanner } from '@/lib/ads';

/**
 * 광고 표시 정책: 네이티브 앱에서 "로그인한 무료 사용자"에게만 하단 배너.
 * - 프리미엄 사용자 → 광고 없음
 * - 로그아웃/랜딩 → 광고 없음
 * - 웹(Vercel) → ads.ts에서 자동으로 아무 것도 안 함
 * DOM을 그리지 않는 컨트롤러 컴포넌트라 화면엔 영향 없음.
 */
export function AdsController() {
  const { session, profile, loading } = useAuth();
  const isPremium = !!profile?.premium;

  useEffect(() => {
    if (loading) return;
    if (session && profile && !isPremium) {
      showBottomBanner();
    } else {
      removeBottomBanner();
    }
  }, [session, profile, isPremium, loading]);

  return null;
}
