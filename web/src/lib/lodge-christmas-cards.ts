import sharp from "sharp";
import { requireFirestore } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import {
  cardsForGallery,
  christmasStoragePaths,
  pictureIsMine,
  type ChristmasGalleryCard,
} from "@/lib/christmas-gallery";
import { deleteStoredObject, uploadStoredDataUrl } from "@/lib/storage/card-images";

export type LodgeChristmasCard = ChristmasGalleryCard;

function wall(storeId: string) {
  return requireFirestore().collection(COLLECTIONS.stores).doc(storeId).collection(COLLECTIONS.christmasCards);
}

function httpsUrl(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://") ? value : null;
}

function cardFromDoc(id: string, data: FirebaseFirestore.DocumentData): LodgeChristmasCard | null {
  const image = httpsUrl(data.image) ?? (typeof data.image === "string" && data.image.startsWith("data:image/") ? data.image : "");
  if (!image) return null;
  return {
    id,
    name: typeof data.name === "string" && data.name.trim() ? data.name : "Card",
    setName: typeof data.setName === "string" ? data.setName : "",
    image,
    thumb: httpsUrl(data.thumb),
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    hidden: data.hidden === true,
    ownerKey: typeof data.ownerKey === "string" ? data.ownerKey : null,
  };
}

/** A smaller picture for the shop homepage. The full painting stays on `image`. */
export async function christmasThumb(bytes: Buffer): Promise<Buffer | null> {
  try {
    return await sharp(bytes)
      .rotate()
      .resize(430, 575, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

async function storeThumb(storeId: string, id: string, bytes: Buffer): Promise<string | null> {
  const thumb = await christmasThumb(bytes);
  if (!thumb) return null;
  const stored = await uploadStoredDataUrl(
    `christmas/${storeId}/${id}-thumb`,
    `data:image/jpeg;base64,${thumb.toString("base64")}`,
  );
  return stored.url;
}

export async function listChristmasCards(
  storeId: string,
  options?: { includeHidden?: boolean; limit?: number | null },
): Promise<LodgeChristmasCard[]> {
  const snap = await wall(storeId).orderBy("createdAt", "desc").get();
  const cards = snap.docs.flatMap((doc) => {
    const card = cardFromDoc(doc.id, doc.data());
    return card ? [card] : [];
  });
  if (options?.includeHidden) return cards;
  return cardsForGallery(cards, options?.limit ?? null);
}

export async function addChristmasCard(input: {
  storeId: string;
  name: string;
  setName: string;
  mime: string;
  base64: string;
  ownerKey?: string | null;
}): Promise<LodgeChristmasCard> {
  const mime = /^image\/(jpeg|png|webp)$/.test(input.mime) ? input.mime : "image/jpeg";
  const dataUrl = `data:${mime};base64,${input.base64}`;
  const createdAt = new Date().toISOString();
  const ref = wall(input.storeId).doc();
  const stored = await uploadStoredDataUrl(`christmas/${input.storeId}/${ref.id}`, dataUrl);
  const thumb = await storeThumb(input.storeId, ref.id, Buffer.from(input.base64, "base64")).catch(() => null);
  await ref.set({
    name: input.name.slice(0, 120),
    setName: input.setName.slice(0, 120),
    image: stored.url,
    ...(thumb ? { thumb } : {}),
    storagePath: stored.path,
    createdAt,
    hidden: false,
    ...(input.ownerKey ? { ownerKey: input.ownerKey } : {}),
  });

  return {
    id: ref.id,
    name: input.name.slice(0, 120),
    setName: input.setName.slice(0, 120),
    image: stored.url,
    thumb,
    createdAt,
    hidden: false,
    ownerKey: input.ownerKey ?? null,
  };
}

/** Remove a painting only when this browser is the one that made it. */
export async function deleteOwnedChristmasCard(storeId: string, id: string, ownerKey: string): Promise<boolean> {
  if (!/^[\w-]+$/.test(id) || !/^[a-f0-9]{64}$/.test(ownerKey)) return false;
  const snap = await wall(storeId).doc(id).get();
  if (!snap.exists) return false;
  const stored = snap.data()?.ownerKey;
  if (typeof stored !== "string" || !pictureIsMine(stored, ownerKey)) return false;
  return deleteChristmasCard(storeId, id);
}

/** Remove a painting from the wall and from storage. */
export async function deleteChristmasCard(storeId: string, id: string): Promise<boolean> {
  if (!/^[\w-]+$/.test(id)) return false;
  const ref = wall(storeId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return false;
  const data = snap.data() ?? {};
  const paths = christmasStoragePaths({
    storagePath: typeof data.storagePath === "string" ? data.storagePath : null,
    image: typeof data.image === "string" ? data.image : null,
    thumb: typeof data.thumb === "string" ? data.thumb : null,
  });
  await Promise.all(paths.map((path) => deleteStoredObject(path).catch(() => undefined)));
  await ref.delete();
  return true;
}

export async function setChristmasCardHidden(
  storeId: string,
  id: string,
  hidden: boolean,
): Promise<LodgeChristmasCard | null> {
  if (!/^[\w-]+$/.test(id)) return null;
  const ref = wall(storeId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;
  await ref.set({ hidden }, { merge: true });
  return cardFromDoc(id, { ...snap.data(), hidden });
}

/** Make homepage-sized pictures for cards that were saved before thumbs existed. */
export async function fillMissingChristmasThumbs(storeId: string): Promise<number> {
  const snap = await wall(storeId).get();
  let filled = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    if (httpsUrl(data.thumb)) continue;
    const image = httpsUrl(data.image);
    if (!image) continue;
    const res = await fetch(image);
    if (!res.ok) continue;
    const thumb = await storeThumb(storeId, doc.id, Buffer.from(await res.arrayBuffer()));
    if (!thumb) continue;
    await doc.ref.set({ thumb }, { merge: true });
    filled += 1;
  }
  return filled;
}
