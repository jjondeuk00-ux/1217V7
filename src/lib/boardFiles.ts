import { supabase } from '@/lib/supabase';

// 자료실 첨부파일. note-images 는 공개 버킷이라 이미지 전용으로 두고,
// 자료(기출 PDF·정리본 등)는 비공개 버킷에 올린 뒤 서명 URL로만 내려준다.
const BUCKET = 'board-files';
const TTL_SEC = 60 * 60;
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
export const MAX_FILE_BYTES = 20 * 1024 * 1024; // 버킷 제한과 동일하게 맞춘다

export interface BoardFile {
  path: string;   // 버킷 내 경로 (DB에 저장하는 값)
  name: string;   // 사용자에게 보여줄 원본 파일명
  size: number;
  type: string;
}

/** 파일을 올리고 DB에 저장할 메타데이터를 돌려준다. */
export async function uploadBoardFile(
  file: File,
  userId: string,
): Promise<{ meta: BoardFile | null; error: string | null }> {
  if (file.size > MAX_FILE_BYTES) {
    return { meta: null, error: `${file.name} 은(는) 20MB를 넘어요. 더 작게 줄여서 올려 주세요.` };
  }
  // 원본 파일명은 한글·공백·특수문자가 섞여 있어 경로로 쓰면 깨진다.
  // 경로는 안전한 문자로만 만들고, 진짜 이름은 DB(meta.name)에 따로 보관한다.
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { cacheControl: '3600', upsert: false });
  if (error) return { meta: null, error: error.message };

  return {
    meta: { path, name: file.name, size: file.size, type: file.type || '' },
    error: null,
  };
}

const cache = new Map<string, { url: string; expiresAt: number }>();

/** 비공개 버킷이므로 볼 때마다 서명 URL을 만든다. 만료 전까지는 캐시를 쓴다. */
export async function boardFileUrl(path: string): Promise<string | null> {
  const hit = cache.get(path);
  if (hit && hit.expiresAt > Date.now()) return hit.url;

  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, TTL_SEC);
  if (error || !data?.signedUrl) return null;

  cache.set(path, { url: data.signedUrl, expiresAt: Date.now() + TTL_SEC * 1000 - EXPIRY_MARGIN_MS });
  return data.signedUrl;
}

export async function removeBoardFile(path: string): Promise<void> {
  await supabase.storage.from(BUCKET).remove([path]);
}

export function isImage(f: BoardFile): boolean {
  return f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|heic)$/i.test(f.name);
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

export function fileEmoji(f: BoardFile): string {
  const n = f.name.toLowerCase();
  if (isImage(f)) return '🖼️';
  if (n.endsWith('.pdf')) return '📕';
  if (/\.(hwpx?|docx?)$/.test(n)) return '📘';
  if (/\.(xlsx?|csv)$/.test(n)) return '📗';
  if (/\.(pptx?)$/.test(n)) return '📙';
  if (/\.(zip|7z|rar)$/.test(n)) return '🗜️';
  return '📄';
}
