import { supabase } from '@/lib/supabase';

const BUCKET = 'note-images';
// 서명 URL 유효기간. 한 번 렌더한 화면을 오래 열어둬도 안 끊기도록 넉넉히 잡는다.
const TTL_SEC = 60 * 60;
// 만료 직전에 재사용하면 이미지가 깨지므로 조금 일찍 캐시에서 버린다.
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

/**
 * 사진을 올리고 **버킷 내 경로**를 돌려준다.
 *
 * 예전에는 getPublicUrl() 로 만든 공개 URL을 돌려주고 그 문자열을 DB에 영구 저장했다.
 * 서명 URL은 만료되므로 DB에 저장할 수 없다 → DB에는 경로만 저장하고,
 * 화면에 그릴 때마다 signedUrl() 로 그때그때 서명해서 쓴다.
 */
export async function uploadNoteImage(file: File, userId: string): Promise<{ path: string | null; error: string | null }> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { cacheControl: '3600', upsert: false });

  if (upErr) return { path: null, error: upErr.message };

  return { path, error: null };
}

/**
 * 저장된 값에서 버킷 내 경로를 뽑아낸다.
 *
 * DB에는 세 종류가 섞여 있을 수 있다:
 *   - 새 형식: `{user_id}/{filename}`            → 그대로 경로
 *   - 옛 형식: `https://.../public/note-images/{user_id}/{filename}` → 뒷부분만
 *   - 서명/외부 URL, data:, blob:                → 경로가 아님 (null)
 *
 * 마이그레이션이 끝난 뒤에도 옛 형식을 계속 받아준다. 다른 세션이나 Bolt가
 * 옛 코드로 공개 URL을 써 넣더라도 화면이 깨지지 않게 하기 위함이다.
 */
export function toStoragePath(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith('data:') || value.startsWith('blob:')) return null;

  const marker = `/${BUCKET}/`;
  const at = value.indexOf(marker);
  if (at >= 0) return value.slice(at + marker.length).split('?')[0];

  // note-images 가 아닌 http(s) 는 이미 서명됐거나 외부 이미지 → 건드리지 않는다.
  if (/^https?:\/\//i.test(value)) return null;

  return value.split('?')[0];
}

type CacheEntry = { url: string; expiresAt: number };
const cache = new Map<string, CacheEntry>();

// 같은 tick 에 들어온 요청을 모아 createSignedUrls 한 번으로 처리한다.
// 오답노트 목록처럼 이미지 수십 장이 동시에 뜰 때 요청이 장수만큼 나가는 걸 막는다.
let queue = new Map<string, ((url: string | null) => void)[]>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  flushTimer = null;
  const batch = queue;
  queue = new Map();
  const paths = [...batch.keys()];
  if (paths.length === 0) return;

  const resolveAll = (path: string, url: string | null) => {
    for (const cb of batch.get(path) ?? []) cb(url);
  };

  try {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, TTL_SEC);
    if (error || !data) {
      for (const p of paths) resolveAll(p, null);
      return;
    }
    const expiresAt = Date.now() + TTL_SEC * 1000 - EXPIRY_MARGIN_MS;
    const seen = new Set<string>();
    for (const row of data) {
      // createSignedUrls 는 요청한 경로를 그대로 path 에 되돌려준다.
      const p = row.path ?? '';
      seen.add(p);
      if (row.signedUrl && !row.error) {
        cache.set(p, { url: row.signedUrl, expiresAt });
        resolveAll(p, row.signedUrl);
      } else {
        resolveAll(p, null);
      }
    }
    for (const p of paths) if (!seen.has(p)) resolveAll(p, null);
  } catch {
    for (const p of paths) resolveAll(p, null);
  }
}

/**
 * 이미 서명해 둔 값이 있으면 기다리지 않고 즉시 돌려준다 (없으면 null).
 * 첫 렌더에서 빈 이미지가 잠깐 보이는 깜빡임을 막는 용도.
 */
export function peekSignedUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const path = toStoragePath(value);
  if (!path) return value;
  const hit = cache.get(path);
  return hit && hit.expiresAt > Date.now() ? hit.url : null;
}

/**
 * 경로(또는 옛 공개 URL) 하나를 서명 URL로 바꾼다.
 * 경로가 아닌 값(data:, blob:, 이미 서명된 URL)은 그대로 통과시킨다.
 */
export function signedUrl(value: string | null | undefined): Promise<string | null> {
  if (!value) return Promise.resolve(null);

  const path = toStoragePath(value);
  if (!path) return Promise.resolve(value); // 통과 대상

  const hit = cache.get(path);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.url);
  if (hit) cache.delete(path);

  return new Promise(resolve => {
    const waiters = queue.get(path);
    if (waiters) waiters.push(resolve);
    else queue.set(path, [resolve]);
    if (!flushTimer) flushTimer = setTimeout(flush, 0);
  });
}

/** 여러 장을 한 번에. 입력 순서를 그대로 유지하고, 실패한 항목은 null. */
export function signedUrls(values: (string | null | undefined)[]): Promise<(string | null)[]> {
  return Promise.all(values.map(signedUrl));
}
