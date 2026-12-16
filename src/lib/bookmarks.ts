import { supabase } from '@/lib/supabase';

export type BookmarkKind = 'market' | 'post';

// 내가 저장한 대상 id 목록 (오류면 빈 목록)
export async function myBookmarkIds(uid: string, kind: BookmarkKind): Promise<string[]> {
  const { data, error } = await supabase.from('bookmarks').select('target_id, created_at')
    .eq('user_id', uid).eq('kind', kind).order('created_at', { ascending: false });
  if (error) return [];
  return ((data || []) as { target_id: string }[]).map((r) => r.target_id);
}

// 저장 / 해제. 성공하면 true
export async function setBookmark(uid: string, kind: BookmarkKind, id: string, on: boolean): Promise<boolean> {
  const { error } = on
    ? await supabase.from('bookmarks').insert({ user_id: uid, kind, target_id: id })
    : await supabase.from('bookmarks').delete().eq('user_id', uid).eq('kind', kind).eq('target_id', id);
  return !error;
}

// 저장 수 (id → n)
export async function bookmarkCounts(kind: BookmarkKind, ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {};
  const { data, error } = await supabase.rpc('bookmark_counts', { p_kind: kind, p_ids: ids });
  const out: Record<string, number> = {};
  if (error) return out;
  for (const r of (data || []) as { target_id: string; n: number }[]) out[r.target_id] = r.n;
  return out;
}
