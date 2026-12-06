// spec/app/github/index.md, "There is an active account whenever the person holds any"; spec/app/accounts/roster.md, "There is an active account whenever the person holds any, and the counts agree with it"
import { always } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";
export * from "@antithesishq/bombadil/browser/defaults";

const agrees = extract(({ window }) => {
  interface Kept { readonly held: number; readonly active: string }
  interface Listed { readonly github?: readonly { readonly handle: string }[]; readonly accounts?: readonly { readonly id: string; readonly provider: string }[] }
  const read = (key: string): unknown => JSON.parse(window.localStorage.getItem(key) ?? "null");
  const directory = read("directory") as Listed | null;
  const matches = (kept: Kept | null, names: readonly string[]) => (kept?.held ?? 0) === names.length && ((kept?.active ?? "") === "" || names.includes(kept?.active ?? ""));
  return {
    github: matches(read("github") as Kept | null, (directory?.github ?? []).map((entry) => entry.handle)),
    accounts: ["Claude", "ChatGPT", "Grok", "Gemini"].every((provider) => matches(read(`roster/${provider}`) as Kept | null, (directory?.accounts ?? []).filter((entry) => entry.provider === provider).map((entry) => entry.id))),
  };
});

export const everyGitHubAccountHeldIsListed = always(() => agrees.current.github);

export const everySubscriptionAccountHeldIsListed = always(() => agrees.current.accounts);
