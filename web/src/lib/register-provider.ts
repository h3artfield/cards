export const registerNames = {
  shopify: "Shopify",
  square: "Square",
  clover: "Clover",
  other: "Other register",
  standalone: "No register integration",
} as const;
export type RegisterProvider = keyof typeof registerNames;
export function registerProvider(value: unknown): RegisterProvider | undefined {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(registerNames, value)
    ? (value as RegisterProvider)
    : undefined;
}
