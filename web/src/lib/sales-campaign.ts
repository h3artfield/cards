import type { StoreSettings } from "./types";
export function campaignCode(value: unknown) {
  return typeof value === "string" && /^(scout|atlas|beacon|reel|pulse)-pickup-v1-[abc]$/.test(value)
    ? value
    : undefined;
}
export type Conversion = {
  shop: string;
  agent: string;
  variant: string;
  stage: "Started" | "Trial" | "Active" | "Attention";
  at: string;
};
export function conversions(stores: StoreSettings[]): Conversion[] {
  const seen = new Set<string>();
  return stores
    .flatMap<Conversion>((s) => {
      const code = campaignCode(s.signupCampaign);
      if (!code || seen.has(s.id)) return [];
      seen.add(s.id);
      const status = s.subscription?.status;
      const confirmed = s.signupPending === false && !!s.subscription?.stripeSubscriptionId;
      const stage =
        confirmed && status === "active"
          ? "Active"
          : confirmed && status === "trialing"
            ? "Trial"
            : status === "canceled" || status === "past_due"
              ? "Attention"
              : "Started";
      return [
        {
          shop: s.storeName,
          agent: code.split("-")[0],
          variant: code.slice(-1),
          stage,
          at: s.subscription?.updatedAt ?? "",
        },
      ];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
