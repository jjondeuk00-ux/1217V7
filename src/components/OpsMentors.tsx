import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Search, FileText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { EmptyState } from '@/components/EmptyState';
import { LoadingCards } from '@/components/LoadingCards';
import { Avatar, Card, Row, ScreenHeader, loadMentorCards } from '@/components/ConsultShared';
import { useConsultHistory, ConsultHistoryRows, ConsultHistoryDetail, dateLabel, type HistReq } from '@/components/ConsultHistory';

// 운영진 도구 > 가입한 멘토
// 운영진은 profiles·mentor_verifications·consult_requests·market_items 를 모두 읽을 수 있어요
// (operator_read_all 20261207120000 · mentor_verifications_own_read · consult_req_operator_read · market items: operator read).
// 목록 = 멘토 계정(profiles.role = 'mentor') + 멘토 인증을 신청한 계정.

type VState = 'approved' | 'pending' | 'rejected' | 'none';
type MentorRow = {
  id: string; name: string | null; school: string | null; department: string | null;
  is_operator: boolean | null; consult_open: boolean | null; created_at: string | null; role: string | null;
  mentor_intro: string | null; mentor_topics: string[] | null; mentor_style_tags: string[] | null; mentor_available: string | null;
  study_months: number | null; base_level: string | null;
};
type Verif = { mentor_id: string; status: string; school_dept: string | null; admit_year: number | null; admission_type: string | null; prev_school_type: string | null; doc_path: string | null; reject_reason: string | null; created_at: string; reviewed_at: string | null };
type Item = MentorRow & { v: VState; verif: Verif | null; consults: number; consultsDone: number; items: number; itemsOnSale: number };

const PCOLS = 'id, name, school, department, is_operator, consult_open, created_at, role, mentor_intro, mentor_topics, mentor_style_tags, mentor_available, study_months, base_level';
const V_LABEL: Record<VState, string> = { approved: '인증 완료', pending: '확인 대기', rejected: '보완 요청', none: '미인증' };
function VChip({ v }: { v: VState }) {
  const c = v === 'approved' ? 'bg-success-soft text-success' : v === 'pending' ? 'bg-primary-100 text-primary-700' : v === 'rejected' ? 'bg-danger-soft text-danger' : 'bg-neutral-100 text-neutral-600';
  return <span className={`shrink-0 inline-block text-micro font-bold rounded-lg px-2 py-1 ${c}`}>{V_LABEL[v]}</span>;
}
const schoolLine = (m: Pick<Item, 'school' | 'department' | 'verif'>) => [m.school, m.department].filter((x) => x && x.trim()).join(' ') || m.verif?.school_dept || '';

export function OpsMentors({ onBack, onVerify }: { onBack: () => void; onVerify: () => void }) {
  const [list, setList] = useState<Item[] | null>(null);
  const [err, setErr] = useState(false);
  const [q, setQ] = useState('');
  const [f, setF] = useState<VState | 'all'>('all');
  const [open, setOpen] = useState<Item | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [mp, vr, cr, mi] = await Promise.all([
        supabase.from('profiles').select(PCOLS).eq('role', 'mentor'),
        supabase.from('mentor_verifications').select('mentor_id, status, school_dept, admit_year, admission_type, prev_school_type, doc_path, reject_reason, created_at, reviewed_at').order('created_at', { ascending: false }),
        supabase.from('consult_requests').select('chosen_mentor_id, status'),
        supabase.from('market_items').select('seller_id, status'),
      ]);
      if (!alive) return;
      if (mp.error) { setErr(true); setList([]); return; }
      const mentors = ((mp.data as MentorRow[]) || []).filter((p) => p && p.role === 'mentor');
      const verifs = (vr.error ? [] : (vr.data as Verif[]) || []);
      const latest = new Map<string, Verif>();
      for (const v of verifs) if (v?.mentor_id && !latest.has(v.mentor_id)) latest.set(v.mentor_id, v);
      // 인증만 신청하고 아직 멘토 계정이 아닌 사람도 목록에 넣어요
      const extra = [...latest.keys()].filter((id) => !mentors.some((m) => m.id === id));
      if (extra.length) {
        const { data } = await supabase.from('profiles').select(PCOLS).in('id', extra);
        for (const p of (data as MentorRow[]) || []) if (p?.id && extra.includes(p.id)) mentors.push(p);
      }
      const reqs = (cr.error ? [] : (cr.data as { chosen_mentor_id: string | null; status: string }[]) || []);
      const items = (mi.error ? [] : (mi.data as { seller_id: string; status: string }[]) || []);
      const rows: Item[] = mentors.map((m) => {
        const v = latest.get(m.id) || null;
        const st: VState = v ? (v.status === 'approved' || v.status === 'pending' || v.status === 'rejected' ? v.status : 'none') : 'none';
        const mine = reqs.filter((r) => r.chosen_mentor_id === m.id);
        const mi2 = items.filter((x) => x.seller_id === m.id);
        return { ...m, v: st, verif: v, consults: mine.length, consultsDone: mine.filter((r) => r.status === 'done').length, items: mi2.length, itemsOnSale: mi2.filter((x) => x.status === 'on_sale').length };
      });
      rows.sort((a, b) => (a.v === 'pending' ? 0 : 1) - (b.v === 'pending' ? 0 : 1) || new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
      if (alive) setList(rows);
    })();
    return () => { alive = false; };
  }, []);

  const counts = useMemo(() => {
    const c: Record<VState, number> = { approved: 0, pending: 0, rejected: 0, none: 0 };
    for (const m of list || []) c[m.v]++;
    return c;
  }, [list]);
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (list || []).filter((m) => (f === 'all' || m.v === f) && (!k || `${m.name || ''} ${schoolLine(m)}`.toLowerCase().includes(k)));
  }, [list, q, f]);

  if (open) return <MentorAdminDetail m={open} onBack={() => setOpen(null)} onVerify={onVerify} />;

  const chips: [VState | 'all', string, number][] = [['all', '전체', list?.length || 0], ['approved', '인증 완료', counts.approved], ['pending', '확인 대기', counts.pending], ['rejected', '보완 요청', counts.rejected], ['none', '미인증', counts.none]];
  return (
    <div>
      <ScreenHeader title="가입한 멘토" sub={list ? `멘토 ${list.length}명 · 인증 완료 ${counts.approved}명${counts.pending ? ` · 확인 대기 ${counts.pending}명` : ''}` : undefined} onBack={onBack} />
      <label className="flex items-center gap-2 rounded-control bg-paper border border-line px-3.5 h-11 mb-2.5">
        <Search size={16} className="text-neutral-500 shrink-0" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·학교로 찾기" aria-label="멘토 찾기" className="flex-1 min-w-0 bg-transparent text-body text-neutral-900 outline-none" />
      </label>
      <div className="flex gap-1.5 overflow-x-auto mb-3 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {chips.filter(([k, , n]) => k === 'all' || n > 0).map(([k, l, n]) => (
          <button key={k} onClick={() => setF(k)} className={`shrink-0 h-9 px-3 rounded-full text-caption font-bold ${f === k ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-700'}`}>{l} {n}</button>
        ))}
      </div>
      {list === null ? <LoadingCards />
        : err ? <EmptyState title="멘토 목록을 불러오지 못했어요" desc="잠시 후 다시 열어 주세요." />
        : shown.length === 0 ? <EmptyState title={list.length ? '조건에 맞는 멘토가 없어요' : '아직 가입한 멘토가 없어요'} desc={list.length ? '검색어나 필터를 바꿔 보세요.' : '합격자가 멘토로 가입하면 여기에 보여요.'} />
        : (
          <div className="rounded-card bg-paper divide-y divide-line">
            {shown.map((m) => (
              <button key={m.id} onClick={() => setOpen(m)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
                <Avatar name={m.name} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-body font-bold text-neutral-900 truncate">{m.name || '이름 없음'}</span>
                    {m.is_operator && <span className="shrink-0 text-micro font-bold text-neutral-600 bg-neutral-100 rounded-md px-1.5 py-px">운영진</span>}
                  </span>
                  <span className="block text-caption text-neutral-600 truncate mt-0.5">{schoolLine(m) || '학교 정보 없음'}</span>
                  <span className="block text-micro text-neutral-500 truncate mt-0.5">
                    {[m.created_at ? `가입 ${dateLabel(m.created_at)}` : '', `상담 ${m.consults}건`, m.items ? `자료 ${m.items}개` : '', m.consult_open === false ? '상담 받기 꺼짐' : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <VChip v={m.v} />
                <ChevronRight size={16} className="text-neutral-500 shrink-0" />
              </button>
            ))}
          </div>
        )}
    </div>
  );
}

function MentorAdminDetail({ m, onBack, onVerify }: { m: Item; onBack: () => void; onVerify: () => void }) {
  const { rows, names } = useConsultHistory(m.id);
  const [rating, setRating] = useState<{ avg: number; n: number } | null>(null);
  const [hist, setHist] = useState<{ req: HistReq; name: string } | null>(null);
  useEffect(() => {
    let alive = true;
    loadMentorCards([m.id]).then((cs) => { const c = cs[0]; if (alive && c && c.consult_count > 0) setRating({ avg: Number(c.avg_rating) || 0, n: Number(c.consult_count) || 0 }); }).catch(() => {});
    return () => { alive = false; };
  }, [m.id]);

  async function openDoc() {
    if (!m.verif?.doc_path) return;
    const win = window.open('', '_blank');
    const { data } = await supabase.storage.from('note-images').createSignedUrl(m.verif.doc_path, 600);
    if (data?.signedUrl && win) win.location.href = data.signedUrl; else win?.close();
  }

  if (hist) return <ConsultHistoryDetail req={hist.req} viewer="operator" studentName={hist.name} mentorName={m.name || '멘토'} onBack={() => setHist(null)} />;

  const v = m.verif;
  return (
    <div className="space-y-3">
      <ScreenHeader title={m.name || '이름 없음'} sub={[m.created_at ? `가입 ${dateLabel(m.created_at)}` : '', m.is_operator ? '운영진' : ''].filter(Boolean).join(' · ') || undefined} onBack={onBack} />

      <Card>
        <div className="flex items-center gap-2 mb-1">
          <p className="flex-1 text-section font-bold text-neutral-900">합격자 인증</p>
          <VChip v={m.v} />
        </div>
        <Row label="학교·학과" value={schoolLine(m) || '-'} />
        {v?.admit_year ? <Row label="합격 연도" value={`${v.admit_year}학년도`} /> : null}
        {v?.admission_type ? <Row label="전형" value={v.admission_type} /> : null}
        {v?.prev_school_type ? <Row label="이전 학교" value={v.prev_school_type} /> : null}
        {v?.created_at ? <Row label="서류 낸 날" value={dateLabel(v.created_at)} /> : null}
        {v?.reviewed_at ? <Row label="확인한 날" value={dateLabel(v.reviewed_at)} /> : null}
        {m.v === 'rejected' && v?.reject_reason ? <Row label="보완 요청 이유" value={v.reject_reason} tone="red" /> : null}
        {m.v === 'none' && <p className="text-caption text-neutral-600 mt-1">아직 합격 서류를 내지 않았어요. 인증 전에는 상담 요청을 수락할 수 없어요.</p>}
        <div className="flex gap-2 mt-2.5">
          {v?.doc_path && <button onClick={openDoc} className="flex-1 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold inline-flex items-center justify-center gap-1"><FileText size={14} /> 서류 열기</button>}
          {m.v === 'pending' && <button onClick={onVerify} className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold">멘토 인증에서 확인하기</button>}
        </div>
      </Card>

      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">활동</p>
        <Row label="상담 받기" value={m.consult_open === false ? '꺼짐' : '켜짐'} tone={m.consult_open === false ? undefined : 'green'} />
        <Row label="맡은 상담" value={`${m.consults}건${m.consultsDone ? ` (완료 ${m.consultsDone}건)` : ''}`} />
        {rating && <Row label="받은 후기" value={`평균 ${rating.avg.toFixed(1)}점 · ${rating.n}개`} tone="purple" />}
        <Row label="올린 자료" value={m.items ? `${m.items}개 (판매 중 ${m.itemsOnSale}개)` : '없음'} />
      </Card>

      {(m.mentor_intro || (m.mentor_topics && m.mentor_topics.length) || (m.mentor_style_tags && m.mentor_style_tags.length) || m.mentor_available || m.study_months) ? (
        <Card>
          <p className="text-section font-bold text-neutral-900 mb-1.5">멘토 프로필</p>
          {m.mentor_intro && <p className="text-body text-neutral-800 whitespace-pre-wrap mb-2">{m.mentor_intro}</p>}
          {m.mentor_topics && m.mentor_topics.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">{m.mentor_topics.map((t) => <span key={t} className="text-micro font-bold text-primary-700 bg-primary-100 rounded-full px-2.5 py-1">{t}</span>)}</div>
          )}
          {m.mentor_style_tags && m.mentor_style_tags.length > 0 && <Row label="상담 스타일" value={m.mentor_style_tags.join(', ')} />}
          {m.mentor_available && <Row label="가능한 시간" value={m.mentor_available} />}
          {m.study_months ? <Row label="수험 기간" value={`${m.study_months}개월`} /> : null}
          {m.base_level ? <Row label="시작할 때 실력" value={m.base_level} /> : null}
        </Card>
      ) : null}

      <Card>
        <p className="text-section font-bold text-neutral-900 mb-1">상담 내역 {rows && <span className="text-neutral-500 font-medium">{rows.length}</span>}</p>
        {rows === null ? <p className="text-caption text-neutral-600 py-2">불러오는 중이에요</p>
          : rows.length === 0 ? <p className="text-caption text-neutral-600 py-2">아직 맡은 상담이 없어요.</p>
          : <ConsultHistoryRows rows={rows} names={names} onOpen={(r) => setHist({ req: r, name: (r.student_id && names[r.student_id]) || '멘티' })} />}
      </Card>
    </div>
  );
}
