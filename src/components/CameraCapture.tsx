import { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, X, RefreshCw, Check, RotateCcw, Loader2 } from 'lucide-react';
import { isNative, nativeTakePhoto } from '@/lib/native';
import { CameraPermissionSheet } from '@/components/CameraPermissionSheet';

interface CameraCaptureProps {
  onCapture: (file: File) => void;
  onClose: () => void;
}

export function CameraCapture({ onCapture, onClose }: CameraCaptureProps) {
  // 네이티브(iOS/Android) 앱에서는 웹 뷰파인더 대신 OS 네이티브 카메라를 띄운다.
  const native = isNative();
  // WF74 카메라 권한 사전 안내 — OS 권한 팝업 전에 1회 띄운다(허용 시 기기에 기록).
  const [gate, setGate] = useState(() => { try { return localStorage.getItem('kkojib_cam_ok') !== '1'; } catch { return true; } });
  useEffect(() => {
    if (gate) return;
    if (!native) return;
    let done = false;
    (async () => {
      const file = await nativeTakePhoto();
      if (done) return;
      if (file) onCapture(file);
      onClose();
    })();
    return () => { done = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native, gate]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [mode, setMode] = useState<'viewfinder' | 'preview'>('viewfinder');
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [flash, setFlash] = useState(false);
  const [retry, setRetry] = useState(0);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (gate) return; // 권한 사전 안내 전에는 카메라 시작 안 함
    if (native) return; // 네이티브는 OS 카메라 사용 — 웹 getUserMedia 안 씀
    if (mode !== 'viewfinder') return;
    let cancelled = false;

    async function init() {
      setError(null);
      setReady(false);
      stopStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        if (!cancelled) setReady(true);
      } catch (e) {
        if (cancelled) return;
        if (e instanceof DOMException) {
          if (e.name === 'NotAllowedError') {
            setError('카메라 권한이 필요해요. 브라우저 설정에서 허용해 주세요.');
          } else if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') {
            setError('사용할 수 있는 카메라가 없어요.');
          } else if (e.name === 'NotReadableError') {
            setError('카메라를 쓸 수 없어요. 다른 앱이 사용 중일 수 있어요.');
          } else {
            setError('카메라를 켜지 못했어요.');
          }
        } else {
          setError('카메라를 켜지 못했어요.');
        }
      }
    }

    init();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [mode, facing, retry, stopStream, gate]);

  function capture() {
    const video = videoRef.current;
    if (!video || !ready) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    setFlash(true);
    setTimeout(() => setFlash(false), 220);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    setCapturedUrl(dataUrl);
    canvas.toBlob(blob => {
      if (!blob) return;
      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
      setCapturedFile(file);
    }, 'image/jpeg', 0.92);
    stopStream();
    setMode('preview');
  }

  function retake() {
    setCapturedFile(null);
    setCapturedUrl(null);
    setMode('viewfinder');
  }

  function confirm() {
    if (capturedFile) {
      stopStream();
      onCapture(capturedFile);
    }
  }

  function handleClose() {
    stopStream();
    onClose();
  }

  function flip() {
    setFacing(prev => (prev === 'environment' ? 'user' : 'environment'));
  }

  // WF74 권한 사전 안내 — 허용하면 카메라 시작, 나중에면 닫기
  if (gate) {
    return (
      <CameraPermissionSheet
        onAllow={() => { try { localStorage.setItem('kkojib_cam_ok', '1'); } catch { /* ignore */ } setGate(false); }}
        onLater={onClose}
      />
    );
  }

  // 네이티브: OS 카메라가 뜨는 동안 얇은 오버레이만
  if (native) {
    return (
      <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-white" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col select-none">
      {mode === 'viewfinder' && (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="flex-1 w-full object-cover"
          />

          {!ready && !error && (
            <div className="absolute inset-0 flex items-center justify-center">
              <p className="text-white/70 text-caption">카메라 준비 중...</p>
            </div>
          )}

          {flash && <div className="absolute inset-0 bg-paper pointer-events-none" />}

          <div className="absolute top-0 left-0 right-0 p-4 flex justify-between items-center">
            <button
              onClick={handleClose}
              className="w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center backdrop-blur-sm hover:bg-black/60 transition-colors"
              aria-label="닫기"
            >
              <X size={20} />
            </button>
            <button
              onClick={flip}
              disabled={!ready || !!error}
              className="w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center backdrop-blur-sm hover:bg-black/60 transition-colors disabled:opacity-30"
              aria-label="카메라 전환"
            >
              <RefreshCw size={18} />
            </button>
          </div>

          {!error && (
            <div className="absolute bottom-0 left-0 right-0 p-8 flex justify-center">
              <button
                onClick={capture}
                disabled={!ready}
                className="w-[68px] h-[68px] rounded-full bg-paper border-4 border-paper/40 disabled:opacity-40 transition-opacity active:scale-90"
                aria-label="촬영"
              />
            </div>
          )}

          {error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
              <Camera size={48} className="text-white/30 mb-4" />
              <p className="text-white/90 text-caption mb-5 leading-relaxed">{error}</p>
              <div className="flex gap-2">
                <button
                  onClick={() => setRetry(r => r + 1)}
                  className="px-5 py-2.5 rounded-xl bg-paper text-black text-caption font-bold hover:bg-paper/90 transition-colors"
                >
                  다시 시도
                </button>
                <button
                  onClick={handleClose}
                  className="px-5 py-2.5 rounded-xl bg-paper/15 text-white text-caption font-bold hover:bg-paper/25 transition-colors"
                >
                  닫기
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {mode === 'preview' && capturedUrl && (
        <>
          <img
            src={capturedUrl}
            alt="촬영된 사진"
            className="flex-1 w-full object-contain"
          />
          <div className="absolute top-0 left-0 right-0 p-4 flex justify-between items-center">
            <button
              onClick={handleClose}
              className="w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center backdrop-blur-sm hover:bg-black/60 transition-colors"
              aria-label="닫기"
            >
              <X size={20} />
            </button>
          </div>
          <div className="absolute bottom-0 left-0 right-0 p-6 flex gap-3 justify-center">
            <button
              onClick={retake}
              className="flex items-center gap-1.5 px-6 py-3 rounded-xl bg-paper/15 text-white text-caption font-bold hover:bg-paper/25 transition-colors"
            >
              <RotateCcw size={16} /> 다시 찍기
            </button>
            <button
              onClick={confirm}
              className="flex items-center gap-1.5 px-6 py-3 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 transition-colors"
            >
              <Check size={16} /> 사용하기
            </button>
          </div>
        </>
      )}
    </div>
  );
}
