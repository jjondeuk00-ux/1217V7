import { portalTarget } from '@/lib/appViewport';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { createPortal } from 'react-dom';
import { Bell, ChevronLeft, MessageCircle, FileText, CalendarDays, Wallet, FileCheck, ShoppingBag, GraduationCap, BookOpen, Clock } from 'lucide-react';

interface Noti { id: string; type: string; message: string; post_id: string | null; read: boolean; created_at: string; }

export interface NotiTarget { type: string; postId: string | null; message?: string; }

function fmt(ts: string) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function NotificationBell({ onNavigate }: { onNavigate?: (t: NotiTarget) => void }) {
  const [items, setItems] = useState<Noti[]>([]);
  const [open, setOpen] = useState(false);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set()); // 열기 직전에 안 읽었던 알림 (열면 읽음 처리되지만 이번에는 강조해서 보여 줘요)
  const ref = useRef<HTMLDivElement>(null);
  const prevUnread = useRef<number | null>(null); // 이전 안읽음 수 (증가하면 진동·소리)

  // 새 알림 도착 시 진동 + 짧은 알림음
  function buzz() {
    try { navigator.vibrate?.([200, 90, 200]); } catch { /* 미지원 무시 */ }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.type = 'sine'; osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
      osc.start(); osc.stop(ctx.currentTime + 0.36);
      osc.onended = () => ctx.close();
    } catch { /* 오디오 정책상 막히면 무시 */ }
  }

  async function load() {
    const { data } = await supabase
      .from('notifications')
      .select('id, type, message, post_id, read, created_at')
      .order('created_at', { ascending: false })
      .limit(30);
    const list = (data || []) as Noti[];
    const unread = list.filter(i => !i.read).length;
    // 첫 로드는 알리지 않고, 이후 안읽음 수가 늘면 진동·소리
    if (prevUnread.current !== null && unread > prevUnread.current) buzz();
    prevUnread.current = unread;
    setItems(list);
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 60000); // 1분마다 새 알림 확인
    return () => clearInterval(t);
  }, []);


  const unread = items.filter(i => !i.read).length;

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) setFreshIds(new Set(items.filter(i => !i.read).map(i => i.id)));
    if (next && unread > 0) {
      setItems(prev => prev.map(i => ({ ...i, read: true })));
      prevUnread.current = 0;
      await supabase.from('notifications').update({ read: true }).eq('read', false);
    }
  }

  const close = () => setOpen(false);
  return (
    <div className="relative" ref={ref}>
      <button onClick={toggle} className="relative size-touch rounded-full bg-paper flex items-center justify-center text-primary-600" aria-label="알림" aria-expanded={open}>
        <Bell size={20} />
        {unread > 0 && <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-danger" />}
      </button>
      {open && <NotificationsPage items={items} fresh={freshIds} onClose={close} onPick={(i) => { close(); if (onNavigate && canOpen(i)) onNavigate({ type: i.type, postId: i.post_id, message: i.message }); }} />}
    </div>
  );
}

// 피그마 v2 · WF 62 알림 (전체 화면): 전체 / 학습 / 멘토, 오늘 · 이번 주 · 이전
const KIND = (t: string): 'learn' | 'mentor' | 'etc' => (t === 'message' || t.startsWith('market') || t.startsWith('consult') || t.startsWith('mentor') ? 'mentor' : t === 'comment' || t === 'note_comment' || t === 'review_remind' ? 'learn' : 'etc');
const canOpen = (i: Noti) => !!(i.post_id || i.type === 'message' || i.type === 'review_remind' || i.type.startsWith('market') || i.type.startsWith('mentor') || i.type.startsWith('consult'));
// 종류별 아이콘 (처리할 일 = 입금·검수 / 마켓 / 메시지 / 인증 / 복습 / 상담 알림)
const iconOf = (t: string) => (t === 'market_transfer' || t === 'consult_transfer' ? Wallet : t === 'market_review' ? FileCheck : t === 'market' ? ShoppingBag : t === 'mentor_verify' ? GraduationCap : t === 'review_remind' ? BookOpen : t === 'consult_remind' ? Clock : t === 'message' || t.startsWith('consult') || t.startsWith('mentor') ? MessageCircle : t === 'comment' || t === 'note_comment' ? FileText : CalendarDays);
// 알림 문구 다듬기: '[입금 확인 요청] …' 머리는 라벨로 떼고, 옛 경로(마켓 > 입금 확인)는 지금 위치(운영진 도구)로, 사진 첨부 코드(img|…)는 '사진'으로
function parseNoti(raw: string): { label: string | null; text: string } {
  let text = (raw || '').trim();
  let label: string | null = null;
  const m = text.match(/^\[([^\]]{1,20})\]\s*/);
  if (m) { label = m[1]; text = text.slice(m[0].length); }
  text = text
    .replace(/마켓 > 입금 확인에서 처리해 주세요/g, '운영진 도구 > 자료 입금 확인에서 처리해 주세요')
    .replace(/마켓 > 검수에서 확인해 주세요/g, '운영진 도구 > 자료 검수에서 확인해 주세요')
    .replace(/(📷\s*)?사진\s*img\|\S+/g, '📷 사진')
    .replace(/img\|\S+/g, '📷 사진')
    .replace(/^✉️\s*/, '');
  return { label, text };
}
function NotificationsPage({ items, fresh, onClose, onPick }: { items: Noti[]; fresh: Set<string>; onClose: () => void; onPick: (i: Noti) => void }) {
  const [tab, setTab] = useState<'all' | 'learn' | 'mentor'>('all');
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);
  const list = items.filter((i) => tab === 'all' || KIND(i.type) === tab);
  const now = Date.now(); const dayMs = 86400000;
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const groups: [string, Noti[]][] = [
    ['오늘', list.filter((i) => new Date(i.created_at).getTime() >= startToday.getTime())],
    ['이번 주', list.filter((i) => { const t = new Date(i.created_at).getTime(); return t < startToday.getTime() && now - t < 7 * dayMs; })],
    ['이전', list.filter((i) => now - new Date(i.created_at).getTime() >= 7 * dayMs)],
  ];
  const ago = (ts: string) => { const m = Math.floor((now - new Date(ts).getTime()) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : fmt(ts); };
  return createPortal(
    <div className="fixed inset-0 z-[60] bg-primary-50 overflow-y-auto" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-[480px] mx-auto px-6 pb-10">
        <button onClick={onClose} className="mt-4 mb-4 inline-flex items-center gap-2.5 text-screen font-bold text-neutral-900"><ChevronLeft size={24} /> 알림</button>
        <div className="flex bg-primary-200 rounded-control p-1 mb-4">
          {([['all', '전체'], ['learn', '학습'], ['mentor', '멘토']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`flex-1 py-2 rounded-control text-caption font-bold ${tab === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
          ))}
        </div>
        {list.length === 0 ? <p className="text-caption text-neutral-500 text-center py-16">아직 알림이 없어요.</p> : groups.filter(([, g]) => g.length).map(([label, g]) => (
          <div key={label} className="mb-5">
            <p className="text-body font-bold text-neutral-800 mb-2 px-1">{label}</p>
            <div className="rounded-card bg-paper">
              {g.map((i) => { const Ic = iconOf(i.type); const can = canOpen(i); const isNew = fresh.has(i.id); const { label, text } = parseNoti(i.message); const isMsg = i.type === 'message'; return (
                <button key={i.id} onClick={() => can && onPick(i)} className={`relative w-full flex items-start gap-3 px-4 py-3.5 text-left border-b last:border-b-0 border-line first:rounded-t-card last:rounded-b-card ${isNew ? 'bg-primary-50' : ''}`}>
                  <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${label ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-600'}`}><Ic size={18} /></span>
                  <span className="flex-1 min-w-0">
                    {(label || isMsg) && <span className="mb-1 flex items-center gap-1.5">
                      {label && <span className="rounded-pill bg-primary-100 px-2 py-0.5 text-micro font-bold text-primary-800">{label}</span>}
                      {isMsg && <span className="text-micro font-bold text-neutral-600">메시지</span>}
                    </span>}
                    <span className={`block text-body leading-snug whitespace-pre-wrap break-words ${isNew ? 'font-bold text-neutral-900' : 'text-neutral-800'} ${isMsg ? 'line-clamp-2' : ''}`}>{text}</span>
                    <span className="block text-micro text-neutral-500 mt-1">{ago(i.created_at)}</span>
                  </span>
                  {isNew && <span className="absolute right-3 top-4 h-2 w-2 rounded-full bg-danger" aria-label="새 알림" />}
                </button>
              ); })}
            </div>
          </div>
        ))}
        <p className="text-micro text-neutral-500 px-1">알림 설정은 프로필 &gt; 설정에서 바꿀 수 있어요.</p>
      </div>
    </div>, portalTarget());
}
