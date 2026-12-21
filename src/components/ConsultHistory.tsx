import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, MessageCircle, BarChart3, Star } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { won } from '@/lib/pricing';
import { previewOf, type Msg } from '@/components/MessagesTab';
import { EmptyState } from '@/components/EmptyState';
import { LoadingCards } from '@/components/LoadingCards';
import { MemberLearningStatus, useCanSeeLearning } from '@/components/MyStudyGroups';
import { type Req, Card, Row, ScreenHeader, channelOf, stripChannel, parseSpecial, fmtRange, SLOT_MIN } from '@/components/ConsultShared';

// 상담 내역 (멘토 본인 · 운영진 공용)
// 멘토: 내가 맡은 상담(consult_requests.chosen_mentor_id = 나)을 눌러 요청 내용·일정·후기·상담방 대화를 다시 봐요.
// 운영진: 운영진 도구 > 가입한 멘토 > 멘토를 눌러 같은 화면을 봐요.
// 읽기 권한은 기존 RLS 그대로: consult_req_mentor_read(chosen_mentor_id) · consult_req_operator_read,
// consult_rev_mentor_read(멘토 본인만 후기), messages_select(상담방 멤버), consult_payments_read, consult_appointments_rw.

export type HistReq = Req & { done_at?: string | null };
const HCOLS = 'id, title, body, status, category, chosen_mentor_id, created_at, room_id, student_id, chosen_at, done_at';

export const STATUS_LABEL: Record<string, string> = { done: '상담 완료', matched: '진행 중', open: '진행 전', cancelled: '취소됨' };
export function StatusChip({ status }: { status: string }) {
  const c = status === 'done' ? 'bg-success-soft text-success' : status === 'matched' ? 'bg-primary-100 text-primary-700' : 'bg-neutral-100 text-neutral-600';
  return <span className={`shrink-0 inline-block text-micro font-bold rounded-lg px-2 py-1 ${c}`}>{STATUS_LABEL[status] || status}</span>;
}

const whenOf = (r: HistReq) => r.done_at || r.chosen_at || r.created_at;
export function dateLabel(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}년 ` : '';
  return `${y}${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// 멘토 한 명의 상담 내역 (최근 순)
export function useConsultHistory(mentorId: string | null | undefined, reloadKey?: unknown) {
  const [rows, setRows] = useState<HistReq[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!mentorId) return;
    let alive = true;
    (async () => {
      const { data, error } = await supabase.from('consult_requests').select(HCOLS).eq('chosen_mentor_id', mentorId).order('created_at', { ascending: false });
      if (!alive) return;
      if (error) { setErr(true); setRows([]); return; }
      const list = ((data as HistReq[]) || []).filter((r) => r.chosen_mentor_id === mentorId)
        .sort((a, b) => new Date(whenOf(b)).getTime() - new Date(whenOf(a)).getTime());
      setRows(list);
      const ids = [...new Set(list.map((r) => r.student_id).filter(Boolean) as string[])];
      if (ids.length) {
        // 멘티 이름은 읽을 수 있을 때만 (상담방을 같이 쓴 멘티·운영진). 못 읽으면 '멘티'
        const { data: ps } = await supabase.from('profiles').select('id, name').in('id', ids);
        const m: Record<string, string> = {};
        for (const p of (ps as { id: string; name: string | null }[]) || []) if (p?.id && p.name) m[p.id] = p.name;
        if (alive) setNames(m);
      }
    })();
    return () => { alive = false; };
  }, [mentorId, reloadKey]);
  return { rows, names, err };
}

// 상담 내역 줄 목록 (카드 안에 넣어 써요)
export function ConsultHistoryRows({ rows, names, onOpen, limit }: { rows: HistReq[]; names: Record<string, string>; onOpen: (r: HistReq) => void; limit?: number }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  return (
    <div className="divide-y divide-line">
      {shown.map((r) => {
        const ch = channelOf(r.body || '');
        return (
          <button key={r.id} onClick={() => onOpen(r)} className="w-full flex items-center gap-3 py-3.5 first:pt-1 last:pb-1 text-left min-h-touch">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <StatusChip status={r.status} />
                {r.category && <span className="text-micro text-neutral-600 truncate">{r.category}</span>}
              </span>
              <span className="block text-body font-bold text-neutral-900 truncate mt-1">{r.title || '멘토 상담'}</span>
              <span className="block text-micro text-neutral-600 mt-0.5 truncate">
                {[(r.student_id && names[r.student_id]) || '멘티', ch === 'video' ? '화상' : ch === 'chat' ? '채팅' : null, dateLabel(whenOf(r))].filter(Boolean).join(' · ')}
              </span>
            </span>
            <ChevronRight size={16} className="text-neutral-500 shrink-0" />
          </button>
        );
      })}
    </div>
  );
}

// 상담 내역 전체 화면 (멘토 홈 '전체 보기' · 이번 달 완료 상담)
export function ConsultHistoryScreen({ mentorId, onBack, onOpen }: { mentorId: string; onBack: () => void; onOpen: (r: HistReq, studentName: string) => void }) {
  const { rows, names } = useConsultHistory(mentorId);
  const done = rows ? rows.filter((r) => r.status === 'done').length : 0;
  return (
    <div>
      <ScreenHeader title="상담 내역" sub={rows ? `전체 ${rows.length}건 · 완료 ${done}건` : undefined} onBack={onBack} />
      {rows === null ? <LoadingCards />
        : rows.length === 0 ? <EmptyState title="아직 맡은 상담이 없어요" desc="학생이 나를 멘토로 고르면 여기에 쌓여요. 눌러서 상담 내용을 다시 볼 수 있어요." />
        : <Card><ConsultHistoryRows rows={rows} names={names} onOpen={(r) => onOpen(r, (r.student_id && names[r.student_id]) || '멘티')} /></Card>}
    </div>
  );
}

type Appt = { starts_at: string; status: string; created_at: string; channel?: string | null; duration_min?: number | null };
type Review = { rating: number; comment: string | null; created_at?: string };
type Pay = { status: string; amount: number | null };

// 상담 한 건 자세히 보기
export function ConsultHistoryDetail({ req, viewer, studentName, mentorName, onBack, onOpenRoom, onOpenReport }: {
  req: HistReq; viewer: 'mentor' | 'operator'; studentName?: string; mentorName?: string;
  onBack: () => void; onOpenRoom?: (roomId: string) => void; onOpenReport?: () => void;
}) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [msgTotal, setMsgTotal] = useState(0);
  const [appt, setAppt] = useState<Appt | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [pay, setPay] = useState<Pay | null>(null);
  const [hasReport, setHasReport] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showStatus, setShowStatus] = useState(false);
  const canSee = useCanSeeLearning(req.student_id);
  const ch = channelOf(req.body || '');

  useEffect(() => {
    let alive = true;
    (async () => {
      if (req.room_id) {
        const { data } = await supabase.from('messages').select('id, sender_id, recipient_id, room_student_id, room_id, body, created_at')
          .eq('room_id', req.room_id).order('created_at', { ascending: false }).limit(200);
        const list = (((data as Msg[]) || []).filter((m) => m.room_id === req.room_id)).reverse();
        if (alive) { setMsgs(list); setMsgTotal(list.length); }
      } else if (alive) setMsgs([]);
      const ap = await supabase.from('consult_appointments').select('starts_at, status, created_at, channel, duration_min').eq('consult_request_id', req.id).order('created_at', { ascending: false }).limit(1);
      if (alive && !ap.error) setAppt(((ap.data as Appt[]) || [])[0] || null);
      const rv = await supabase.from('consult_reviews').select('rating, comment, created_at').eq('request_id', req.id).limit(1);
      if (alive && !rv.error) setReview(((rv.data as Review[]) || [])[0] || null);
      const py = await supabase.from('consult_payments').select('status, amount, created_at').eq('request_id', req.id).order('created_at', { ascending: false }).limit(1);
      if (alive && !py.error) setPay(((py.data as Pay[]) || [])[0] || null);
      const rp = await supabase.from('learning_reports').select('id').eq('consult_request_id', req.id).maybeSingle();
      if (alive && !rp.error) setHasReport(!!rp.data);
    })();
    return () => { alive = false; };
  }, [req.id, req.room_id]);

  // 상담방 메시지 속 약속(확정·취소) 중 마지막 것 · 약속 테이블이 비어 있으면 이걸로 일정 표시
  const lastApptMsg = useMemo(() => {
    for (const m of [...(msgs || [])].reverse()) { const { sp } = parseSpecial(m.body); if (sp?.t === 'appt') return sp; }
    return null;
  }, [msgs]);
  const schedule = appt?.starts_at ? `${fmtRange(appt.starts_at, appt.duration_min || SLOT_MIN)}${appt.status === 'cancelled' ? ' (취소)' : ''}`
    : lastApptMsg ? `${fmtRange(lastApptMsg.s, lastApptMsg.d || SLOT_MIN)}${lastApptMsg.st === 'cancelled' ? ' (취소)' : ''}` : '';

  const whoOf = (id: string) => {
    if (id === req.chosen_mentor_id) return viewer === 'mentor' ? '나' : `${mentorName || '멘토'} 멘토`;
    if (id === req.student_id) return studentName || '멘티';
    return '운영진';
  };
  const lineOf = (m: Msg) => {
    const { sp } = parseSpecial(m.body);
    if (sp?.t === 'appt') return `약속 ${sp.st === 'cancelled' ? '취소' : '확정'} · ${fmtRange(sp.s, sp.d || SLOT_MIN)}`;
    if (sp?.t === 'slots') return '가능한 시간을 보냈어요';
    if (sp?.t === 'meet') return '화상 상담 링크를 보냈어요';
    return previewOf(m.body).trim() || '(내용 없음)';
  };
  const visible = msgs ? (showAll ? msgs : msgs.slice(-12)) : [];
  const fmtT = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  if (showStatus && req.student_id) return <MemberLearningStatus member={{ id: req.student_id, name: studentName || '멘티' }} onBack={() => setShowStatus(false)} />;

  return (
    <div className="space-y-3">
      <ScreenHeader title="상담 내역" sub={[req.category, ch === 'video' ? '화상' : ch === 'chat' ? '채팅' : null].filter(Boolean).join(' · ') || undefined} onBack={onBack} />

      <Card>
        <div className="flex items-start gap-2">
          <p className="flex-1 min-w-0 text-section font-bold text-neutral-900">{req.title || '멘토 상담'}</p>
          <StatusChip status={req.status} />
        </div>
        <div className="mt-2">
          <Row label="멘티" value={studentName || '멘티'} />
          {viewer === 'operator' && <Row label="멘토" value={mentorName || '멘토'} />}
          <Row label="신청한 날" value={dateLabel(req.created_at) || '-'} />
          {req.chosen_at && <Row label="매칭된 날" value={dateLabel(req.chosen_at)} />}
          {req.status === 'done' && <Row label="완료한 날" value={dateLabel(req.done_at || req.chosen_at) || '-'} tone="green" />}
          {schedule && <Row label="상담 일정" value={schedule} />}
          {pay && <Row label="상담료" value={`${pay.amount ? won(pay.amount) : ''} ${pay.status === 'paid' ? '입금 확인' : pay.status === 'pending' ? '입금 확인 중' : '취소'}`.trim()} tone={pay.status === 'paid' ? 'green' : undefined} />}
        </div>
      </Card>

      <Card>
        <p className="text-section font-bold text-neutral-900 mb-2">상담 요청 내용</p>
        <p className="text-body text-neutral-800 whitespace-pre-wrap leading-relaxed">{stripChannel(req.body || '').trim() || '적어 둔 내용이 없어요.'}</p>
      </Card>

      {review && (
        <Card>
          <p className="text-section font-bold text-neutral-900 mb-1.5">받은 후기</p>
          <div className="flex items-center gap-0.5" aria-label={`별점 ${review.rating}점`}>
            {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={16} className={i <= review.rating ? 'fill-primary-600 text-primary-600' : 'text-neutral-300'} />)}
            <span className="ml-1.5 text-caption font-bold text-neutral-800">{review.rating}.0</span>
          </div>
          {review.comment && <p className="text-body text-neutral-800 mt-2 whitespace-pre-wrap">{review.comment}</p>}
        </Card>
      )}

      <Card>
        <div className="flex items-center mb-2">
          <p className="flex-1 text-section font-bold text-neutral-900">상담방 대화</p>
          {msgTotal > 0 && <span className="text-micro text-neutral-600">{msgTotal}개</span>}
        </div>
        {msgs === null ? <p className="text-caption text-neutral-600">불러오는 중이에요</p>
          : msgs.length === 0 ? <p className="text-caption text-neutral-600">{req.room_id ? '상담방에 남은 대화가 없어요.' : '상담방 없이 진행된 상담이라 대화 기록이 없어요.'}</p>
          : (
            <>
              {!showAll && msgs.length > 12 && <button onClick={() => setShowAll(true)} className="w-full mb-2 py-2 rounded-control bg-neutral-100 text-caption font-bold text-neutral-700">이전 대화 {msgs.length - 12}개 더 보기</button>}
              <div className="space-y-2.5">
                {visible.map((m) => (
                  <div key={m.id}>
                    <p className="text-micro text-neutral-600"><b className="text-neutral-800">{whoOf(m.sender_id)}</b> · {fmtT(m.created_at)}</p>
                    <p className="text-body text-neutral-900 whitespace-pre-wrap mt-0.5">{lineOf(m)}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        {req.room_id && onOpenRoom && (
          <button onClick={() => onOpenRoom(req.room_id!)} className="mt-3 w-full py-3 rounded-control bg-primary-100 text-primary-800 text-caption font-bold inline-flex items-center justify-center gap-1.5"><MessageCircle size={15} /> 상담방에서 보기</button>
        )}
      </Card>

      {canSee && (
        <button onClick={() => setShowStatus(true)} className="w-full py-3 rounded-control bg-primary-600 text-white text-caption font-bold inline-flex items-center justify-center gap-1.5"><BarChart3 size={15} /> {studentName || '멘티'}님 학습현황 (오답노트·기출·단어)</button>
      )}
      {hasReport && onOpenReport && (
        <button onClick={onOpenReport} className="w-full py-3 rounded-control bg-paper border border-line text-caption font-bold text-primary-800 inline-flex items-center justify-center gap-1.5"><BarChart3 size={15} /> 멘티 학습 리포트</button>
      )}
      {viewer === 'mentor' && req.status === 'done' && (
        <p className="text-micro text-neutral-500 px-1">멘티 학습 리포트는 상담을 마친 뒤 7일까지만 볼 수 있어요.</p>
      )}
    </div>
  );
}
