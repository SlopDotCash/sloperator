import { Exit } from "effect";
import { createContext, use } from "react";

export const accepted = async (sent: Promise<Exit.Exit<unknown, unknown>>): Promise<boolean> => Exit.isSuccess(await sent);

export interface Option {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
}

export type Question =
  | { readonly kind: "Confirming"; readonly text: string; readonly detail?: string; readonly yes: string; readonly run: () => void }
  | { readonly kind: "Typing"; readonly label: string; readonly initial: string; readonly multiline?: boolean; readonly hint?: string; readonly done: (text: string) => void }
  | { readonly kind: "Choosing"; readonly title: string; readonly options: readonly Option[] | undefined; readonly empty: string; readonly failed?: string; readonly filter?: boolean; readonly pick: (id: string) => void }
  | { readonly kind: "Reading"; readonly title: string; readonly about?: string; readonly text: string }
  | { readonly kind: "Helping" };

export interface Asker {
  ask(this: void, question: Question): void;
  update(this: void, change: (question: Question) => Question): void;
}

export const AskContext = createContext<Asker | undefined>(undefined);

export function useAsker(): Asker {
  const asker = use(AskContext);
  if (!asker) throw new Error("A question was asked outside the terminal");
  return asker;
}


