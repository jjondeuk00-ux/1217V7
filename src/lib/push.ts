// 웹 푸시 구독 — 앱을 안 열어도 폰/PC 알림창에 채팅 알림이 뜨게.
import { supabase } from '@/lib/supabase';

const VAPID_PUBLIC = 'BGhrwQSoGyD4a-qH2PRhpanJw73R8p5vCJacyKM6RFCxy9Z6HcLoCFW7nHsm42fVhLForEzzGidOeWxrc8XeQSc';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

// iOS는 홈화면에 추가(PWA)한 뒤에만 푸시 허용. 설치 안 됐으면 안내가 필요.
export function isStandalone(): boolean {
  // @ts-ignore - iOS 사파리 전용 속성
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}
export function isIOS(): boolean {
  return /iP(hone|ad|od)/.test(navigator.userAgent);
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch (e) {
    console.error('sw register fail', e);
    return null;
  }
}

export type PushState = 'unsupported' | 'need-install' | 'denied' | 'off' | 'on';

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) {
    // iOS인데 설치 안 했으면 설치 안내
    if (isIOS() && !isStandalone()) return 'need-install';
    return 'unsupported';
  }
  if (isIOS() && !isStandalone()) return 'need-install';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return sub ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

// 알림 켜기: 권한 요청 → 구독 → DB 저장
export async function enablePush(userId: string): Promise<{ ok: boolean; reason?: string }> {
  if (!pushSupported()) {
    if (isIOS() && !isStandalone()) return { ok: false, reason: 'need-install' };
    return { ok: false, reason: 'unsupported' };
  }
  const reg = (await navigator.serviceWorker.getRegistration()) || (await registerServiceWorker());
  if (!reg) return { ok: false, reason: 'sw-fail' };
  await navigator.serviceWorker.ready;

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, reason: perm === 'denied' ? 'denied' : 'dismissed' };

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array(urlBase64ToUint8Array(VAPID_PUBLIC)),
    });
  }

  const json = sub.toJSON();
  const endpoint = json.endpoint!;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!p256dh || !auth) return { ok: false, reason: 'no-keys' };

  const { error } = await supabase.from('push_subscriptions').upsert(
    { user_id: userId, endpoint, p256dh, auth, user_agent: navigator.userAgent },
    { onConflict: 'endpoint' },
  );
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}

export async function disablePush(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe();
    }
  } catch (e) {
    console.error('disablePush fail', e);
  }
}
