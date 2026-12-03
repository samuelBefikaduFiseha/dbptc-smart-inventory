import * as React from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import type { LucideIcon } from 'lucide-react';
import {
  Archive, ArchiveRestore, ArrowLeftRight, ClipboardCheck, FileImage, History, ImageOff, ImagePlus, PackageCheck,
  PackagePlus, Pencil, Printer, QrCode, Trash2, Undo2, Wrench,
} from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { EmptyState, ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/api';
import { formatDate, formatDateTime, formatETB } from '@/lib/format';
import { cn } from '@/lib/utils';
import { qrImageUrl, useAsset, useAssetHistory, useAssetMutations, useLabelDownload, type AssetDetail, type HistoryEvent } from './api';
import { AssetBadges, PHOTO_TYPES, photoProblem } from './shared';
import { AssetOperations, AssetStateBanners } from '@/features/operations/asset-operations';

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-body break-words">{children ?? <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

export function AssetDetailPage() {
  const id = Number(useParams().id);
  const { can } = useAuth();
  const { data: asset, isLoading, error, refetch } = useAsset(id);
  const { archive } = useAssetMutations();
  const labels = useLabelDownload();
  const [confirmArchive, setConfirmArchive] = React.useState(false);

  if (isLoading) return <PageSpinner />;
  if (error || !asset) {
    return (
      <Card>
        <ErrorState error={error ?? new Error('Property not found.')} onRetry={() => void refetch()} />
      </Card>
    );
  }

  const editable = !asset.isArchived && asset.status !== 'DISPOSED';
  const downloadLabel = () =>
    labels.mutate({ assetIds: [asset.id] }, { onSuccess: () => toast.success('Label downloaded.'), onError: (e) => toast.error(errorMessage(e)) });
  const toggleArchive = () =>
    archive.mutate(
      { id: asset.id, archived: !asset.isArchived },
      {
        onSuccess: () => {
          toast.success(`${asset.assetCode} ${asset.isArchived ? 'restored' : 'archived'}.`);
          setConfirmArchive(false);
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  return (
    <>
      <PageHeader
        title={asset.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-medium text-foreground">{asset.assetCode}</span>
            <AssetBadges asset={asset} />
          </span>
        }
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Properties', to: '/assets' }, { label: asset.assetCode }]}
        actions={
          <>
            {can('assets.archive') && (
              <Button variant="outline" onClick={() => setConfirmArchive(true)}>
                {asset.isArchived ? <ArchiveRestore /> : <Archive />} {asset.isArchived ? 'Restore' : 'Archive'}
              </Button>
            )}
            {can('assets.qr') && (
              <Button variant="outline" onClick={downloadLabel} loading={labels.isPending}>
                <Printer /> Label (PDF)
              </Button>
            )}
            {can('assets.update') && editable && (
              <Button asChild>
                <Link to={`/assets/${asset.id}/edit`}>
                  <Pencil /> Edit
                </Link>
              </Button>
            )}
          </>
        }
      />

      {asset.isArchived && (
        <p role="status" className="mb-4 rounded-lg border border-border bg-muted px-3 py-2 text-label text-muted-foreground">
          Archived on {formatDate(asset.archivedAt)}. The record is read-only until it is restored.
        </p>
      )}

      <AssetStateBanners asset={asset} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Property details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Asset code"><span className="font-mono">{asset.assetCode}</span></Field>
                <Field label="Category">{asset.category.name}</Field>
                <Field label="Serial number">{asset.serialNumber && <span className="font-mono">{asset.serialNumber}</span>}</Field>
                <Field label="Brand">{asset.brand}</Field>
                <Field label="Model">{asset.model}</Field>
                <Field label="Registered">
                  {formatDate(asset.createdAt)} by {asset.registeredBy.fullName}
                </Field>
                <Field label="Description" className="sm:col-span-2 lg:col-span-3">{asset.description}</Field>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Placement and custody</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Department">{asset.department.name} ({asset.department.code})</Field>
                <Field label="Location">
                  {asset.location && (
                    <>
                      {asset.location.name}
                      {(asset.location.building || asset.location.room) && (
                        <span className="block text-caption text-muted-foreground">{[asset.location.building, asset.location.room].filter(Boolean).join(' · ')}</span>
                      )}
                    </>
                  )}
                </Field>
                <Field label="Current custodian">
                  {asset.custodian && (
                    <>
                      {asset.custodian.fullName}
                      <span className="block font-mono text-caption text-muted-foreground">{asset.custodian.staffNumber}</span>
                    </>
                  )}
                </Field>
                {asset.activeAssignment && (
                  <>
                    <Field label="Issued">
                      {formatDate(asset.activeAssignment.issuedAt)} <span className="font-mono text-caption text-muted-foreground">{asset.activeAssignment.assignmentNumber}</span>
                    </Field>
                    <Field label="Expected return">{asset.activeAssignment.expectedReturnAt ? formatDate(asset.activeAssignment.expectedReturnAt) : 'No date set'}</Field>
                    <Field label="Purpose">{asset.activeAssignment.purpose}</Field>
                  </>
                )}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Acquisition</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Supplier">{asset.supplier?.name}</Field>
                <Field label="Acquisition date">{asset.acquisitionDate && formatDate(asset.acquisitionDate)}</Field>
                <Field label="Acquisition price"><span className="tabular-nums">{formatETB(asset.acquisitionPrice)}</span></Field>
                <Field label="Warranty">
                  {asset.warrantyExpiry && (
                    <>
                      {formatDate(asset.warrantyExpiry)}
                      {new Date(asset.warrantyExpiry) < new Date() && <span className="block text-caption text-warning-strong">Expired</span>}
                    </>
                  )}
                </Field>
                <Field label="Notes" className="sm:col-span-2 lg:col-span-4">{asset.notes && <span className="whitespace-pre-line">{asset.notes}</span>}</Field>
              </dl>
            </CardContent>
          </Card>

          <HistoryCard assetId={asset.id} />
        </div>

        <div className="space-y-5">
          <AssetOperations asset={asset} />
          <PhotoCard asset={asset} canEdit={can('assets.update') && editable} />
          {can('assets.qr') && <QrCard asset={asset} onLabel={downloadLabel} labelPending={labels.isPending} />}
        </div>
      </div>

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={asset.isArchived ? `Restore ${asset.assetCode}?` : `Archive ${asset.assetCode}?`}
        description={
          asset.isArchived
            ? 'The property returns to the active list and can be edited and issued again.'
            : 'Archived property is hidden from the active list and cannot be edited. Its records and history are kept, and it can be restored at any time.'
        }
        confirmLabel={asset.isArchived ? 'Restore' : 'Archive'}
        destructive={!asset.isArchived}
        loading={archive.isPending}
        onConfirm={toggleArchive}
      />
    </>
  );
}

// ─────────────────────────── Photo ───────────────────────────

function PhotoCard({ asset, canEdit }: { asset: AssetDetail; canEdit: boolean }) {
  const { uploadPhoto, removePhoto } = useAssetMutations();
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) return void toast.error(problem);
    uploadPhoto.mutate({ id: asset.id, file }, { onSuccess: () => toast.success('Photo updated.'), onError: (err) => toast.error(errorMessage(err)) });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Photo</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {asset.photoUrl ? (
          <img src={asset.photoUrl} alt={`Photo of ${asset.name}`} className="aspect-[4/3] w-full rounded-lg border border-border bg-muted object-contain" />
        ) : (
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted text-muted-foreground">
            <ImageOff className="size-6" aria-hidden />
            <span className="text-label">No photo yet</span>
          </div>
        )}
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="flex-1" asChild disabled={uploadPhoto.isPending}>
              <label className="cursor-pointer">
                <ImagePlus /> {uploadPhoto.isPending ? 'Uploading…' : asset.photoUrl ? 'Replace' : 'Upload photo'}
                <input type="file" accept={PHOTO_TYPES.join(',')} className="sr-only" onChange={onFile} aria-label="Upload property photo" disabled={uploadPhoto.isPending} />
              </label>
            </Button>
            {asset.photoUrl && (
              <Button variant="outline" size="sm" onClick={() => setConfirmRemove(true)} aria-label="Remove photo">
                <Trash2 />
              </Button>
            )}
          </div>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="Remove this photo?"
        description="The photo file is deleted. You can upload a new one at any time."
        confirmLabel="Remove photo"
        destructive
        loading={removePhoto.isPending}
        onConfirm={() =>
          removePhoto.mutate(asset.id, {
            onSuccess: () => {
              toast.success('Photo removed.');
              setConfirmRemove(false);
            },
            onError: (err) => toast.error(errorMessage(err)),
          })
        }
      />
    </Card>
  );
}

// ─────────────────────────── QR ───────────────────────────

function QrCard({ asset, onLabel, labelPending }: { asset: AssetDetail; onLabel: () => void; labelPending: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>QR code</CardTitle>
        <CardDescription>Permanent: it stays the same when the property moves, changes custodian or changes condition.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <img
          src={qrImageUrl(asset.id, 'svg')}
          alt={`QR code for ${asset.assetCode}`}
          className="mx-auto aspect-square w-full max-w-56 rounded-lg border border-border bg-white p-2"
        />
        <p className="text-center font-mono text-label font-medium">{asset.assetCode}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href={qrImageUrl(asset.id, 'png', true)} download>
              <FileImage /> PNG
            </a>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={qrImageUrl(asset.id, 'svg', true)} download>
              <QrCode /> SVG
            </a>
          </Button>
          <Button variant="outline" size="sm" className="col-span-2" onClick={onLabel} loading={labelPending}>
            <Printer /> Printable label (PDF)
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ─────────────────────────── History ───────────────────────────

const EVENT_ICONS: Record<string, LucideIcon> = {
  REGISTERED: PackagePlus,
  UPDATED: Pencil,
  ISSUED: PackageCheck,
  RETURNED: Undo2,
  TRANSFERRED: ArrowLeftRight,
  MAINTENANCE: Wrench,
  DISPOSAL: Trash2,
  AUDIT: ClipboardCheck,
  ARCHIVED: Archive,
  RESTORED: ArchiveRestore,
  PHOTO_UPDATED: ImagePlus,
  PHOTO_REMOVED: ImageOff,
};

function HistoryCard({ assetId }: { assetId: number }) {
  const { data, isLoading, error, refetch } = useAssetHistory(assetId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>History</CardTitle>
        <CardDescription>Every registration, edit, issue, return, transfer, maintenance, disposal and audit check, newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading || !data ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading history">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : data.length === 0 ? (
          <EmptyState icon={History} title="No history yet" />
        ) : (
          <ol aria-label="Property history" className="relative space-y-4 border-l border-border pl-6">
            {data.map((e, i) => (
              <HistoryItem key={`${e.type}-${e.at}-${i}`} event={e} />
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function HistoryItem({ event }: { event: HistoryEvent }) {
  const Icon = EVENT_ICONS[event.type] ?? History;
  return (
    <li className="relative">
      <span className="absolute top-0 -left-[37px] flex size-6 items-center justify-center rounded-full border border-border bg-card text-primary">
        <Icon className="size-3.5" aria-hidden />
      </span>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-medium">
          {event.title}
          {event.reference && <span className="ml-2 font-mono text-caption font-normal text-muted-foreground">{event.reference}</span>}
        </p>
        <time dateTime={event.at} className="text-caption text-muted-foreground">
          {formatDateTime(event.at)}
        </time>
      </div>
      {event.detail && <p className="text-label text-muted-foreground">{event.detail}</p>}
      {event.by && <p className="text-caption text-muted-foreground">By {event.by}</p>}
    </li>
  );
}
