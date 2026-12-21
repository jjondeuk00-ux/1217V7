import { supabase } from '@/lib/supabase';
import { visitorId, currentEntry, inAppSource } from '@/lib/track';

// 마켓 자료 다운로드 기록 (2026-12-21): 링크(인스타 DM·프로필·스레드·카톡)로 들어온 비회원이 '받기'를 눌러도,
// 회원이 앱에서 열어도 한 줄씩 쌓아요. 다운로드 수(market_items.download_count)는 서버 함수가
// 받은 사람 수(회원은 계정, 비회원은 기기 기준, 가입하면 같은 사람으로 합침)로 다시 세요.
export function logMarketDownload(itemId: string | null | undefined, fileName?: string | null, order?: { order: string; code: string } | null) {
  if (!itemId) return;
  const e = currentEntry();
  void Promise.resolve(supabase.rpc('market_log_download', {
    p_item: itemId, p_visitor: visitorId(), p_file: fileName ?? null,
    p_ref: e?.ref && e.ref !== 'direct' ? e.ref : null, p_src: e?.src ?? inAppSource(),
    p_order: order?.order ?? null, p_code: order?.code ?? null,
  })).catch(() => { /* 기록 실패해도 받기는 그대로 */ });
}
