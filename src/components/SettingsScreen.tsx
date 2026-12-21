import { portalTarget } from '@/lib/appViewport';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { ChevronRight, Check, CheckCircle, ChevronLeft } from 'lucide-react';
import { PushToggle } from '@/components/PushToggle';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { LegalViewer, type LegalDoc } from '@/components/LegalScreens';
import { ReviewReminderSheet, loadRemindHour, hourLabel } from '@/components/ReviewReminder';
import { blockedIds } from '@/lib/moderation';
import { toast } from '@/lib/toast';

const APP_VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) || '1.0.0';
type NotifyKey = 'consult' | 'community' | 'event';
const NOTIFY_DEFAULT: Record<NotifyKey, boolean> = { consult: true, community: true, event: false };
const Switch = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
    className={`relative shrink-0 w-[46px] h-[28px] rounded-full transition-colors ${on ? 'bg-primary-600' : 'bg-primary-200'}`}>
    <span className={`absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full bg-paper transition-transform ${on ? 'translate-x-[18px]' : ''}`} />
  </button>
);

// 설정 (피그마 v2 · WF 70) + 로그아웃 확인(WF 71) + 회원 탈퇴(WF 72) + 탈퇴 완료(WF 72b)
const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <p className="text-body font-bold text-neutral-800 px-1 mb-2">{title}</p>
    <div className="rounded-card bg-paper px-4">{children}</div>
  </div>
);
const Row = ({ title, sub, right, onClick, last, danger }: { title: string; sub?: string; right?: ReactNode; onClick?: () => void; last?: boolean; danger?: boolean }) => {
  const C = onClick ? 'button' : 'div';
  return (
    <C onClick={onClick} className={`w-full flex items-center gap-3 py-3.5 text-left ${last ? '' : 'border-b border-line'}`}>
      <span className="flex-1 min-w-0">
        <span className={`block text-section font-bold ${danger ? 'text-danger' : 'text-neutral-900'}`}>{title}</span>
        {sub && <span className="block text-caption text-neutral-600 mt-0.5">{sub}</span>}
      </span>
      {right ?? (onClick ? <ChevronRight size={18} className="text-neutral-500 shrink-0" /> : null)}
    </C>
  );
};

export function SettingsScreen({ onClose, onEditProfile }: { onClose: () => void; onEditProfile: () => void }) {
  const { profile, session, signOut } = useAuth();
  const [confirmOut, setConfirmOut] = useState(false);
  const [legal, setLegal] = useState<LegalDoc | null>(null);
  const [withdraw, setWithdraw] = useState(false);
  const [sub, setSub] = useState<null | 'faq' | 'blocked' | 'oss'>(null);
  const [remind, setRemind] = useState<number | null | 'unavailable' | undefined>(undefined);
  const [remindOpen, setRemindOpen] = useState(false);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('profiles').select('notify_prefs').eq('id', profile.id).maybeSingle()
      .then(({ data }) => setPrefs(((data as { notify_prefs?: Record<string, boolean> } | null)?.notify_prefs) || {}));
  }, [profile?.id]);
  const prefOn = (k: NotifyKey) => (typeof prefs[k] === 'boolean' ? prefs[k] : NOTIFY_DEFAULT[k]);
  async function setPref(k: NotifyKey, v: boolean) {
    if (!profile?.id) return;
    const before = prefs;
    const next = { ...prefs, [k]: v };
    setPrefs(next);
    const { error } = await supabase.from('profiles').update({ notify_prefs: next }).eq('id', profile.id);
    if (error) { setPrefs(before); toast('알림 설정을 바꾸지 못했어요. 잠시 후 다시 해 주세요.', 'error'); }
  }
  useEffect(() => { if (profile?.id) loadRemindHour(profile.id).then(setRemind); }, [profile?.id]);
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);
  if (!profile) return null;
  const provider = (session?.user?.app_metadata?.provider as string | undefined) || 'email';
  const email = session?.user?.email || '';
  const masked = email.replace(/^(.)(.*)(@.*)$/, (_, a: string, b: string, c: string) => a + '*'.repeat(Math.min(4, b.length)) + c);
  const providerLabel = provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : '이메일';

  if (withdraw) return <WithdrawScreen onBack={() => setWithdraw(false)} />;
  if (sub === 'faq') return <FaqScreen onBack={() => setSub(null)} />;
  if (sub === 'blocked') return <BlockedScreen onBack={() => setSub(null)} />;
  if (sub === 'oss') return <OssScreen onBack={() => setSub(null)} />;

  return createPortal(
    // 포털이어도 React 이벤트는 부모(마이페이지 배경)로 올라가서 창이 닫혀요 → 여기서 막아요
    <div className="fixed inset-0 z-[70] bg-primary-50 overflow-y-auto" onClick={(e) => e.stopPropagation()} style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-[480px] mx-auto px-4 pb-10">
        <button onClick={onClose} className="mt-4 mb-4 inline-flex items-center gap-1.5 text-screen font-bold text-neutral-900"><ChevronLeft size={24} className="shrink-0" />설정</button>
        <div className="space-y-5">
          <Section title="알림">
            <p className="text-caption font-bold text-neutral-800 pt-3">이 기기 알림</p>
            <div className="py-3"><PushToggle /></div>
            <p className="text-micro text-neutral-500 pb-3 border-b border-line">멘토 답장과 상담 알림을 휴대폰 알림으로 받아요. 상담 10분 전에도 알려 드려요. 이 기기에서 알림을 지원하지 않으면 보이지 않아요.</p>
            {remind !== 'unavailable' && remind !== undefined && (
              <Row title="복습 알림" sub="오늘 복습할 게 있을 때만 정해둔 시간에 보내요" onClick={() => setRemindOpen(true)} right={<span className="text-caption font-bold text-primary-600 shrink-0">{remind == null ? '꺼짐' : hourLabel(remind)}</span>} />
            )}
            <Row title="상담·채팅 알림" sub="멘토 답장, 약속 10분 전 알림" right={<Switch on={prefOn('consult')} onChange={v => setPref('consult', v)} label="상담·채팅 알림" />} />
            <Row title="커뮤니티 알림" sub="내 글에 달린 댓글" right={<Switch on={prefOn('community')} onChange={v => setPref('community', v)} label="커뮤니티 알림" />} />
            <Row title="이벤트·혜택 알림" sub="마케팅 정보 수신 동의 · 끄면 바로 반영돼요" right={<Switch on={prefOn('event')} onChange={v => setPref('event', v)} label="이벤트·혜택 알림" />} last />
          </Section>
          <Section title="계정">
            <Row title="로그인 계정" sub={`${providerLabel}${masked ? ` · ${masked}` : ''}`} />
            <Row title="목표 학교·학과" sub={[profile.target_school, (profile as { target_department?: string | null }).target_department].filter(Boolean).join(' ') || '아직 정하지 않았어요'} onClick={() => { onClose(); onEditProfile(); }} />
            <Row title="차단한 사용자" sub={blockedIds().size ? `${blockedIds().size}명` : '차단한 사용자가 없어요'} onClick={() => setSub('blocked')} last />
          </Section>
          <Section title="고객 지원">
            <Row title="자주 묻는 질문" onClick={() => setSub('faq')} last />
          </Section>
          <Section title="약관 및 정책">
            <Row title="서비스 이용약관" onClick={() => setLegal('terms')} />
            <Row title="개인정보 처리방침" onClick={() => setLegal('privacy')} />
            <Row title="오픈소스 라이선스" onClick={() => setSub('oss')} last />
          </Section>
          <Section title="앱 버전">
            <Row title="앱 버전" right={<span className="text-micro text-neutral-500 shrink-0">{APP_VERSION} · 최신 버전</span>} last />
          </Section>
          <Section title="계정 관리">
            <Row title="로그아웃" onClick={() => setConfirmOut(true)} />
            <Row title="회원 탈퇴" danger onClick={() => setWithdraw(true)} last />
          </Section>
        </div>
      </div>
      {remindOpen && <ReviewReminderSheet initial={typeof remind === 'number' ? remind : null} onClose={() => setRemindOpen(false)} onSaved={setRemind} />}
        {legal && <LegalViewer doc={legal} onClose={() => setLegal(null)} />}
      {confirmOut && (
        <ConfirmDialog title="로그아웃할까요?" desc="다시 로그인하면 오답노트와 플랜은 그대로 있어요." okLabel="로그아웃"
          onCancel={() => setConfirmOut(false)} onOk={() => { setConfirmOut(false); onClose(); signOut(); }} />
      )}
    </div>, portalTarget());
}

const REASONS = ['합격했어요', '잘 안 쓰게 돼요', '기능이 부족해요', '다른 앱을 써요', '기타'];

function WithdrawScreen({ onBack }: { onBack: () => void }) {
  const { profile, signOut } = useAuth();
  const [points, setPoints] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('user_points').select('points').eq('user_id', profile.id).maybeSingle().then(({ data }) => setPoints((data as { points?: number } | null)?.points ?? 0));
  }, [profile?.id]);

  async function run() {
    if (!agree || busy) return;
    setBusy(true); setErr('');
    const { data, error } = await supabase.functions.invoke('delete-account', { body: { reason } });
    setBusy(false);
    if (error || !(data as { ok?: boolean })?.ok) { setErr('탈퇴를 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setDone(true);
  }

  const shell = (children: ReactNode, bottom: ReactNode) => createPortal(
    <div className="fixed inset-0 z-[75] bg-primary-50 flex flex-col" onClick={(e) => e.stopPropagation()} style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex-1 overflow-y-auto"><div className="max-w-[480px] mx-auto px-4 pb-6">{children}</div></div>
      <div className="max-w-[480px] w-full mx-auto px-5 pb-8 pt-3 bg-paper/95 border-t border-primary-200">{bottom}</div>
    </div>, portalTarget());

  if (done) return shell(
    <div className="pt-28 flex flex-col items-center text-center">
      <CheckCircle size={52} strokeWidth={1.6} className="text-primary-600" />
      <p className="text-screen font-bold text-neutral-800 mt-4">탈퇴가 완료됐어요</p>
      <p className="text-body text-neutral-600 mt-2 leading-relaxed max-w-[300px]">그동안 꼬집과 함께 공부해 줘서 고마워요. 같은 계정으로 다시 가입하면 처음부터 시작해요.</p>
    </div>,
    <button onClick={() => signOut()} className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">처음 화면으로</button>,
  );

  const bullet = (t: string, c: string) => <p className="flex gap-2 text-caption text-neutral-800 leading-relaxed"><span className="mt-[7px] w-[5px] h-[5px] rounded-full shrink-0" style={{ background: c }} />{t}</p>;
  return shell(
    <>
      <button onClick={onBack} className="mt-4 mb-4 inline-flex items-center gap-1.5 text-screen font-bold text-neutral-900"><ChevronLeft size={24} className="shrink-0" />회원 탈퇴</button>
      <p className="text-section font-bold text-neutral-800 mb-3">탈퇴하기 전에 꼭 확인해 주세요</p>
      <div className="space-y-3">
        <div className="rounded-card bg-paper p-4 space-y-1.5">
          <p className="text-body font-bold text-danger mb-1">개인 기록은 탈퇴 시 삭제됩니다</p>
          {bullet('오답노트, 단어장, 플랜, 기출 리포트 기록', '#d65454')}
          {bullet(`모은 포도알${points != null ? ` ${points}알` : ''} (다시 받을 수 없어요)`, '#d65454')}
          {bullet('프로필과 목표 학교 정보', '#d65454')}
          {bullet('커뮤니티에 쓴 글과 댓글도 함께 삭제돼요', '#d65454')}
          {bullet('구매한 자료 열람 권한', '#d65454')}
        </div>
        <div className="rounded-card bg-paper p-4 space-y-1.5">
          <p className="text-body font-bold text-neutral-800 mb-1">보관되는 정보</p>
          {bullet('결제 기록은 전자상거래법에 따라 5년간 보관돼요.', '#734db8')}
        </div>
        <div className="rounded-card bg-primary-100 px-4 py-3"><p className="text-caption text-neutral-600">진행 중인 멘토 상담이 있으면 상담을 끝내거나 취소한 뒤에 탈퇴해 주세요.</p></div>
        <p className="text-caption font-bold text-neutral-800 pt-1">떠나는 이유를 알려 주세요 (선택)</p>
        <div className="flex gap-1.5 flex-wrap">
          {REASONS.map((r) => <button key={r} onClick={() => setReason(reason === r ? '' : r)} className={`text-caption font-bold px-3 py-1.5 rounded-full ${reason === r ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{r}</button>)}
        </div>
        <button onClick={() => setAgree((v) => !v)} className="w-full flex items-center gap-2.5 rounded-card bg-paper px-4 py-3.5 text-left">
          <span className={`w-[22px] h-[22px] rounded-md flex items-center justify-center shrink-0 ${agree ? 'bg-primary-600 text-white' : 'border-2 border-primary-300 text-transparent'}`}><Check size={13} strokeWidth={3} /></span>
          <span className="text-section font-bold text-neutral-900">위 내용을 모두 확인했어요</span>
        </button>
        {err && <p className="text-caption text-danger text-center">{err}</p>}
      </div>
    </>,
    <button onClick={run} disabled={!agree || busy} className="w-full min-h-action py-3.5 rounded-card bg-danger text-white text-section font-bold disabled:opacity-40">{busy ? '처리하는 중…' : '탈퇴하기'}</button>,
  );
}

// ───────── 고객 지원 · 자주 묻는 질문 (앱 안에서 확인된 동작만 적어요) ─────────
function SubShell({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return createPortal(
    <div className="fixed inset-0 z-[75] bg-primary-50 overflow-y-auto" onClick={(e) => e.stopPropagation()} style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-[480px] mx-auto px-4 pb-10">
        <button onClick={onBack} className="mt-4 mb-4 inline-flex items-center gap-1.5 text-screen font-bold text-neutral-900"><ChevronLeft size={24} className="shrink-0" />{title}</button>
        {children}
      </div>
    </div>, portalTarget());
}

const FAQ: [string, string][] = [
  ['결제는 어떻게 하나요?', '지금은 계좌이체만 받아요. 주문 확인 화면의 계좌로 입금하고 \'입금했어요\'를 누르면, 운영진이 입금을 확인한 뒤 내 자료함에서 열 수 있어요.'],
  ['환불할 수 있나요?', '유료 자료는 열어 보기 전이라면 구매 후 7일 안에 환불돼요.'],
  ['구매한 자료는 어디서 보나요?', '프로필의 구매 목록(내 자료함)에서 언제든 다시 열 수 있어요.'],
  ['복습 알림 시간을 바꾸고 싶어요', '설정 > 알림 > 복습 알림에서 시간을 고르거나 끌 수 있어요.'],
  ['차단한 사용자를 풀고 싶어요', '설정 > 계정 > 차단한 사용자에서 해제할 수 있어요.'],
];
function FaqScreen({ onBack }: { onBack: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <SubShell title="자주 묻는 질문" onBack={onBack}>
      <div className="rounded-card bg-paper px-4">
        {FAQ.map(([q, a], i) => (
          <div key={q} className={i < FAQ.length - 1 ? 'border-b border-line' : ''}>
            <button onClick={() => setOpen(open === i ? null : i)} className="w-full flex items-center gap-2 py-3.5 text-left">
              <span className="flex-1 text-section font-bold text-neutral-900">{q}</span>
              <ChevronRight size={16} className={`text-neutral-500 shrink-0 transition-transform ${open === i ? 'rotate-90' : ''}`} />
            </button>
            {open === i && <p className="text-caption text-neutral-600 leading-relaxed pb-3.5">{a}</p>}
          </div>
        ))}
      </div>
    </SubShell>
  );
}

// ───────── 차단한 사용자 (WF78b) · 이 기기 저장소와 user_blocks 에서 같이 풀어요 ─────────
const BLOCK_KEY = 'kkojib_blocked_users';
async function unblockUser(id: string): Promise<boolean> {
  const { error } = await supabase.from('user_blocks').delete().eq('blocked_user_id', id);
  // 테이블이 아직 없는 환경이면 이 기기에서만 풀어요
  if (error && !['42P01', 'PGRST205', 'PGRST204'].includes(error.code || '')) return false;
  const s = blockedIds(); s.delete(id);
  try { localStorage.setItem(BLOCK_KEY, JSON.stringify([...s])); } catch { /* ignore */ }
  return true;
}
function BlockedScreen({ onBack }: { onBack: () => void }) {
  const [ids, setIds] = useState<string[]>(() => [...blockedIds()]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!ids.length) return;
    (async () => {
      const m: Record<string, string> = {};
      const { data: p } = await supabase.from('profiles').select('id, name').in('id', ids);
      for (const r of (p || []) as { id: string; name: string | null }[]) if (r.name) m[r.id] = r.name;
      const miss = ids.filter((i) => !m[i]);
      if (miss.length) {
        const { data: b } = await supabase.from('board_posts').select('author_id, author_name').in('author_id', miss).limit(200);
        for (const r of (b || []) as { author_id: string; author_name: string | null }[]) if (r.author_name && !m[r.author_id]) m[r.author_id] = r.author_name;
      }
      setNames(m);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function release(id: string) {
    setMsg('');
    if (await unblockUser(id)) setIds((v) => v.filter((x) => x !== id));
    else setMsg('차단을 풀지 못했어요. 잠시 후 다시 해 주세요.');
  }
  return (
    <SubShell title="차단한 사용자" onBack={onBack}>
      {ids.length === 0 ? (
        <div className="rounded-card bg-paper px-4 py-8 text-center">
          <p className="text-section font-bold text-neutral-800">차단한 사용자가 없어요</p>
          <p className="text-caption text-neutral-600 mt-1">글이나 댓글의 신고 화면에서 사용자를 차단할 수 있어요.</p>
        </div>
      ) : (
        <>
          <p className="text-caption text-neutral-600 px-1 mb-2">차단하면 이 사용자의 글과 댓글이 보이지 않아요. 해제하면 다시 보여요.</p>
          <div className="rounded-card bg-paper px-4">
            {ids.map((id, i) => (
              <div key={id} className={`flex items-center gap-3 py-3.5 ${i < ids.length - 1 ? 'border-b border-line' : ''}`}>
                <span className="flex-1 min-w-0 text-section font-bold text-neutral-900 truncate">{names[id] || '차단한 사용자'}</span>
                <button onClick={() => release(id)} className="shrink-0 text-caption font-bold text-primary-800 bg-primary-100 rounded-full px-3.5 py-1.5">차단 해제</button>
              </div>
            ))}
          </div>
        </>
      )}
      {msg && <p className="text-caption text-danger mt-2 px-1">{msg}</p>}
    </SubShell>
  );
}

// ───────── 오픈소스 라이선스 (package.json 의 주요 라이브러리, 라이선스는 설치된 패키지 기준) ─────────
const OSS: [string, string][] = [
  ['React · React DOM', 'MIT'], ['Supabase JS', 'MIT'], ['Capacitor', 'MIT'], ['Capacitor AdMob', 'MIT'],
  ['KaTeX', 'MIT'], ['lucide-react', 'ISC'], ['SheetJS (xlsx)', 'Apache-2.0'],
];
function OssScreen({ onBack }: { onBack: () => void }) {
  return (
    <SubShell title="오픈소스 라이선스" onBack={onBack}>
      <p className="text-caption text-neutral-600 px-1 mb-2">꼬집은 아래 오픈소스를 사용해요. 주요 라이브러리만 적었어요.</p>
      <div className="rounded-card bg-paper px-4">
        {OSS.map(([n, l], i) => (
          <div key={n} className={`flex items-center py-3.5 ${i < OSS.length - 1 ? 'border-b border-line' : ''}`}>
            <span className="flex-1 text-section font-bold text-neutral-900">{n}</span>
            <span className="text-caption font-bold text-primary-600">{l}</span>
          </div>
        ))}
      </div>
    </SubShell>
  );
}
