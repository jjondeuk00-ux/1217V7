import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BarChart3, RefreshCw, CalendarClock, Video, MessageCircle, Camera, Pencil, FileText, Check, ChevronRight } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { downloadIcs } from '@/lib/ics';
import { Conversation, type Msg } from '@/components/MessagesTab';
import { CopyAccount } from '@/components/PaymentConfirmSheet';
import { ConsultPayBox } from '@/components/ConsultPay';
import { EmptyState } from '@/components/EmptyState';
import { LoadingCards } from '@/components/LoadingCards';
import { MemberLearningStatus, useCanSeeLearning } from '@/components/MyStudyGroups';
import {
  type Req, type ReportPayload, type Appt, type Slots, type Meet,
  PRICE_LABEL, SLOT_MIN, Avatar, Card, Chip, PrimaryButton, GhostButton, ScreenHeader,
  channelOf, stripChannel, loadMentorCards, encodeSpecial, parseSpecial, fmtDay, fmtTime, fmtRange, ymdLocal, normalizeMeet,
} from '@/components/ConsultShared';

// 멘토 상담방 (피그마 WF 44b 3자 채팅방 · 44d 약속 확정 · M6 멘토 화면).
// 방 = chat_rooms.kind='consult' (create-consult-room 엣지함수가 멘티·멘토·운영진으로 생성).
// 약속·시간 열기·구글미트 링크는 채팅 메시지(보이지 않는 마커+JSON)로 주고받는다 → 테이블 없이도 동작,
// send-dm 이 방 멤버 전원에게 알림을 보낸다. consult_appointments 테이블이 있으면 같은 내용을 함께 기록한다.

type Who = 'student' | 'mentor' | 'operator';
type View = 'chat' | 'appt' | 'entry' | 'report';

export function ConsultRoom({ roomId, onBack }: { roomId: string; onBack: () => void }) {
  const { profile } = useAuth();
  const myId = profile?.id ?? '';
  const [req, setReq] = useState<Req | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [names, setNames] = useState<Record<string, { name: string; op: boolean }>>({});
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [mentorName, setMentorName] = useState('');
  const [hasReport, setHasReport] = useState(false);
  const [readsVersion, setReadsVersion] = useState(0);
  const [view, setView] = useState<View>('chat');
  const [meetOpen, setMeetOpen] = useState(false);
  const [meetInput, setMeetInput] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const loadMsgs = useCallback(async () => {
    const { data } = await supabase.from('messages')
      .select('id, sender_id, recipient_id, room_student_id, room_id, body, created_at')
      .eq('room_id', roomId).order('created_at', { ascending: false }).limit(500);
    setMsgs(((data || []) as Msg[]).reverse());
  }, [roomId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: r } = await supabase.from('consult_requests')
        .select('id, title, body, status, category, chosen_mentor_id, created_at, room_id, student_id')
        .eq('room_id', roomId).maybeSingle();
      if (!alive) return;
      const rq = (r as Req) ?? null;
      setReq(rq);
      const { data: mem } = await supabase.from('chat_members').select('user_id').eq('room_id', roomId);
      const ids = ((mem as { user_id: string }[]) || []).map(m => m.user_id);
      if (alive) setMemberIds(ids);
      const want = [...new Set([...ids, rq?.student_id, rq?.chosen_mentor_id].filter(Boolean) as string[])];
      if (want.length) {
        const { data: ps } = await supabase.from('profiles').select('id, name, is_operator').in('id', want);
        const map: Record<string, { name: string; op: boolean }> = {};
        ((ps as { id: string; name: string | null; is_operator?: boolean | null }[]) || []).forEach(p => { map[p.id] = { name: p.name || '', op: !!p.is_operator }; });
        if (alive) setNames(map);
      }
      if (rq?.chosen_mentor_id) {
        const cards = await loadMentorCards([rq.chosen_mentor_id]);
        if (alive && cards[0]) setMentorName(cards[0].name);
      }
      if (rq?.id) {
        const { data: rep } = await supabase.from('learning_reports').select('id').eq('consult_request_id', rq.id).maybeSingle();
        if (alive) setHasReport(!!rep);
      }
    })();
    loadMsgs();
    const ch = supabase.channel(`consult-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` }, () => loadMsgs())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reads' }, () => setReadsVersion(v => v + 1))
      .subscribe();
    return () => { alive = false; supabase.removeChannel(ch); };
  }, [roomId, loadMsgs]);

  // 요청을 못 읽으면(운영진 등 RLS) 약속 버튼 없이 채팅·자료만 쓰는 운영진 모드로 둔다.
  const who: Who = req?.student_id === myId ? 'student' : req?.chosen_mentor_id === myId ? 'mentor' : 'operator';
  const studentName = (req?.student_id && names[req.student_id]?.name) || '멘티';
  const mName = mentorName || (req?.chosen_mentor_id && names[req.chosen_mentor_id]?.name) || '멘토';

  const roleOf = useCallback((id: string): Who => {
    if (req?.chosen_mentor_id === id) return 'mentor';
    if (req?.student_id === id) return 'student';
    return 'operator';
  }, [req]);
  const nameOf = useCallback((id: string) => {
    if (id === myId) return '나';
    const r = roleOf(id);
    if (r === 'mentor') return `${mName} 멘토`;
    if (r === 'student') return `${studentName} (멘티)`;
    return `운영진 · ${names[id]?.name || '꼬집매니저'}`;
  }, [myId, roleOf, mName, studentName, names]);
  const avatarOf = useCallback((id: string) => {
    const r = roleOf(id);
    return <Avatar name={r === 'operator' ? '운' : nameOf(id)} size={32} dark={r === 'operator'} />;
  }, [roleOf, nameOf]);

  // 특수 메시지 해석
  const parsed = useMemo(() => msgs.map(m => ({ m, ...parseSpecial(m.body) })), [msgs]);
  const lastAppt = [...parsed].reverse().find(x => x.sp?.t === 'appt');
  const lastSlots = [...parsed].reverse().find(x => x.sp?.t === 'slots');
  const lastMeet = [...parsed].reverse().find(x => x.sp?.t === 'meet');
  const activeAppt = lastAppt && (lastAppt.sp as Appt).st === 'confirmed' ? (lastAppt.sp as Appt) : null;
  const meetUrl = lastMeet ? (lastMeet.sp as Meet).url : null;

  async function sendRoom(message: string): Promise<boolean> {
    setBusy(true); setNotice('');
    const { data, error } = await supabase.functions.invoke('send-dm', { body: { message, room_id: roomId } });
    setBusy(false);
    if (error || !data?.ok) { setNotice('보내지 못했어요. 잠시 후 다시 시도해 주세요.'); return false; }
    await loadMsgs();
    return true;
  }

  async function sendMeet() {
    const url = normalizeMeet(meetInput);
    if (!url) { setNotice('링크 형식을 확인해 주세요. 예: meet.google.com/abc-defg-hij'); return; }
    const ok = await sendRoom(encodeSpecial(`구글미트 링크를 올렸어요 · ${url.replace(/^https?:\/\//, '')}`, { t: 'meet', url }));
    if (ok) {
      setMeetOpen(false); setMeetInput('');
      // 약속 기록 테이블이 있으면 최신 약속에 링크도 남긴다(없으면 조용히 무시).
      if (req?.id) {
        try {
          const { data } = await supabase.from('consult_appointments').select('id').eq('consult_request_id', req.id).eq('status', 'confirmed').order('created_at', { ascending: false }).limit(1);
          const id = (data as { id: string }[] | null)?.[0]?.id;
          if (id) await supabase.from('consult_appointments').update({ meet_url: url }).eq('id', id);
        } catch { /* noop */ }
      }
    }
  }

  function addCalendar(a: Appt) {
    const s = new Date(a.s); const e = new Date(s.getTime() + a.d * 60000);
    downloadIcs('kkozip-consult.ics', [{
      uid: `consult-${req?.id ?? roomId}-${s.getTime()}@kkozip`,
      start: ymdLocal(s), startTime: fmtTime(s), endTime: fmtTime(e),
      title: `꼬집 멘토 상담 · ${mName} 멘토`,
      desc: a.ch === 'video' ? `화상회의${meetUrl ? ` ${meetUrl}` : ''}` : '꼬집 상담방 채팅 상담',
      url: meetUrl || undefined,
    }]);
  }

  if (view === 'appt') {
    return <ApptSheet who={who} req={req} slots={lastSlots ? (lastSlots.sp as Slots).slots : []} active={activeAppt}
      busy={busy} onBack={() => setView('chat')}
      onSend={async (label, sp, row) => {
        const ok = await sendRoom(encodeSpecial(label, sp));
        if (ok && row && req?.id) {
          try { await supabase.from('consult_appointments').insert({ consult_request_id: req.id, room_id: roomId, ...row }); } catch { /* 테이블 없으면 무시 */ }
        }
        if (ok) setView('chat');
      }} />;
  }
  if (view === 'entry' && activeAppt) {
    return <MeetEntry appt={activeAppt} meetUrl={meetUrl} mentorName={mName} req={req} hasReport={hasReport} who={who}
      onBack={() => setView('chat')} />;
  }
  if (view === 'report' && req) {
    return <ReportView req={req} viewer={who === 'student' ? 'student' : 'mentor'} studentName={studentName} onBack={() => setView('chat')} />;
  }

  const others = memberIds.filter(id => id !== myId);
  const subtitle = memberIds.length
    ? `${memberIds.length}명 · ${others.map(id => roleOf(id) === 'mentor' ? `${mName} 멘토` : roleOf(id) === 'student' ? `${studentName} 멘티` : '꼬집 운영진').filter((v, i, a) => a.indexOf(v) === i).join(' · ')} · 나`
    : '멘토 · 꼬집 운영진 · 멘티';
  const title = who === 'student' ? `${mName} 멘토 상담방` : who === 'mentor' ? `${studentName} 멘티 상담방` : `상담방 · ${mName} 멘토 · ${studentName} 멘티`;

  const top = (
    <div className="space-y-2 pb-1">
      <p className="text-center"><span className="inline-block text-micro font-bold text-primary-600 bg-primary-100 rounded-full px-3 py-1">매칭이 완료되어 운영진, 멘토, 멘티 채팅방이 열렸어요</span></p>
      {who === 'mentor' && (
        <div className="flex items-start gap-2">
          <span className="shrink-0 mt-0.5 text-micro font-bold text-primary-600 bg-primary-100 rounded-full px-2 py-0.5">꼬집 운영진</span>
          <p className="rounded-card rounded-tl-sm bg-paper px-3.5 py-2.5 text-caption text-neutral-800 leading-relaxed">멘토님, 매칭 축하드려요. 상단 '멘티 학습 리포트 보기'에서 멘티 정보를 먼저 확인해 주세요. 아래 '약속 잡기'로 시간을 정하면 약속이 확정돼요.</p>
        </div>
      )}
      {req && (who === 'student' ? (
        <button onClick={() => setView('report')} className="w-full text-left rounded-card bg-paper p-4">
          <p className="text-caption font-bold text-primary-600">멘티 학습 리포트 (눌러서 보기)</p>
          {req.category && <p className="text-micro text-neutral-600 mt-1">상담 고민: {req.category}{req.title ? ` · ${req.title}` : ''}</p>}
          {!hasReport && <p className="text-micro text-neutral-600 mt-0.5">리포트를 만드는 중이거나 아직 쌓인 기출 기록이 없어요.</p>}
        </button>
      ) : (
        <div className="rounded-card bg-paper p-4">
          <p className="text-body font-bold text-neutral-900">매칭된 멘티의 학습 리포트를 볼 수 있어요</p>
          <p className="text-micro text-neutral-600 mt-0.5">목표·전적대 · 영역별 정답률 · 반복 오답 원인 · 학습 현황</p>
          <button onClick={() => setView('report')} className="mt-2.5 w-full py-2.5 rounded-control bg-primary-600 text-white text-body font-bold">멘티 학습 리포트 보기</button>
        </div>
      ))}
      <p className="text-center text-micro text-neutral-600">서로 전화번호는 공개되지 않아요</p>
    </div>
  );

  function renderSpecial(m: Msg): ReactNode | null {
    const x = parseSpecial(m.body);
    if (!x.sp) return null;
    const by = <p className="text-micro font-bold text-neutral-800 mb-1">{nameOf(m.sender_id)}</p>;
    if (x.sp.t === 'appt') {
      const a = x.sp; const latest = lastAppt?.m.id === m.id;
      if (a.st === 'cancelled') {
        return <p className="text-center"><span className="inline-block text-micro font-bold text-neutral-600 bg-primary-100 rounded-full px-3 py-1">{fmtDay(new Date(a.s))} {fmtTime(new Date(a.s))} 약속이 취소됐어요</span></p>;
      }
      return (
        <div className="space-y-1.5">
          <p className="text-center"><span className="inline-block text-micro font-bold text-primary-600 bg-primary-100 rounded-full px-3 py-1">{latest ? '약속이 확정됐어요' : '변경 전 약속'}</span></p>
          <div className={`rounded-card bg-paper p-4 ${latest ? '' : 'opacity-60'}`}>
            <p className="text-section font-bold text-neutral-900">{fmtRange(a.s, a.d)} · {a.d}분</p>
            <p className="text-caption text-primary-600 font-semibold mt-0.5">
              {a.ch === 'video' ? (meetUrl ? '화상회의 · 구글미트 링크가 올라왔어요' : '화상회의 · 멘토가 구글미트 링크를 올려 줄 거예요') : '채팅 상담 · 이 상담방에서 진행해요'}
            </p>
            {a.ch === 'video' && meetUrl && <p className="text-caption text-neutral-800 mt-1 break-all">{meetUrl.replace(/^https?:\/\//, '')}</p>}
            <p className="text-micro text-neutral-500 mt-1">{nameOf(m.sender_id)}님이 정했어요</p>
            {latest && <p className="text-micro text-neutral-600 mt-1">상담 시작 10분 전쯤 멘토와 멘티에게 알림이 가요</p>}
            {latest && (
              <div className="grid grid-cols-2 gap-2 mt-2.5">
                <button onClick={() => setView('entry')} className="py-2.5 rounded-control bg-primary-600 text-white text-caption font-bold">{a.ch === 'video' ? '상담 입장' : '상담 안내'}</button>
                <button onClick={() => addCalendar(a)} className="py-2.5 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">캘린더 등록</button>
              </div>
            )}
          </div>
        </div>
      );
    }
    if (x.sp.t === 'slots') {
      const latest = lastSlots?.m.id === m.id;
      const byDay = new Map<string, string[]>();
      x.sp.slots.slice().sort().forEach(s => { const d = new Date(s); const k = fmtDay(d); byDay.set(k, [...(byDay.get(k) || []), fmtTime(d)]); });
      return (
        <div className={`flex gap-2 ${m.sender_id === myId ? 'justify-end' : ''}`}>
          {m.sender_id !== myId && <div className="shrink-0 pt-0.5">{avatarOf(m.sender_id)}</div>}
          <div className={`max-w-[85%] rounded-card bg-paper p-3 ${latest ? '' : 'opacity-60'}`}>
            {m.sender_id !== myId && by}
            <p className="text-caption font-bold text-neutral-800 inline-flex items-center gap-1"><CalendarClock size={14} className="text-primary-600" /> 상담 가능한 시간을 열었어요</p>
            <div className="mt-1.5 space-y-0.5">
              {[...byDay.entries()].map(([d, ts]) => <p key={d} className="text-caption text-neutral-600"><b className="text-neutral-800">{d}</b> {ts.join(' · ')}</p>)}
            </div>
            {latest && who === 'student' && (
              <button onClick={() => setView('appt')} className="mt-2 w-full py-2 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">이 중에서 시간 고르기</button>
            )}
          </div>
        </div>
      );
    }
    const url = x.sp.url;
    return (
      <div className={`flex gap-2 ${m.sender_id === myId ? 'justify-end' : ''}`}>
        {m.sender_id !== myId && <div className="shrink-0 pt-0.5">{avatarOf(m.sender_id)}</div>}
        <div className="max-w-[85%] rounded-card bg-paper p-3">
          {m.sender_id !== myId && by}
          <p className="text-caption font-bold text-neutral-800 inline-flex items-center gap-1"><Video size={14} className="text-primary-600" /> 구글미트 링크</p>
          <p className="text-caption text-primary-600 break-all mt-0.5">{url.replace(/^https?:\/\//, '')}</p>
          <a href={url} target="_blank" rel="noreferrer" className="mt-2 block text-center py-2 rounded-control bg-primary-600 text-white text-caption font-bold">구글미트 참여</a>
        </div>
      </div>
    );
  }

  const chipCls = 'inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-caption font-bold bg-primary-100 text-primary-800 disabled:opacity-50';
  const actions = ({ openFile }: { openFile: () => void }) => (
    <>
      {who !== 'operator' && (
        <button className={chipCls} onClick={() => setView('appt')}>
          {who === 'mentor' ? (activeAppt ? '약속 변경' : '약속 잡기') : (activeAppt ? '약속 변경' : '약속 잡기')}
        </button>
      )}
      {who === 'mentor' && <button className={chipCls} onClick={() => { setMeetOpen(o => !o); setNotice(''); }}>구글미트 링크</button>}
      {who === 'student' && (
        <button className={chipCls} onClick={() => { if (meetUrl) window.open(meetUrl, '_blank'); else setNotice('멘토가 구글미트 링크를 올리면 여기서 바로 열 수 있어요.'); }}>
          {meetUrl ? '구글미트 참여' : '구글미트'}
        </button>
      )}
      {who !== 'student' && req && <button className={chipCls} onClick={() => setView('report')}>리포트</button>}
      <button className={chipCls} onClick={openFile}>자료 보내기</button>
      {meetOpen && who === 'mentor' && (
        <div className="w-full flex gap-1.5 mt-1">
          <input aria-label="구글미트 링크" value={meetInput} onChange={e => setMeetInput(e.target.value)} placeholder="구글미트 링크 붙여 넣기 (meet.google.com/...)"
            className="flex-1 min-w-0 rounded-control border border-transparent px-3 py-2 text-caption outline-none focus:border-primary-400 bg-neutral-100" />
          <button onClick={sendMeet} disabled={busy || !meetInput.trim()} className="shrink-0 px-3 rounded-control bg-primary-600 text-white text-caption font-bold disabled:opacity-50">올리기</button>
        </div>
      )}
      {meetOpen && who === 'mentor' && <p className="w-full text-micro text-neutral-600">구글 캘린더나 meet.google.com에서 회의를 만든 뒤 링크를 붙여 넣어 주세요. 자동으로 만들어지지는 않아요.</p>}
      {notice && <p className="w-full text-micro text-primary-600">{notice}</p>}
    </>
  );

  return (
    <Conversation
      title={title}
      subtitle={subtitle}
      myId={myId}
      msgs={msgs}
      nameOf={nameOf}
      roomId={roomId}
      roomKey={`group:${roomId}`}
      readsVersion={readsVersion}
      onBack={onBack}
      onSent={loadMsgs}
      top={top}
      actions={actions}
      renderSpecial={m => renderSpecial(m)}
      avatarOf={avatarOf}
    />
  );
}

// ── WF 44c 약속 잡기 ─────────────────────────────────────────
// 멘토: 상담 가능한 시간을 여러 개 연다(채팅 메시지로 전달). 멘티: 멘토가 열어 둔 시간 중 하나를 골라 확정.
type ApptRow = { starts_at: string; duration_min: number; channel: 'video' | 'chat'; status: 'confirmed' | 'cancelled' };
function ApptSheet({ who, req, slots, active, busy, onBack, onSend }: {
  who: Who; req: Req | null; slots: string[]; active: Appt | null; busy: boolean; onBack: () => void;
  onSend: (label: string, sp: Appt | Slots, row?: ApptRow) => void;
}) {
  const { profile } = useAuth();
  const myBase = who === 'student' ? ((profile as unknown as { base_level?: string | null } | null)?.base_level || '') : '';
  const now = Date.now();
  const future = slots.filter(s => new Date(s).getTime() > now).sort();
  const defaultCh = (req && channelOf(req.body)) || 'video';
  const [ch, setCh] = useState<'video' | 'chat'>(defaultCh);

  // 멘티
  const days = [...new Set(future.map(s => ymdLocal(new Date(s))))];
  const [day, setDay] = useState<string>(days[0] ?? '');
  const [pick, setPick] = useState<string>('');
  // 멘토
  const next14 = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; });
  const [mDay, setMDay] = useState(ymdLocal(next14[0]));
  const [open, setOpen] = useState<Set<string>>(new Set(future));
  const HOURS = Array.from({ length: 15 }, (_, i) => i + 9); // 09~23시

  const cancelBtn = active && (
    <button disabled={busy} onClick={() => onSend(`${fmtDay(new Date(active.s))} ${fmtTime(new Date(active.s))} 약속을 취소했어요`, { ...active, st: 'cancelled' },
      { starts_at: active.s, duration_min: active.d, channel: active.ch, status: 'cancelled' })}
      className="w-full py-2.5 text-caption font-bold text-danger">지금 약속 취소하기</button>
  );

  if (who === 'mentor') {
    const isoOf = (d: string, h: number) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).toISOString();
    const sel = [...open].filter(s => new Date(s).getTime() > now).sort();
    return (
      <div className="pb-6">
        <ScreenHeader title="약속 잡기" sub="상담 가능한 시간을 열어 두면 멘티가 그중 하나를 골라 확정해요" onBack={onBack} />
        {active && <Card className="mb-3"><p className="text-micro text-neutral-600">지금 약속</p><p className="text-body font-bold text-neutral-800">{fmtRange(active.s, active.d)} · {active.ch === 'video' ? '화상회의' : '채팅'}</p></Card>}
        <p className="text-body font-bold text-neutral-800 mb-2">날짜</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1 mb-3">
          {next14.map(d => { const k = ymdLocal(d); const n = sel.filter(s => ymdLocal(new Date(s)) === k).length; return (
            <button key={k} onClick={() => setMDay(k)} className={`shrink-0 px-3 py-2 rounded-full text-caption font-bold ${mDay === k ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>
              {fmtDay(d)}{n ? ` · ${n}` : ''}
            </button>
          ); })}
        </div>
        <p className="text-body font-bold text-neutral-800 mb-2">열어 둘 시간 <span className="text-micro font-medium text-neutral-600">(여러 개 고를 수 있어요 · 1회 {SLOT_MIN}분)</span></p>
        <div className="grid grid-cols-4 gap-1.5 mb-4">
          {HOURS.map(h => { const iso = isoOf(mDay, h); const past = new Date(iso).getTime() <= now; const on = open.has(iso); return (
            <button key={h} disabled={past} onClick={() => setOpen(s => { const n = new Set(s); if (n.has(iso)) n.delete(iso); else n.add(iso); return n; })}
              className={`py-2 rounded-full text-caption font-bold disabled:opacity-30 ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>
              {String(h).padStart(2, '0')}:00
            </button>
          ); })}
        </div>
        {sel.length > 0 && <p className="text-caption text-primary-600 font-bold mb-3">{sel.length}개 시간을 열어요 · 첫 시간 {fmtDay(new Date(sel[0]))} {fmtTime(new Date(sel[0]))}</p>}
        <PrimaryButton disabled={busy || sel.length === 0} onClick={() => onSend(`상담 가능한 시간을 열었어요 · ${sel.length}개`, { t: 'slots', slots: sel })}>
          {busy ? '보내는 중…' : '이 시간들 열기'}
        </PrimaryButton>
        {cancelBtn}
      </div>
    );
  }

  const times = future.filter(s => ymdLocal(new Date(s)) === day);
  const chosen = pick && future.includes(pick) ? pick : '';
  return (
    <div className="pb-6">
      <ScreenHeader title="약속 잡기" sub="멘토가 열어 둔 시간 중 하나를 고르면 세 사람 모두에게 알림이 가요" onBack={onBack} />
      {req && (
        <Card className="mb-3">
          {myBase && <p className="text-micro font-bold text-primary-600 mb-0.5">{myBase} 시작 멘티</p>}
          <p className="text-section font-bold text-neutral-900">{req.category || '상담'}{req.title ? ` · ${req.title}` : ''}</p>
          <p className="text-caption text-neutral-600 mt-0.5">{PRICE_LABEL} · 채팅 또는 화상</p>
        </Card>
      )}
      {future.length === 0 ? (
        <Card>
          <EmptyState title="멘토가 아직 시간을 열지 않았어요" desc="상담방에서 편한 요일과 시간대를 말해 주면 멘토가 시간을 열어 드려요." />
        </Card>
      ) : (
        <>
          <p className="text-body font-bold text-neutral-800 mb-2">날짜</p>
          <div className="flex gap-1 overflow-x-auto bg-primary-200 rounded-control p-1 mb-4">
            {days.map(d => <button key={d} onClick={() => { setDay(d); setPick(''); }} className={`shrink-0 px-3.5 py-2 rounded-control text-caption font-bold ${day === d ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{fmtDay(new Date(`${d}T00:00:00`))}</button>)}
          </div>
          <p className="text-body font-bold text-neutral-800 mb-2">시간 <span className="text-micro font-medium text-neutral-600">(멘토가 열어 둔 시간만 보여요)</span></p>
          <div className="flex gap-1 overflow-x-auto bg-primary-200 rounded-control p-1 mb-4">
            {times.map(s => <button key={s} onClick={() => setPick(s)} className={`shrink-0 px-3.5 py-2 rounded-control text-caption font-bold ${chosen === s ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{fmtTime(new Date(s))}</button>)}
          </div>
          <p className="text-body font-bold text-neutral-800 mb-2">상담 방식 <span className="text-micro font-medium text-neutral-600">(채팅 또는 화상회의)</span></p>
          <div className="grid grid-cols-2 bg-primary-200 rounded-control p-1 mb-4">
            {([['video', '화상회의 (구글미트)'], ['chat', '채팅']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setCh(k)} className={`py-2 rounded-control text-caption font-bold ${ch === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
            ))}
          </div>
          {chosen && (
            <Card className="mb-4">
              <p className="text-section font-bold text-primary-800">{fmtDay(new Date(chosen))} {fmtTime(new Date(chosen))} · {SLOT_MIN}분 · {ch === 'video' ? '구글미트' : '채팅'}</p>
              <p className="text-micro text-neutral-600 mt-0.5">상담료 {PRICE_LABEL} · 상담 전에 꼬집 계좌로 보내 주세요</p>
            </Card>
          )}
          <PrimaryButton disabled={busy || !chosen} onClick={() => chosen && onSend(
            `약속이 확정됐어요 · ${fmtRange(chosen, SLOT_MIN)} · ${ch === 'video' ? '화상회의' : '채팅'}`,
            { t: 'appt', s: chosen, d: SLOT_MIN, ch, st: 'confirmed' },
            { starts_at: chosen, duration_min: SLOT_MIN, channel: ch, status: 'confirmed' },
          )}>{busy ? '보내는 중…' : '이 시간으로 약속 확정'}</PrimaryButton>
        </>
      )}
      {cancelBtn}
    </div>
  );
}

// ── WF 44e 상담 입장 ─────────────────────────────────────────
function MeetEntry({ appt, meetUrl, mentorName, req, hasReport, who, onBack }: {
  appt: Appt; meetUrl: string | null; mentorName: string; req: Req | null; hasReport: boolean; who: Who; onBack: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const [cam, setCam] = useState<'idle' | 'ok' | 'fail' | 'checking'>('idle');
  const start = new Date(appt.s).getTime();
  const end = start + appt.d * 60000;
  const mins = Math.round((start - now) / 60000);
  const when = now >= end ? '약속 시간이 지났어요'
    : now >= start ? '지금 상담 시간이에요'
    : mins < 60 ? `${Math.max(1, mins)}분 뒤에 시작해요`
    : mins < 60 * 24 ? `${Math.floor(mins / 60)}시간 ${mins % 60}분 뒤에 시작해요`
    : `${Math.floor(mins / (60 * 24))}일 뒤에 시작해요`;

  async function checkCam() {
    setCam('checking');
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      st.getTracks().forEach(t => t.stop());
      setCam('ok');
    } catch { setCam('fail'); }
  }
  const video = appt.ch === 'video';
  const item = (Icon: typeof Camera, t: string, d: string | null, right: ReactNode) => (
    <div className="flex items-center gap-3 py-3 border-b border-line last:border-0">
      <span className="w-10 h-10 rounded-xl bg-primary-100 text-primary-600 grid place-items-center shrink-0"><Icon size={17} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-bold text-neutral-900">{t}</p>
        {d && <p className="text-micro text-neutral-600 truncate">{d}</p>}
      </div>
      {right}
    </div>
  );
  return (
    <div className="pb-6">
      <ScreenHeader title="상담 입장" onBack={onBack} />
      <Card className="mb-3 !bg-primary-200">
        <p className="text-caption font-bold text-primary-600">{when}</p>
        <p className="text-screen font-bold text-neutral-900 mt-0.5">{fmtRange(appt.s, appt.d)}</p>
        <p className="text-caption text-neutral-600 mt-0.5">{who === 'mentor' ? '멘티와' : `${mentorName} 멘토`} · {video ? '화상회의' : '채팅 상담'} · 운영진도 함께 있어요</p>
      </Card>
      {video && (
        <Card className="mb-3">
          <p className="text-micro text-neutral-600 font-bold">구글미트 링크</p>
          {meetUrl
            ? <a href={meetUrl} target="_blank" rel="noreferrer" className="text-section font-bold text-primary-600 break-all">{meetUrl.replace(/^https?:\/\//, '')}</a>
            : <p className="text-caption text-neutral-600 mt-0.5">{who === 'mentor' ? '상담방 아래 "구글미트 링크"로 링크를 올려 주세요.' : '아직 링크가 없어요. 멘토가 상담방에 올려 줄 거예요.'}</p>}
        </Card>
      )}
      <p className="text-body font-bold text-neutral-800 mb-2">들어가기 전</p>
      <Card className="mb-3 py-1">
        {video && item(Camera, '카메라·마이크 확인', cam === 'fail' ? '브라우저 설정에서 카메라·마이크를 허용해 주세요' : null,
          cam === 'ok' ? <span className="text-caption font-bold text-success inline-flex items-center gap-0.5"><Check size={13} /> 확인 완료</span>
            : <button onClick={checkCam} disabled={cam === 'checking'} className="text-caption font-bold text-primary-600">{cam === 'checking' ? '확인 중…' : cam === 'fail' ? '다시 확인' : '확인하기'}</button>)}
        {req && item(Pencil, '원하는 상담 내용', [req.category, req.title].filter(Boolean).join(' · ') || null, null)}
        {item(FileText, who === 'student' ? '멘토에게 학습 리포트 공유' : '멘티 학습 리포트', '기출 점수 · 오답 분석 · 반복 오답 원인',
          <span className={`text-caption font-bold ${hasReport ? 'text-success' : 'text-neutral-500'}`}>{hasReport ? '공유됨' : '없음'}</span>)}
      </Card>
      {who === 'student' && req && <ConsultPayBox reqId={req.id} priceLabel={PRICE_LABEL} className="rounded-card bg-paper p-3.5 mb-4 space-y-2" />}
      {video
        ? <PrimaryButton disabled={!meetUrl} onClick={() => meetUrl && window.open(meetUrl, '_blank')}>{meetUrl ? '상담 시작하기' : '링크가 올라오면 시작할 수 있어요'}</PrimaryButton>
        : <PrimaryButton onClick={onBack}><MessageCircle size={16} /> 상담방으로 가기</PrimaryButton>}
    </div>
  );
}

// ── WF M7 학습 리포트 (멘토 열람 / 멘티 본인) ─────────────────────────
function useReport(reqId: string) {
  const [payload, setPayload] = useState<ReportPayload | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from('learning_reports').select('payload, generated_at').eq('consult_request_id', reqId).maybeSingle();
    setPayload((data?.payload as ReportPayload) ?? null);
    setAt((data?.generated_at as string) ?? null);
    setLoading(false);
  }, [reqId]);
  useEffect(() => { load(); }, [load]);
  async function refresh() {
    setRefreshing(true);
    try { await supabase.functions.invoke('build-learning-report', { body: { consult_request_id: reqId } }); } catch { /* noop */ }
    await load();
    setRefreshing(false);
  }
  return { payload, at, loading, refreshing, refresh };
}
type ReportExt = {
  profile?: { name: string; study_mode: string | null; dday: number | null; target: string | null; prev: string | null; base_level: string | null };
  kpi?: { latest_score: number | null; acc_first: number | null; acc_last: number | null; acc_n: number; plan_done: number | null; plan_total: number | null; fix_pass: number | null; fix_total: number | null };
  recent_scores?: Array<{ date: string; label: string; pct: number }>;
  area_rate?: Array<{ area: string; pct: number; correct: number; total: number }>;
  recent_notes?: Array<{ title: string; area: string; one_line: string }>;
  coaching?: { bullets: string[] };
};
const fmtAt = (at: string) => new Date(at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function ReportView({ req, viewer, studentName, onBack }: { req: Req; viewer: 'student' | 'mentor'; studentName?: string; onBack: () => void }) {
  const { payload, at, loading, refreshing, refresh } = useReport(req.id);
  const g = payload?.gichul_notes;
  const sc = payload?.scores;
  const areas = g?.by_area ? Object.entries(g.by_area).sort((a, b) => b[1] - a[1]) : [];
  const areaMax = Math.max(1, ...areas.map(a => a[1]));
  const causes = (g?.top_causes ?? []).slice(0, 4);
  const causeMax = Math.max(1, ...causes.map(c => c.count));
  const items = (sc?.items ?? []).filter(i => i.pct != null).slice(0, 6);
  const empty = !loading && !payload;
  const ex = (payload ?? {}) as ReportExt;
  const pf = ex.profile; const kp = ex.kpi;
  const rs = ex.recent_scores ?? [];
  const arate = ex.area_rate ?? [];
  const rnotes = ex.recent_notes ?? [];
  // 운영진·내 스터디그룹 코드를 넣은 멘티면 전체 학습현황(오답노트·기출·단어)까지 열 수 있어요
  const canSee = useCanSeeLearning(viewer === 'mentor' ? req.student_id : null);
  const [full, setFull] = useState<null | 'sum' | 'notes'>(null);
  const [focus, setFocus] = useState<{ area?: string; oneLine?: string } | null>(null);
  const bullets = ex.coaching?.bullets ?? [];
  const headLine = pf ? [pf.name || studentName, pf.study_mode, pf.dday != null ? `D-${pf.dday}` : ''].filter(Boolean).join(' · ') : '';
  const subLine = pf ? [pf.target ? `목표 ${pf.target}` : '', pf.prev ? `전적대 ${pf.prev}` : '', pf.base_level ? `시작 ${pf.base_level}` : ''].filter(Boolean).join(' · ') : '';
  const kpis: Array<{ v: string; l: string; c: string }> = [];
  if (kp?.latest_score != null) kpis.push({ v: `${kp.latest_score}점`, l: '최근 기출 점수', c: '#734db8' });
  if (kp?.acc_first != null && kp.acc_last != null) kpis.push({ v: `${kp.acc_first}%에서 ${kp.acc_last}%`, l: `정답률 변화 (최근 ${kp.acc_n}회)`, c: kp.acc_last >= kp.acc_first ? '#217049' : '#734db8' });
  if (kp?.plan_total) kpis.push({ v: `${kp.plan_done ?? 0}/${kp.plan_total}`, l: '이번 주 플랜 완료', c: '#217049' });
  if (kp?.fix_total) kpis.push({ v: `${Math.round(((kp.fix_pass ?? 0) / kp.fix_total) * 100)}%`, l: `교정 성공률 (${kp.fix_pass ?? 0}/${kp.fix_total})`, c: '#734db8' });
  if (full && req.student_id) return <MemberLearningStatus member={{ id: req.student_id, name: studentName || pf?.name || '멘티' }} initialTab={full} focus={focus} onBack={() => { setFull(null); setFocus(null); }} />;
  return (
    <div className="pb-6">
      <ScreenHeader title={viewer === 'mentor' ? '멘티 학습 리포트' : '내 학습 리포트'}
        sub={viewer === 'mentor' ? `${studentName || pf?.name || '멘티'} 님이 공유에 동의했어요 · 매칭 기간에만 볼 수 있어요` : '매칭된 멘토와 운영진에게만 보여요'} onBack={onBack}
        right={<button onClick={refresh} disabled={refreshing} className="inline-flex items-center gap-1 text-micro font-bold text-neutral-600 disabled:opacity-50 mt-2"><RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} /> 갱신</button>} />
      <Card className="mb-3">
        <p className="text-section font-bold text-neutral-900">{viewer === 'mentor' ? (studentName || pf?.name || '멘티') : '나'}{req.category ? ` · ${req.category}` : ''}</p>
        <p className="text-caption text-primary-600 font-semibold mt-1 leading-snug">물어볼 것: {req.title}</p>
        {headLine && <p className="text-caption text-neutral-800 font-bold mt-1.5">{headLine}</p>}
        {subLine && <p className="text-micro text-neutral-600 mt-0.5 leading-snug">{subLine}</p>}
        {stripChannel(req.body) && <p className="text-caption text-neutral-600 mt-1 leading-relaxed whitespace-pre-wrap line-clamp-4">{stripChannel(req.body)}</p>}
      </Card>
      {loading ? <LoadingCards />
        : empty ? (
          <div className="space-y-3">
            <Card><EmptyState title="아직 리포트가 없어요" desc="매칭 직후 자동으로 만들어져요. 잠시 뒤 갱신을 눌러 주세요." /></Card>
            {canSee && <button onClick={() => setFull('sum')} className="w-full py-3 rounded-control bg-primary-600 text-white text-caption font-bold">학습현황 전체 보기 (오답노트·기출·단어)</button>}
          </div>
        )
        : (
          <div className="space-y-3">
            {kpis.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {kpis.map(k => <div key={k.l} className="rounded-card bg-paper p-3"><p className="text-screen font-bold" style={{ color: k.c }}>{k.v}</p><p className="text-micro text-neutral-600 mt-0.5">{k.l}</p></div>)}
              </div>
            )}
            {rs.length > 0 && (
              <Card>
                <p className="text-section font-bold text-neutral-800">최근 기출 점수 추이</p>
                {rs.length >= 2 && <p className="text-micro text-neutral-600 mb-2">최근 {rs.length}회 {rs[0].pct}점에서 {rs[rs.length - 1].pct}점</p>}
                <div className="flex items-end justify-around gap-3 h-28 border-b border-line">
                  {rs.map((r, i) => (
                    <div key={i} className="flex flex-col items-center justify-end h-full flex-1">
                      <span className="text-micro font-bold text-neutral-800 mb-1">{r.pct}</span>
                      <div className={`w-full max-w-[44px] rounded-t-lg ${i === rs.length - 1 ? 'bg-primary-600' : 'bg-primary-200'}`} style={{ height: `${Math.max(6, Math.min(100, r.pct) * 0.8)}%` }} />
                    </div>
                  ))}
                </div>
                <div className="flex justify-around gap-3 mt-1.5">{rs.map((r, i) => <span key={i} className="flex-1 text-center text-micro text-neutral-600">{r.date}</span>)}</div>
              </Card>
            )}
            {arate.length > 0 && (
              <Card>
                <p className="text-section font-bold text-neutral-800">영역별 정답률 (최근 4회)</p>
                <p className="text-micro text-neutral-600 mb-2">문항 영역을 표시한 시험지 기준</p>
                {arate.map(a => (
                  <div key={a.area} className="py-1.5">
                    <div className="flex justify-between text-caption"><span className="text-neutral-800 font-bold">{a.area}</span><span className="text-primary-600 font-bold">{a.pct}% <span className="text-neutral-500 font-normal">({a.correct}/{a.total})</span></span></div>
                    <div className="h-2 rounded-full bg-primary-100 mt-1"><div className="h-2 rounded-full bg-primary-600" style={{ width: `${a.pct}%` }} /></div>
                  </div>
                ))}
              </Card>
            )}
            <div className="grid grid-cols-3 gap-2">
              {sc && sc.count > 0 && (
                <div className="rounded-card bg-paper p-3"><p className="text-screen font-bold text-primary-600">{sc.avg_pct != null ? `${sc.avg_pct}%` : `${sc.count}회`}</p><p className="text-micro text-neutral-600 mt-0.5">기출 {sc.count}회 평균</p></div>
              )}
              {g && g.total > 0 && (
                <div className="rounded-card bg-paper p-3"><p className="text-screen font-bold text-success">{g.understood}/{g.total}</p><p className="text-micro text-neutral-600 mt-0.5">오답 이해 완료</p></div>
              )}
              {g && g.total > 0 && (
                <div className="rounded-card bg-paper p-3"><p className="text-screen font-bold text-primary-600">{g.pass}</p><p className="text-micro text-neutral-600 mt-0.5">PASS 표시한 오답</p></div>
              )}
            </div>
            {items.length > 0 && (
              <Card>
                <p className="text-section font-bold text-neutral-800">최근 기출 점수</p>
                <p className="text-micro text-neutral-600 mb-2">꼬집에서 채점한 기출 기준</p>
                {items.map((s, i) => (
                  <div key={i} className="py-1.5">
                    <div className="flex justify-between text-caption"><span className="text-neutral-800 font-bold">{s.school} {s.year} {s.subject}</span><span className="text-primary-600 font-bold">{s.score != null && s.total != null ? `${s.score}/${s.total} · ` : ''}{s.pct}%</span></div>
                    <div className="h-2 rounded-full bg-primary-100 mt-1"><div className="h-2 rounded-full bg-primary-600" style={{ width: `${Math.min(100, s.pct ?? 0)}%` }} /></div>
                  </div>
                ))}
              </Card>
            )}
            {arate.length === 0 && areas.length > 0 && (
              <Card>
                <p className="text-section font-bold text-neutral-800">영역별 기출 오답 수</p>
                <p className="text-micro text-neutral-600 mb-2">오답노트에 저장한 기출 문제 기준</p>
                {areas.map(([a, c]) => (
                  <div key={a} className="py-1.5">
                    <div className="flex justify-between text-caption"><span className="text-neutral-800 font-bold">{a}</span><span className="text-primary-600 font-bold">{c}개</span></div>
                    <div className="h-2 rounded-full bg-primary-100 mt-1"><div className="h-2 rounded-full bg-primary-600" style={{ width: `${(c / areaMax) * 100}%` }} /></div>
                  </div>
                ))}
              </Card>
            )}
            {causes.length > 0 && (
              <Card>
                <p className="text-section font-bold text-neutral-800">반복 오답 원인</p>
                <p className="text-micro text-neutral-600 mb-3">같은 원인으로 틀린 횟수</p>
                <div className="flex items-end justify-around gap-3 h-32 border-b border-line">
                  {causes.map((c, i) => (
                    <div key={c.cause} className="flex flex-col items-center justify-end h-full flex-1">
                      <span className="text-micro font-bold text-neutral-800 mb-1">{c.count}회</span>
                      <div className={`w-full max-w-[56px] rounded-t-lg ${i === 0 ? 'bg-primary-600' : 'bg-primary-200'}`} style={{ height: `${Math.max(8, (c.count / causeMax) * 85)}%` }} />
                    </div>
                  ))}
                </div>
                <div className="flex justify-around gap-3 mt-1.5">{causes.map(c => <span key={c.cause} className="flex-1 text-center text-micro text-neutral-600 leading-tight">{c.cause}</span>)}</div>
              </Card>
            )}
            {rnotes.length > 0 && (
              <Card>
                <div className="flex items-center mb-1">
                  <p className="flex-1 text-section font-bold text-neutral-800">최근 오답 보기</p>
                  {canSee && <button onClick={() => setFull('notes')} className="min-h-touch px-1 text-caption font-bold text-primary-600">전체 오답노트</button>}
                </div>
                {rnotes.map((n, i) => {
                  const inner = (<><p className="text-caption font-bold text-neutral-800">{n.title}{n.area ? ` · ${n.area}` : ''}</p><p className="text-micro text-primary-600 mt-0.5 leading-snug">교정 한 줄: {n.one_line}</p></>);
                  return canSee
                    ? <button key={i} onClick={() => { setFocus({ area: n.area, oneLine: n.one_line }); setFull('notes'); }} className={`w-full flex items-center gap-2 text-left py-2 min-h-touch ${i > 0 ? 'border-t border-line' : ''}`}><span className="min-w-0 flex-1">{inner}</span><ChevronRight size={16} className="text-neutral-500 shrink-0" /></button>
                    : <div key={i} className={`py-2 ${i > 0 ? 'border-t border-line' : ''}`}>{inner}</div>;
                })}
              </Card>
            )}
            {bullets.length > 0 && (
              <div className="rounded-card bg-paper p-4">
                <p className="text-caption font-bold text-primary-600 mb-1.5">상담 참고사항 <span className="text-micro font-normal text-neutral-500">· AI 정리</span></p>
                <ul className="space-y-1">{bullets.map((b, i) => <li key={i} className="text-caption text-neutral-800 leading-relaxed flex gap-1.5"><span className="text-primary-600">•</span><span>{b}</span></li>)}</ul>
              </div>
            )}
            {payload?.summary && (
              <div className="rounded-2xl bg-primary-100 p-4">
                <p className="text-caption font-bold text-primary-600 mb-1">요약</p>
                <p className="text-body text-neutral-800 leading-relaxed">{payload.summary}</p>
              </div>
            )}
            {canSee && <button onClick={() => setFull('sum')} className="w-full py-3 rounded-control bg-primary-600 text-white text-caption font-bold">학습현황 전체 보기 (오답노트·기출·단어)</button>}
            {at && <p className="text-micro text-neutral-500 text-right">업데이트 {fmtAt(at)}</p>}
          </div>
        )}
      <div className="mt-4"><GhostButton onClick={onBack}><MessageCircle size={15} /> {viewer === 'mentor' ? '채팅방 가기' : '돌아가기'}</GhostButton></div>
    </div>
  );
}

// 작은 리포트 카드 (홈 카드 안). 누르면 상세(ReportView)로.
export function ReportCard({ reqId, viewer, onOpen }: { reqId: string; viewer: 'student' | 'mentor'; onOpen?: () => void }) {
  const { payload, at, loading, refreshing, refresh } = useReport(reqId);
  if (loading) return <div className="rounded-xl bg-paper p-3 text-micro text-neutral-500">학습 리포트 불러오는 중…</div>;
  return (
    <div className="rounded-xl bg-paper p-3 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1 text-caption font-bold text-primary-600"><BarChart3 size={14} /> 학습 데이터 리포트</span>
        <button onClick={refresh} disabled={refreshing} className="inline-flex items-center gap-1 text-micro font-bold text-neutral-600 disabled:opacity-50"><RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} /> 갱신</button>
      </div>
      <p className="text-micro text-neutral-600">{viewer === 'student' ? '멘토에게 전달된 내 기출 학습 현황이에요.' : '멘티의 기출 점수·오답노트 요약이에요.'}</p>
      <p className="text-caption font-bold text-neutral-900 leading-snug">{payload?.summary || '아직 쌓인 기출 학습데이터가 없어요.'}</p>
      <div className="flex items-center justify-between">
        {at ? <span className="text-micro text-neutral-500">업데이트 {fmtAt(at)}</span> : <span />}
        {onOpen && payload && <button onClick={onOpen} className="text-micro font-bold text-primary-600">자세히 보기</button>}
      </div>
    </div>
  );
}

