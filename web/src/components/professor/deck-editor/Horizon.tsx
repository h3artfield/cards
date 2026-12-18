import { useState } from "react";
import { scryfallNamedArtCropUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";

const artwork: Record<string, string> = {
  "Miirym, Sentinel Wyrm": "miirym",
  "Tawnos, the Toymaker": "tawnos",
  "Thranduil, Sindarin Liege": "thranduil",
};
export function CommanderLandscape({ name, printing }: { name: string; printing?: string }) {
  const front = name.split(" //")[0];
  const edition = Object.hasOwn(artwork, front) ? artwork[front] : undefined;
  const [failed, fail] = useState(false);
  const [missing, hide] = useState(false);
  const ink = edition && !failed;
  return (
    <div className="vd-mural" data-edition={ink ? edition : "print"} aria-hidden>
      {missing && printing ? (
        <svg viewBox="53 90 382 248" preserveAspectRatio="xMidYMid slice">
          <image width="488" height="680" href={printing} />
        </svg>
      ) : (
        !missing && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            alt=""
            fetchPriority="high"
            decoding="async"
            src={ink ? "/professor/ink/" + edition + ".webp" : scryfallNamedArtCropUrl(name)}
            referrerPolicy="no-referrer"
            onError={() => (ink ? fail(true) : hide(true))}
          />
        )
      )}
    </div>
  );
}
