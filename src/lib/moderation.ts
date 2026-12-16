import { supabase } from '@/lib/supabase';

// 신고·차단 (피그마 v2 · WF 78). 차단은 이 기기에 먼저 저장해서 바로 숨기고, DB(user_blocks)가 있으면 같이 저장해요.
const BLOCK_KEY = 'kkojib_blocked_users';
// 서버에 저장된 차단 목록을 기기와 맞춰요 (다른 기기에서 차단한 것도 숨김)
export async function syncBlocks() {
  const { data } = await supabase.from('user_blocks').select('blocked_user_id');
  if (!data) return blockedIds();
  const s = blockedIds(); for (const r of data as { blocked_user_id: string }[]) s.add(r.blocked_user_id);
  try { localStorage.setItem(BLOCK_KEY, JSON.stringify([...s])); } catch { /* ignore */ }
  return s;
}
export function blockedIds(): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(BLOCK_KEY) || '[]')); } catch { return new Set(); } }
export async function blockUser(id: string) {
  const s = blockedIds(); s.add(id);
  try { localStorage.setItem(BLOCK_KEY, JSON.stringify([...s])); } catch { /* ignore */ }
  await supabase.from('user_blocks').insert({ blocked_user_id: id }).then(() => {}, () => {});
}
export const REPORT_REASONS = ['욕설·비하·괴롭힘', '광고·홍보·도배', '개인정보 노출', '기출 원문·유료 자료 무단 공유', '음란하거나 불쾌한 내용', '기타'];
// 운영 DB content_reports: target_kind = post | comment | profile | message (상담방 신고와 같은 테이블)
export async function reportContent(kind: 'post' | 'comment' | 'profile' | 'message', targetId: string, authorId: string, reason: string, detail?: string) {
  const { error } = await supabase.from('content_reports').insert({ target_kind: kind, target_id: targetId, reported_user_id: authorId || null, reason, detail: detail || null });
  return !error;
}
