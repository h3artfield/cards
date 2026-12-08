import { redirect } from "next/navigation";

/** Decks live on Collection, under the Decks / Binder toggle. */
export default async function MyDecksPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  redirect(`/s/${encodeURIComponent(slug)}/collection?view=decks`);
}
