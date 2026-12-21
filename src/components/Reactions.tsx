import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Smile } from 'lucide-react';

// 카톡처럼 이모지 반응(좋아요). board_post / note_comment 등 어디든 붙일 수 있는 범용 컴포넌트.
// (게시판 댓글은 Board.tsx 안의 기존 board_comment_reactions 구현을 그대로 사용)
export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '🙏'];

export interface Rx {
  id: string;
  user_id: string;
  emoji: string;
}

export function Reactions({
  targetType,
  targetId,
  accent = 'green',
  initialRows,
}: {
  targetType: 'board_post' | 'board_comment' | 'note_comment' | 'message';
  targetId: string;
  accent?: 'green' | 'violet';
  // 부모가 여러 대상의 반응을 한 번에 배치 로딩해 넘겨주면 개별 쿼리(N+1)를 생략한다.
  initialRows?: Rx[];
}) {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Rx[]>(initialRows ?? []);
  const [picker, setPicker] = useState(false);

  async function load() {
    const { data } = await supabase
      .from('reactions')
      .select('id, user_id, emoji')
      .eq('target_type', targetType)
      .eq('target_id', targetId);
    setRows((data || []) as Rx[]);
  }
  useEffect(() => {
    if (initialRows !== undefined) { setRows(initialRows); return; } // 배치 제공 → 개별 로드 생략
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetType, targetId, initialRows]);

  async function toggle(emoji: string) {
    if (!profile) return;
    const mine = rows.find(r => r.user_id === profile.id && r.emoji === emoji);
    if (mine) {
      setRows(rs => rs.filter(r => r.id !== mine.id)); // 낙관적 업데이트
      await supabase.from('reactions').delete().eq('id', mine.id);
    } else {
      setRows(rs => [...rs, { id: `tmp-${emoji}`, user_id: profile.id, emoji }]);
      await supabase.from('reactions').insert({ target_type: targetType, target_id: targetId, user_id: profile.id, emoji });
    }
    load();
  }

  const grouped = REACTION_EMOJIS
    .map(e => ({
      emoji: e,
      count: rows.filter(r => r.emoji === e).length,
      mine: rows.some(r => r.emoji === e && r.user_id === profile?.id),
    }))
    .filter(g => g.count > 0);

  const mineCls = accent === 'violet' ? 'bg-primary-100 border-primary-200' : 'bg-primary-100 border-primary-200';
  const hoverCls = accent === 'violet' ? 'hover:border-primary-200 hover:text-primary-600' : 'hover:border-primary-400 hover:text-primary-600';
  const smileHover = accent === 'violet' ? 'hover:text-primary-600' : 'hover:text-primary-600';

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {grouped.map(g => (
        <button
          key={g.emoji}
          onClick={() => toggle(g.emoji)}
          className={`text-micro rounded-full px-1.5 py-0.5 border transition-colors ${g.mine ? mineCls : `bg-paper border-primary-100 ${hoverCls}`}`}
        >
          {g.emoji} {g.count}
        </button>
      ))}
      <div className="relative">
        <button
          onClick={() => setPicker(v => !v)}
          className={`flex items-center text-neutral-500 transition-colors ${smileHover}`}
          aria-label="반응 추가"
        >
          <Smile size={15} />
        </button>
        {picker && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setPicker(false)} />
            <div className="absolute z-20 bottom-full mb-1 left-0 flex items-center gap-1 bg-paper border border-primary-100 rounded-full px-1.5 py-1 shadow-md">
              {REACTION_EMOJIS.map(e => (
                <button
                  key={e}
                  onClick={() => { toggle(e); setPicker(false); }}
                  className="text-section leading-none hover:scale-125 transition-transform px-0.5"
                >
                  {e}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
