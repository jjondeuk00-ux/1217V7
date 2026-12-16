// 멘티가 올린 사진을 AI가 잘 읽도록 전처리:
//  1) 배경(책상 등) 여백을 잘라내 '문제 부분'만 남김 (내용 경계 박스로 크롭)
//  2) 대비 보정 + 언샤프(선명화)로 글씨를 또렷하게
//  3) 너무 큰 사진은 긴 변 1800px로 축소 (인식 품질 유지 + 업로드 경량화)
// 처리 실패 시 원본을 그대로 반환한다. (손글씨 드로잉에는 적용하지 않음)

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = e => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise(res => canvas.toBlob(res, type, q));
}

// 균일한 배경 여백을 감지해 내용 경계 박스를 구한다.
function contentBBox(data: Uint8ClampedArray, w: number, h: number) {
  // 네 모서리 밝기 평균 = 배경 추정
  const lum = (i: number) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  const corners = [
    0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + (w - 1)) * 4,
  ];
  let bg = 0;
  for (const c of corners) bg += lum(c);
  bg /= corners.length;

  const TH = 42; // 배경과 이 정도 이상 차이나면 '내용'
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  let count = 0;
  // 성능: 2px 간격 샘플링
  const step = Math.max(1, Math.floor(Math.max(w, h) / 1400));
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (Math.abs(lum(i) - bg) > TH) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        count++;
      }
    }
  }
  // 내용이 거의 없으면(오검출) 크롭하지 않음
  if (count < 40 || x1 <= x0 || y1 <= y0) return { x0: 0, y0: 0, x1: w, y1: h };
  // 여백 살짝 남기기
  const padX = Math.round(w * 0.02), padY = Math.round(h * 0.02);
  x0 = Math.max(0, x0 - padX); y0 = Math.max(0, y0 - padY);
  x1 = Math.min(w, x1 + padX); y1 = Math.min(h, y1 + padY);
  // 크롭 결과가 원본의 55% 미만이면(너무 과하게 자를 위험) 크롭 생략
  if ((x1 - x0) * (y1 - y0) < w * h * 0.28) return { x0: 0, y0: 0, x1: w, y1: h };
  return { x0, y0, x1, y1 };
}

// 대비 보정 + 3x3 언샤프(샤픈)
function enhance(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const src = ctx.getImageData(0, 0, w, h);
  const s = src.data;
  // 대비: 128 기준 1.18배
  const C = 1.18;
  for (let i = 0; i < s.length; i += 4) {
    s[i] = (s[i] - 128) * C + 128;
    s[i + 1] = (s[i + 1] - 128) * C + 128;
    s[i + 2] = (s[i + 2] - 128) * C + 128;
  }
  // 샤픈 커널 [0,-1,0,-1,5,-1,0,-1,0]
  const out = ctx.createImageData(w, h);
  const o = out.data;
  const idx = (x: number, y: number) => (y * w + x) * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(x, y);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        o[i] = s[i]; o[i + 1] = s[i + 1]; o[i + 2] = s[i + 2]; o[i + 3] = 255;
        continue;
      }
      for (let c = 0; c < 3; c++) {
        const v = 5 * s[i + c] - s[idx(x - 1, y) + c] - s[idx(x + 1, y) + c] - s[idx(x, y - 1) + c] - s[idx(x, y + 1) + c];
        o[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
      o[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
}

export async function enhancePhoto(file: File): Promise<File> {
  // 이미지가 아니면 그대로
  if (!file.type.startsWith('image/')) return file;
  try {
    const img = await loadImage(file);
    let w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return file;

    // 1차: 원본(또는 축소)으로 그려서 경계 박스 계산
    const MAX = 1800;
    const scale = Math.min(1, MAX / Math.max(w, h));
    w = Math.round(w * scale); h = Math.round(h * scale);

    const base = document.createElement('canvas');
    base.width = w; base.height = h;
    const bctx = base.getContext('2d', { willReadFrequently: true });
    if (!bctx) return file;
    bctx.drawImage(img, 0, 0, w, h);

    const { x0, y0, x1, y1 } = contentBBox(bctx.getImageData(0, 0, w, h).data, w, h);
    const cw = x1 - x0, ch = y1 - y0;

    const out = document.createElement('canvas');
    out.width = cw; out.height = ch;
    const octx = out.getContext('2d', { willReadFrequently: true });
    if (!octx) return file;
    octx.drawImage(base, x0, y0, cw, ch, 0, 0, cw, ch);

    // 너무 큰 경우가 아니면 샤픈 적용 (아주 큰 이미지는 비용 큼 → 스킵)
    if (cw * ch <= 3_600_000) enhance(octx, cw, ch);

    const blob = await toBlob(out, 'image/jpeg', 0.92);
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${name}-enh.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
