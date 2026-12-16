import { supabase } from '@/lib/supabase';

// 공유 사전(word_mnemonics)의 word_key와 동일한 정규화. "*loyal" → "loyal".
export function cleanWordKey(en: string): string {
  return (en ?? '').toLowerCase().trim().replace(/^[^a-z]+/, '');
}

// 그림으로 외우기 — 안정적 유료 API(Together Flux)로 1회 생성 후 Supabase Storage에 저장.
//  · word-image 엣지함수가 캐시 확인 → 없으면 생성·저장 → 저장된 URL 반환.
//  · 유저는 저장된 이미지를 받으므로 라이브 생성 실패(402 등)가 없다. 뜻은 예문 장면 기반.
export async function fetchWordImage(word: string, ko?: string, example?: string): Promise<string | null> {
  const w = (word ?? '').trim();
  if (!w) return null;
  try {
    const { data, error } = await supabase.functions.invoke('word-image', { body: { word: w, ko: ko || '', example: example || '' } });
    if (error || !data?.url) return null;
    return data.url as string;
  } catch {
    return null;
  }
}
