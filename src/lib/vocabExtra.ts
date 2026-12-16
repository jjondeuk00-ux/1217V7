import { supabase } from '@/lib/supabase';

// 발음기호(ipa)·어원(etymology) 채우기. 단어별 1회만 호출하고(세션 중복 방지), 실패하면 null.
export interface VocabExtra { ipa: string | null; etymology: string | null }
const cache = new Map<string, Promise<VocabExtra | null>>();

export function fetchVocabExtra(vocabId: string): Promise<VocabExtra | null> {
  let p = cache.get(vocabId);
  if (!p) {
    p = (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('enrich-vocab', { body: { vocab_id: vocabId, only: 'extra' } });
        const d = (data as { data?: Partial<VocabExtra> } | null)?.data;
        if (error || !d) return null;
        return { ipa: d.ipa || null, etymology: d.etymology || null };
      } catch { return null; }
    })();
    cache.set(vocabId, p);
  }
  return p;
}
