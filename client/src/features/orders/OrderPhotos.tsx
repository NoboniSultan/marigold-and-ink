/**
 * Customizable items on an order (milestone 14b, ADR 0026): the customer's photos of the
 * colors or design they have in mind (their written request is shown with the items). The customer adds or removes photos (up to
 * 3 per item) once the order is paid, until it's sent; the admin sees them and can remove
 * any. The photos' links expire in minutes; useOrderPhotos keeps them fresh.
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { OrderItem, OrderPhoto } from '@shared/types/order.ts';
import { ApiError, formMessage } from '../../api/client.ts';
import { ordersApi } from '../../api/endpoints.ts';
import { queryKeys, useOrderPhotos } from '../../api/queries.ts';
import { COPY } from '../../content/copy.ts';
import { FilePicker, REFERENCE_ACCEPT, formatBytes } from '../files/CommissionFiles.tsx';
import styles from '../files/files.module.css';
import sectionStyles from '../../pages/SimplePage.module.css';

const TEXT = COPY.shop.customization;

function ItemPhotos({
  orderId,
  item,
  photos,
  limit,
  maxBytes,
  canAdd,
  canRemove,
}: {
  orderId: number;
  item: OrderItem;
  photos: OrderPhoto[];
  limit: number;
  maxBytes: number;
  canAdd: boolean;
  canRemove: boolean;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [removing, setRemoving] = useState<number | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.orderPhotos(orderId) });
  const room = limit - photos.length;

  /** Uploads one at a time; files over the size limit are refused before uploading. */
  async function uploadAll(files: File[]) {
    setErrors([]);
    const problems: string[] = [];
    for (const file of files) {
      if (file.size > maxBytes) {
        problems.push(`${file.name}: too large (the limit is ${formatBytes(maxBytes)})`);
        continue;
      }
      setBusy(file.name);
      try {
        await ordersApi.uploadPhoto(orderId, item.id, file);
      } catch (err) {
        problems.push(`${file.name}: ${formMessage(err)}`);
        if (err instanceof ApiError && err.code === 'PHOTO_LIMIT') break;
      }
    }
    setBusy(null);
    setErrors(problems);
    await refresh();
  }

  async function remove(photo: OrderPhoto) {
    setRemoving(photo.id);
    setErrors([]);
    try {
      await ordersApi.removePhoto(orderId, photo.id);
      await refresh();
    } catch (err) {
      setErrors([formMessage(err)]);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <li className={sectionStyles.field}>
      <strong>
        {item.productName} ({item.variantName})
      </strong>
      {photos.length > 0 && (
        <ul className={styles.grid} aria-label={`Photos for ${item.productName}`}>
          {photos.map((photo) => (
            <li key={photo.id} className={styles.tile}>
              <a href={photo.url} target="_blank" rel="noreferrer">
                <img src={photo.url} alt={photo.originalFilename ?? 'Design photo'} />
              </a>
              <span className={styles.name}>{photo.originalFilename}</span>
              {canRemove && (
                <button
                  type="button"
                  className={styles.linkButton}
                  disabled={removing === photo.id}
                  onClick={() => remove(photo)}
                >
                  {removing === photo.id ? 'Removing…' : 'Remove'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {busy && (
        <p className={styles.hint} role="status">
          Uploading {busy}…
        </p>
      )}
      {errors.length > 0 && (
        <ul className={styles.error} role="alert">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      {canAdd && room > 0 && (
        <div className={styles.picker}>
          <FilePicker
            label={`Add photos for ${item.productName}`}
            accept={REFERENCE_ACCEPT}
            multiple
            disabled={busy !== null}
            onFiles={(files) => uploadAll(files.slice(0, room))}
          />
        </div>
      )}
    </li>
  );
}

/** The order's customizable items, or nothing when it has none. */
export function OrderPhotos({
  orderId,
  items,
  admin = false,
  className,
}: {
  orderId: number;
  items: OrderItem[];
  admin?: boolean;
  className?: string;
}) {
  const custom = items.filter((item) => item.customizable);
  const photos = useOrderPhotos(orderId, { enabled: custom.length > 0 });
  if (custom.length === 0) return null;

  const meta = photos.data?.meta;
  return (
    <section className={className} aria-labelledby="order-photos-heading">
      <h2 id="order-photos-heading">{TEXT.photosHeading}</h2>
      {!admin && meta?.open && meta.enabled && <p className={styles.hint}>{TEXT.photosHint}</p>}
      {photos.isError && (
        <p className={styles.error} role="alert">
          The photos couldn&apos;t load.
        </p>
      )}
      <ul className={sectionStyles.form} aria-label="Customized items">
        {custom.map((item) => (
          <ItemPhotos
            key={item.id}
            orderId={orderId}
            item={item}
            photos={(photos.data?.data ?? []).filter((p) => p.orderItemId === item.id)}
            limit={meta?.limitPerItem ?? 0}
            maxBytes={meta?.maxBytes ?? 0}
            canAdd={!admin && Boolean(meta?.enabled && meta.open)}
            canRemove={admin || Boolean(meta?.open)}
          />
        ))}
      </ul>
    </section>
  );
}
