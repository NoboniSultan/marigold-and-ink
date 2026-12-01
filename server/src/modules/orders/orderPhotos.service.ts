/**
 * Customers' photos for customizable shop items (milestone 14b, ADR 0026).
 *
 * - The order's client adds up to 3 photos per customizable item once the order is paid,
 *   until it's sent or collected; they can remove their own photos while that's open. The
 *   admin sees them, and can remove any.
 * - Each photo is re-encoded like a commission reference photo (no location or camera
 *   data), kept in private storage, and read through signed links that expire in minutes.
 * - A sweep deletes them 90 days after the order is delivered or refunded, and they're
 *   deleted with the customer's account.
 */
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { OrderPhoto, OrderPhotosResponse } from '@shared/types/order.ts';
import type { FileStorage } from '../../adapters/r2Storage.ts';
import { withTransaction } from '../../db/transaction.ts';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../errors/index.js';
import { assertCanAccessOwnedResource } from '../../lib/authorization.js';
import { logger } from '../../lib/logger.js';
import * as filesService from '../files/files.service.ts';
import * as ordersRepository from './orders.repository.ts';
import * as orderPhotosRepository from './orderPhotos.repository.ts';
import type { OrderPhotoRecord } from './orderPhotos.repository.ts';
import {
  ENDED_STATUSES,
  PHOTO_LIMIT,
  PHOTO_LINK_SECONDS,
  PHOTO_MAX_BYTES,
  photoCutoff,
  photosOpen,
} from './orderPhotos.rules.ts';

interface SessionUser {
  id: number;
  role: 'client' | 'admin';
}

export interface Upload {
  data: Buffer;
  /** The name the browser sent (X-Filename), URI-encoded. */
  filename?: string;
}

const orderNotFound = () => new NotFoundError('Order not found', { code: 'ORDER_NOT_FOUND' });

function requireStorage(storage: FileStorage | null | undefined): FileStorage {
  if (!storage) {
    throw new ServiceUnavailableError("Photo uploads aren't available yet.", {
      code: 'FILES_UNAVAILABLE',
    });
  }
  return storage;
}

/** The order, if this user may see it (its client, or the admin). */
async function orderFor(user: SessionUser, orderId: number, tx?: PoolClient) {
  const order = await ordersRepository.findById(orderId, tx, { forUpdate: Boolean(tx) });
  if (!order) throw orderNotFound();
  assertCanAccessOwnedResource(user, order.clientId);
  return order;
}

function assertOpen(status: Parameters<typeof photosOpen>[0]) {
  if (!photosOpen(status)) {
    throw new ConflictError('Photos can only be changed until the order is sent', {
      code: 'PHOTOS_CLOSED',
      details: { status },
    });
  }
}

async function toView(photo: OrderPhotoRecord, storage: FileStorage): Promise<OrderPhoto> {
  return {
    id: photo.id,
    orderItemId: photo.orderItemId,
    originalFilename: photo.originalFilename,
    width: photo.width,
    height: photo.height,
    createdAt: photo.createdAt.toISOString(),
    url: await storage.signedUrl(photo.storageKey, { expiresInSeconds: PHOTO_LINK_SECONDS }),
  };
}

/** An order's photos, for its client or the admin, and whether they can be changed now. */
export async function listPhotos(
  user: SessionUser,
  orderId: number,
  { storage }: { storage?: FileStorage | null },
): Promise<OrderPhotosResponse> {
  const order = await orderFor(user, orderId);
  const meta = {
    enabled: Boolean(storage),
    open: photosOpen(order.status),
    limitPerItem: PHOTO_LIMIT,
    maxBytes: PHOTO_MAX_BYTES,
  };
  if (!storage) return { data: [], meta };
  const photos = await orderPhotosRepository.listForOrder(orderId);
  return { data: await Promise.all(photos.map((p) => toView(p, storage))), meta };
}

/**
 * Adds a photo to one of the order's customizable items. The bytes are stored first; the
 * row is then recorded under the order's lock, which checks again that the order is still
 * open and the item has room (two uploads at once can't both take the last place). If the
 * row is refused, the stored object is removed again.
 */
export async function uploadPhoto(
  user: SessionUser,
  orderId: number,
  itemId: number,
  upload: Upload,
  { storage }: { storage?: FileStorage | null },
): Promise<OrderPhoto> {
  const store = requireStorage(storage);
  const order = await orderFor(user, orderId);
  assertOpen(order.status);
  const item = (await ordersRepository.itemsFor([orderId])).find((i) => i.id === itemId);
  if (!item) throw new NotFoundError('Item not found', { code: 'ORDER_ITEM_NOT_FOUND' });
  if (!item.customizable) {
    throw new BusinessRuleError("This item can't be customized, so it doesn't take photos", {
      code: 'ITEM_NOT_CUSTOMIZABLE',
    });
  }
  if (upload.data.length === 0) {
    throw new ValidationError('Send the file as the request body', { code: 'FILE_REQUIRED' });
  }
  if (upload.data.length > PHOTO_MAX_BYTES) {
    throw new ValidationError('A photo can be at most 15 MB', { code: 'FILE_TOO_LARGE' });
  }
  const image = await filesService.prepareCustomerPhoto(upload);

  const storageKey = `orders/${orderId}/items/${itemId}/${randomUUID()}.jpg`;
  await store.put({ key: storageKey, body: image.data, contentType: 'image/jpeg' });
  try {
    const record = await withTransaction(async (tx) => {
      const locked = await orderFor(user, orderId, tx);
      assertOpen(locked.status);
      if ((await orderPhotosRepository.countForItem(itemId, tx)) >= PHOTO_LIMIT) {
        throw new BusinessRuleError(`An item can have at most ${PHOTO_LIMIT} photos`, {
          code: 'PHOTO_LIMIT',
          details: { limit: PHOTO_LIMIT },
        });
      }
      const fields = {
        orderItemId: itemId,
        uploadedByUserId: user.id,
        storageKey,
        originalFilename: image.filename,
        contentType: 'image/jpeg',
        sizeBytes: image.data.length,
        width: image.width,
        height: image.height,
      };
      const { id, createdAt } = await orderPhotosRepository.insertPhoto(fields, tx);
      return { ...fields, id, orderId, createdAt };
    });
    return await toView(record, store);
  } catch (err) {
    await store.remove([storageKey]).catch((removeErr) => {
      logger.warn({ err: removeErr, storageKey }, 'could not remove a refused upload');
    });
    throw err;
  }
}

/**
 * Removes a photo. The admin may remove any; the client only their own order's photos,
 * and only until the order is sent.
 */
export async function deletePhoto(
  user: SessionUser,
  orderId: number,
  photoId: number,
  { storage }: { storage?: FileStorage | null },
): Promise<void> {
  const store = requireStorage(storage);
  const order = await orderFor(user, orderId);
  const photo = await orderPhotosRepository.findById(photoId);
  if (!photo || photo.orderId !== orderId) {
    throw new NotFoundError('Photo not found', { code: 'PHOTO_NOT_FOUND' });
  }
  if (user.role !== 'admin') {
    if (photo.uploadedByUserId !== user.id) {
      throw new ForbiddenError('You can only remove photos you added', {
        code: 'PHOTO_FORBIDDEN',
      });
    }
    assertOpen(order.status);
  }
  // Storage first: if that fails, the row stays and the removal can be tried again.
  await store.remove([photo.storageKey]);
  await orderPhotosRepository.deleteByIds([photo.id]);
}

/**
 * Account deletion, inside its transaction: removes the client's photos and clears their
 * requests from their orders. Returns the photos' storage keys, to remove from storage once
 * the deletion has committed.
 */
export async function takeForDeletedClient(
  clientId: number,
  { client }: { client: PoolClient },
): Promise<string[]> {
  await ordersRepository.clearCustomizationsForClient(clientId, client);
  return orderPhotosRepository.deleteForClient(clientId, client);
}

/**
 * The expiry sweep: deletes photos 90 days after their order was delivered or refunded.
 * Runs with the files sweep (startup, then daily). Never throws; returns how many it deleted.
 */
export async function purgeExpiredOrderPhotos(
  storage: FileStorage | null | undefined,
  now = new Date(),
): Promise<number> {
  if (!storage) return 0;
  try {
    const expired = await orderPhotosRepository.listExpired(ENDED_STATUSES, photoCutoff(now));
    if (expired.length === 0) return 0;
    // Storage first: a photo whose bytes couldn't be removed keeps its row for next time.
    await storage.remove(expired.map((p) => p.storageKey));
    await orderPhotosRepository.deleteByIds(expired.map((p) => p.id));
    logger.info({ count: expired.length }, 'expired order photos deleted');
    return expired.length;
  } catch (err) {
    logger.error({ err }, 'the expired order photos sweep failed; it will run again later');
    return 0;
  }
}
