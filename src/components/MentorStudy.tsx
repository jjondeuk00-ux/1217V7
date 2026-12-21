import { useEffect, useMemo, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Users, Plus, Loader2 } from 'lucide-react';
import { toast } from '@/lib/toast';

// 스터디 모집 — 학생이 함께 공부할 스터디를 올리고, 다른 학생이 참여해 목표 인원을 채운다.
//  (멘토 자동매칭·펀딩 결제는 제거됨: 매칭은 제품 축에서 제외, 결제는 미지원)

interface Study {
  id: string; group_code: string; creator_id: string; title: string;
  subject: string; field: string; description: string;
  target_count: number; status: string; created_at: string;
}
interface Part { study_id: string; user_id: string; }

const SUBJECTS: [string, string][] = [['english', '영어'], ['math', '수학'], ['기타', '기타']];
const subjectLabel = (s: string) => SUBJECTS.find(x => x[0] === s)?.[1] ?? '기타';
const statusLabel = (s: string) => s === 'closed' ? { label: '마감', cls: 'bg-primary-100 text-neutral-600' }
  : s === 'recruiting' ? { label: '모집중', cls: 'bg-primary-100 text-primary-600' }
  : { label: '모집 완료', cls: 'bg-primary-600 text-white' };

export function MentorStudy() {
  const { profile } = useAuth();
  const myId = profile?.id;
  const isMentor = profile?.role === 'mentor';
  const [studies, setStudies] = useState<Study[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string>('');
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: s } = await supabase.from('study_proposals').select('*').order('created_at', { ascending: false });
    const list = (s as Study[]) || [];
    setStudies(list);
    if (list.length) {
      const { data: p } = await supabase.from('study_participants').select('study_id, user_id');
      setParts((p as Part[]) || []);
    } else setParts([]);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const countOf = (sid: string) => parts.filter(p => p.study_id === sid).length;
  const joined = (sid: string) => parts.some(p => p.study_id === sid && p.user_id === myId);

  async function join(st: Study) {
    setBusy(st.id);
    const { error } = await supabase.rpc('study_join', { p_study: st.id });
    if (error) toast(error.message);
    await load(); setBusy('');
  }
  async function leave(st: Study) {
    setBusy(st.id);
    await supabase.from('study_participants').delete().eq('study_id', st.id).eq('user_id', myId);
    await load(); setBusy('');
  }
  async function closeStudy(st: Study) {
    if (!confirm('이 스터디 모집을 마감할까요?')) return;
    setBusy(st.id);
    await supabase.from('study_proposals').update({ status: 'closed' }).eq('id', st.id);
    await load(); setBusy('');
  }

  return (
    <div>
      {/* 헤더 + 올리기 */}
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-caption font-bold text-neutral-900 flex items-center gap-1.5"><Users size={16} className="text-primary-600" /> 스터디 모집</h3>
        {!isMentor && (
          <button onClick={() => setShowForm(v => !v)} className="inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600">
            <Plus size={14} /> 스터디 올리기
          </button>
        )}
      </div>
      <p className="text-micro text-neutral-600 mb-3">함께 공부할 스터디원을 모아요. 원하는 스터디를 올리고 목표 인원을 채우면 시작해요.</p>

      {showForm && <ProposalForm myId={myId!} groupCode={profile?.group_code || ''} onDone={() => { setShowForm(false); load(); }} />}

      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary-600" /></div>
      ) : studies.length === 0 ? (
        <p className="text-caption text-neutral-600 text-center py-8">아직 올라온 스터디가 없어요. 첫 스터디를 모집해 보세요.</p>
      ) : (
        <div className="space-y-2.5">
          {studies.map(st => {
            const cnt = countOf(st.id);
            const pct = Math.min(100, Math.round((cnt / Math.max(1, st.target_count)) * 100));
            const stt = statusLabel(st.status);
            const mine = st.creator_id === myId;
            return (
              <div key={st.id} className="rounded-xl border border-primary-100 bg-paper p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-micro font-bold px-1.5 py-0.5 rounded bg-primary-50 text-neutral-600">{subjectLabel(st.subject)}</span>
                      {st.field && <span className="text-micro text-neutral-600">#{st.field}</span>}
                      <span className={`text-micro font-bold px-1.5 py-0.5 rounded ${stt.cls}`}>{stt.label}</span>
                    </div>
                    <p className="font-bold text-neutral-900 mt-1 truncate">{st.title}</p>
                  </div>
                </div>
                {st.description && <p className="text-caption text-neutral-600 mt-1.5 whitespace-pre-wrap break-words">{st.description}</p>}

                {/* 모집 현황 */}
                <div className="mt-2.5">
                  <div className="flex items-center justify-between text-micro mb-1">
                    <span className="text-neutral-600 font-semibold">{cnt} / {st.target_count}명</span>
                    {cnt >= st.target_count && st.status !== 'closed' && <span className="text-primary-600 font-semibold">목표 인원 달성</span>}
                  </div>
                  <div className="h-2 rounded-full bg-primary-100 overflow-hidden">
                    <div className="h-full bg-primary-400 rounded-full transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                {/* 액션 */}
                <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                  {!isMentor && st.status !== 'closed' && (
                    joined(st.id)
                      ? <button onClick={() => leave(st)} disabled={busy === st.id} className="text-micro font-bold text-neutral-600 border border-primary-100 rounded-lg px-3 py-1.5 disabled:opacity-50">참여 취소</button>
                      : <button onClick={() => join(st)} disabled={busy === st.id} className="inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 hover:bg-primary-600 disabled:opacity-50"><Users size={13} /> 참여하기</button>
                  )}
                  {mine && st.status !== 'closed' && (
                    <button onClick={() => closeStudy(st)} disabled={busy === st.id} className="text-micro text-neutral-600 ml-auto disabled:opacity-50">마감</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProposalForm({ myId, groupCode, onDone }: { myId: string; groupCode: string; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('english');
  const [field, setField] = useState('');
  const [description, setDescription] = useState('');
  const [target, setTarget] = useState(3);
  const [saving, setSaving] = useState(false);

  const canSave = useMemo(() => title.trim().length > 0 && target >= 2, [title, target]);

  async function submit() {
    if (!canSave || saving) return;
    setSaving(true);
    const { data, error } = await supabase.from('study_proposals').insert({
      group_code: groupCode, creator_id: myId, title: title.trim(), subject,
      field: field.trim(), description: description.trim(), target_count: Math.max(2, target),
    }).select('id').single();
    if (error) { toast(error.message); setSaving(false); return; }
    // 모집자는 자동으로 첫 참여자
    if (data?.id) await supabase.from('study_participants').insert({ study_id: data.id, user_id: myId });
    setSaving(false); onDone();
  }

  return (
    <div className="rounded-xl border border-primary-200 bg-primary-50 p-3 mb-3 space-y-2">
      <input aria-label="스터디 제목" value={title} onChange={e => setTitle(e.target.value)} placeholder="스터디 제목 (예: 편입 독해 집중반)" className="w-full text-caption border border-primary-100 rounded-lg px-3 py-2 outline-none focus:border-primary-400" />
      <div className="flex gap-2">
        <select aria-label="분야" value={subject} onChange={e => setSubject(e.target.value)} className="text-caption border border-primary-100 rounded-lg px-2 py-2 bg-paper outline-none focus:border-primary-400">
          {SUBJECTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input aria-label="세부 분야" value={field} onChange={e => setField(e.target.value)} placeholder="세부 분야 (문법·독해 등)" className="flex-1 min-w-0 text-caption border border-primary-100 rounded-lg px-3 py-2 outline-none focus:border-primary-400" />
      </div>
      <textarea aria-label="스터디 설명" value={description} onChange={e => setDescription(e.target.value)} placeholder="어떤 스터디인지, 어떻게 진행할지 설명해 주세요." rows={3} className="w-full text-caption border border-primary-100 rounded-lg px-3 py-2 outline-none focus:border-primary-400 resize-none" />
      <label className="block text-micro text-neutral-600 font-semibold">목표 인원
        <input type="number" min={2} value={target} onChange={e => setTarget(parseInt(e.target.value) || 0)} className="w-full mt-1 text-caption border border-primary-100 rounded-lg px-3 py-2 outline-none focus:border-primary-400" />
      </label>
      <div className="flex justify-end gap-2 pt-0.5">
        <button onClick={onDone} className="text-micro text-neutral-600 px-2">취소</button>
        <button onClick={submit} disabled={!canSave || saving} className="inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 rounded-lg px-4 py-1.5 hover:bg-primary-600 disabled:opacity-50">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} 올리기
        </button>
      </div>
    </div>
  );
}
