"use client";

import { authContainer, authPage } from "@/lib/customer-auth-ui";

export function CustomerAuthShell({
  children,
  /** The dashboard tab strip needs a little more width than sign-in forms. */
  wide = false,
  /** Binder and card lists need room for faces and full names on desktop. */
  roomy = false,
  edge = false,
  backdrop,
}: {
  children: React.ReactNode;
  wide?: boolean;
  roomy?: boolean;
  edge?: boolean;
  /** A store's own scene, drawn behind the page (the Lodge's night sky). Decoration only. */
  backdrop?: React.ReactNode;
}) {
  const width = edge
    ? "w-full max-w-none px-0 pt-3 pb-10"
    : roomy
      ? "w-full max-w-3xl pt-3 pb-10 sm:max-w-4xl sm:px-8 lg:max-w-6xl lg:px-10"
      : wide
        ? "max-w-lg pt-3 pb-10 sm:pb-16"
        : "max-w-md py-10";

  return (
    <div className={`${backdrop ? `${authPage} auth-page-ground--scene` : authPage}${edge ? " auth-page-ground--fill" : ""}`}>
      {backdrop ? (
        <div className="auth-scene" aria-hidden="true">
          {backdrop}
        </div>
      ) : null}
      <div
        data-binder-root={edge ? "" : undefined}
        className={`mx-auto flex min-h-screen flex-col ${edge ? "px-3" : "px-6"} ${width}`}
      >
        {children}
      </div>
    </div>
  );
}
