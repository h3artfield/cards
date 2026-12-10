import { requireFirestore } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { deleteStoredObject, uploadStoredDataUrl } from "@/lib/storage/card-images";

const MAX_LIST = 60;
const MAX_KEEP = 120;

export type LodgeChristmasCard = {
  id: string;
  name: string;
  setName: string;
  image: string;
  createdAt: string;
};

function wall(storeId: string) {
  return requireFirestore().collection(COLLECTIONS.stores).doc(storeId).collection(COLLECTIONS.christmasCards);
}

function cardFromDoc(id: string, data: FirebaseFirestore.DocumentData): LodgeChristmasCard | null {
  const image = typeof data.image === "string" ? data.image : "";
  if (!image.startsWith("https://") && !image.startsWith("data:image/")) return null;
  return {
    id,
    name: typeof data.name === "string" && data.name.trim() ? data.name : "Card",
    setName: typeof data.setName === "string" ? data.setName : "",
    image,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
  };
}

export async function listChristmasCards(storeId: string): Promise<LodgeChristmasCard[]> {
  const snap = await wall(storeId).orderBy("createdAt", "desc").limit(MAX_LIST).get();
  return snap.docs.flatMap((doc) => {
    const card = cardFromDoc(doc.id, doc.data());
    return card ? [card] : [];
  });
}

export async function addChristmasCard(input: {
  storeId: string;
  name: string;
  setName: string;
  mime: string;
  base64: string;
}): Promise<LodgeChristmasCard> {
  const mime = /^image\/(jpeg|png|webp)$/.test(input.mime) ? input.mime : "image/jpeg";
  const dataUrl = `data:${mime};base64,${input.base64}`;
  const createdAt = new Date().toISOString();
  const ref = wall(input.storeId).doc();
  const stored = await uploadStoredDataUrl(`christmas/${input.storeId}/${ref.id}`, dataUrl);
  await ref.set({
    name: input.name.slice(0, 120),
    setName: input.setName.slice(0, 120),
    image: stored.url,
    storagePath: stored.path,
    createdAt,
  });

  const extra = await wall(input.storeId).orderBy("createdAt", "desc").offset(MAX_KEEP).limit(20).get();
  if (!extra.empty) {
    const batch = requireFirestore().batch();
    for (const doc of extra.docs) {
      const path = doc.data().storagePath;
      if (typeof path === "string" && path.startsWith(`christmas/${input.storeId}/`)) {
        await deleteStoredObject(path).catch(() => undefined);
      }
      batch.delete(doc.ref);
    }
    await batch.commit();
  }

  return {
    id: ref.id,
    name: input.name.slice(0, 120),
    setName: input.setName.slice(0, 120),
    image: stored.url,
    createdAt,
  };
}
