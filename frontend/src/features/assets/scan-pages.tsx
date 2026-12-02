import * as React from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink, Lock, Pencil, Printer, ScanLine, Search, SearchX } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { EmptyState, ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/api';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useLabelDownload, type ScanAction, type ScanResult } from './api';
import { AssetBadges, AssetThumb } from './shared';
import { QrScanner } from './qr-scanner';
import { createDuplicateGuard, parseScan } from './scan-utils';

/**
 * Actions offered after a scan. The server decides what the user may do; the client
 * shows only actions whose screens exist (issue, return, transfer, maintenance and
 * audit verification are added with their modules).
 */
const IMPLEMENTED: ScanAction[] = ['view', 'edit', 'print_label'];

const fetchScan = (target: { token: string } | { code: string }) =>
  'token' in target
    ? api.get<ScanResult>(`/assets/scan/${encodeURIComponent(target.token)}`)
    : api.get<ScanResult>('/assets/lookup', { code: target.code });

// ─────────────────────────── Result card ───────────────────────────

export function ScanResultCard({ result, scannedAt }: { result: ScanResult; scannedAt?: Date }) {
  const labels = useLabelDownload();
  const { asset } = result;
  const actions = result.actions.filter((a) => IMPLEMENTED.includes(a));

  return (
    <Card aria-live="polite">
      <CardHeader className="flex flex-row items-start gap-3">
        {result.access === 'full' && <AssetThumb url={result.asset.photoUrl} name={asset.name} className="size-14" />}
        <div className="min-w-0 flex-1 space-y-1">
          <CardTitle className="break-words">{asset.name}</CardTitle>
          <p className="font-mono text-label font-medium">{asset.assetCode}</p>
          <AssetBadges asset={result.access === 'full' ? result.asset : asset} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-3 text-body sm:grid-cols-2">
          <div>
            <dt className="text-caption text-muted-foreground">Category</dt>
            <dd>{asset.category.name}</dd>
          </div>
          <div>
            <dt className="text-caption text-muted-foreground">Department</dt>
            <dd>{asset.department.name}</dd>
          </div>
          {result.access === 'full' && (
            <>
              <div>
                <dt className="text-caption text-muted-foreground">Location</dt>
                <dd>{result.asset.location?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-caption text-muted-foreground">Custodian</dt>
                <dd>{result.asset.custodian?.fullName ?? '—'}</dd>
              </div>
            </>
          )}
        </dl>

        {result.access === 'limited' ? (
          <p className="flex gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-label text-muted-foreground">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            This property belongs to another department. Full details are available to that department and to institution-wide roles.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {actions.includes('view') && (
              <Button asChild>
                <Link to={`/assets/${asset.id}`}>
                  <ExternalLink /> Open full record
                </Link>
              </Button>
            )}
            {actions.includes('edit') && (
              <Button variant="outline" asChild>
                <Link to={`/assets/${asset.id}/edit`}>
                  <Pencil /> Edit
                </Link>
              </Button>
            )}
            {actions.includes('print_label') && (
              <Button
                variant="outline"
                loading={labels.isPending}
                onClick={() => labels.mutate({ assetIds: [asset.id] }, { onSuccess: () => toast.success('Label downloaded.'), onError: (e) => toast.error(errorMessage(e)) })}
              >
                <Printer /> Label (PDF)
              </Button>
            )}
          </div>
        )}
        {scannedAt && <p className="text-caption text-muted-foreground">Scanned {formatDateTime(scannedAt)} · details are live from the server.</p>}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────── /scan ───────────────────────────

type Outcome = { kind: 'result'; result: ScanResult; at: Date } | { kind: 'error'; message: string } | null;

export function ScanPage() {
  const guard = React.useMemo(() => createDuplicateGuard(4000), []);
  const [outcome, setOutcome] = React.useState<Outcome>(null);
  const [busy, setBusy] = React.useState(false);
  const [code, setCode] = React.useState('');
  const resultRef = React.useRef<HTMLDivElement>(null);
  // On phones the result is below the scanner: bring each new outcome into view.
  React.useEffect(() => {
    if (outcome) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [outcome]);

  const resolve = async (text: string) => {
    const parsed = parseScan(text);
    if (parsed.kind === 'invalid') {
      setOutcome({ kind: 'error', message: 'This QR code does not belong to the college property system.' });
      return;
    }
    setBusy(true);
    try {
      const result = await fetchScan(parsed.kind === 'token' ? { token: parsed.token } : { code: parsed.code });
      setOutcome({ kind: 'result', result, at: new Date() });
      navigator.vibrate?.(60);
    } catch (e) {
      setOutcome({ kind: 'error', message: e instanceof ApiError && e.status === 404 ? e.message : errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const onDecode = (text: string, source: 'camera' | 'file') => {
    // The camera reads the same label many times a second; ignore repeats.
    if (source === 'camera' && !guard.accept(text)) return;
    if (source === 'file') guard.reset();
    void resolve(text);
  };

  const onManual = (e: React.FormEvent) => {
    e.preventDefault();
    const value = code.trim();
    if (!value) return;
    guard.reset();
    void resolve(value);
  };

  return (
    <>
      <PageHeader
        title="Scan QR code"
        description="Scan a property label with the camera, upload a photo of it, or type the asset code."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Scan QR code' }]}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Camera</CardTitle>
              <CardDescription>Works with phone cameras and desktop webcams. On phones, the system must be opened over HTTPS.</CardDescription>
            </CardHeader>
            <CardContent>
              <QrScanner onDecode={onDecode} paused={busy} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Enter the asset code</CardTitle>
              <CardDescription>For damaged or unreadable labels.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={onManual} className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="DBPTC-ICT-2019-0001"
                  aria-label="Asset code"
                  className="font-mono uppercase"
                  autoComplete="off"
                  autoCapitalize="characters"
                />
                <Button type="submit" loading={busy} disabled={!code.trim()}>
                  <Search /> Find property
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <div ref={resultRef} className="scroll-mt-20">
          {busy && !outcome ? (
            <Card>
              <PageSpinner />
            </Card>
          ) : outcome?.kind === 'result' ? (
            <ScanResultCard result={outcome.result} scannedAt={outcome.at} />
          ) : outcome?.kind === 'error' ? (
            <Card role="alert">
              <EmptyState icon={SearchX} title="Property not found" description={outcome.message} />
            </Card>
          ) : (
            <Card>
              <EmptyState icon={ScanLine} title="Nothing scanned yet" description="The property’s current record appears here as soon as a code is read." />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

// ─────────────────────────── /assets/scan/:token ───────────────────────────

/** Opened by a phone's own camera app from the URL printed in the QR code. Sign-in is enforced by the router first. */
export function ScanLandingPage() {
  const token = useParams().token ?? '';
  const { can } = useAuth();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['assets', 'scan', token],
    queryFn: () => fetchScan({ token }),
    retry: false,
  });

  return (
    <>
      <PageHeader
        title="Scanned property"
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Scanned property' }]}
        actions={
          can('assets.scan') && (
            <Button variant="outline" asChild>
              <Link to="/scan">
                <ScanLine /> Scan another
              </Link>
            </Button>
          )
        }
      />
      <div className="max-w-2xl">
        {isLoading ? (
          <PageSpinner />
        ) : error ? (
          <Card>
            {error instanceof ApiError && error.status === 404 ? (
              <EmptyState icon={SearchX} title="Property not found" description={error.message} />
            ) : (
              <ErrorState error={error} onRetry={() => void refetch()} />
            )}
          </Card>
        ) : data ? (
          <ScanResultCard result={data} />
        ) : null}
      </div>
    </>
  );
}
