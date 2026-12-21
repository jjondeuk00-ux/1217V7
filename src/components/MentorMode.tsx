import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { MessageCircle, ChevronRight, Upload, FileText, Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { uploadNoteImage } from '@/lib/storage';
import { settlement, won } from '@/lib/pricing';
import { ConsultRoom, ReportView } from '@/components/ConsultRoom';
import { LoadingCards } from '@/components/LoadingCards';
import { MyStudyGroupsCard, MyStudyGroupsScreen, useMyStudyGroups } from '@/components/MyStudyGroups';
import { useConsultHistory, ConsultHistoryRows, ConsultHistoryScreen, ConsultHistoryDetail, type HistReq } from '@/components/ConsultHistory';
import {
  type Req, type MentorCard,
  PRICE, PRICE_LABEL, TOPICS, STYLE_TAGS, Row, channelOf, stripChannel, loadMentorCards,
  ScreenHeader, MentorProfileBody,
} from '@/components/ConsultShared';

// 피그마 다듬은 규칙: 흰 r20 카드(테두리·그림자 없음), 주 버튼 r16, 칩 테두리 없음, 연속 행은 한 카드 + #f0ebf7 구분선
function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card bg-paper p-4 ${className}`}>{children}</div>;
}
function PrimaryButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return <button onClick={onClick} disabled={disabled} className={`w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${className}`}>{children}</button>;
}
function GhostButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return <button onClick={onClick} disabled={disabled} className={`w-full min-h-action py-3.5 rounded-card bg-primary-100 text-primary-800 text-section font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${className}`}>{children}</button>;
}
function Chip({ children, on, onClick }: { children: ReactNode; on?: boolean; onClick?: () => void }) {
  const cls = on ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-600';
  const base = `inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-caption font-bold ${cls}`;
  return onClick ? <button onClick={onClick} className={base}>{children}</button> : <span className={base}>{children}</span>;
}
const DIV = 'divide-y divide-line';
const BADGE = 'text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1';
const SEC = 'text-body font-bold text-neutral-800';
const INPUT = 'w-full mt-1.5 rounded-control bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 outline-none border border-transparent focus:border-primary-400';
const BigStat = ({ v, l }: { v: string; l: string }) => <div className="min-w-0"><p className="text-hero font-bold leading-tight text-neutral-900">{v}</p><p className="text-micro text-neutral-600 mt-0.5">{l}</p></div>;

// 합격자 멘토 모드 (피그마 WF 55 인증 · 58 인증 대기 · 56 프로필 · 59 멘토 홈 · 61 요청 상세 · M7 리포트 · M6 상담방).
// 인증(mentor_verifications)·상담 받기 스위치(profiles.consult_open)는 migration 20261206100000 적용 후 동작.
// 테이블·컬럼이 없으면 해당 부분만 숨기고 기존처럼 바로 상담 요청에 지원할 수 있다.

type VStatus = 'unavailable' | 'none' | 'pending' | 'approved' | 'rejected';
type HistFrom = 'home' | 'history';
type MView = { k: 'home' } | { k: 'verify' } | { k: 'wait' } | { k: 'profile' } | { k: 'detail'; req: Req } | { k: 'room'; roomId: string; back?: MView } | { k: 'report'; req: Req; back?: MView } | { k: 'groups'; code?: string }
  | { k: 'history' } | { k: 'hdetail'; req: HistReq; name: string; from: HistFrom };

type Brief = {
  preferred_slots?: string[] | null; base_level?: string | null; study_mode?: string | null; study_months?: number | null;
  target_school?: string | null; target_dept?: string | null;
  recent_exam?: { school?: string | null; year?: string | number | null; subject?: string | null; correct?: number | null; total?: number | null; score?: number | null } | null;
  top_cause?: string | null; plan_total?: number | null; plan_done?: number | null;
};

const COLS = 'id, title, body, status, category, chosen_mentor_id, created_at, room_id, target_mentor_id';

export function MentorConsult({ onOpenChat, onOpenCommunity }: { onOpenChat: () => void; onOpenCommunity?: () => void }) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const { groups } = useMyStudyGroups(!!uid); // 내가 운영하는 스터디그룹 (피그마 M10~M12). 운영진은 전체 그룹
  const isOp = !!(profile as unknown as { is_operator?: boolean } | null)?.is_operator;
  const [view, setView] = useState<MView>({ k: 'home' });
  const [vs, setVs] = useState<VStatus>('unavailable');
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [consultOpen, setConsultOpen] = useState<boolean | null>(null);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [offered, setOffered] = useState<Set<string>>(new Set());
  const [passed, setPassed] = useState<Set<string>>(new Set());
  const [doneThisMonth, setDoneThisMonth] = useState<number | null>(null);
  const [paid, setPaid] = useState<number | null>(null);
  const [upcoming, setUpcoming] = useState<number | null>(null); // 약속이 확정돼 아직 시작 전인 상담 수 (consult_appointments)
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);
  const [toast, setToast] = useState('');
  const passKey = `consult_pass_${uid}`;
  const hist = useConsultHistory(uid, view.k === 'home' ? 'home' : 'away'); // 내가 맡은 상담 내역 (홈으로 돌아올 때 새로 읽기)

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true); setLoadErr(false);
    try {
    const { data } = await supabase.from('consult_requests').select(COLS)
      .in('status', ['open', 'matched']).order('created_at', { ascending: false });
    setReqs((data as Req[]) || []);
    const { data: my } = await supabase.from('consult_offers').select('request_id').eq('mentor_id', uid);
    setOffered(new Set(((my as { request_id: string }[]) || []).map(o => o.request_id)));
    // 인증 상태 (테이블 없으면 unavailable → 인증 화면 숨김)
    const v = await supabase.from('mentor_verifications').select('status, reject_reason').eq('mentor_id', uid).order('created_at', { ascending: false }).limit(1);
    if (v.error) setVs('unavailable');
    else { const row = (v.data as { status: VStatus; reject_reason: string | null }[])[0]; setVs(row?.status ?? 'none'); setRejectReason(row?.reject_reason ?? null); }
    const c = await supabase.from('profiles').select('consult_open').eq('id', uid).maybeSingle();
    setConsultOpen(c.error ? null : ((c.data as { consult_open?: boolean } | null)?.consult_open ?? true));
    // 이번 달 완료 상담
    const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
    const d = await supabase.from('consult_requests').select('id, chosen_at, created_at').eq('chosen_mentor_id', uid).eq('status', 'done');
    if (d.error) setDoneThisMonth(null);
    else setDoneThisMonth(((d.data as { chosen_at: string | null; created_at: string }[]) || []).filter(r => new Date(r.chosen_at || r.created_at) >= monthStart).length);
    const p = await supabase.from('mentor_payouts').select('amount').eq('mentor_id', uid);
    setPaid(p.error ? null : ((p.data as { amount: number }[]) || []).reduce((s, r) => s + (r.amount || 0), 0));
    // 예정된 상담 = 내가 매칭된 요청 중 최신 약속 기록이 '확정'이고 아직 시작 전인 것 (취소·변경은 새 행으로 쌓임)
    const myIds = ((data as Req[]) || []).filter(r => r.chosen_mentor_id === uid && r.status === 'matched').map(r => r.id);
    if (!myIds.length) setUpcoming(0);
    else {
      const ap = await supabase.from('consult_appointments').select('consult_request_id, starts_at, status, created_at').in('consult_request_id', myIds).order('created_at', { ascending: false });
      if (ap.error) setUpcoming(null);
      else {
        const seen = new Set<string>(); let n = 0;
        for (const a of (ap.data as { consult_request_id: string; starts_at: string; status: string }[]) || []) {
          if (seen.has(a.consult_request_id)) continue;
          seen.add(a.consult_request_id);
          if (a.status === 'confirmed' && new Date(a.starts_at).getTime() > Date.now()) n++;
        }
        setUpcoming(n);
      }
    }
    try { setPassed(new Set(JSON.parse(localStorage.getItem(passKey) || '[]'))); } catch { /* noop */ }
    } catch { setLoadErr(true); } finally { setLoading(false); }
  }, [uid, passKey]);
  useEffect(() => { load(); }, [load]);

  const needVerify = vs !== 'unavailable' && vs !== 'approved';

  async function toggleOpen() {
    if (consultOpen === null || !uid) return;
    const next = !consultOpen;
    setConsultOpen(next);
    const { error } = await supabase.from('profiles').update({ consult_open: next }).eq('id', uid);
    if (error) setConsultOpen(!next);
  }
  async function accept(r: Req) {
    const { error } = await supabase.from('consult_offers').insert({ request_id: r.id });
    if (error) { setToast('수락하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setOffered(s => new Set(s).add(r.id));
    setToast('수락했어요. 학생이 멘토를 고르면 상담방이 열려요.');
    setView({ k: 'home' });
  }
  function pass(r: Req) {
    const n = new Set(passed); n.add(r.id);
    setPassed(n);
    try { localStorage.setItem(passKey, JSON.stringify([...n])); } catch { /* noop */ }
    setView({ k: 'home' });
  }

  if (view.k === 'verify') return <VerifyScreen onBack={() => setView({ k: 'home' })} onDone={() => { load(); setView({ k: 'wait' }); }} />;
  if (view.k === 'wait') return <WaitScreen status={vs} reason={rejectReason} onBack={() => setView({ k: 'home' })} onProfile={() => setView({ k: 'profile' })} onRetry={() => setView({ k: 'verify' })} />;
  if (view.k === 'profile') return <ProfileEditScreen onBack={() => setView({ k: 'home' })} />;
  if (view.k === 'detail') return <RequestDetail req={view.req} offered={offered.has(view.req.id)} needVerify={needVerify} onBack={() => setView({ k: 'home' })} onAccept={() => accept(view.req)} onPass={() => pass(view.req)} onVerify={() => setView({ k: vs === 'pending' ? 'wait' : 'verify' })} />;
  if (view.k === 'room') return <ConsultRoom roomId={view.roomId} onBack={() => { setView(view.back || { k: 'home' }); load(); }} />;
  if (view.k === 'report') return <ReportView req={view.req} viewer="mentor" onBack={() => setView(view.back || { k: 'home' })} />;
  if (view.k === 'history') return <ConsultHistoryScreen mentorId={uid || ''} onBack={() => setView({ k: 'home' })} onOpen={(req, name) => setView({ k: 'hdetail', req, name, from: 'history' })} />;
  if (view.k === 'hdetail') return <ConsultHistoryDetail req={view.req} viewer="mentor" studentName={view.name} onBack={() => setView(view.from === 'history' ? { k: 'history' } : { k: 'home' })}
    onOpenRoom={(roomId) => setView({ k: 'room', roomId, back: view })} onOpenReport={() => setView({ k: 'report', req: view.req, back: view })} />;
  if (view.k === 'groups') return <MyStudyGroupsScreen groups={groups} all={isOp} initialCode={view.code} onBack={() => setView({ k: 'home' })} />;

  if (loading) return <LoadingCards />;
  if (loadErr) return (
    <div className="rounded-card bg-paper px-5 py-8 text-center">
      <p className="text-section font-bold text-neutral-900">멘토 화면을 불러오지 못했어요</p>
      <p className="text-caption text-neutral-600 mt-1">인터넷 연결을 확인하고 다시 불러와 주세요.</p>
      <button onClick={load} className="mt-4 px-5 py-2.5 rounded-card bg-primary-600 text-white text-body font-bold">다시 불러오기</button>
    </div>
  );

  const fresh = reqs.filter(r => r.status === 'open' && !offered.has(r.id) && !passed.has(r.id));
  const waiting = reqs.filter(r => r.status === 'open' && offered.has(r.id));
  const mine = reqs.filter(r => r.chosen_mentor_id === uid && r.status === 'matched');
  const st = settlement(PRICE);

  return (
    <div className="space-y-4 pb-4">
      {/* 인증 상태 */}
      {vs === 'approved' && <p className="text-caption font-bold text-primary-600 px-1">합격자 인증이 완료됐어요</p>}
      {(vs === 'none' || vs === 'rejected') && (
        <Card>
          <p className="text-section font-bold text-neutral-900">{vs === 'rejected' ? '인증 서류를 다시 올려 주세요' : '합격자 인증'}</p>
          <p className="text-caption text-neutral-600 mt-1">{vs === 'rejected' && rejectReason ? rejectReason : '인증을 마친 멘토만 상담 요청을 수락할 수 있어요. 운영진 확인은 보통 1~2일 걸려요.'}</p>
          <PrimaryButton className="mt-3" onClick={() => setView({ k: 'verify' })}>합격자 인증하기</PrimaryButton>
        </Card>
      )}
      {vs === 'pending' && (
        <button onClick={() => setView({ k: 'wait' })} className="w-full flex items-center justify-between rounded-card bg-paper p-4 text-left">
          <span><span className="block text-section font-bold text-neutral-900">인증 확인 중</span><span className="block text-caption text-neutral-600 mt-0.5">서류를 받았어요. 보통 1~2일 걸려요.</span></span>
          <ChevronRight size={16} className="text-neutral-500" />
        </button>
      )}

      {consultOpen !== null && (
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="text-section font-bold text-neutral-900">상담 받기</p>
            <p className="text-caption text-neutral-600 mt-0.5">원할 때만 켜 두면 돼요</p>
          </div>
          <button onClick={toggleOpen} role="switch" aria-checked={consultOpen} aria-label="상담 받기"
            className={`relative w-[52px] h-[30px] rounded-full transition-colors ${consultOpen ? 'bg-primary-600' : 'bg-neutral-300'}`}>
            <span className={`absolute top-[3px] w-6 h-6 rounded-full bg-paper transition-all ${consultOpen ? 'left-[25px]' : 'left-[3px]'}`} />
          </button>
        </Card>
      )}

      {toast && <p className="text-caption font-bold text-success bg-success-soft rounded-control px-3.5 py-2.5">{toast}</p>}

      <Card>
        <div className="flex items-center gap-2 mb-2">
          <p className="text-section font-bold text-neutral-900">새 상담 요청</p>
          {consultOpen !== false && fresh.length > 0 && <span className={BADGE}>{fresh.length}건</span>}
        </div>
        {consultOpen === false ? (
          <p className="text-caption text-neutral-600">상담 받기가 꺼져 있어요. 켜면 새 요청이 보여요.</p>
        ) : fresh.length === 0 ? (
          <p className="text-caption text-neutral-600">지금 들어온 새 상담 요청이 없어요.</p>
        ) : (
          <div>
            <div className={DIV}>
            {fresh.map(r => {
              const ch = channelOf(r.body);
              return (
                <div key={r.id} className="flex items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    {(r as { target_mentor_id?: string | null }).target_mentor_id === uid && <span className={`inline-block mb-1 ${BADGE}`}>나에게 온 추가 상담 요청</span>}
                    <p className="text-section font-bold text-neutral-900 truncate">{r.category ? `${r.category} 고민` : '상담 요청'}</p>
                    <p className="text-caption text-neutral-600 truncate">{stripChannel(r.body || '').split('\n').find(l => l.trim())?.trim() || r.title}</p>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    {ch && <span className="text-micro text-primary-600">{ch === 'video' ? '화상' : '채팅'} · {PRICE_LABEL}</span>}
                    <button onClick={() => setView({ k: 'detail', req: r })} className="px-3.5 py-2 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">상세보기</button>
                  </div>
                </div>
              );
            })}
            </div>
            <p className="text-micro text-neutral-500 pt-2 border-t border-line">요청을 수락하면 학생에게 전달되고, 학생이 고르면 상담방이 열려요. 맞지 않으면 넘겨도 괜찮아요.</p>
          </div>
        )}
      </Card>

      {waiting.length > 0 && (
        <Card>
          <p className={`${SEC} mb-1`}>수락한 요청 · 학생 선택 대기 <span className="text-neutral-500 font-medium">{waiting.length}</span></p>
          <div className={DIV}>{waiting.map(r => <p key={r.id} className="text-caption text-neutral-600 py-3 truncate">{r.category ? `[${r.category}] ` : ''}{r.title}</p>)}</div>
        </Card>
      )}

      {mine.length > 0 && (
        <div className="space-y-2">
          <p className={`${SEC} px-1`}>진행 중인 상담 <span className="text-neutral-500 font-medium">{mine.length}</span></p>
          <Card>
            <div className={DIV}>
              {mine.map(r => (
                <div key={r.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                  <div>
                    {r.category && <span className={BADGE}>{r.category}</span>}
                    <p className="text-section font-bold text-neutral-900 mt-1.5">{r.title}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => r.room_id ? setView({ k: 'room', roomId: r.room_id }) : onOpenChat()} className="py-3 rounded-control bg-primary-600 text-white text-caption font-bold inline-flex items-center justify-center gap-1"><MessageCircle size={14} /> 상담방 열기</button>
                    <button onClick={() => setView({ k: 'report', req: r })} className="py-3 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">멘티 학습 리포트</button>
                  </div>
                  <div className="text-micro space-y-1">
                    <p className="font-bold text-neutral-800">정산 예정 <span className="font-medium text-neutral-500">(학생이 꼬집 계좌로 입금한 상담료 기준)</span></p>
                    <p className="flex text-neutral-600"><span>상담료</span><span className="ml-auto">{won(st.price)}</span></p>
                    <p className="flex text-neutral-600"><span>꼬집 수수료 {Math.round(st.rate * 100)}% (결제 수수료·부가세 포함)</span><span className="ml-auto">−{won(st.fee)}</span></p>
                    <p className="flex font-bold text-primary-800"><span>받을 금액</span><span className="ml-auto">{won(st.payout)}</span></p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* 상담 내역: 내가 맡은 상담을 눌러 요청 내용·일정·후기·대화를 다시 봐요 */}
      <Card>
        <div className="flex items-center mb-1">
          <p className="flex-1 text-section font-bold text-neutral-900">상담 내역 {hist.rows && <span className="text-neutral-500 font-medium">{hist.rows.length}</span>}</p>
          {hist.rows && hist.rows.length > 3 && <button onClick={() => setView({ k: 'history' })} className="min-h-touch px-1 text-caption font-bold text-primary-600">전체 보기</button>}
        </div>
        {hist.rows === null ? <p className="text-caption text-neutral-600 py-2">불러오는 중이에요</p>
          : hist.rows.length === 0 ? <p className="text-caption text-neutral-600 py-2">아직 맡은 상담이 없어요. 학생이 나를 멘토로 고르면 여기에 쌓이고, 눌러서 내용을 다시 볼 수 있어요.</p>
          : <ConsultHistoryRows rows={hist.rows} names={hist.names} limit={3} onOpen={(r) => setView({ k: 'hdetail', req: r, name: (r.student_id && hist.names[r.student_id]) || '멘티', from: 'home' })} />}
      </Card>

      <MyStudyGroupsCard groups={groups} all={isOp} onOpen={(code) => setView({ k: 'groups', code })} />

      <Card>
        <p className="text-section font-bold text-neutral-900 mb-3">이번 달 현황</p>
        <div className="grid grid-cols-2 gap-3">
          {doneThisMonth !== null && (
            <button onClick={() => setView({ k: 'history' })} className="text-left" aria-label={`이번 달 완료한 상담 ${doneThisMonth}건, 상담 내역 보기`}><BigStat v={`${doneThisMonth}건`} l="완료한 상담" /></button>
          )}
          {upcoming !== null
            ? <BigStat v={`${upcoming}건`} l="예정된 상담" />
            : <BigStat v={`${mine.length}건`} l="진행 중인 상담" />}
        </div>
      </Card>

      {paid !== null && (
        <Card>
          <p className="text-section font-bold text-neutral-900 mb-2">정산현황</p>
          <button onClick={() => window.dispatchEvent(new CustomEvent('kkojib:go', { detail: { to: 'sales' } }))}
            className="w-full flex items-center justify-between text-left">
            <span className="text-section font-bold text-neutral-900">{paid > 0 ? `받은 정산금 ${won(paid)}` : '아직 정산 내역이 없어요'}</span>
            <ChevronRight size={16} className="text-neutral-500" />
          </button>
          <p className="text-micro text-neutral-500 mt-1.5">눌러서 판매·정산을 볼 수 있어요. 운영진이 정산금을 보내면 알림으로 알려 드려요.</p>
        </Card>
      )}

      {onOpenCommunity && (
        <button onClick={onOpenCommunity} className="w-full flex items-center rounded-card bg-paper px-4 py-4 text-left">
          <span className="text-body font-bold text-neutral-900">멘토 커뮤니티</span>
          <span className="ml-1.5 text-micro text-neutral-500 truncate">합격·재학 인증 멘토끼리 이야기해요</span>
          <ChevronRight size={16} className="ml-auto text-neutral-500 shrink-0" />
        </button>
      )}

      <GhostButton onClick={() => setView({ k: 'profile' })}>프로필 수정하기</GhostButton>
    </div>
  );
}

// ── WF 61 상담 요청 상세 ─────────────────────────────────────
function RequestDetail({ req, offered, needVerify, onBack, onAccept, onPass, onVerify }: {
  req: Req; offered: boolean; needVerify: boolean; onBack: () => void; onAccept: () => void; onPass: () => void; onVerify: () => void;
}) {
  const ch = channelOf(req.body);
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null);
  useEffect(() => {
    let alive = true;
    supabase.rpc('consult_request_brief', { p_request: req.id }).then(({ data, error }) => { if (alive && !error && data) setBrief(data as Brief); });
    return () => { alive = false; };
  }, [req.id]);
  const slots = (brief?.preferred_slots || []).filter(Boolean);
  const exam = brief?.recent_exam;
  const hasSituation = !!(brief && (brief.base_level || brief.study_mode || brief.study_months || brief.target_school || brief.target_dept));
  const hasData = !!(brief && (exam || brief.top_cause || (brief.plan_total ?? 0) > 0));
  return (
    <div className="pb-6 space-y-4">
      <ScreenHeader title="상담 요청" sub={[req.category, ch === 'video' ? '화상' : ch === 'chat' ? '채팅' : null, PRICE_LABEL].filter(Boolean).join(' · ')} onBack={onBack} />
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-2">상담 내용</p>
        {req.category && <div className="mb-2"><Chip>{req.category}</Chip></div>}
        <p className="text-caption font-bold text-neutral-900">{req.title}</p>
        <p className="text-caption text-neutral-800 leading-relaxed mt-1.5 whitespace-pre-wrap">{stripChannel(req.body)}</p>
        <p className="text-micro text-neutral-500 mt-2">{new Date(req.created_at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}에 올라온 요청이에요.</p>
      </Card>
      {slots.length > 0 && (
        <Card>
          <p className="text-section font-bold text-neutral-900 mb-1">희망 시간</p>
          {slots.map((s, i) => <Row key={i} label={`${i + 1}순위`} value={s} />)}
          <p className="text-micro text-neutral-500 mt-1">참고용이에요. 약속은 학생이 고른 뒤 상담방에서 확정해요.</p>
        </Card>
      )}
      {hasSituation && brief && (
        <Card>
          <p className="text-section font-bold text-neutral-900 mb-1">멘티 상황</p>
          {brief.base_level ? <Row label="시작 실력" value={brief.base_level} /> : null}
          {brief.study_mode ? <Row label="공부 방식" value={brief.study_mode} /> : null}
          {brief.study_months ? <Row label="준비 기간" value={`${brief.study_months}개월`} /> : null}
          {(brief.target_school || brief.target_dept) ? <Row label="목표 학교·학과" value={[brief.target_school, brief.target_dept].filter(Boolean).join(' ')} /> : null}
        </Card>
      )}
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">멘티 학습 데이터</p>
        {hasData && brief ? (
          <>
            {exam ? <Row label="최근 기출 점수" value={`${[exam.school, exam.year ? `${exam.year}` : '', exam.subject === 'english' ? '영어' : exam.subject === 'math' ? '수학' : ''].filter(Boolean).join(' ')} ${exam.total ? `${exam.correct ?? 0}/${exam.total}` : exam.score != null ? `${exam.score}점` : ''}`.trim()} /> : null}
            {brief.top_cause ? <Row label="가장 많이 잃는 이유" value={brief.top_cause} /> : null}
            {(brief.plan_total ?? 0) > 0 ? <Row label="이번 주 플랜" value={`${brief.plan_total}개 중 ${brief.plan_done ?? 0}개 완료`} /> : null}
          </>
        ) : (
          <p className="text-caption text-neutral-600 leading-relaxed">아직 공유할 학습 기록이 많지 않아요. 학생이 멘토를 고르면 학습 리포트를 볼 수 있어요.</p>
        )}
        <p className="text-micro text-neutral-500 mt-1.5">멘티가 공유에 동의한 항목만 보여요. 학생이 멘토를 고르면 상세 학습 리포트도 볼 수 있어요.</p>
      </Card>
      {needVerify ? (
        <>
          <PrimaryButton onClick={onVerify}>합격자 인증하고 수락하기</PrimaryButton>
          <p className="text-micro text-neutral-600 text-center">인증을 마친 멘토만 상담 요청을 수락할 수 있어요.</p>
        </>
      ) : offered ? (
        <GhostButton disabled>이미 수락한 요청이에요</GhostButton>
      ) : (
        <PrimaryButton disabled={busy} onClick={async () => { setBusy(true); await onAccept(); setBusy(false); }}>{busy ? '수락 중…' : '수락하기'}</PrimaryButton>
      )}
      <button onClick={onPass} className="w-full py-2.5 text-body font-bold text-neutral-600">패스하기</button>
    </div>
  );
}

// ── WF 55 합격자 인증 ─────────────────────────────────────────
const YEARS = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() + 1 - i);
const ADMIT_TYPES = ['일반편입', '학사편입', '기타'];
const PREV_TYPES = ['수도권 4년제', '지방 4년제', '전문대', '학점은행제', '기타'];

function VerifyScreen({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { profile } = useAuth();
  const [schoolDept, setSchoolDept] = useState([profile?.school, profile?.department].filter(Boolean).join(' '));
  const [year, setYear] = useState<number>(YEARS[1]);
  const [admit, setAdmit] = useState(ADMIT_TYPES[0]);
  const [prev, setPrev] = useState(PREV_TYPES[0]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const step = !schoolDept.trim() ? 1 : !file ? 2 : 3;
  async function submit() {
    if (!profile?.id || !file || !schoolDept.trim() || busy) return;
    if (file.size > 15 * 1024 * 1024) { setErr('15MB 이하 파일만 올릴 수 있어요.'); return; }
    setBusy(true); setErr('');
    const up = await uploadNoteImage(file, profile.id);
    if (up.error || !up.path) { setBusy(false); setErr('파일을 올리지 못했어요. ' + (up.error || '')); return; }
    const { error } = await supabase.from('mentor_verifications').insert({
      school_dept: schoolDept.trim(), admit_year: year, admission_type: admit, prev_school_type: prev, doc_path: up.path,
    });
    setBusy(false);
    if (error) { setErr('인증 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    onDone();
  }
  const sel = INPUT;
  const label = 'block text-caption font-bold text-neutral-600';
  return (
    <div className="pb-6 space-y-4">
      <ScreenHeader title="합격자 인증" sub="인증을 마친 멘토만 상담을 할 수 있어요" onBack={onBack} />
      <div className="flex gap-1 p-1 rounded-control bg-primary-200">
        {['합격 정보', '서류 인증', '검토'].map((t, i) => (
          <span key={t} className={`flex-1 text-center px-2 py-2 rounded-control text-micro font-bold ${step === i + 1 ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{i + 1} {t}</span>
        ))}
      </div>
      <Card className="space-y-4">
        <p className="text-section font-bold text-neutral-900">합격 정보</p>
        <div><span className={label}>합격 대학 · 학과</span><input aria-label="합격 대학·학과" value={schoolDept} onChange={e => setSchoolDept(e.target.value)} placeholder="예: ○○대학교 경영학과" className={sel} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><span className={label}>합격 학년도</span><select aria-label="합격 학년도" value={year} onChange={e => setYear(Number(e.target.value))} className={sel}>{YEARS.map(y => <option key={y} value={y}>{y}학년도</option>)}</select></div>
          <div><span className={label}>전형</span><select aria-label="전형" value={admit} onChange={e => setAdmit(e.target.value)} className={sel}>{ADMIT_TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
        </div>
        <div><span className={label}>전적대 (멘티에게는 유형만 보여요)</span><select aria-label="전적대 유형" value={prev} onChange={e => setPrev(e.target.value)} className={sel}>{PREV_TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
      </Card>
      <Card className="space-y-2.5">
        <p className="text-section font-bold text-neutral-900">인증 서류 올리기</p>
        <p className="text-caption text-neutral-600">아래 중 하나를 올려 주세요.</p>
        <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={e => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        <button onClick={() => fileRef.current?.click()} className="w-full rounded-control border-[1.5px] border-dashed border-primary-400 bg-primary-100 py-5 text-center">
          {file
            ? <span className="inline-flex items-center gap-1.5 text-body font-bold text-primary-600"><FileText size={16} /> {file.name}</span>
            : <span className="inline-flex items-center gap-1.5 text-body font-bold text-primary-600"><Upload size={16} /> 파일 선택</span>}
          <span className="block text-micro text-neutral-600 mt-1">합격증명서 · 합격 확인 화면 캡처 · 재학증명서</span>
        </button>
        <p className="text-caption text-danger bg-danger-soft rounded-control px-3.5 py-2.5">주민등록번호 뒷자리와 수험번호는 가리고 올려 주세요.</p>
        <p className="text-micro text-neutral-500">서류는 합격 사실 확인에만 쓰고, 멘티에게는 보이지 않아요.</p>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1.5">검토 상태</p>
        <StatusRow c="#217049" t="서류 제출" r={file ? '준비됨' : '대기'} />
        <StatusRow c="#734db8" t="운영진 확인" r="1~2일 걸려요" />
        <StatusRow c="#a39bb5" t="인증 배지 발급" r="대기" />
      </Card>
      {err && <p className="text-micro text-danger px-1">{err}</p>}
      <PrimaryButton disabled={busy || !file || !schoolDept.trim()} onClick={submit}>{busy ? <><Loader2 size={16} className="animate-spin" /> 보내는 중…</> : '인증 요청하기'}</PrimaryButton>
    </div>
  );
}
function StatusRow({ c, t, r }: { c: string; t: string; r: string }) {
  return (
    <div className="flex items-center gap-2.5 py-2">
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: c }} />
      <span className="text-body font-bold text-neutral-900 flex-1">{t}</span>
      <span className="text-micro font-bold" style={{ color: c === '#a39bb5' ? '#6f6a80' : c }}>{r}</span>
    </div>
  );
}

// ── WF 58 인증 대기 ─────────────────────────────────────────
function WaitScreen({ status, reason, onBack, onProfile, onRetry }: { status: VStatus; reason: string | null; onBack: () => void; onProfile: () => void; onRetry: () => void }) {
  const rejected = status === 'rejected';
  return (
    <div className="pb-6 space-y-4">
      <ScreenHeader title={rejected ? '인증 서류 다시 확인' : status === 'approved' ? '인증 완료' : '인증 확인 중'} sub={rejected ? '운영진이 서류를 다시 요청했어요' : '서류를 받았어요'} onBack={onBack} />
      <Card>
        <p className="text-section font-bold text-neutral-900">{rejected ? '서류를 다시 올려 주세요' : status === 'approved' ? '합격자 인증이 끝났어요' : '서류를 확인하고 있어요'}</p>
        <p className="text-caption text-neutral-600 mt-1 mb-3">{rejected ? (reason || '사유는 알림에서 확인해 주세요.') : '보통 1~2일 걸려요. 확인이 끝나면 알림으로 알려 드릴게요.'}</p>
        <StatusRow c="#217049" t="서류 제출" r="완료" />
        <StatusRow c="#734db8" t="운영진 확인" r={rejected ? '보완 필요' : status === 'approved' ? '완료' : '진행 중'} />
        <StatusRow c="#a39bb5" t="인증 배지 발급" r={status === 'approved' ? '완료' : '대기'} />
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-2.5">기다리는 동안 할 수 있어요</p>
        <button onClick={onProfile} className="w-full flex items-center justify-between rounded-control bg-primary-100 px-3.5 py-3 text-body font-bold text-primary-600">멘토 프로필 미리 작성하기 <ChevronRight size={16} /></button>
        <p className="text-micro text-neutral-500 mt-2">인증이 끝나기 전에는 상담 요청을 수락할 수 없어서, 프로필이 멘티에게 보이지 않아요.</p>
      </Card>
      {rejected ? <PrimaryButton onClick={onRetry}>서류 다시 올리기</PrimaryButton> : <PrimaryButton onClick={onProfile}>프로필 작성하기</PrimaryButton>}
    </div>
  );
}

// ── WF 56 멘토 프로필 (편집 + 멘티에게 보이는 모습 미리보기) ─────────────
function ProfileEditScreen({ onBack }: { onBack: () => void }) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [topics, setTopics] = useState<string[]>([]);
  const [months, setMonths] = useState('');
  const [base, setBase] = useState('');
  const [intro, setIntro] = useState('');
  const [story, setStory] = useState(''); // 합격 수기
  const [styleTags, setStyleTags] = useState<string[]>([]);
  const [avail, setAvail] = useState('');
  const [card, setCard] = useState<MentorCard | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (!uid) return;
    supabase.from('profiles').select('mentor_topics, study_months, mentor_intro, base_level, mentor_story, mentor_style_tags, mentor_available').eq('id', uid).maybeSingle()
      .then(({ data }) => {
        const d = data as { mentor_topics: string[] | null; study_months: number | null; mentor_intro: string | null; base_level: string | null; mentor_story?: string | null; mentor_style_tags?: string[] | null; mentor_available?: string | null } | null;
        if (!d) return;
        setStyleTags(d.mentor_style_tags || []);
        setAvail(d.mentor_available || '');
        setTopics(d.mentor_topics || []);
        setMonths(d.study_months != null ? String(d.study_months) : '');
        setIntro(d.mentor_intro || '');
        setBase(d.base_level || '');
        setStory(d.mentor_story || '');
      });
    loadMentorCards([uid]).then(c => setCard(c[0] ?? null));
  }, [uid]);
  function toggle(t: string) { setTopics(p => p.includes(t) ? p.filter(x => x !== t) : [...p, t]); }
  async function save() {
    if (!uid) return;
    setSaving(true); setMsg('');
    const { error } = await supabase.from('profiles').update({
      mentor_topics: topics, study_months: months ? Number(months) : null, mentor_intro: intro.trim() || null, base_level: base.trim(), mentor_story: story.trim() || null,
      mentor_style_tags: styleTags, mentor_available: avail.trim() || null,
    }).eq('id', uid);
    setSaving(false); setMsg(error ? '저장하지 못했어요. 다시 시도해 주세요.' : '저장했어요.');
  }
  const previewCard: MentorCard = {
    mentor_id: uid || '', name: profile?.name || '멘토', school: profile?.school || null, department: profile?.department || null,
    track: profile?.track || null, base_level: base || null, study_months: months ? Number(months) : null,
    mentor_intro: intro.trim() || null, mentor_topics: topics,
    consult_count: card?.consult_count ?? 0, avg_rating: card?.avg_rating ?? 0, temperature: card?.temperature ?? 0,
    mentor_story: story.trim() || null, mentor_style_tags: styleTags, mentor_available: avail.trim() || null, admit_year: card?.admit_year ?? null, admission_type: card?.admission_type ?? null,
  };
  const inp = INPUT;
  if (preview) {
    return (
      <div className="pb-6">
        <ScreenHeader title="멘토 프로필" sub="멘티에게 보이는 소개 화면이에요" onBack={() => setPreview(false)} />
        <MentorProfileBody m={previewCard} />
        <GhostButton className="mt-4" onClick={() => setPreview(false)}>계속 수정하기</GhostButton>
      </div>
    );
  }
  return (
    <div className="pb-6 space-y-4">
      <ScreenHeader title="멘토 프로필" sub="강점과 소개는 학생 고민과 매칭하는 데 쓰여요" onBack={onBack}
        right={<button onClick={() => setPreview(true)} className="text-body font-bold text-primary-800 mt-1.5">미리보기</button>} />
      {!profile?.school && (
        <p className="text-caption text-primary-600 bg-primary-100 rounded-control px-3.5 py-2.5">합격 학교·학과가 아직 없어요. 마이페이지 내 정보에서 입력해 주세요.</p>
      )}
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">강점</p>
        <p className="text-micro text-neutral-500 mb-2">학생이 고른 고민 유형과 같으면 적합도가 올라가요</p>
        <div className="flex flex-wrap gap-1.5">{TOPICS.map(t => <Chip key={t} on={topics.includes(t)} onClick={() => toggle(t)}>{t}</Chip>)}</div>
      </Card>
      <Card className="space-y-3">
        <p className="text-section font-bold text-neutral-900">준비 과정</p>
        <label className="block text-caption font-bold text-neutral-600">준비 기간 (개월)
          <input type="number" inputMode="numeric" value={months} onChange={e => setMonths(e.target.value.replace(/\D/g, ''))} placeholder="예: 10" className={inp} />
        </label>
        <label className="block text-caption font-bold text-neutral-600">시작할 때 실력
          <input value={base} onChange={e => setBase(e.target.value)} placeholder="예: 토익 600점대, 수능 4등급" className={inp} />
        </label>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">상담 스타일 태그 <span className="text-micro font-medium text-neutral-500">(선택, 최대 3개)</span></p>
        <div className="flex flex-wrap gap-1.5">
          {STYLE_TAGS.map(t => <Chip key={t} on={styleTags.includes(t)} onClick={() => setStyleTags(p => p.includes(t) ? p.filter(x => x !== t) : p.length >= 3 ? p : [...p, t])}>{t}</Chip>)}
        </div>
        <label className="block text-caption font-bold text-neutral-600 mt-3">가능한 시간
          <input value={avail} onChange={e => setAvail(e.target.value.slice(0, 60))} placeholder="예: 평일 저녁, 주말 오전" className={inp} />
        </label>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">상담 스타일 · 한 줄 소개</p>
        <textarea aria-label="상담 스타일·한 줄 소개" value={intro} onChange={e => setIntro(e.target.value)} rows={3}
          placeholder="예: 현실적으로 말해 주는 편이에요. 지금 점수에서 가능한 학교와 남은 기간에 할 수 있는 양부터 같이 따져 봐요."
          className={`${INPUT} resize-none`} />
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">합격 수기</p>
        <p className="text-micro text-neutral-500 mb-2">멘토 프로필과 마켓 자료 상세에 보여요. 어떻게 준비했고 무엇이 효과 있었는지 적어 주세요.</p>
        <textarea aria-label="합격 수기" value={story} onChange={e => setStory(e.target.value.slice(0, 3000))} rows={7}
          placeholder="예: 6월에 토익 650으로 시작했어요. 처음 석 달은 단어와 구문만 했고, 9월부터 목표 학교 기출을 주 2회 시간 재고 풀었어요. 틀린 문제는 왜 틀렸는지 한 줄씩 적었어요."
          className={`${INPUT} resize-y`} />
        <p className="text-micro text-neutral-500 text-right mt-1">{story.length}/3000</p>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">상담 방식</p>
        <p className="text-caption text-neutral-600">{PRICE_LABEL} · 화상 · 채팅 · 상담료는 학생이 꼬집 계좌로 보내고 운영진이 정산해요</p>
      </Card>
      {msg && <p className="text-caption text-center text-primary-600">{msg}</p>}
      <PrimaryButton disabled={saving} onClick={save}>{saving ? '저장 중…' : '프로필 저장'}</PrimaryButton>
    </div>
  );
}

// ── 준비생 계정에서 '합격자 멘토로 활동하기' (WF 55 인증 → WF 58 대기). 운영진이 승인하면 멘토 계정으로 바뀌어요.
export function MentorApply({ onClose }: { onClose: () => void }) {
  const { profile } = useAuth();
  const [st, setSt] = useState<{ status: VStatus; reason: string | null } | null>(null);
  const [mode, setMode] = useState<'auto' | 'form'>('auto');
  const load = useCallback(async () => {
    if (!profile?.id) return;
    const v = await supabase.from('mentor_verifications').select('status, reject_reason').eq('mentor_id', profile.id).order('created_at', { ascending: false }).limit(1);
    if (v.error) { setSt({ status: 'unavailable', reason: null }); return; }
    const row = (v.data as { status: VStatus; reject_reason: string | null }[])[0];
    setSt({ status: row?.status ?? 'none', reason: row?.reject_reason ?? null });
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);
  const showForm = mode === 'form' || (st && (st.status === 'none' || st.status === 'unavailable'));
  return (
    <div className="fixed inset-0 z-[65] bg-primary-50 overflow-y-auto" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-[480px] mx-auto px-4 pt-4">
        {!st ? <div className="py-20 flex justify-center"><Loader2 className="animate-spin text-neutral-500" /></div>
          : showForm ? <VerifyScreen onBack={onClose} onDone={() => { setMode('auto'); load(); }} />
          : <WaitScreen status={st.status} reason={st.reason} onBack={onClose} onProfile={onClose} onRetry={() => setMode('form')} />}
      </div>
    </div>
  );
}
