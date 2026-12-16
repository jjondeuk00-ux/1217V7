// 사진 선명도 검사 (WF 75 사진 인식 실패용)
// 축소한 흑백 이미지에 라플라시안을 적용해 분산을 구해요. 값이 아주 낮으면 흐릿한 사진으로 봐요.
// 잘못 막는 일이 없도록 기준은 보수적으로 잡고, 검사 중 문제가 생기면 '선명함'으로 처리해요.
const BLUR_THRESHOLD = 18;

function loadImg(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

export async function blurScore(file: File): Promise<number | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const img = await loadImg(file);
    const W = 640;
    const scale = Math.min(1, W / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(8, Math.round(img.naturalWidth * scale));
    const h = Math.max(8, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    let sum = 0, sum2 = 0, n = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
        sum += v; sum2 += v * v; n++;
      }
    }
    if (!n) return null;
    const mean = sum / n;
    return sum2 / n - mean * mean;
  } catch {
    return null;
  }
}

export async function isBlurry(file: File): Promise<boolean> {
  const s = await blurScore(file);
  return s != null && s < BLUR_THRESHOLD;
}
