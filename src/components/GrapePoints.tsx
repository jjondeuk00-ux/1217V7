import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Loader2, ChevronLeft } from 'lucide-react';
import { LoadingCards } from '@/components/LoadingCards';

// 포도알 (피그마 v2 · WF 63 포도알 · 포인트 / 63b 포도알 +1 / 63c 한 송이 완성)
//  - 실제 데이터: user_points.points(보유 포도알), point_events(적립·사용 내역)
//  - 7알 = 1송이 계산은 홈(HomeTab)과 같은 규칙: 송이 = floor(points / 7), 지금 송이 안의 알 = points % 7
//  - 포인트 → 원화 환산, 마켓 할인 같은 아직 없는 사용처는 넣지 않아요.

export const GRAPES_PER_BUNCH = 7;
export const grapeBunches = (points: number) => Math.floor(Math.max(0, points) / GRAPES_PER_BUNCH);
export const grapesInBunch = (points: number) => Math.max(0, points) % GRAPES_PER_BUNCH;

// point_events.source → 화면 문구 (코드에 실제로 있는 source만)
const SOURCE_LABEL: Record<string, string> = {
  mission_review: '오늘의 복습 완료',
  grammar_quiz: '오늘의 문법 퀴즈 완료',
  mission_grammar: '문법 복습 완료',
  board_question: '질문 게시판에 질문 올리기',
  mission_note: '오답노트 작성하고 교정 받기',
  mission_exam: '기출 1세트 풀고 오답노트하기',
  mission_review_market: '구매한 자료에 후기 남기기',
};
const sourceLabel = (s: string, delta: number) => SOURCE_LABEL[s] ?? (delta > 0 ? '포도알 적립' : '포도알 사용');

const kstDate = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
const dayLabel = (iso: string) => { const d = kstDate(iso); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`; };

interface PEvent { id: number; delta: number; source: string; created_at: string }

// ── 포도송이 그림 (7알: 3·2·1·1) ─────────────────────────────
const SPOTS: [number, number, number][] = [
  [58, 82, 23], [100, 76, 23], [142, 82, 23],
  [79, 122, 23], [121, 122, 23],
  [100, 160, 21],
  [100, 194, 17],
];
export function GrapeBunch({ filled, size = 180, plusOne = false, sparkle = false }: { filled: number; size?: number; plusOne?: boolean; sparkle?: boolean }) {
  const n = Math.max(0, Math.min(GRAPES_PER_BUNCH, filled));
  return (
    <svg viewBox="0 0 200 220" width={size} height={size * 1.1} aria-label={`포도알 ${n}개 / ${GRAPES_PER_BUNCH}개`} role="img">
      <defs>
        <radialGradient id="grapeFill" cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#b79cec" />
          <stop offset="60%" stopColor="#8a66cf" />
          <stop offset="100%" stopColor="#5e3fa6" />
        </radialGradient>
      </defs>
      {/* 줄기 · 잎 */}
      <path d="M100 58 C 98 40, 102 28, 108 18" stroke="#6f6a80" strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M110 28 C 125 12, 152 12, 164 20 C 150 34, 126 36, 110 28 Z" fill="#a39bb5" />
      <path d="M114 28 C 130 24, 145 22, 158 21" stroke="#6f6a80" strokeWidth="1.5" fill="none" />
      {sparkle && (
        <g fill="rgb(var(--primary-300))" className="kk-check origin-center">
          <path d="M28 70 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4 z" />
          <path d="M170 150 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 z" />
          <path d="M176 52 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5 z" fill="#c9b6ee" />
          <path d="M30 150 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="#c9b6ee" />
        </g>
      )}
      {SPOTS.map(([x, y, r], i) => {
        if (i < n) {
          return (
            <g key={i} className={(plusOne && i === n - 1) || sparkle ? 'kk-check' : undefined} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
              <circle cx={x} cy={y} r={r} fill="url(#grapeFill)" />
              <ellipse cx={x - r * 0.38} cy={y - r * 0.42} rx={r * 0.28} ry={r * 0.16} fill="#fff" opacity="0.55" transform={`rotate(-30 ${x - r * 0.38} ${y - r * 0.42})`} />
              {i === 1 && (
                <g>
                  <circle cx={x - 7} cy={y + 1} r="2.6" fill="#2e1f4d" />
                  <circle cx={x + 7} cy={y + 1} r="2.6" fill="#2e1f4d" />
                  <path d={`M${x - 5} ${y + 8} Q ${x} ${y + 12} ${x + 5} ${y + 8}`} stroke="#2e1f4d" strokeWidth="2" fill="none" strokeLinecap="round" />
                  <ellipse cx={x - 13} cy={y + 7} rx="4" ry="2.4" fill="#f4a6c0" opacity="0.7" />
                  <ellipse cx={x + 13} cy={y + 7} rx="4" ry="2.4" fill="#f4a6c0" opacity="0.7" />
                </g>
              )}
            </g>
          );
        }
        return <circle key={i} cx={x} cy={y} r={r} fill={i === n ? '#fbf9fe' : 'none'} stroke={i === n ? '#a88ad8' : '#d9cff0'} strokeWidth="2" strokeDasharray={i === n ? '5 4' : undefined} />;
      })}
      {plusOne && n > 0 && (() => {
        const [x, y, r] = SPOTS[n - 1];
        return (
          <g>
            <rect x={x + r - 4} y={y - 4} width="40" height="24" rx="12" fill="#4b2c83" />
            <text x={x + r + 16} y={y + 13} textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff">+1</text>
          </g>
        );
      })()}
    </svg>
  );
}

// ── WF 63 포도알 화면 (전체 화면) ─────────────────────────────
export function GrapePoints({ onClose }: { onClose: () => void }) {
  const { profile } = useAuth();
  const [points, setPoints] = useState<number | null>(null);
  const [events, setEvents] = useState<PEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!profile?.id) { setLoading(false); return; }
    let alive = true;
    (async () => {
      const [pts, evs] = await Promise.all([
        supabase.from('user_points').select('points').eq('user_id', profile.id).maybeSingle(),
        supabase.from('point_events').select('id, delta, source, created_at').eq('user_id', profile.id).order('created_at', { ascending: false }).limit(200),
      ]);
      if (!alive) return;
      setPoints(pts.error ? 0 : ((pts.data as { points?: number } | null)?.points ?? 0));
      setEvents(evs.error ? [] : ((evs.data || []) as PEvent[]));
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [profile?.id]);

  // 화면 열린 동안 뒤 스크롤 막기
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev; }; }, []);

  const p = points ?? 0;
  const bunches = grapeBunches(p);
  const inBunch = grapesInBunch(p);
  const left = GRAPES_PER_BUNCH - inBunch;

  const month = useMemo(() => {
    const now = kstDate(new Date().toISOString());
    const ym = `${now.getUTCFullYear()}-${now.getUTCMonth()}`;
    let got = 0, used = 0;
    for (const e of events) {
      const d = kstDate(e.created_at);
      if (`${d.getUTCFullYear()}-${d.getUTCMonth()}` !== ym) continue;
      if (e.delta > 0) got += e.delta; else used += -e.delta;
    }
    return { got, used, label: `${now.getUTCMonth() + 1}월` };
  }, [events]);

  const shown = more ? events : events.slice(0, 10);
  const card = 'rounded-card bg-paper p-4';

  return (
    <div className="fixed inset-0 z-50 bg-primary-50 overflow-y-auto">
      <div className="max-w-[480px] mx-auto px-6 pt-5 pb-10">
        <button onClick={onClose} className="inline-flex items-center gap-2.5 text-screen font-bold text-neutral-900" aria-label="뒤로">
          <ChevronLeft size={22} /> 포도알 미션
        </button>
        <p className="text-caption text-neutral-500 mt-2 leading-relaxed">미션을 하나 끝낼 때마다 포도알이 하나씩 쌓여요. 7알을 모으면 포도 한 송이가 돼요.</p>

        {loading ? (
          <LoadingCards />
        ) : (
          <div className="mt-4 space-y-3">
            {/* 지금 채우는 송이 */}
            <div className="rounded-card bg-paper py-5 flex flex-col items-center">
              <GrapeBunch filled={inBunch} size={150} />
              <p className="text-caption font-bold text-primary-800 mt-1">{inBunch === 0 && bunches > 0 ? '새 송이를 시작했어요' : `${left}알 더 모으면 한 송이 완성`}</p>
            </div>

            {/* 보유한 포도알 */}
            <div className={card}>
              <p className="text-caption font-bold text-neutral-600">보유한 포도알</p>
              <p className="mt-1 leading-none"><span className="text-hero font-bold text-neutral-900 tabular-nums">{p.toLocaleString()}</span><span className="text-section font-bold text-primary-600 ml-1">알</span></p>
              <p className="text-caption text-neutral-600 mt-2">포도 {bunches}송이{inBunch ? ` + ${inBunch}알` : ''}</p>
              <div className="mt-3 rounded-control bg-neutral-100 px-3.5 py-3">
                <p className="text-caption font-bold text-neutral-800">포도알 쓰는 곳</p>
                <p className="text-caption text-neutral-600 mt-0.5 leading-relaxed">질문 게시판에 질문을 올릴 때 질문 1개에 포도 1송이(7알)를 써요.</p>
              </div>
            </div>

            {/* 이번 달 */}
            <p className="text-body font-bold text-neutral-800 pt-1 px-0.5">이번 달 수확 {month.got}알</p>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-card bg-paper px-3 py-3.5">
                <p className="text-screen font-bold text-neutral-900 tabular-nums">{month.got}알</p>
                <p className="text-micro text-neutral-600 mt-0.5">{month.label}에 모은 알</p>
              </div>
              <div className="rounded-card bg-paper px-3 py-3.5">
                <p className="text-screen font-bold text-neutral-900 tabular-nums">{inBunch}/7</p>
                <p className="text-micro text-neutral-600 mt-0.5">지금 채우는 송이</p>
              </div>
              <div className="rounded-card bg-paper px-3 py-3.5">
                <p className="text-screen font-bold text-neutral-900 tabular-nums">{bunches}송이</p>
                <p className="text-micro text-neutral-600 mt-0.5">채운 송이</p>
              </div>
            </div>

            {/* 모으는 방법 */}
            <p className="text-body font-bold text-neutral-800 pt-1 px-0.5">포도알 모으는 방법</p>
            <div className="rounded-card bg-paper px-4">
              {[
                ['오늘의 복습하기', '+1알'],
                ['오답노트 작성하고 교정 받기', '+1알'],
                ['기출 1세트 풀고 오답노트하기', '+1알'],
                ['구매한 자료에 후기 남기기', '+1알'],
              ].map(([t, v], i, arr) => (
                <div key={t} className={`flex items-center py-3.5 ${i < arr.length - 1 ? 'border-b border-line' : ''}`}>
                  <span className="text-body font-bold text-neutral-800">{t}</span>
                  <span className="ml-auto text-caption font-bold text-primary-600">{v}</span>
                </div>
              ))}
            </div>
            <p className="text-micro text-neutral-500 px-0.5">미션마다 하루 한 번 받을 수 있어요. 후기는 자료마다 한 번만 받아요.</p>

            {/* 내역 */}
            <p className="text-body font-bold text-neutral-800 pt-1 px-0.5">포도알 사용내역</p>
            {events.length === 0 ? (
              <div className="rounded-card bg-paper px-4 py-8 text-center">
                <p className="text-body font-bold text-neutral-800">아직 내역이 없어요</p>
                <p className="text-caption text-neutral-600 mt-1">홈의 오늘 미션을 끝내면 첫 포도알이 들어와요.</p>
              </div>
            ) : (
              <div className="rounded-card bg-paper px-4">
                {shown.map((e, i) => (
                  <div key={e.id} className={`flex items-center py-3 ${i < shown.length - 1 ? 'border-b border-line' : ''}`}>
                    <span className="min-w-0">
                      <span className="block text-body font-bold text-neutral-800 truncate">{sourceLabel(e.source, e.delta)}</span>
                      <span className="block text-micro text-neutral-600 mt-0.5">{dayLabel(e.created_at)}</span>
                    </span>
                    <span className={`ml-auto shrink-0 text-body font-bold tabular-nums ${e.delta > 0 ? 'text-success' : 'text-danger'}`}>{e.delta > 0 ? `+${e.delta}` : `−${-e.delta}`}알</span>
                  </div>
                ))}
                {events.length > 10 && (
                  <button onClick={() => setMore((v) => !v)} className="w-full py-3 border-t border-line text-caption font-bold text-primary-600">{more ? '접기' : `내역 더 보기 (${events.length - 10})`}</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── WF 63b / 63c 포도알 +1 · 한 송이 완성 (재사용 전체 화면) ─────────
// total: 적립 직후 보유 포도알(award_review_points RPC 반환값). total % 7 === 0 이면 '한 송이 완성' 화면.
// reason: 어떤 미션으로 받았는지 (예: '오늘의 복습을 끝내서')
export function GrapeToast({ total, reason, onClose, onHistory }: { total: number; reason?: string; onClose: () => void; onHistory?: () => void }) {
  const inBunch = grapesInBunch(total);
  const complete = total > 0 && inBunch === 0;
  const filled = complete ? GRAPES_PER_BUNCH : inBunch;
  const left = GRAPES_PER_BUNCH - filled;
  const bunches = grapeBunches(total);
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev; }; }, []);

  return (
    <div className="fixed inset-0 z-[60] bg-primary-50 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="max-w-[480px] mx-auto min-h-full flex flex-col px-6 pt-5">
        <button onClick={onClose} className="self-start inline-flex items-center gap-2.5 text-screen font-bold text-neutral-900" aria-label="닫기">
          <ChevronLeft size={22} /> {complete ? '한 송이를 채웠어요' : '포도알 1개를 모았어요'}
        </button>
        <div className="mt-4 rounded-card bg-paper py-8 flex justify-center">
          <GrapeBunch filled={filled} size={180} plusOne={!complete} sparkle={complete} />
        </div>
        <div className="mt-3 rounded-card bg-paper p-4">
          {complete ? (
            <>
              <p className="text-display font-bold text-neutral-900 leading-tight">+1송이</p>
              <p className="text-body text-neutral-800 mt-1.5 leading-relaxed">{reason ? `${reason} 7알을 모두 모았어요.` : '7알을 모두 모았어요.'} 새 송이가 시작돼요.</p>
              <p className="text-caption font-bold text-primary-600 mt-2">모은 포도 {bunches}송이 · 보유 포도알 {total.toLocaleString()}알</p>
            </>
          ) : (
            <>
              <p className="text-display font-bold text-neutral-900 leading-tight tabular-nums">{filled} / 7알</p>
              <p className="text-body text-neutral-800 mt-1.5 leading-relaxed">{reason ? `${reason} 한 알 먹었어요.` : '한 알 먹었어요.'} {left}알만 더 모으면 한 송이가 돼요.</p>
            </>
          )}
        </div>
        {!complete && (
          <div className="mt-4 px-0.5">
            <div className="flex items-center text-caption font-bold">
              <span className="text-neutral-800">한 송이까지</span>
              <span className="ml-auto text-primary-600">{left}알 남음</span>
            </div>
            <div className="h-2.5 rounded-full bg-primary-200 mt-2 overflow-hidden">
              <div className="h-full rounded-full bg-primary-600" style={{ width: `${(filled / GRAPES_PER_BUNCH) * 100}%` }} />
            </div>
            <p className="text-micro text-neutral-600 mt-3 leading-relaxed">포도 한 송이(7알)로 질문 게시판에 질문 1개를 올릴 수 있어요.</p>
          </div>
        )}
        {complete && onHistory && (
          <button onClick={onHistory} className="mt-3 w-full py-3.5 rounded-2xl bg-primary-100 text-body font-bold text-primary-800">포도알 내역 보기</button>
        )}
        <div className="mt-auto sticky bottom-0 -mx-6 px-5 pt-3 pb-8 bg-paper/95 border-t border-primary-200">
          <button onClick={onClose} className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">좋아요</button>
        </div>
      </div>
    </div>
  );
}
