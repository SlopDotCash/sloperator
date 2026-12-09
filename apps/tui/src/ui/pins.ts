import { useStdout } from "ink";
import { createContext, use } from "react";
import type { Board } from "../board.ts";
import { copied } from "./clipboard.ts";

export const PinsContext = createContext<Board | undefined>(undefined);

export function useCopy(): (text: string, what: string) => void {
  const pins = use(PinsContext);
  const { stdout } = useStdout();
  return (text, what) => {
    const how = copied(stdout, text);
    pins?.notify({ title: "Copied", body: `${what}, ${how}` });
  };
}
