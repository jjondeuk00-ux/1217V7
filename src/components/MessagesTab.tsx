import { useEffect, useRef, useState, useCallback, type ChangeEvent, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types';
import { Send, Users, Plus, Pencil, Check, X as XIcon, Paperclip, FileText, Flag, ChevronLeft } from 'lucide-react';
import { Reactions, type Rx } from '@/components/Reactions';
import { ReportSheet, type ReportTarget } from '@/components/ReportSheet';
import { PushToggle } from '@/components/PushToggle';
import { uploadNoteImage, signedUrl } from '@/lib/storage';
import { ConsultRoom } from '@/components/ConsultRoom';
import { CONSULT_MARK } from '@/components/ConsultShared';
import { LoadingCards } from '@/components/LoadingCards';

export interface Msg {
  id: string;
  sender_id: string;
  recipient_id: string | null;
  room_student_id: string | null;
  room_id: string | null;
  body: string;
  created_at: string;
}
interface Room { id: string; name: string | null; kind?: string | null; }
interface Noti { id: string; type: string; message: string; post_id: string | null; read: boolean; created_at: string; }
export interface NotiTarget { type: string; postId: string | null; message?: string; }

type Open =
  | { kind: 'student'; id: string; title: string }   // 멘토 → 학생 방
  | { kind: 'mentors'; id: string; title: string }   // 멘티 → 멘토 단톡방
  | { kind: 'group'; id: string; title: string; roomName: string }    // 단체채팅 방
  | { kind: 'consult'; id: string; title: string };   // 멘토 상담방(멘티·멘토·운영진 3자)

// 방 식별 키: 'student:<room_student_id>' 또는 'group:<chat_rooms.id>' — 읽음 커서(chat_reads)에 사용
function roomKeyOf(o: Open): string {
  return o.kind === 'group' || o.kind === 'consult' ? `group:${o.id}` : `student:${o.id}`;
}

function fmt(ts: string) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ── 첨부(사진/파일) 인코딩 ─────────────────────────────────────────
// messages 테이블에 컬럼을 못 늘리는 상황이라, 본문 끝에 보이지 않는 마커()로
// 첨부를 실어 보낸다.  형식:  <보이는 라벨/캡션><kind>|<storage path>|<enc(name)>
const ATT_MARK = '';
type Att = { kind: 'img' | 'file'; path: string; name: string };
function encodeAtt(a: Att, caption: string): string {
  const label = caption || (a.kind === 'img' ? '📷 사진' : `📎 ${a.name}`);
  return `${label}${ATT_MARK}${a.kind}|${a.path}|${encodeURIComponent(a.name)}`;
}
function parseAtt(body: string): { text: string; att: Att | null } {
  const i = body.indexOf(ATT_MARK);
  if (i < 0) return { text: body, att: null };
  const text = body.slice(0, i);
  const [kind, path, encName] = body.slice(i + ATT_MARK.length).split('|');
  if ((kind !== 'img' && kind !== 'file') || !path) return { text: body, att: null };
  return { text, att: { kind, path, name: decodeURIComponent(encName || '') } };
}
// 첨부가 자동 라벨(캡션 없이 보낸 경우)이면 이미지/파일 위에 텍스트를 또 그리지 않는다.
function attTextVisible(text: string, att: Att | null): boolean {
  if (!att) return !!text;
  return !!text && text !== '📷 사진' && text !== `📎 ${att.name}`;
}

// 방 목록 미리보기: 첨부 마커·상담 마커 뒤 데이터는 숨긴다.
export function previewOf(body: string): string {
  const t = parseAtt(body).text;
  const i = t.indexOf(CONSULT_MARK);
  return i < 0 ? t : t.slice(0, i);
}

function ChatImage({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let ok = true; signedUrl(path).then(u => { if (ok) setUrl(u); }); return () => { ok = false; }; }, [path]);
  if (!url) return <div className="w-40 h-40 rounded-xl bg-black/10 animate-pulse" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block">
      <img src={url} alt="첨부 이미지" className="max-w-[220px] max-h-[280px] rounded-xl object-cover" />
    </a>
  );
}
function FileChip({ path, name, mine }: { path: string; name: string; mine: boolean }) {
  return (
    <button
      onClick={async () => { const u = await signedUrl(path); if (u) window.open(u, '_blank'); }}
      className={`flex items-center gap-2 px-3 py-2 rounded-xl ${mine ? 'bg-paper/15 text-white' : 'bg-paper text-neutral-800'}`}
    >
      <FileText size={16} className="shrink-0" />
      <span className="text-caption truncate max-w-[160px]">{name || '파일'}</span>
    </button>
  );
}
function MsgContent({ body, mine }: { body: string; mine: boolean }) {
  const { text, att } = parseAtt(body);
  return (
    <div className="flex flex-col gap-1.5">
      {att?.kind === 'img' && <ChatImage path={att.path} />}
      {att?.kind === 'file' && <FileChip path={att.path} name={att.name} mine={mine} />}
      {attTextVisible(text, att) && <span className="whitespace-pre-wrap break-words">{text}</span>}
    </div>
  );
}

export function MessagesTab({ onNavigate }: { onNavigate?: (t: NotiTarget) => void } = {}) {
  const { profile } = useAuth();
  const myId = profile?.id;
  const isMentor = profile?.role === 'mentor';

  const [cat, setCat] = useState<'dm' | 'comment'>('dm');
  const [members, setMembers] = useState<Profile[]>([]);
  const [allMsgs, setAllMsgs] = useState<Msg[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [loading, setLoading] = useState(true);
  // 내가 각 방을 마지막으로 읽은 시각 (room_key → ISO). 방 목록의 '내 안읽음' 배지 계산용.
  const [myReads, setMyReads] = useState<Record<string, string>>({});
  const [readsVersion, setReadsVersion] = useState(0); // chat_reads 변경 시 증가 → 대화창의 '안읽은 인원수' 재조회 트리거

  // 단체채팅 만들기 패널 (멘토)
  const [composing, setComposing] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [selStudents, setSelStudents] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState('');

  const loadMembers = useCallback(async () => {
    if (!profile?.group_code) return;
    const { data } = await supabase.from('profiles').select('*').eq('group_code', profile.group_code);
    setMembers((data || []) as Profile[]);
  }, [profile?.group_code]);

  const loadMsgs = useCallback(async () => {
    if (!myId) return;
    // 최근 500개만 (전체 로드 → 느림). 최신순으로 받아 오름차순으로 뒤집어 사용.
    const { data } = await supabase
      .from('messages')
      .select('id, sender_id, recipient_id, room_student_id, room_id, body, created_at')
      .order('created_at', { ascending: false })
      .limit(500);
    setAllMsgs(((data || []) as Msg[]).reverse());
    setLoading(false);
  }, [myId]);

  const loadRooms = useCallback(async () => {
    const r1 = await supabase.from('chat_rooms').select('id, name, kind').order('created_at', { ascending: true });
    if (!r1.error) { setRooms((r1.data || []) as Room[]); return; }
    const { data } = await supabase.from('chat_rooms').select('id, name').order('created_at', { ascending: true });
    setRooms((data || []) as Room[]);
  }, []);

  const loadReads = useCallback(async () => {
    if (!myId) return;
    const { data } = await supabase.from('chat_reads').select('room_key, last_read_at').eq('user_id', myId);
    const map: Record<string, string> = {};
    (data || []).forEach(r => { map[r.room_key as string] = r.last_read_at as string; });
    setMyReads(map);
  }, [myId]);

  const [notis, setNotis] = useState<Noti[]>([]);
  const loadNotis = useCallback(async () => {
    if (!myId) return;
    const { data } = await supabase
      .from('notifications')
      .select('id, type, message, post_id, read, created_at')
      .in('type', ['note_comment', 'comment'])
      .order('created_at', { ascending: false })
      .limit(100);
    setNotis((data || []) as Noti[]);
  }, [myId]);

  useEffect(() => { loadMembers(); loadMsgs(); loadRooms(); loadReads(); loadNotis(); }, [loadMembers, loadMsgs, loadRooms, loadReads, loadNotis]);

  // 방을 열면(그리고 그 방에 새 메시지가 뜨면) 즉시 낙관적으로 읽음 커서를 현재시각으로 →
  // chat_reads 실시간 이벤트가 안 와도 안읽음 뱃지가 바로 사라진다.
  useEffect(() => {
    if (!open || !myId) return;
    setMyReads(prev => ({ ...prev, [roomKeyOf(open)]: new Date().toISOString() }));
  }, [open, myId, allMsgs.length]);

  useEffect(() => {
    if (!myId) return;
    const ch = supabase
      .channel(`chat-${myId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => loadMsgs())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_members' }, () => loadRooms())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reads' }, () => { loadReads(); setReadsVersion(v => v + 1); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => loadNotis())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [myId, loadMsgs, loadRooms, loadReads, loadNotis]);

  const nameOf = (id: string) => members.find(m => m.id === id)?.name || (id === myId ? '나' : '상대');
  const mentors = members.filter(m => m.role === 'mentor');
  const students = members.filter(m => m.role === 'student');
  const studentRoomMsgs = (sid: string) => allMsgs.filter(m => m.room_student_id === sid && !m.room_id);
  const groupRoomMsgs = (rid: string) => allMsgs.filter(m => m.room_id === rid);
  const lastOf = (list: Msg[]) => (list.length ? list[list.length - 1] : null);
  const consultRooms = rooms.filter(r => r.kind === 'consult');
  const groupRooms = rooms.filter(r => r.kind !== 'consult');
  // 방 목록에 뜨는 '내가 아직 안 읽은 메시지 수' (내 읽음 커서 기준)
  const myUnread = (list: Msg[], roomKey: string) => {
    const cursor = myReads[roomKey];
    return list.filter(m => m.sender_id !== myId && (!cursor || m.created_at > cursor)).length;
  };

  if (loading) return <LoadingCards />;

  const dmUnread = allMsgs.filter(m => {
    if (m.sender_id === myId) return false;
    const rk = m.room_id ? `group:${m.room_id}` : `student:${m.room_student_id}`;
    const cursor = myReads[rk];
    return !cursor || m.created_at > cursor;
  }).length;
  const commentUnread = notis.filter(n => !n.read).length;

  const CatBar = (
    <div className="flex gap-1 p-1 mt-4 mb-4 rounded-control bg-primary-200">
      {([['dm', '채팅', dmUnread], ['comment', '댓글', commentUnread]] as ['dm' | 'comment', string, number][]).map(([c, label, un]) => (
        <button
          key={c}
          onClick={() => { setCat(c); if (c === 'comment') setOpen(null); }}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 text-caption font-bold py-2 rounded-control transition-colors ${
            cat === c ? 'bg-paper text-primary-800' : 'bg-transparent text-neutral-600'
          }`}
        >
          {label}
          {un > 0 && <span className={`text-micro font-bold rounded-lg px-2 py-0.5 min-w-[20px] text-center ${cat === c ? 'bg-primary-100 text-primary-600' : 'bg-danger text-white'}`}>{un}</span>}
        </button>
      ))}
    </div>
  );

  // 💌 댓글
  if (cat === 'comment') {
    async function openComment(n: Noti) {
      if (!n.read) { await supabase.from('notifications').update({ read: true }).eq('id', n.id); loadNotis(); }
      if (n.post_id && onNavigate) onNavigate({ type: n.type, postId: n.post_id });
    }
    return (
      <div>
        {CatBar}
        {notis.length === 0 ? (
          <p className="text-caption text-neutral-500 py-8 text-center">아직 달린 댓글이 없어요.</p>
        ) : (
          <div className="rounded-card overflow-hidden bg-paper divide-y divide-line">
            {notis.map(n => (
              <button
                key={n.id}
                onClick={() => openComment(n)}
                className="block w-full text-left px-4 py-3.5 hover:bg-neutral-100 transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-0.5 shrink-0">{n.type === 'note_comment' ? '오답노트' : '게시판'}</span>
                  {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-danger shrink-0" />}
                </div>
                <p className="text-caption text-neutral-600 leading-snug whitespace-pre-wrap mt-1.5">{n.message}</p>
                <p className="text-micro text-neutral-500 mt-1">{fmt(n.created_at)}{n.post_id ? ' · 눌러서 이동' : ''}</p>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 상담방(3자)은 약속·구글미트·학습 리포트가 붙은 전용 화면으로 연다.
  if (open && open.kind === 'consult') {
    return (
      <div>
        {CatBar}
        <ConsultRoom roomId={open.id} onBack={() => setOpen(null)} />
      </div>
    );
  }

  // 💬 대화 화면
  if (open) {
    const msgs = open.kind === 'group' ? groupRoomMsgs(open.id) : studentRoomMsgs(open.id);
    return (
      <div>
        {CatBar}
        <Conversation
          title={open.title}
          myId={myId!}
          msgs={msgs}
          nameOf={nameOf}
          toId={open.kind === 'student' ? open.id : undefined}
          roomId={open.kind === 'group' ? open.id : undefined}
          roomKey={roomKeyOf(open)}
          readsVersion={readsVersion}
          onBack={() => setOpen(null)}
          onSent={loadMsgs}
          canRename={isMentor && open.kind === 'group'}
          roomName={open.kind === 'group' ? open.roomName : undefined}
          onRenamed={newName => {
            setRooms(prev => prev.map(r => r.id === open.id ? { ...r, name: newName } : r));
            setOpen(prev => (prev && prev.kind === 'group') ? { ...prev, title: newName, roomName: newName } : prev);
          }}
        />
      </div>
    );
  }

  // 멘토 상담방(3자) 목록 — 학생·멘토 공통
  const ConsultSection = consultRooms.length > 0 ? (
    <div className="mb-4">
      <SectionLabel icon="" text="멘토 상담방" count={consultRooms.length} />
      <div className="rounded-card overflow-hidden bg-paper divide-y divide-line">
        {consultRooms.map(r => (
          <RoomRow
            key={r.id}
            title={r.name || '상담방'}
            icon={(r.name || '상').replace(/^상담\s*·\s*/, '').slice(0, 1) || '상'}
            last={lastOf(groupRoomMsgs(r.id))}
            un={myUnread(groupRoomMsgs(r.id), `group:${r.id}`)}
            nameOf={nameOf} myId={myId!}
            onClick={() => setOpen({ kind: 'consult', id: r.id, title: r.name || '상담방' })}
          />
        ))}
      </div>
    </div>
  ) : null;

  // 💬 멘티: 멘토 단톡방 + 참여 중인 단체채팅
  if (!isMentor) {
    if (mentors.length === 0 && rooms.length === 0) {
      return <div>{CatBar}<PushToggle /><p className="text-caption text-neutral-500 py-8 text-center">아직 대화방이 없어요. 멘토 상담이 매칭되면 상담방이 생겨요.</p></div>;
    }
    return (
      <div>
        {CatBar}
        <PushToggle />
        {ConsultSection}
        {mentors.length > 0 && <SectionLabel icon="" text="그룹 멘토방" count={1} />}
        {mentors.length > 0 ? (
          <div className="mb-4">
            <div className="rounded-card overflow-hidden bg-paper divide-y divide-line">
              <RoomRow
                title={`그룹 멘토방 · ${mentors.map(m => m.name || '멘토').join(', ')}`}
                icon="멘"
                last={lastOf(studentRoomMsgs(myId!))}
                un={myUnread(studentRoomMsgs(myId!), `student:${myId}`)}
                nameOf={nameOf} myId={myId!}
                onClick={() => setOpen({ kind: 'mentors', id: myId!, title: '그룹 멘토방' })}
              />
            </div>
            <p className="text-micro text-neutral-500 px-1 mt-2">그룹 담당 멘토만 볼 수 있고 다른 학생에게는 보이지 않아요.</p>
          </div>
        ) : null}

        <SectionLabel icon="" text="단체채팅" count={groupRooms.length} />
        {groupRooms.length === 0 ? (
          <p className="text-micro text-neutral-500 px-1">참여 중인 단체채팅이 없어요.</p>
        ) : (
          <div className="rounded-card overflow-hidden bg-paper divide-y divide-line">
            {groupRooms.map(r => (
              <RoomRow
                key={r.id}
                title={r.name || '단체채팅'}
                icon={(r.name || '단').slice(0, 1)}
                last={lastOf(groupRoomMsgs(r.id))}
                un={myUnread(groupRoomMsgs(r.id), `group:${r.id}`)}
                nameOf={nameOf} myId={myId!}
                onClick={() => setOpen({ kind: 'group', id: r.id, title: r.name || '단체채팅', roomName: r.name || '' })}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // 💬 멘토: 학생 방 + 단체채팅 + 만들기
  return (
    <div>
      {CatBar}

      <PushToggle />

      {ConsultSection}

      {composing ? (
        <div className="rounded-card bg-paper p-4 mb-4">
          <p className="text-caption font-bold text-neutral-600 mb-2">단체채팅 만들기 · 학생을 골라 주세요</p>
          <input aria-label="방 이름"
            value={roomName} onChange={e => setRoomName(e.target.value)}
            placeholder="방 이름 (예: 3월 모의고사반)"
            className="w-full border border-transparent rounded-control px-3.5 py-2.5 text-caption outline-none focus:border-primary-400 bg-neutral-100 mb-2"
          />
          <div className="flex items-center justify-between mb-1">
            <span className="text-micro text-neutral-500">{selStudents.size}명 선택</span>
            <button
              onClick={() => setSelStudents(prev => prev.size === students.length ? new Set() : new Set(students.map(s => s.id)))}
              className="text-caption font-bold text-primary-600"
            >전체 선택</button>
          </div>
          <div className="max-h-60 overflow-y-auto rounded-control bg-neutral-100">
            {students.length === 0 && <p className="text-micro text-neutral-500 p-3 text-center">아직 학생이 없어요.</p>}
            {/* 같은 스터디그룹 코드끼리 폴더로 묶어서, 폴더 체크로 한 번에 전원 선택 */}
            {Object.entries(students.reduce((acc, s) => { (acc[s.group_code] ||= []).push(s); return acc; }, {} as Record<string, Profile[]>)).map(([code, list]) => {
              const allSel = list.every(s => selStudents.has(s.id));
              const someSel = list.some(s => selStudents.has(s.id));
              return (
                <div key={code} className="border-b border-line last:border-0">
                  <label className="flex items-center gap-2 px-3 py-2 text-caption bg-primary-100 cursor-pointer select-none sticky top-0">
                    <input
                      type="checkbox"
                      checked={allSel}
                      ref={el => { if (el) el.indeterminate = !allSel && someSel; }}
                      onChange={() => setSelStudents(prev => { const n = new Set(prev); list.forEach(s => allSel ? n.delete(s.id) : n.add(s.id)); return n; })}
                      className="w-4 h-4 accent-primary-600"
                    />
                    <span className="font-bold text-neutral-800">{code} <span className="text-micro font-semibold text-neutral-500">({list.length}명)</span></span>
                  </label>
                  {list.map(s => (
                    <label key={s.id} className="flex items-center gap-2 pl-8 pr-3 py-2 text-caption border-t border-line cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={selStudents.has(s.id)}
                        onChange={() => setSelStudents(prev => { const n = new Set(prev); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n; })}
                        className="w-4 h-4 accent-primary-600"
                      />
                      <span className="font-semibold text-neutral-800">{s.name || '이름없음'}</span>
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
          {createErr && <p className="text-micro text-danger mt-1">{createErr}</p>}
          <div className="flex gap-2 mt-2">
            <button
              disabled={creating || selStudents.size === 0}
              onClick={async () => {
                setCreating(true); setCreateErr('');
                const { data, error } = await supabase.functions.invoke('create-chat-room', {
                  body: { name: roomName.trim(), member_ids: [...selStudents] },
                });
                setCreating(false);
                if (error || !data?.ok) {
                  let m = '방을 만들지 못했어요.';
                  try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) m = j.error; } } catch { /* keep */ }
                  setCreateErr(m); return;
                }
                setComposing(false); setRoomName(''); setSelStudents(new Set());
                await loadRooms();
                setOpen({ kind: 'group', id: data.room_id, title: data.name, roomName: data.name });
              }}
              className="inline-flex items-center gap-1 text-caption font-bold text-white bg-primary-600 rounded-control px-4 py-2.5 disabled:opacity-50"
            >
              <Users size={14} /> {creating ? '만드는 중…' : '단체채팅 만들기'}
            </button>
            <button onClick={() => { setComposing(false); setCreateErr(''); }} className="text-caption font-bold text-neutral-600 px-2">취소</button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => { setComposing(true); setSelStudents(new Set()); setRoomName(''); }}
          className="inline-flex items-center gap-1 text-caption font-bold text-primary-800 bg-primary-100 rounded-control px-4 py-2.5 mb-4"
        >
          <Plus size={14} /> 단체채팅 만들기
        </button>
      )}

      {(students.length === 0 && groupRooms.length === 0) ? (
        <p className="text-caption text-neutral-500 py-8 text-center">아직 같은 그룹에 학생이 없어요.</p>
      ) : (
        <>
          <SectionLabel icon="" text="단체채팅" count={groupRooms.length} />
          {groupRooms.length === 0 ? (
            <p className="text-micro text-neutral-500 px-1 pb-3">아직 단체채팅이 없어요. 위 버튼으로 만들어 보세요.</p>
          ) : (
            <div className="rounded-card overflow-hidden bg-paper divide-y divide-line mb-4">
              {groupRooms.map(r => (
                <RoomRow
                  key={r.id}
                  title={r.name || '단체채팅'}
                  icon={(r.name || '단').slice(0, 1)}
                  last={lastOf(groupRoomMsgs(r.id))}
                  un={myUnread(groupRoomMsgs(r.id), `group:${r.id}`)}
                  nameOf={nameOf} myId={myId!}
                  onClick={() => setOpen({ kind: 'group', id: r.id, title: r.name || '단체채팅', roomName: r.name || '' })}
                />
              ))}
            </div>
          )}

          <SectionLabel icon="" text="개인 톡방" count={students.length} />
          <div className="rounded-card overflow-hidden bg-paper divide-y divide-line">
            {students
              .slice()
              .sort((a, b) => (lastOf(studentRoomMsgs(b.id))?.created_at || '').localeCompare(lastOf(studentRoomMsgs(a.id))?.created_at || ''))
              .map(s => (
                <RoomRow
                  key={s.id}
                  title={s.name || '이름없음'}
                  icon={(s.name || '?').slice(0, 1)}
                  last={lastOf(studentRoomMsgs(s.id))}
                  un={myUnread(studentRoomMsgs(s.id), `student:${s.id}`)}
                  nameOf={nameOf} myId={myId!}
                  onClick={() => setOpen({ kind: 'student', id: s.id, title: `${s.name || '학생'} · 개인 톡방` })}
                />
              ))}
          </div>
        </>
      )}
    </div>
  );
}

function SectionLabel({ icon, text, count }: { icon: string; text: string; count: number }) {
  return (
    <div className="flex items-center gap-1.5 px-1 mb-2 mt-1">
      {icon && <span className="text-caption">{icon}</span>}
      <span className="text-caption font-bold text-neutral-800">{text}</span>
      <span className="text-caption text-neutral-500">{count}</span>
    </div>
  );
}

function RoomRow({
  title, icon, last, un, nameOf, myId, onClick,
}: {
  title: string; icon: string; last: Msg | null; un: number;
  nameOf: (id: string) => string; myId: string; onClick: () => void;
}) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-neutral-100 transition-colors text-left">
      <div className="w-11 h-11 rounded-full bg-primary-100 text-primary-600 text-body flex items-center justify-center font-bold shrink-0">{icon}</div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-bold text-neutral-900 truncate">{title}</span>
          {last && <span className="text-micro text-neutral-500 shrink-0">{fmt(last.created_at)}</span>}
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5">
          <span className="text-caption text-neutral-600 truncate">{last ? (last.sender_id === myId ? '나: ' : `${nameOf(last.sender_id)}: `) + previewOf(last.body) : '대화를 시작해 보세요'}</span>
          {un > 0 && <span className="shrink-0 text-micro font-bold text-white bg-danger rounded-full px-1.5 h-5 min-w-5 inline-flex items-center justify-center">{un}</span>}
        </div>
      </div>
    </button>
  );
}

export function Conversation({
  title, toId, roomId, roomKey, readsVersion, myId, msgs, nameOf, onBack, onSent,
  canRename, roomName, onRenamed, subtitle, top, actions, renderSpecial, avatarOf,
}: {
  title: string;
  subtitle?: ReactNode;                 // 제목 아래 한 줄 (예: 3명 · 멘토 · 운영진 · 나)
  top?: ReactNode;                      // 메시지 목록 맨 위 고정 영역 (예: 학습 리포트 카드)
  actions?: (api: { openFile: () => void }) => ReactNode;  // 입력창 위 빠른 버튼 줄
  renderSpecial?: (m: Msg, mine: boolean) => ReactNode | null; // 특수 메시지(약속 카드 등) 전체 렌더
  avatarOf?: (senderId: string) => ReactNode; // 상대 말풍선 왼쪽 동그라미
  toId?: string;
  roomId?: string;
  roomKey: string;
  readsVersion: number;
  myId: string;
  msgs: Msg[];
  nameOf: (id: string) => string;
  onBack?: () => void;
  onSent: () => void;
  canRename?: boolean;
  roomName?: string;
  onRenamed?: (newName: string) => void;
}) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [report, setReport] = useState<ReportTarget | null>(null);
  // 낙관적 전송: 서버 왕복을 기다리지 않고 즉시 말풍선을 띄운다. 실제 메시지가 도착하면 걷어낸다.
  const [pending, setPending] = useState<Msg[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // 메시지별 '나(발신자) 제외 아직 안 읽은 인원 수' — 카톡처럼 방 인원수 기준
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  // 말풍선 반응을 개별 쿼리(N+1) 대신 한 번에 배치 로딩 → 채팅 로딩 속도 개선
  const [msgReactions, setMsgReactions] = useState<Map<string, Rx[]>>(new Map());
  useEffect(() => {
    const ids = msgs.map(m => m.id);
    if (!ids.length) { setMsgReactions(new Map()); return; }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('reactions')
        .select('id, user_id, emoji, target_id')
        .eq('target_type', 'message')
        .in('target_id', ids);
      if (cancelled) return;
      const map = new Map<string, Rx[]>();
      (data || []).forEach((r: { id: string; user_id: string; emoji: string; target_id: string }) => {
        const arr = map.get(r.target_id) || [];
        arr.push({ id: r.id, user_id: r.user_id, emoji: r.emoji });
        map.set(r.target_id, arr);
      });
      setMsgReactions(map);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomKey, msgs.length]);

  // 방 이름 수정 (단체채팅, 멘토만)
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(roomName ?? '');
  const [renaming, setRenaming] = useState(false);
  const [renameErr, setRenameErr] = useState('');
  useEffect(() => { setNameInput(roomName ?? ''); }, [roomName]);
  async function saveRename() {
    const v = nameInput.trim();
    if (!v || !roomId || renaming) { setEditingName(false); return; }
    if (v === roomName) { setEditingName(false); return; }
    setRenaming(true); setRenameErr('');
    const { error } = await supabase.from('chat_rooms').update({ name: v }).eq('id', roomId);
    setRenaming(false);
    if (error) { setRenameErr('이름을 바꾸지 못했어요.'); return; }
    setEditingName(false);
    onRenamed?.(v);
  }

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'auto' }); }, [msgs.length]);

  // 이 방을 열면(또는 새 메시지가 오면) 내 읽음 커서를 갱신하고, 인원별 안읽음 수를 다시 가져옴
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await supabase.rpc('mark_room_read', { p_room_key: roomKey });
      const { data } = await supabase.rpc('get_room_unread', { p_room_key: roomKey });
      if (cancelled) return;
      const map: Record<string, number> = {};
      (data || []).forEach((r: { message_id: string; unread_count: number }) => { map[r.message_id] = r.unread_count; });
      setUnreadCounts(map);
    })();
    return () => { cancelled = true; };
  }, [roomKey, msgs.length]);

  // 다른 멤버가 읽음 처리하면(chat_reads 변경) 실시간으로 안읽음 수만 다시 조회
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.rpc('get_room_unread', { p_room_key: roomKey });
      if (cancelled) return;
      const map: Record<string, number> = {};
      (data || []).forEach((r: { message_id: string; unread_count: number }) => { map[r.message_id] = r.unread_count; });
      setUnreadCounts(map);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readsVersion]);

  // 실제 메시지가 realtime 으로 도착하면, 같은 내용의 낙관적 말풍선을 걷어낸다.
  useEffect(() => {
    setPending(prev => {
      const next = prev.filter(p => !msgs.some(m => m.sender_id === myId && m.body === p.body));
      return next.length === prev.length ? prev : next;
    });
  }, [msgs, myId]);

  async function sendBody(body: string, restoreText?: string) {
    if (!body) return;
    const tmpId = 'tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const optimistic: Msg = {
      id: tmpId, sender_id: myId, recipient_id: toId ?? null,
      room_student_id: roomId ? null : (toId ?? myId), room_id: roomId ?? null,
      body, created_at: new Date().toISOString(),
    };
    setPending(prev => [...prev, optimistic]);
    setErr('');
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }));
    const payload: { message: string; to_id?: string; room_id?: string } = { message: body };
    if (toId) payload.to_id = toId;
    if (roomId) payload.room_id = roomId;
    const { data, error } = await supabase.functions.invoke('send-dm', { body: payload });
    if (error || !data?.ok) {
      setPending(prev => prev.filter(p => p.id !== tmpId));
      let m = '보내지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) m = j.error; } } catch { /* keep */ }
      setErr(m);
      if (restoreText !== undefined) setText(restoreText);
      return;
    }
    onSent();
    if (data.email_enabled && data.emailed === 0 && data.email_errors?.length) {
      setErr(`메시지는 보냈어요. (이메일 실패: ${data.email_errors[0]})`);
    }
  }

  function sendText() {
    const body = text.trim();
    if (!body) return;
    setText('');
    sendBody(body, text);
  }

  async function onPickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { setErr('15MB 이하 파일만 보낼 수 있어요.'); return; }
    setUploading(true); setErr('');
    const { path, error } = await uploadNoteImage(file, myId);
    setUploading(false);
    if (error || !path) { setErr('파일을 올리지 못했어요. ' + (error || '')); return; }
    const kind: 'img' | 'file' = file.type.startsWith('image/') ? 'img' : 'file';
    const caption = text.trim();
    setText('');
    sendBody(encodeAtt({ kind, path, name: file.name }, caption));
  }

  return (
    <div className="flex flex-col" style={{ height: 'calc(100vh - 260px)', minHeight: 360 }}>
      <div className="pb-3">
        <div className="flex items-center gap-2.5">
          {onBack && (
            <button onClick={onBack} className="text-neutral-900 hover:text-primary-800 transition-colors shrink-0" aria-label="뒤로">
              <ChevronLeft size={22} />
            </button>
          )}
          {editingName ? (
            <>
              <input aria-label="방 이름"
                autoFocus
                value={nameInput}
                onChange={e => setNameInput(e.target.value)}
                onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing)) saveRename(); if (e.key === 'Escape') { setEditingName(false); setNameInput(roomName ?? ''); } }}
                className="flex-1 min-w-0 border border-primary-400 rounded-control px-3 py-1.5 text-body font-bold text-neutral-900 outline-none bg-neutral-100"
              />
              <button onClick={saveRename} disabled={renaming} className="text-primary-600 shrink-0" aria-label="저장">
                <Check size={16} />
              </button>
              <button onClick={() => { setEditingName(false); setNameInput(roomName ?? ''); }} className="text-neutral-500 hover:text-danger shrink-0" aria-label="취소">
                <XIcon size={16} />
              </button>
            </>
          ) : (
            <>
              <span className="text-screen font-bold text-neutral-900 truncate">{title}</span>
              {canRename && (
                <button onClick={() => setEditingName(true)} className="text-neutral-500 hover:text-primary-800 shrink-0" aria-label="채팅방 이름 수정">
                  <Pencil size={13} />
                </button>
              )}
            </>
          )}
        </div>
        {subtitle && <div className="text-caption text-neutral-500 mt-1 truncate">{subtitle}</div>}
        {renameErr && <p className="text-micro text-danger mt-1">{renameErr}</p>}
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-2">
        {top}
        {msgs.length === 0 && pending.length === 0 && <p className="text-caption text-neutral-500 text-center py-8">아직 대화가 없어요. 먼저 인사해 보세요.</p>}
        {[...msgs, ...pending.filter(p => !msgs.some(m => m.sender_id === myId && m.body === p.body))].map(m => {
          const mine = m.sender_id === myId;
          const isTmp = m.id.startsWith('tmp-');
          const un = unreadCounts[m.id] ?? 0;
          const parsed = parseAtt(m.body);
          const imgOnly = parsed.att?.kind === 'img' && !attTextVisible(parsed.text, parsed.att);
          const special = renderSpecial ? renderSpecial(m, mine) : null;
          if (special) return <div key={m.id} className={isTmp ? 'opacity-60' : ''}>{special}</div>;
          return (
            <div key={m.id} className={`flex gap-2 ${mine ? 'justify-end' : 'justify-start'} ${isTmp ? 'opacity-60' : ''}`}>
              {!mine && avatarOf && <div className="shrink-0 pt-0.5">{avatarOf(m.sender_id)}</div>}
              <div className={`max-w-[78%] flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                {!mine && <span className="text-micro font-bold text-neutral-800 px-1 mb-0.5">{nameOf(m.sender_id)}</span>}
                <div className="flex items-end gap-1">
                  {mine && un > 0 && <span className="text-micro font-bold text-primary-600 leading-none mb-1">{un}</span>}
                  <div className={imgOnly
                    ? 'rounded-card overflow-hidden'
                    : `px-3.5 py-2.5 text-caption rounded-card ${mine ? 'bg-primary-600 text-white rounded-br-md' : 'bg-paper text-neutral-800 rounded-bl-md'}`}>
                    <MsgContent body={m.body} mine={mine} />
                  </div>
                  {!mine && un > 0 && <span className="text-micro font-bold text-primary-600 leading-none mb-1">{un}</span>}
                </div>
                <div className="flex items-center gap-2 mt-0.5 px-1">
                  <span className="text-micro text-neutral-500">{isTmp ? '전송 중…' : fmt(m.created_at)}</span>
                  {!isTmp && !mine && (
                    <button onClick={() => setReport({ kind: 'message', id: m.id, authorId: m.sender_id, authorName: nameOf(m.sender_id) })}
                      className="inline-flex items-center gap-0.5 text-micro text-neutral-500 hover:text-danger" aria-label="신고">
                      <Flag size={10} /> 신고
                    </button>
                  )}
                </div>
                {!isTmp && (
                  <div className="mt-0.5 px-1">
                    <Reactions targetType="message" targetId={m.id} initialRows={msgReactions.get(m.id) ?? []} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {err && <p className="text-micro text-danger px-1 pb-1 whitespace-pre-wrap">{err}</p>}
      {actions && <div className="flex flex-wrap gap-1.5 pt-2 border-t border-primary-200">{actions({ openFile: () => fileRef.current?.click() })}</div>}
      <div className={`flex items-end gap-2 pt-3 pb-1 bg-paper/95 ${actions ? '' : 'border-t border-primary-200'}`}>
        <input ref={fileRef} type="file" className="hidden" onChange={onPickFile} />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="shrink-0 flex items-center justify-center w-10 h-10 rounded-control bg-primary-100 text-primary-800 transition-colors disabled:opacity-50"
          aria-label="사진·파일 첨부"
        >
          {uploading
            ? <span className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
            : <Paperclip size={16} />}
        </button>
        <textarea aria-label="메시지"
          rows={1}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) && !e.shiftKey) { e.preventDefault(); sendText(); } }}
          placeholder="메시지를 입력하세요"
          className="flex-1 border border-transparent rounded-control px-3.5 py-2.5 text-caption text-neutral-800 outline-none focus:border-primary-400 resize-none bg-neutral-100"
        />
        <button
          onClick={sendText}
          disabled={!text.trim()}
          className="shrink-0 flex items-center justify-center w-10 h-10 rounded-control bg-primary-600 text-white transition-colors disabled:opacity-50"
          aria-label="보내기"
        >
          <Send size={16} />
        </button>
      </div>
      {report && <ReportSheet target={report} onClose={() => setReport(null)} />}
    </div>
  );
}
