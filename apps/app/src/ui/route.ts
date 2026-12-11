export const views = ["Accounts", "Maintainer", "Contributor"] as const;
export type View = (typeof views)[number];

export function isDemoLocation(): boolean {
  const { pathname, search } = window.location;
  return pathname === "/demo" || pathname.startsWith("/demo/") || new URLSearchParams(search).get("demo") === "1";
}
