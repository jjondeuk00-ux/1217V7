import { useEffect, useState } from 'react';
import { peekSignedUrl, signedUrl, signedUrls } from '@/lib/storage';

/**
 * 저장된 경로(또는 옛 공개 URL)를 화면에 쓸 서명 URL로 바꿔준다.
 * 아직 서명 전이면 null → 호출부에서 자리표시자를 보여주면 된다.
 */
export function useSignedUrl(value: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => peekSignedUrl(value));

  useEffect(() => {
    let alive = true;
    const cached = peekSignedUrl(value);
    setUrl(cached);
    if (cached) return;
    signedUrl(value).then(u => { if (alive) setUrl(u); });
    return () => { alive = false; };
  }, [value]);

  return url;
}

/** 여러 장을 한 번에. 입력 순서를 유지하고, 아직 서명 전이면 해당 칸이 null. */
export function useSignedUrlList(values: (string | null | undefined)[]): (string | null)[] {
  const key = values.join('\n');
  const [urls, setUrls] = useState<(string | null)[]>(() => values.map(peekSignedUrl));

  useEffect(() => {
    let alive = true;
    const cached = values.map(peekSignedUrl);
    setUrls(cached);
    if (cached.every(Boolean)) return;
    signedUrls(values).then(u => { if (alive) setUrls(u); });
    return () => { alive = false; };
    // values 는 매 렌더 새 배열이라 내용 기준(key)으로 비교한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return urls;
}
