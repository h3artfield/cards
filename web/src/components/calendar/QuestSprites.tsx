/** Small pixel marks for the quest board. They are drawings, not a picture of the page. */

type Mark = "lantern" | "scroll" | "dice" | "mug" | "flag";

const MARKS: Record<string, Mark> = {
  prerelease: "lantern",
  set_release: "lantern",
  magic: "scroll",
  commander: "scroll",
  standard: "scroll",
  pokemon: "mug",
  lorcana: "flag",
  riftbound: "dice",
  warhammer: "flag",
};

export function questMarkFor(categoryId: string | undefined): Mark {
  return (categoryId && MARKS[categoryId]) || "lantern";
}

export function QuestSprite({ categoryId, className }: { categoryId?: string; className?: string }) {
  const mark = questMarkFor(categoryId);
  return (
    <svg className={className} viewBox="0 0 16 16" width="64" height="64" aria-hidden shapeRendering="crispEdges">
      {mark === "lantern" ? <Lantern /> : null}
      {mark === "scroll" ? <Scroll /> : null}
      {mark === "dice" ? <Dice /> : null}
      {mark === "mug" ? <Mug /> : null}
      {mark === "flag" ? <Flag /> : null}
    </svg>
  );
}

function Lantern() {
  return (
    <>
      <rect x="7" y="1" width="2" height="2" fill="#b9a184" />
      <rect x="5" y="3" width="6" height="1" fill="#51443d" />
      <rect x="4" y="4" width="8" height="8" fill="#f1913d" />
      <rect x="6" y="6" width="4" height="4" fill="#ffd0a4" />
      <rect x="5" y="12" width="6" height="1" fill="#51443d" />
      <rect x="7" y="13" width="2" height="2" fill="#30231f" />
    </>
  );
}

function Scroll() {
  return (
    <>
      <rect x="3" y="2" width="10" height="12" fill="#b9a184" />
      <rect x="2" y="3" width="2" height="10" fill="#efe3d2" />
      <rect x="12" y="3" width="2" height="10" fill="#8c7358" />
      <rect x="5" y="5" width="6" height="1" fill="#30231f" />
      <rect x="5" y="8" width="5" height="1" fill="#30231f" />
      <rect x="5" y="11" width="4" height="1" fill="#30231f" />
    </>
  );
}

function Dice() {
  return (
    <>
      <rect x="3" y="3" width="10" height="10" fill="#efe3d2" />
      <rect x="5" y="5" width="2" height="2" fill="#100e14" />
      <rect x="9" y="5" width="2" height="2" fill="#100e14" />
      <rect x="7" y="7" width="2" height="2" fill="#100e14" />
      <rect x="5" y="9" width="2" height="2" fill="#100e14" />
      <rect x="9" y="9" width="2" height="2" fill="#100e14" />
    </>
  );
}

function Mug() {
  return (
    <>
      <rect x="3" y="4" width="8" height="8" fill="#b9a184" />
      <rect x="4" y="5" width="6" height="2" fill="#6b4a32" />
      <rect x="11" y="6" width="2" height="4" fill="#efe3d2" />
      <rect x="4" y="12" width="7" height="1" fill="#51443d" />
    </>
  );
}

function Flag() {
  return (
    <>
      <rect x="3" y="2" width="2" height="12" fill="#51443d" />
      <rect x="5" y="3" width="8" height="6" fill="#f1913d" />
      <rect x="5" y="3" width="8" height="1" fill="#100e14" />
      <rect x="5" y="8" width="8" height="1" fill="#100e14" />
    </>
  );
}
