import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Trophy, Sunrise, Link2, Check } from 'lucide-react';
import { toast } from '@/lib/toast';
import { LoadingCards } from '@/components/LoadingCards';

interface Rank { nickname: string; seconds: number; is_member: boolean; }

function NonMemberBadge() {
  return <span className="ml-1 text-micro font-bold text-neutral-500 bg-neutral-50 rounded px-1 py-0.5 align-middle">비회원</span>;
}
function hms(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${h}:${p(m)}:${p(s % 60)}`;
}
const iso = (d: Date) => { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
function todayISO() { return iso(new Date()); }
function weekStartISO() { const d = new Date(); const off = (d.getDay() + 6) % 7; d.setDate(d.getDate() - off); return iso(d); }

export function RankingBoard() {
  const { profile } = useAuth();
  const groupCode = profile?.group_code || '';
  const isMentor = profile?.role === 'mentor';
  const [tab, setTab] = useState<'today' | 'week'>('today');
  const [today, setToday] = useState<Rank[]>([]);
  const [week, setWeek] = useState<Rank[]>([]);
  const [loading, setLoading] = useState(true);
  const [ypUrl, setYpUrl] = useState('');
  const [editLink, setEditLink] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [savingLink, setSavingLink] = useState(false);

  const load = useCallback(async () => {
    if (!groupCode) { setLoading(false); return; }
    setLoading(true);
    // 우리 그룹 순공시간만
    const { data: td } = await supabase
      .from('study_daily')
      .select('nickname, seconds, is_member')
      .eq('group_code', groupCode)
      .eq('day', todayISO())
      .order('seconds', { ascending: false });
    setToday((td || []) as Rank[]);

    const { data: wk } = await supabase
      .from('study_daily')
      .select('nickname, seconds, is_member')
      .eq('group_code', groupCode)
      .gte('day', weekStartISO());
    const map = new Map<string, Rank>();
    for (const r of (wk || []) as Rank[]) {
      const cur = map.get(r.nickname) || { nickname: r.nickname, seconds: 0, is_member: r.is_member };
      cur.seconds += r.seconds;
      cur.is_member = cur.is_member || r.is_member;
      map.set(r.nickname, cur);
    }
    setWeek([...map.values()].sort((a, b) => b.seconds - a.seconds));

    const { data: gs } = await supabase.from('group_settings').select('yeolpumta_url').eq('group_code', groupCode).maybeSingle();
    setYpUrl((gs?.yeolpumta_url as string) || '');
    setLoading(false);
  }, [groupCode]);
  useEffect(() => { load(); }, [load]);

  async function saveLink() {
    if (!groupCode) return;
    setSavingLink(true);
    const url = linkInput.trim();
    const { error } = await supabase.from('group_settings').upsert({ group_code: groupCode, yeolpumta_url: url, updated_at: new Date().toISOString() }, { onConflict: 'group_code' });
    setSavingLink(false);
    if (error) { toast(error.message); return; }
    setYpUrl(url); setEditLink(false);
  }

  const rows = tab === 'today' ? today : week;
  const maxSec = Math.max(1, ...rows.map(r => r.seconds));
  const first = rows[0];
  const last = rows[rows.length - 1];
  const medal = (i: number, sec: number) => (sec === 0 ? '-' : i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}`);

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy size={18} className="text-amber-500 shrink-0" />
          <h2 className="text-body font-bold text-neutral-800">우리 스터디 랭킹</h2>
          {groupCode && <span className="text-micro font-bold text-neutral-500 bg-neutral-50 rounded px-1.5 py-0.5">{groupCode}</span>}
        </div>
        {ypUrl ? (
          <a href={ypUrl} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 text-white px-3.5 py-2 text-caption font-bold hover:bg-primary-600 transition-colors shrink-0">
            <Sunrise size={16} /> 기상인증하기
          </a>
        ) : isMentor ? (
          <button onClick={() => { setLinkInput(''); setEditLink(true); }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-paper text-neutral-600 px-3 py-2 text-micro font-bold hover:border-primary-500 shrink-0">
            <Link2 size={14} /> 열품타 링크 설정
          </button>
        ) : null}
      </div>

      {/* 멘토: 그룹 열품타 링크 설정/수정 */}
      {isMentor && (editLink || ypUrl) && (
        editLink ? (
          <div className="mb-3 rounded-xl border border-line bg-primary-100 p-2.5">
            <p className="text-micro font-bold text-neutral-600 mb-1.5">우리 그룹 열품타 방 링크 (기상인증 버튼이 이 링크를 열어요)</p>
            <input value={linkInput} onChange={e => setLinkInput(e.target.value)} placeholder="https://link.yeolpumta.com/..."
              className="w-full border border-line rounded-lg px-3 py-2 text-caption outline-none focus:border-primary-500" />
            <div className="flex items-center gap-2 mt-1.5">
              <button onClick={saveLink} disabled={savingLink} className="inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600 disabled:opacity-50"><Check size={13} /> 저장</button>
              <button onClick={() => setEditLink(false)} className="text-micro text-neutral-500">취소</button>
            </div>
          </div>
        ) : (
          <button onClick={() => { setLinkInput(ypUrl); setEditLink(true); }} className="mb-2 text-micro font-bold text-neutral-500 hover:text-neutral-600">열품타 링크 수정</button>
        )
      )}

      <div className="flex gap-2 mb-3">
        {([['today', '오늘'], ['week', '이번주']] as ['today' | 'week', string][]).map(([t, l]) => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex-1 text-caption font-bold py-2 rounded-xl border transition-colors ${
              tab === t ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line'
            }`}>
            {l} 순공시간
          </button>
        ))}
      </div>

      {!groupCode ? (
        <div className="bg-paper border border-line rounded-2xl p-8 text-center shadow-sm">
          <Trophy size={30} className="text-primary-200 mx-auto mb-3" />
          <p className="text-caption text-neutral-500">그룹에 들어가면 우리 스터디 랭킹이 보여요.</p>
        </div>
      ) : loading ? (
        <LoadingCards />
      ) : rows.length === 0 ? (
        <div className="bg-paper border border-line rounded-2xl p-8 text-center shadow-sm">
          <Trophy size={30} className="text-primary-200 mx-auto mb-3" />
          <p className="text-caption text-neutral-500">
            {tab === 'today' ? '아직 오늘 우리 스터디 순공시간이 없어.' : '아직 이번주 우리 스터디 순공시간이 없어.'}<br />
            매일 밤 11:30에 갱신돼.{isMentor && !ypUrl ? ' 먼저 열품타 링크를 설정해줘.' : ''}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <div className="rounded-2xl border border-warning/30 bg-primary-100 p-3 text-center shadow-sm">
              <div className="text-display leading-none">👑</div>
              <p className="text-micro font-bold text-warning mt-1.5">1등</p>
              <p className="text-caption font-black text-neutral-800 truncate mt-0.5">{first?.nickname}</p>
              {first && !first.is_member && <NonMemberBadge />}
              <p className="text-micro font-bold text-warning mt-0.5">{hms(first?.seconds ?? 0)}</p>
            </div>
            <div className="rounded-2xl border border-line bg-neutral-50 p-3 text-center shadow-sm">
              <div className="text-display leading-none">🐢</div>
              <p className="text-micro font-bold text-neutral-500 mt-1.5">꼴등</p>
              <p className="text-caption font-black text-neutral-600 truncate mt-0.5">{last?.nickname}</p>
              {last && !last.is_member && <NonMemberBadge />}
              <p className="text-micro font-bold text-neutral-500 mt-0.5">{hms(last?.seconds ?? 0)}</p>
            </div>
          </div>

          <div className="space-y-1.5">
            {rows.map((r, i) => {
              const top = i < 3 && r.seconds > 0;
              return (
                <div key={r.nickname} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 border ${top ? 'bg-primary-100 border-warning/30' : 'bg-paper border-line'}`}>
                  <span className="w-7 text-center text-body font-black text-neutral-600 shrink-0">{medal(i, r.seconds)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-bold text-neutral-800 truncate">{r.nickname}{!r.is_member && <NonMemberBadge />}</p>
                    <div className="h-1.5 bg-primary-100 rounded-full overflow-hidden mt-1">
                      <div className="h-full bg-amber-400 rounded-full" style={{ width: `${(r.seconds / maxSec) * 100}%` }} />
                    </div>
                  </div>
                  <span className={`text-caption font-bold shrink-0 ${r.seconds > 0 ? 'text-warning' : 'text-neutral-500'}`}>{hms(r.seconds)}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
