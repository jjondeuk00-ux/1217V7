import { Capacitor } from '@capacitor/core';
import { AdMob, BannerAdSize, BannerAdPosition, type BannerAdOptions } from '@capacitor-community/admob';

// AdMob은 네이티브 앱(안드로이드/iOS)에서만 동작. 웹(Vercel)에서는 아무 일도 안 함.
const isNative = Capacitor.isNativePlatform();
const isIOS = Capacitor.getPlatform() === 'ios';

// ⚠️ 지금은 구글 공식 "테스트" 광고 단위 ID. AdMob 계정을 만들면 실제 광고 단위 ID로 교체할 것.
//    (실제 ID 넣기 전엔 테스트 광고만 떠서, 잘못 눌러도 계정 정지 위험이 없음)
const TEST_BANNER_ANDROID = 'ca-app-pub-3940256099942544/6300978111';
const TEST_BANNER_IOS = 'ca-app-pub-3940256099942544/2934735716';
const BANNER_ID = isIOS ? TEST_BANNER_IOS : TEST_BANNER_ANDROID;

let initialized = false;
let bannerShown = false;

async function ensureInit(): Promise<void> {
  if (!isNative || initialized) return;
  try {
    await AdMob.initialize({ initializeForTesting: true });
    initialized = true;
  } catch {
    // 초기화 실패 시 조용히 무시 (광고 없이 앱은 정상 동작)
  }
}

/** 무료 사용자에게 하단 배너 광고 표시 (네이티브 앱에서만) */
export async function showBottomBanner(): Promise<void> {
  if (!isNative || bannerShown) return;
  await ensureInit();
  if (!initialized) return;
  const options: BannerAdOptions = {
    adId: BANNER_ID,
    adSize: BannerAdSize.ADAPTIVE_BANNER,
    position: BannerAdPosition.BOTTOM_CENTER,
    margin: 0,
    isTesting: true,
  };
  try {
    await AdMob.showBanner(options);
    bannerShown = true;
  } catch {
    // 무시
  }
}

/** 배너 제거 (프리미엄 전환·로그아웃 시) */
export async function removeBottomBanner(): Promise<void> {
  if (!isNative || !bannerShown) return;
  try {
    await AdMob.removeBanner();
    bannerShown = false;
  } catch {
    // 무시
  }
}
