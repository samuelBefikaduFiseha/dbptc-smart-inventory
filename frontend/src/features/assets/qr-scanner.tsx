import * as React from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats, type CameraDevice } from 'html5-qrcode';
import { Camera, CameraOff, ImageUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cameraErrorMessage } from './scan-utils';

const CAMERA_KEY = 'dbptc.scanner.camera';
const CONFIG = { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false };

type State = 'idle' | 'starting' | 'scanning' | 'error';

/**
 * Camera and image-upload QR reader built on html5-qrcode.
 * - The camera starts only when asked, so the permission prompt has context.
 * - Start/stop calls are serialised, and the camera is always released on unmount.
 * - While `paused` (e.g. a lookup is running) decoded frames are ignored.
 */
export function QrScanner({ onDecode, paused = false }: { onDecode: (text: string, source: 'camera' | 'file') => void; paused?: boolean }) {
  const baseId = `qr-${React.useId().replace(/[^A-Za-z0-9]/g, '')}`;
  const scannerRef = React.useRef<Html5Qrcode | null>(null);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const pausedRef = React.useRef(paused);
  const onDecodeRef = React.useRef(onDecode);
  pausedRef.current = paused;
  onDecodeRef.current = onDecode;

  const [state, setState] = React.useState<State>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [cameras, setCameras] = React.useState<CameraDevice[]>([]);
  const [cameraId, setCameraId] = React.useState(() => localStorage.getItem(CAMERA_KEY) ?? '');
  const [readingFile, setReadingFile] = React.useState(false);

  /** Runs camera operations one after another (html5-qrcode cannot start while stopping). */
  const enqueue = React.useCallback(<T,>(op: () => Promise<T>) => {
    const next = queue.current.then(op, op);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);

  const release = React.useCallback(
    () =>
      enqueue(async () => {
        const s = scannerRef.current;
        if (s?.isScanning) await s.stop();
        s?.clear();
      }).catch(() => undefined),
    [enqueue],
  );

  const start = async (preferredId?: string) => {
    setError(null);
    setFileError(null);
    setState('starting');
    try {
      await release();
      // Browsers expose cameras only on HTTPS (or localhost).
      if (!window.isSecureContext) throw Object.assign(new Error('Insecure context'), { name: 'InsecureContextError' });
      let list = cameras;
      if (!list.length) {
        list = await Html5Qrcode.getCameras();
        setCameras(list);
      }
      if (!list.length) throw Object.assign(new Error('No camera found'), { name: 'NotFoundError' });
      const wanted = preferredId ?? cameraId;
      const device = list.some((c) => c.id === wanted) ? wanted : '';
      await enqueue(async () => {
        scannerRef.current ??= new Html5Qrcode(`${baseId}-region`, CONFIG);
        await scannerRef.current.start(
          device ? { deviceId: { exact: device } } : { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: (w: number, h: number) => {
              const size = Math.max(150, Math.floor(Math.min(w, h) * 0.7));
              return { width: size, height: size };
            },
          },
          (text) => {
            if (!pausedRef.current) onDecodeRef.current(text, 'camera');
          },
          () => undefined, // frames without a code are normal
        );
      });
      setState('scanning');
    } catch (e) {
      await release();
      setState('error');
      setError(cameraErrorMessage(e));
    }
  };

  const stop = async () => {
    await release();
    setState('idle');
  };

  const chooseCamera = (id: string) => {
    setCameraId(id);
    localStorage.setItem(CAMERA_KEY, id);
    void start(id);
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileError(null);
    setReadingFile(true);
    const reader = new Html5Qrcode(`${baseId}-file`, CONFIG);
    try {
      onDecodeRef.current(await reader.scanFile(file, false), 'file');
    } catch {
      setFileError('No QR code could be read from this image. Use a sharp, well-lit photo where the whole code is visible.');
    } finally {
      reader.clear();
      setReadingFile(false);
    }
  };

  // Always release the camera when the scanner leaves the page.
  React.useEffect(() => () => void release(), [release]);

  const active = state === 'scanning' || state === 'starting';

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-lg border border-border bg-slate-950">
        <div id={`${baseId}-region`} className={active ? 'min-h-64 [&_video]:!w-full [&_video]:object-cover' : 'hidden'} aria-label="Camera preview" />
        {!active && (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center text-slate-300">
            <CameraOff className="size-8" aria-hidden />
            <p className="max-w-xs text-label">{state === 'error' ? 'Camera unavailable' : 'Point the camera at a property QR label.'}</p>
          </div>
        )}
        {state === 'starting' && (
          <p className="absolute inset-x-0 bottom-0 bg-slate-950/70 py-2 text-center text-caption text-white" aria-live="polite">
            Starting camera…
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-label text-danger-strong">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {active ? (
          <Button type="button" variant="outline" onClick={() => void stop()} disabled={state === 'starting'}>
            <CameraOff /> Stop camera
          </Button>
        ) : (
          <Button type="button" onClick={() => void start()}>
            <Camera /> {state === 'error' ? 'Try camera again' : 'Start camera'}
          </Button>
        )}
        {cameras.length > 1 && (
          <Select value={cameras.some((c) => c.id === cameraId) ? cameraId : ''} onValueChange={chooseCamera}>
            <SelectTrigger className="h-9 w-full sm:w-60" aria-label="Camera">
              <SelectValue placeholder="Choose camera" />
            </SelectTrigger>
            <SelectContent>
              {cameras.map((c, i) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.label || `Camera ${i + 1}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button type="button" variant="outline" asChild disabled={readingFile}>
          <label className="cursor-pointer">
            <ImageUp /> {readingFile ? 'Reading image…' : 'Upload QR image'}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => void onFile(e)} aria-label="Upload a photo of a QR code" disabled={readingFile} />
          </label>
        </Button>
      </div>
      {fileError && (
        <p role="alert" className="text-label text-danger">
          {fileError}
        </p>
      )}
      <div id={`${baseId}-file`} className="hidden" aria-hidden />
    </div>
  );
}
