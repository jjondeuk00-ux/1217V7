import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';

// 굿노트식 필기 오버레이 — 시험지 페이지 위에 투명 캔버스로 손글씨/펜 필기.
// 애플펜슬 필압(pressure) → 선 굵기 변화. 좌표는 0~1로 정규화 저장(리사이즈·기기 달라도 재현).
// point = [x, y, pressure]. 페이지별로 note_annotations에 캐시.
type Pt = [number, number, number];
interface Stroke { c: string; w: number; e: boolean; p: Pt[] }
export interface AnnotateHandle { undo: () => void; clear: () => void; hasInk: () => boolean }

export const AnnotateOverlay = forwardRef<AnnotateHandle, {
  // 저장 대상: table + idField(예: 'note_id' | 'grammar_id') + idValue
  table?: string; idField?: string; idValue: string;
  // shared=true → (idField, page) 단위 공유 저장(user_id 없이 author_id 기록). 멘토 해설처럼 남에게 보여줄 때.
  shared?: boolean;
  // ephemeral=true → DB 저장/로드 없이 그리기만(진단테스트·퀴즈처럼 일회성 문제)
  ephemeral?: boolean;
  page: number; active: boolean; color: string; erase: boolean; penWidth: number;
}>(function AnnotateOverlay({ table = 'note_annotations', idField = 'note_id', idValue, shared = false, ephemeral = false, page, active, color, erase, penWidth }, ref) {
  const { profile } = useAuth();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const cur = useRef<Stroke | null>(null);
  const drawing = useRef(false);
  const saveT = useRef<number | null>(null);
  const pending = useRef<{ strokes: Stroke[]; page: number; id: string } | null>(null);

  const size = () => { const c = canvasRef.current!; return { w: c.clientWidth, h: c.clientHeight }; };

  function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, w: number, h: number) {
    ctx.globalCompositeOperation = s.e ? 'destination-out' : 'source-over';
    ctx.strokeStyle = s.c;
    if (s.e) {
      // 지우개는 일정 굵기
      ctx.lineWidth = s.w;
      ctx.beginPath();
      s.p.forEach(([nx, ny], i) => { const x = nx * w, y = ny * h; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      if (s.p.length === 1) { const [nx, ny] = s.p[0]; ctx.lineTo(nx * w + 0.1, ny * h + 0.1); }
      ctx.stroke();
      return;
    }
    if (s.p.length === 1) {
      const [nx, ny, pr] = s.p[0];
      ctx.beginPath();
      ctx.arc(nx * w, ny * h, Math.max(0.5, s.w * (0.4 + 1.2 * pr)) / 2, 0, Math.PI * 2);
      ctx.fillStyle = s.c; ctx.fill();
      return;
    }
    // 세그먼트마다 필압으로 굵기 변화
    for (let i = 0; i < s.p.length - 1; i++) {
      const [x0, y0, p0] = s.p[i];
      const [x1, y1, p1] = s.p[i + 1];
      ctx.lineWidth = Math.max(0.5, s.w * (0.4 + 1.2 * ((p0 + p1) / 2)));
      ctx.beginPath();
      ctx.moveTo(x0 * w, y0 * h);
      ctx.lineTo(x1 * w, y1 * h);
      ctx.stroke();
    }
  }

  function redraw() {
    const c = canvasRef.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    const { w, h } = size();
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
      c.width = Math.round(w * ratio); c.height = Math.round(h * ratio);
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of [...strokes.current, ...(cur.current ? [cur.current] : [])]) drawStroke(ctx, s, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // 페이지/대상이 바뀌기 직전, 밀린 저장이 있으면 그 페이지로 즉시 커밋(넘겨도 유지)
      if (saveT.current) { clearTimeout(saveT.current); saveT.current = null; }
      if (pending.current) { flushSave(pending.current.strokes, pending.current.page, pending.current.id); pending.current = null; }
      strokes.current = []; cur.current = null; redraw();
      if (ephemeral || !profile?.id) return;
      const { data } = await supabase.from(table)
        .select('strokes').eq(idField, idValue).eq('page', page).maybeSingle();
      if (cancelled) return;
      strokes.current = (data?.strokes as Stroke[] | undefined) || [];
      redraw();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, idField, idValue, page, profile?.id]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !('ResizeObserver' in window)) return;
    const ro = new ResizeObserver(() => redraw());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 언마운트(필기 끄기·화면 이탈) 시 밀린 저장 커밋
  useEffect(() => () => {
    if (saveT.current) clearTimeout(saveT.current);
    if (pending.current) { flushSave(pending.current.strokes, pending.current.page, pending.current.id); pending.current = null; }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 저장 시점의 대상(page/idValue)과 strokes를 스냅샷으로 고정 → 페이지를 빨리 넘겨도 엉뚱한 페이지에 저장되지 않게.
  function flushSave(snapStrokes: Stroke[], snapPage: number, snapId: string) {
    if (!profile?.id) return;
    if (shared) {
      supabase.from(table).upsert({
        [idField]: snapId, page: snapPage, strokes: snapStrokes, author_id: profile.id, updated_at: new Date().toISOString(),
      }, { onConflict: `${idField},page` }).then(() => {});
      return;
    }
    supabase.from(table).upsert({
      user_id: profile.id, [idField]: snapId, page: snapPage, strokes: snapStrokes, updated_at: new Date().toISOString(),
    }, { onConflict: `user_id,${idField},page` }).then(() => {});
  }
  function save() {
    if (ephemeral || !profile?.id) return;
    pending.current = { strokes: strokes.current.map(s => ({ ...s, p: s.p.slice() })), page, id: idValue };
    if (saveT.current) clearTimeout(saveT.current);
    saveT.current = window.setTimeout(() => {
      if (pending.current) { flushSave(pending.current.strokes, pending.current.page, pending.current.id); pending.current = null; }
    }, 500);
  }

  function pressureOf(e: { pressure?: number; pointerType?: string }): number {
    if (e.pointerType === 'pen') return e.pressure && e.pressure > 0 ? e.pressure : 0.4;
    return 0.55; // 손가락/마우스는 필압 없음 → 일정 굵기
  }
  function pt(e: React.PointerEvent): Pt {
    const c = canvasRef.current!; const r = c.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, pressureOf(e)];
  }
  function down(e: React.PointerEvent) {
    if (!active) return;
    e.preventDefault();
    drawing.current = true;
    cur.current = { c: color, w: erase ? 26 : penWidth, e: erase, p: [pt(e)] };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    redraw();
  }
  function move(e: React.PointerEvent) {
    if (!active || !drawing.current || !cur.current) return;
    e.preventDefault();
    const c = canvasRef.current!; const r = c.getBoundingClientRect();
    const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
    if (evs.length) for (const ce of evs) cur.current.p.push([(ce.clientX - r.left) / r.width, (ce.clientY - r.top) / r.height, pressureOf(ce)]);
    else cur.current.p.push(pt(e));
    redraw();
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    if (cur.current && cur.current.p.length) { strokes.current.push(cur.current); save(); }
    cur.current = null;
    redraw();
  }

  useImperativeHandle(ref, () => ({
    undo() { strokes.current.pop(); redraw(); save(); },
    clear() { strokes.current = []; redraw(); save(); },
    hasInk() { return strokes.current.length > 0; },
  }));

  return (
    <div ref={wrapRef} className="absolute inset-0" style={{ touchAction: active ? 'none' : 'auto', pointerEvents: active ? 'auto' : 'none' }}>
      <canvas
        ref={canvasRef}
        className="w-full h-full"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
      />
    </div>
  );
});
