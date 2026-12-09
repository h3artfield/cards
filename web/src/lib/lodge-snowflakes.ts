import { requireFirestore } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";

const MAX_LIST = 40;
const MAX_KEEP = 80;
const DAILY_CAP = 6;

export type LodgeSnowflake = {
  id: string;
  image: string;
  createdAt: string;
};

function flakes(storeId: string) {
  return requireFirestore().collection(COLLECTIONS.stores).doc(storeId).collection(COLLECTIONS.snowflakes);
}

export async function listSnowflakes(storeId: string): Promise<LodgeSnowflake[]> {
  const snap = await flakes(storeId).orderBy("createdAt", "desc").limit(MAX_LIST).get();
  return snap.docs
    .map((doc) => {
      const data = doc.data() as { image?: unknown; createdAt?: unknown };
      return {
        id: doc.id,
        image: typeof data.image === "string" ? data.image : "",
        createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
      };
    })
    .filter((flake) => flake.image.startsWith("data:image/png;base64,"))
    .reverse();
}

function chicagoDay(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function addSnowflake(storeId: string, image: string, maker: string): Promise<LodgeSnowflake> {
  const existing = (await listSnowflakes(storeId)).find((flake) => flake.image === image);
  if (existing) return existing;

  const day = chicagoDay();
  const today = await flakes(storeId).where("day", "==", day).get();
  const mine = today.docs.filter((doc) => doc.data().maker === maker);
  if (mine.length >= DAILY_CAP) {
    throw new Error("daily");
  }

  const createdAt = new Date().toISOString();
  const ref = flakes(storeId).doc();
  await ref.set({ image, createdAt, maker, day });

  const extra = await flakes(storeId).orderBy("createdAt", "desc").offset(MAX_KEEP).limit(20).get();
  if (!extra.empty) {
    const batch = requireFirestore().batch();
    extra.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }
  return { id: ref.id, image, createdAt };
}
