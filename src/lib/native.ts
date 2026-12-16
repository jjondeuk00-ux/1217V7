// Capacitor 네이티브 앱(iOS/Android) 여부 판별 + 네이티브 카메라 촬영 헬퍼.
// 웹에서는 isNative() === false 라서 기존 웹 흐름을 그대로 쓴다.
import { Capacitor } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();
export const isNativeIOS = () => Capacitor.getPlatform() === 'ios';
export const isNativeAndroid = () => Capacitor.getPlatform() === 'android';

// 네이티브 카메라로 사진 1장 촬영 → File 반환 (취소 시 null)
export async function nativeTakePhoto(): Promise<File | null> {
  const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
  try {
    const photo = await Camera.getPhoto({
      quality: 85,
      allowEditing: false,
      resultType: CameraResultType.Uri,
      source: CameraSource.Camera,
      saveToGallery: false,
      presentationStyle: 'fullscreen',
    });
    if (!photo?.webPath) return null;
    const res = await fetch(photo.webPath);
    const blob = await res.blob();
    const fmt = photo.format || 'jpeg';
    return new File([blob], `photo_${Date.now()}.${fmt}`, { type: blob.type || `image/${fmt}` });
  } catch {
    // 사용자가 취소했거나 권한 거부 — null 반환
    return null;
  }
}
