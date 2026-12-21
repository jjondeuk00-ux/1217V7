import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Video, MessageCircle, Star, ChevronLeft, CheckCircle2, Smile, Meh, Frown, Loader2 } from 'lucide-react';
import { PageTitle } from '@/components/PageTitle';
import { MessagesTab } from '@/components/MessagesTab';
import { CopyAccount } from '@/components/PaymentConfirmSheet';
import { ConsultPayBox } from '@/components/ConsultPay';
import { Market } from '@/components/Market';
import { Community } from '@/components/Community';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { ConsultRoom, ReportCard, ReportView } from '@/components/ConsultRoom';
import { MentorConsult } from '@/components/MentorMode';
import { SubHeader } from '@/components/SubHeader';
import { LoadingCards } from '@/components/LoadingCards';
import {
  type Req, type MentorCard, type FitReason, type Appt,
  PRICE_LABEL, TOPICS, SLOT_DAYS, SLOT_HOURS, hourLabel, fitDetail, loadMentorCards, useVerifiedBadge, channelOf, parseSpecial, fmtRange,
  ScreenHeader, Card, Avatar, Chip, PrimaryButton, GhostButton, MentorProfileBody,
} from '@/components/ConsultShared';

// 멘토 1:1 상담 (유료, 채팅/화상 · 피그마 v2: 전화 없음, 온도 대신 적합도·별점). 상담료는 꼬집 계좌로 계좌이체.
// 설계도: Flow 위키 '개발' 폴더 「멘토 1:1 상담 설계도 V1」(docId 91Q2F).
// 기존 스키마: consult_requests / consult_offers / consult_reviews + get_mentor_cards RPC
//   + chat_rooms.kind='consult'(create-consult-room) + learning_reports(build-learning-report).
// 학생 흐름(피그마): 577:1409 상담 홈 → 668:4796 멘토 선택(적합도순) → 577:5421 멘토 프로필
//   → 668:5000 매칭 완료 → 668:5131 3자 채팅방(ConsultRoom) → 577:1627 만족도.
// 멘토 흐름은 MentorMode.tsx.

export function ConsultHub({ chatNonce, marketNonce, open, openItem }: { chatNonce?: number; marketNonce?: number; open?: { seg: 'consult' | 'market' | 'community'; library?: boolean; sales?: boolean; nonce: number } | null; openItem?: { id: string; nonce: number } | null } = {}) {
  const { profile } = useAuth();
  const [chatOpen, setChatOpen] = useState(false);
  const [seg, setSeg] = useState<'consult' | 'market' | 'community'>(openItem ? 'market' : 'consult');
  const [commOpen, setCommOpen] = useState<{ kind: 'together' | 'lounge'; nonce: number } | null>(null); // 멘토 홈 '멘토 커뮤니티' → 커뮤니티의 멘토 커뮤니티
  const [marketInner, setMarketInner] = useState(false);
  useEffect(() => { if (marketNonce) { setChatOpen(false); setSeg('market'); } }, [marketNonce]);
  useEffect(() => { if (open) { setChatOpen(false); setSeg(open.seg); } }, [open]);
  useEffect(() => { if (openItem) { setChatOpen(false); setSeg('market'); } }, [openItem]);
  useEffect(() => { if (chatNonce) setChatOpen(true); }, [chatNonce]);
  if (chatOpen) {
    return (
      <div className="mt-1">
        <SubHeader title="메시지함" onBack={() => setChatOpen(false)} />
        <MessagesTab />
      </div>
    );
  }
  return (
    <div>
      {/* 피그마 v2 멘토 허브: 상담 · 마켓 */}
      {!(seg === 'market' && marketInner) && <div className="inline-flex bg-primary-200 rounded-control p-1 mb-3">
        {([['consult', '상담'], ['market', '마켓'], ['community', '커뮤니티']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setSeg(k)}
            className={`text-caption font-bold px-3.5 py-1.5 rounded-control ${seg === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
        ))}
      </div>}
      {seg === 'community' ? <Community open={commOpen} /> : seg === 'market' ? (
        <div>
          <Market onInner={setMarketInner} openLibrary={open?.library ? open.nonce : undefined} openSales={open?.sales ? open.nonce : undefined} onGoConsult={() => setSeg('consult')} openItem={openItem} />
        </div>
      ) : profile?.role === 'mentor' ? <MentorConsult onOpenChat={() => setChatOpen(true)} onOpenCommunity={() => { setCommOpen({ kind: 'lounge', nonce: Date.now() }); setSeg('community'); }} /> : <StudentConsult onOpenChat={() => setChatOpen(true)} />}
    </div>
  );
}

// ───────────────────────── 학생 ─────────────────────────
type Ranked = MentorCard & { fit: number; reasons: FitReason[] };
type SView =
  | { k: 'home' }
  | { k: 'select'; req: Req }
  | { k: 'profile'; req: Req; m: Ranked }
  | { k: 'matched'; req: Req }
  | { k: 'room'; roomId: string }
  | { k: 'review'; req: Req }
  | { k: 'report'; req: Req };

const REQ_COLS = 'id, title, body, status, category, chosen_mentor_id, created_at, room_id, target_mentor_id';

function StudentConsult({ onOpenChat }: { onOpenChat: () => void }) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const stu = profile as unknown as Record<string, unknown> | null;
  const [reqs, setReqs] = useState<Req[]>([]);
  const [offerCount, setOfferCount] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<SView>({ k: 'home' });
  const [formOpen, setFormOpen] = useState(0); // 히어로 '상담 요청하기'로 연 신청 폼
  const [prefill, setPrefill] = useState<{ text: string; topic?: string | null; nonce: number; targetMentorId?: string | null; targetName?: string } | null>(null); // 만족도 화면 '추가 상담 요청'
  const formRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    const { data } = await supabase.from('consult_requests').select(REQ_COLS)
      .eq('student_id', uid).order('created_at', { ascending: false });
    const list = (data as Req[]) || [];
    setReqs(list);
    const openIds = list.filter(r => r.status === 'open').map(r => r.id);
    if (openIds.length) {
      const { data: offers } = await supabase.from('consult_offers').select('request_id').in('request_id', openIds);
      const c: Record<string, number> = {};
      ((offers as { request_id: string }[]) || []).forEach(o => { c[o.request_id] = (c[o.request_id] || 0) + 1; });
      setOfferCount(c);
    } else setOfferCount({});
    setLoading(false);
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const back = () => { setView({ k: 'home' }); load(); };
  async function refetchReq(id: string): Promise<Req | null> {
    const { data } = await supabase.from('consult_requests').select(REQ_COLS).eq('id', id).maybeSingle();
    return (data as Req) ?? null;
  }

  if (view.k === 'select') return <MentorSelect req={view.req} stu={stu} onBack={back} onDetail={m => setView({ k: 'profile', req: view.req, m })} />;
  if (view.k === 'profile') {
    return <MentorProfileScreen req={view.req} m={view.m} onBack={() => setView({ k: 'select', req: view.req })}
      onMatched={async () => { const r = await refetchReq(view.req.id); setView(r ? { k: 'matched', req: r } : { k: 'home' }); }} />;
  }
  if (view.k === 'matched') {
    return <MatchedScreen req={view.req} stu={stu} onBack={back} onEnter={roomId => setView({ k: 'room', roomId })} />;
  }
  if (view.k === 'room') return <ConsultRoom roomId={view.roomId} onBack={back} />;
  if (view.k === 'review') return <ReviewScreen req={view.req} onBack={back} onDone={back}
    onAgain={(name) => {
      setPrefill({ text: `${name} 선배에게 추가 상담 요청\n\n`, topic: view.req.category, nonce: Date.now(), targetMentorId: view.req.chosen_mentor_id, targetName: name });
      setView({ k: 'home' }); load(); setFormOpen(n => n + 1);
      setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    }} />;
  if (view.k === 'report') return <ReportView req={view.req} viewer="student" onBack={back} />;

  const active = reqs.filter(r => r.status === 'open' || r.status === 'matched');
  const past = reqs.filter(r => r.status !== 'open' && r.status !== 'matched');
  const offered = active.find(r => r.status === 'open' && (offerCount[r.id] || 0) > 0) ?? null; // 지원한 멘토가 있는 가장 최근 요청
  function openForm() {
    setFormOpen(n => n + 1);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  return (
    <div className="space-y-3">
      {/* 히어로 (피그마 766:2521) */}
      <div className="rounded-card p-5 bg-primary-600 text-white">
        <p className="text-section font-bold">합격 선배 1:1 상담</p>
        <p className="text-caption opacity-90 mt-1 leading-snug">먼저 합격한 선배에게 공부 방향, 슬럼프, 지원 전략을 물어보세요. 상담료({PRICE_LABEL})는 멘토가 정해진 뒤 꼬집 계좌로 보내요.</p>
        <button onClick={openForm} className="mt-4 w-full py-3.5 rounded-card bg-paper text-primary-800 text-section font-bold">상담 요청하기</button>
      </div>

      {loading ? (
        <LoadingCards />
      ) : (
        <>
          {active.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <p className="text-body font-bold text-neutral-800">내 상담 <span className="ml-1 text-neutral-500 font-medium">{active.length}</span></p>
                <button onClick={onOpenChat} className="inline-flex items-center gap-1 text-caption font-bold text-primary-600"><MessageCircle size={14} /> 메시지함</button>
              </div>
              <div className="rounded-card bg-paper divide-y divide-line">
              {active.map(r => (
                <StudentReqCard key={r.id} req={r} offers={offerCount[r.id] || 0}
                  onSelect={() => setView({ k: 'select', req: r })}
                  onMatched={() => setView({ k: 'matched', req: r })}
                  onRoom={() => r.room_id ? setView({ k: 'room', roomId: r.room_id }) : setView({ k: 'matched', req: r })}
                  onReview={() => setView({ k: 'review', req: r })}
                  onReport={() => setView({ k: 'report', req: r })} />
              ))}
              </div>
            </div>
          )}
          {offered && (
            <OfferedMentors req={offered} stu={stu}
              onAll={() => setView({ k: 'select', req: offered })}
              onDetail={m => setView({ k: 'profile', req: offered, m })} />
          )}
          <div ref={formRef}><RequestForm collapsed={active.length > 0} forceOpen={formOpen} prefill={prefill} onSaved={load} /></div>
          {past.length > 0 && (
            <div className="space-y-2">
              <p className="text-body font-bold text-neutral-800 px-1">지난 상담 <span className="ml-1 text-neutral-500 font-medium">{past.length}</span></p>
              <div className="rounded-card bg-paper divide-y divide-line">
                {past.map(r => (
                  <div key={r.id} className="px-4 py-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-body font-bold text-neutral-900 truncate">{r.title}</p>
                      {r.category && <p className="text-caption text-neutral-600 mt-0.5">{r.category}</p>}
                    </div>
                    <span className="shrink-0 text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{r.status === 'done' ? '상담 완료' : r.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// 상담 신청 폼 (577:1409): 고민 유형 · 상담 방식 · 상담 내용
function SlotPick({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [day = '', time = ''] = value ? value.split('|') : [];
  const set = (d: string, t: string) => onChange(d && t ? `${d}|${t}` : d || t ? `${d}|${t}` : '');
  const sel = 'flex-1 min-w-0 rounded-control bg-neutral-100 px-3 py-2.5 text-body text-neutral-900 outline-none';
  return (
    <div>
      <p className="text-caption font-bold text-neutral-600 mb-1">{label}</p>
      <div className="flex gap-2">
        <select aria-label={`${label} 요일`} value={day} onChange={e => set(e.target.value, time)} className={sel}>
          <option value="">요일 선택</option>
          {SLOT_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
        <select aria-label={`${label} 시간`} value={time} onChange={e => set(day, e.target.value)} className={sel}>
          <option value="">시간 선택</option>
          {SLOT_HOURS.map(h => <option key={h} value={hourLabel(h)}>{hourLabel(h)}</option>)}
        </select>
      </div>
    </div>
  );
}

function RequestForm({ collapsed, forceOpen, prefill, onSaved }: { collapsed: boolean; forceOpen?: number; prefill?: { text: string; topic?: string | null; nonce: number; targetMentorId?: string | null; targetName?: string } | null; onSaved: () => void }) {
  const [open, setOpen] = useState(!collapsed);
  useEffect(() => { setOpen(!collapsed); }, [collapsed]);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  const [topic, setTopic] = useState<string>(TOPICS[0]);
  const [channel, setChannel] = useState<'chat' | 'video'>('chat');
  const [body, setBody] = useState('');
  const [slot1, setSlot1] = useState('');
  const [slot2, setSlot2] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!prefill) return;
    setTarget(prefill.targetMentorId ? { id: prefill.targetMentorId, name: prefill.targetName || '멘토' } : null);
    setBody(prefill.text);
    if (prefill.topic && (TOPICS as readonly string[]).includes(prefill.topic)) setTopic(prefill.topic);
    setOpen(true);
  }, [prefill]);
  async function submit() {
    const b = body.trim();
    if (!b || saving) return;
    setSaving(true); setErr('');
    const first = b.split(/\n|[.?!]\s/)[0].trim();
    const title = first.length > 40 ? first.slice(0, 40) + '…' : first;
    const { error } = await supabase.from('consult_requests').insert({
      target_mentor_id: target?.id ?? null,
      title: title || `${topic} 고민`, body: `${b}\n\n[방식: ${channel === 'video' ? '화상' : '채팅'}]`, category: topic,
      preferred_slots: [slot1, slot2].filter(s => s.includes('|') && !s.startsWith('|') && !s.endsWith('|')).map(s => s.replace('|', ' ')),
    });
    setSaving(false);
    if (error) { setErr('신청하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setBody(''); setSlot1(''); setSlot2(''); setTarget(null); onSaved();
  }
  if (!open) return <PrimaryButton onClick={() => setOpen(true)}>새 상담 신청하기</PrimaryButton>;
  return (
    <div className="space-y-3">
      {target && (
        <div className="flex items-center gap-2 rounded-2xl bg-paper px-4 py-3">
          <p className="flex-1 text-caption font-bold text-primary-600">{target.name} 선배에게만 보내져요</p>
          <button onClick={() => setTarget(null)} className="text-micro font-bold text-neutral-600">전체 멘토에게</button>
        </div>
      )}
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2.5">어떤 고민이 있나요?</p>
        <div className="flex flex-wrap gap-1.5">
          {TOPICS.map(t => <Chip key={t} on={topic === t} onClick={() => setTopic(t)}>{t}</Chip>)}
        </div>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2.5">상담 방식</p>
        <div className="flex bg-primary-200 rounded-control p-1">
          {([['chat', '채팅 상담', MessageCircle], ['video', '화상 상담', Video]] as const).map(([k, l, Ic]) => (
            <button key={k} onClick={() => setChannel(k)} className={`flex-1 py-2 rounded-control text-caption font-bold inline-flex items-center justify-center gap-1 ${channel === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}><Ic size={13} /> {l}</button>
          ))}
        </div>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2">상담내용</p>
        <textarea aria-label="상담 내용" value={body} onChange={e => setBody(e.target.value)} rows={6}
          placeholder="나이·목표 학과, 지금 공부 방식, 어려운 점, 남은 기간에 바라는 점을 적어 주세요. 멘토가 보고 지원해요."
          className="w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body text-neutral-900 leading-relaxed outline-none border border-transparent focus:border-primary-400 resize-none" />
      </Card>
      <Card className="space-y-3">
        <p className="text-section font-bold text-neutral-800">희망 시간 <span className="text-caption font-medium text-neutral-500">(선택)</span></p>
        <SlotPick label="1순위" value={slot1} onChange={setSlot1} />
        <SlotPick label="2순위" value={slot2} onChange={setSlot2} />
      </Card>
      {err && <p className="text-micro text-danger px-1">{err}</p>}
      <PrimaryButton onClick={submit} disabled={saving || !body.trim()}>{saving ? '신청 중…' : '멘토상담 신청하기'}</PrimaryButton>
      <p className="text-micro text-neutral-600 px-1 -mt-1 leading-relaxed">요청을 보내면 목표·실력·최근 학습 요약이 지원한 멘토에게 보여요. 희망 시간은 멘토가 수락할 때 참고해요.</p>
      {collapsed && <button onClick={() => setOpen(false)} className="w-full text-caption font-bold text-neutral-600 py-1">닫기</button>}
    </div>
  );
}

function StudentReqCard({ req, offers, onSelect, onMatched, onRoom, onReview, onReport }: {
  req: Req; offers: number; onSelect: () => void; onMatched: () => void; onRoom: () => void; onReview: () => void; onReport: () => void;
}) {
  const [mentor, setMentor] = useState<MentorCard | null>(null);
  useEffect(() => {
    if (req.status !== 'matched' || !req.chosen_mentor_id) return;
    loadMentorCards([req.chosen_mentor_id]).then(c => setMentor(c[0] ?? null));
  }, [req.status, req.chosen_mentor_id]);
  const ch = channelOf(req.body);
  return (
    <div className="px-4 py-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-section font-bold text-neutral-900 line-clamp-2">{req.title}</p>
          <p className="text-caption text-neutral-600 mt-0.5">{[req.category, ch ? (ch === 'video' ? '화상' : '채팅') : null].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`shrink-0 text-micro font-bold rounded-lg px-2 py-1 ${req.status === 'open' ? 'text-primary-600 bg-primary-100' : 'text-success bg-success-soft'}`}>
          {req.status === 'open' ? '멘토 지원 받는 중' : '매칭 완료'}
        </span>
      </div>
      {req.status === 'open' && (
        <div className="mt-3">
          {offers > 0
            ? <PrimaryButton onClick={onSelect}>지원한 멘토 {offers}명 · 적합도순으로 보기</PrimaryButton>
            : <p className="text-caption text-neutral-600">아직 지원한 멘토가 없어요. 멘토가 지원하면 여기에 보여요.</p>}
        </div>
      )}
      {req.status === 'matched' && (
        <div className="mt-3 space-y-2">
          {mentor && (
            <div className="flex items-center gap-2.5">
              <Avatar name={mentor.name} size={36} />
              <div className="min-w-0">
                <p className="text-body font-bold text-neutral-900">{mentor.name} 멘토</p>
                <p className="text-micro text-neutral-600 truncate">{[mentor.school, mentor.department].filter(Boolean).join(' ')}</p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button onClick={onRoom} className="py-2.5 rounded-control bg-primary-600 text-white text-caption font-bold inline-flex items-center justify-center gap-1"><MessageCircle size={14} /> 상담방 입장</button>
            <button onClick={onMatched} className="py-2.5 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">상담 방법 보기</button>
          </div>
          <div><ReportCard reqId={req.id} viewer="student" onOpen={onReport} /></div>
          <ConsultPayBox reqId={req.id} priceLabel={PRICE_LABEL} />
          <button onClick={onReview} className="w-full py-2 text-caption font-bold text-primary-600">상담을 마쳤다면 후기 남기기</button>
        </div>
      )}
    </div>
  );
}

// 지원멘토 목록 · 전체 보기 (피그마 766:2521): 지원한 멘토가 있을 때 적합도순 상위 3명
function OfferedMentors({ req, stu, onAll, onDetail }: { req: Req; stu: Record<string, unknown> | null; onAll: () => void; onDetail: (m: Ranked) => void }) {
  const [cards, setCards] = useState<Ranked[] | null>(null);
  useEffect(() => {
    (async () => {
      const { data: offers } = await supabase.from('consult_offers').select('mentor_id').eq('request_id', req.id);
      const ids = [...new Set(((offers as { mentor_id: string }[]) || []).map(o => o.mentor_id))];
      const list = await loadMentorCards(ids);
      setCards(list.map(c => { const d = fitDetail(stu, c, req.category); return { ...c, fit: d.score, reasons: d.reasons }; })
        .sort((a, b) => b.fit - a.fit || b.avg_rating - a.avg_rating));
    })();
  }, [req.id, req.category, stu]);
  if (!cards || cards.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <p className="text-body font-bold text-neutral-800">지원멘토 목록 <span className="ml-1 text-neutral-500 font-medium">{cards.length}</span></p>
        <button onClick={onAll} className="text-caption font-bold text-primary-600">전체 보기</button>
      </div>
      <div className="rounded-card bg-paper divide-y divide-line">
      {cards.slice(0, 3).map(m => (
        <button key={m.mentor_id} onClick={() => onDetail(m)} className="w-full text-left px-4 py-3.5 flex items-center gap-3">
          <Avatar name={m.name} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block text-section font-bold text-neutral-900">{m.name} 멘토</span>
            <span className="block text-caption text-neutral-600 truncate">{[m.school, m.department].filter(Boolean).join(' ') || '학교 정보 없음'}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-micro text-neutral-500">나와의 적합도</span>
            <span className="block text-section font-bold text-primary-600">{m.fit}%</span>
          </span>
        </button>
      ))}
      </div>
    </div>
  );
}

// 668:4796 멘토 선택 · 적합도순
function MentorSelect({ req, stu, onBack, onDetail }: { req: Req; stu: Record<string, unknown> | null; onBack: () => void; onDetail: (m: Ranked) => void }) {
  const [cards, setCards] = useState<Ranked[] | null>(null);
  const [sort, setSort] = useState<'fit' | 'reviews' | 'school'>('fit');
  useEffect(() => {
    (async () => {
      const { data: offers } = await supabase.from('consult_offers').select('mentor_id').eq('request_id', req.id);
      const ids = [...new Set(((offers as { mentor_id: string }[]) || []).map(o => o.mentor_id))];
      const list = await loadMentorCards(ids);
      setCards(list.map(c => { const d = fitDetail(stu, c, req.category); return { ...c, fit: d.score, reasons: d.reasons }; }));
    })();
  }, [req.id, req.category, stu]);
  const shown = useMemo(() => {
    if (!cards) return [];
    let l = cards.slice();
    if (sort === 'school') l = l.filter(c => c.reasons.some(r => r.ok && r.label === '같은 목표 학교'));
    if (sort === 'reviews') l.sort((a, b) => b.consult_count - a.consult_count || b.avg_rating - a.avg_rating);
    else l.sort((a, b) => b.fit - a.fit || b.avg_rating - a.avg_rating);
    return l;
  }, [cards, sort]);
  const hasTarget = !!(stu && stu.target_school);
  return (
    <div className="pb-6">
      <ScreenHeader title="멘토 선택" sub="내 목표 학교, 시작 실력, 약점, 공부 방식을 기준으로 잘 맞는 순서예요" onBack={onBack} />
      <div className="flex gap-1.5 mb-3">
        <Chip on={sort === 'fit'} onClick={() => setSort('fit')}>적합도순</Chip>
        <Chip on={sort === 'reviews'} onClick={() => setSort('reviews')}>후기 많은순</Chip>
        {hasTarget && <Chip on={sort === 'school'} onClick={() => setSort('school')}>같은 학교만</Chip>}
      </div>
      {cards === null ? <LoadingCards />
        : shown.length === 0 ? <Card><EmptyState title={sort === 'school' ? '같은 학교 멘토가 아직 없어요' : '아직 지원한 멘토가 없어요'} desc="멘토가 지원하면 여기에 보여요." /></Card>
        : (
          <div className="space-y-3">
            {shown.map((m, i) => {
              const top = i === 0 && sort === 'fit' && m.fit > 0;
              const rated = m.consult_count > 0 && m.avg_rating > 0;
              return (
                <div key={m.mentor_id} className="rounded-card bg-paper p-5">
                  <p className="text-section font-bold text-neutral-900">{m.name} 멘토{top ? ' · 추천' : ''}</p>
                  <p className="text-caption text-neutral-600 mt-0.5 truncate">{[m.school, m.department, m.track, m.base_level ? `${m.base_level} 시작` : null].filter(Boolean).join(' · ') || '학교 정보 없음'}</p>
                  <div className="flex items-center justify-between mt-3 text-caption">
                    <span className="font-bold text-neutral-800">나와의 적합도</span>
                    <span className="font-bold text-primary-600">{m.fit}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-primary-100 mt-1"><div className="h-2 rounded-full bg-primary-600" style={{ width: `${m.fit}%` }} /></div>
                  {m.reasons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {m.reasons.map(r => <Chip key={r.label} on={r.ok} muted={!r.ok}>{r.label}{r.ok ? ' ✓' : ''}</Chip>)}
                    </div>
                  )}
                  <p className="text-micro text-neutral-600 mt-2.5">
                    상담 {m.consult_count}회 · {rated ? <><Star size={11} className="inline -mt-0.5 text-primary-600 fill-primary-600" /> {m.avg_rating.toFixed(1)}</> : '새 멘토'} · {PRICE_LABEL} · 채팅·화상
                  </p>
                  <button className="mt-3 px-6 py-2.5 rounded-control bg-primary-100 text-primary-800 text-caption font-bold" onClick={() => onDetail(m)}>상세보기</button>
                </div>
              );
            })}
          </div>
        )}
      {!hasTarget && <p className="text-micro text-neutral-600 mt-3 px-1">내 정보에 목표 학교를 적으면 더 정확해져요.</p>}
    </div>
  );
}

// 577:5421 멘토 프로필 (학생이 보는 화면) → 이 멘토와 매칭하기
function MentorProfileScreen({ req, m, onBack, onMatched }: { req: Req; m: Ranked; onBack: () => void; onMatched: () => void }) {
  const verified = useVerifiedBadge(m.mentor_id);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function pick() {
    setAsk(false);
    if (busy) return;
    setBusy(true); setErr('');
    const { error } = await supabase.from('consult_requests')
      .update({ chosen_mentor_id: m.mentor_id, chosen_at: new Date().toISOString(), status: 'matched' })
      .eq('id', req.id);
    if (error) { setBusy(false); setErr('매칭하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    // 매칭 → 멘토·멘티·운영진 전용 상담방 생성 + 학습 리포트 자동 생성(서버).
    try { await supabase.functions.invoke('create-consult-room', { body: { consult_request_id: req.id } }); } catch { /* 방 생성 실패해도 매칭은 유지 */ }
    setBusy(false); onMatched();
  }
  return (
    <div className="pb-6">
      <ScreenHeader title="멘토 프로필" sub="합격한 선배의 소개예요" onBack={onBack} />
      <MentorProfileBody m={m} verified={verified} fit={m.fit} reasons={m.reasons} />
      {err && <p className="text-micro text-danger mt-2">{err}</p>}
      <PrimaryButton className="mt-4" disabled={busy} onClick={() => setAsk(true)}>{busy ? '매칭 중…' : '이 멘토와 매칭하기'}</PrimaryButton>
      {ask && <ConfirmDialog title={`${m.name} 멘토와 매칭할까요?`} desc="매칭하면 멘토·운영진과 함께하는 상담방이 열리고, 내 기출 학습 리포트가 멘토에게 전달돼요."
        okLabel="매칭하기" onOk={pick} onCancel={() => setAsk(false)} />}
    </div>
  );
}

// 668:5000 매칭 완료
function MatchedScreen({ req, stu, onBack, onEnter }: { req: Req; stu: Record<string, unknown> | null; onBack: () => void; onEnter: (roomId: string) => void }) {
  const [m, setM] = useState<MentorCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (req.chosen_mentor_id) loadMentorCards([req.chosen_mentor_id]).then(c => setM(c[0] ?? null)); }, [req.chosen_mentor_id]);
  const fit = m ? fitDetail(stu, m, req.category).score : null;
  async function enter() {
    if (req.room_id) { onEnter(req.room_id); return; }
    setBusy(true); setErr('');
    try {
      const { data } = await supabase.functions.invoke('create-consult-room', { body: { consult_request_id: req.id } });
      if (data?.room_id) { onEnter(String(data.room_id)); return; }
    } catch { /* 아래 안내 */ }
    setBusy(false); setErr('상담방을 열지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  const name = m?.name || '멘토';
  const steps: [string, string][] = [
    ['상담신청', '내 상담 내용과 기출 학습 리포트가 멘토에게 자동으로 공유돼요'],
    ['약속 잡기', '멘토가 열어 둔 시간 중에 고르면 세 사람 모두에게 알림이 가요'],
    ['구글미트 링크', '화상 상담이면 멘토가 상담방에 링크를 올려요. 상담 시작 10분 전쯤 알림도 보내 드려요'],
    ['상담하고 후기 남기기', '후기는 멘토 프로필에 쌓여요'],
  ];
  return (
    <div className="pb-6">
      <ScreenHeader title="매칭 완료" onBack={onBack} />
      <Card className="mb-3 !bg-primary-200">
        <CheckCircle2 size={30} className="text-primary-600" />
        <p className="text-section font-bold text-neutral-900 mt-2">{name} 멘토와 매칭됐어요!</p>
        <p className="text-caption text-neutral-600 mt-1">{[fit != null ? `적합도 ${fit}%` : null, m ? [m.school, m.department].filter(Boolean).join(' ') : null, PRICE_LABEL].filter(Boolean).join(' · ')}</p>
      </Card>
      <Card className="mb-4">
        <p className="text-caption font-bold text-primary-600">{name} 멘토 · 꼬집 운영진 · 나 (3명)</p>
        <p className="text-caption text-neutral-600 mt-1 leading-relaxed">운영진이 함께 있어 약속, 결제, 불편한 점을 바로 도와드려요. 서로 전화번호는 공개되지 않아요.</p>
      </Card>
      <p className="text-body font-bold text-neutral-800 mb-2 px-1">상담 방법</p>
      <div className="rounded-card bg-paper mb-3">
        {steps.map(([t, d], i) => (
          <div key={t} className="flex items-start gap-3 px-4 py-3 border-b border-line last:border-0">
            <span className="w-9 h-9 rounded-xl bg-primary-100 text-primary-600 grid place-items-center text-section shrink-0">{i + 1}</span>
            <span className="min-w-0">
              <span className="block text-body font-bold text-neutral-900">{t}</span>
              <span className="block text-micro text-neutral-600 mt-0.5">{d}</span>
            </span>
          </div>
        ))}
      </div>
      <ConsultPayBox reqId={req.id} priceLabel={PRICE_LABEL} className="rounded-card bg-paper px-4 py-3 mb-3 space-y-2" />
      <p className="text-micro text-neutral-600 px-1 mb-4">학습 데이터는 매칭된 멘토와 운영진에게만 보여요.</p>
      {err && <p className="text-micro text-danger mb-2">{err}</p>}
      <PrimaryButton disabled={busy} onClick={enter}>{busy ? '상담방 여는 중…' : '채팅방 입장하기'}</PrimaryButton>
    </div>
  );
}

// 577:1627 멘토 상담 만족도
const FEELS = [
  { k: 5, label: '아주 좋았어요', Icon: Smile },
  { k: 4, label: '괜찮았어요', Icon: Meh },
  { k: 2, label: '아쉬웠어요', Icon: Frown },
] as const;
const HELPED = ['학습플랜', '공부법', '단어암기', '기출풀이', '동기부여/멘탈', '학계서']; // 피그마 766:2568 칩

function ReviewScreen({ req, onBack, onDone, onAgain }: { req: Req; onBack: () => void; onDone: () => void; onAgain: (mentorName: string) => void }) {
  const [submitted, setSubmitted] = useState(false);
  const [m, setM] = useState<MentorCard | null>(null);
  const [appt, setAppt] = useState<Appt | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [helped, setHelped] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (req.chosen_mentor_id) loadMentorCards([req.chosen_mentor_id]).then(c => setM(c[0] ?? null));
    if (req.room_id) {
      supabase.from('messages').select('body').eq('room_id', req.room_id).order('created_at', { ascending: false }).limit(300)
        .then(({ data }) => {
          for (const r of ((data as { body: string }[]) || [])) {
            const sp = parseSpecial(r.body).sp;
            if (sp?.t === 'appt') { if (sp.st === 'confirmed') setAppt(sp); break; }
          }
        });
    }
  }, [req.chosen_mentor_id, req.room_id]);
  async function submit() {
    if (busy || !req.chosen_mentor_id) return;
    setBusy(true); setErr('');
    const text = [helped.length ? `[도움받은 것: ${helped.join(', ')}]` : '', comment.trim()].filter(Boolean).join(' ');
    const { error } = await supabase.from('consult_reviews').insert({ request_id: req.id, mentor_id: req.chosen_mentor_id, rating, comment: text || null });
    if (error) { setBusy(false); setErr('후기를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    await supabase.from('consult_requests').update({ status: 'done' }).eq('id', req.id);
    setBusy(false); setSubmitted(true);
  }
  if (submitted) {
    return (
      <div className="pb-6 space-y-3">
        <ScreenHeader title="후기를 남겼어요" sub="소중한 후기는 멘토 프로필에 쌓여요" onBack={onDone} />
        <Card className="text-center space-y-1.5 py-6">
          <CheckCircle2 size={36} className="mx-auto text-success" />
          <p className="text-section font-bold text-neutral-900">{m?.name || '멘토'} 멘토와의 상담이 끝났어요</p>
          <p className="text-caption text-neutral-600">더 이야기하고 싶은 게 있다면 같은 멘토에게 이어서 요청해 보세요.</p>
        </Card>
        <PrimaryButton onClick={() => onAgain(m?.name || '멘토')}>이 멘토에게 추가 상담 요청하기</PrimaryButton>
        <GhostButton onClick={onDone}>괜찮아요, 닫을게요</GhostButton>
      </div>
    );
  }
  return (
    <div className="pb-6 space-y-3">
      <ScreenHeader title="상담 어땠어요?" sub="솔직하게 남겨 주세요. 후기는 멘토 프로필에 쌓여요" onBack={onBack} />
      <Card>
        <div className="flex items-center gap-3">
          <Avatar name={m?.name} size={48} />
          <div className="min-w-0">
            <p className="text-section font-bold text-neutral-900">{m?.name || '멘토'} 멘토</p>
            <p className="text-caption text-neutral-600 truncate">{[m?.school, m?.department].filter(Boolean).join(' ')}{req.category ? ` · ${req.category}` : ''}</p>
          </div>
        </div>
      </Card>
      {appt && (
        <div className="rounded-card bg-paper px-4 py-3 flex items-center gap-4">
          <span className="text-body font-bold text-neutral-800">상담일자</span>
          <span className="text-caption text-neutral-600">{fmtRange(appt.s, appt.d)}</span>
        </div>
      )}
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2.5">이번 상담은?</p>
        <div className="grid grid-cols-3 gap-1 bg-primary-200 rounded-control p-1">
          {FEELS.map(({ k, label, Icon }) => (
            <button key={k} onClick={() => setRating(k)}
              className={`rounded-control py-3 flex flex-col items-center gap-1.5 text-micro font-bold ${rating === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>
              <Icon size={24} /> {label}
            </button>
          ))}
        </div>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2.5">도움받은 것</p>
        <div className="flex flex-wrap gap-1.5">
          {HELPED.map(h => <Chip key={h} on={helped.includes(h)} onClick={() => setHelped(p => p.includes(h) ? p.filter(x => x !== h) : [...p, h])}>{h}</Chip>)}
        </div>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2">상담 후기</p>
        <textarea aria-label="상담 후기" value={comment} onChange={e => setComment(e.target.value)} rows={3} placeholder="어떤 점이 도움이 됐는지 적어 주세요 (선택)"
          className="w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body outline-none border border-transparent focus:border-primary-400 resize-none" />
      </Card>
      {err && <p className="text-micro text-danger px-1">{err}</p>}
      <PrimaryButton disabled={busy} onClick={submit}>{busy ? '저장 중…' : '제출하기'}</PrimaryButton>
    </div>
  );
}
