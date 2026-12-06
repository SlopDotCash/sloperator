import { expect, within } from "storybook/test";
import type { ComponentMeta } from "vibestack/stories";
import type { SelectProps } from "./Select.tsx";

export const meta: ComponentMeta<SelectProps> = {
  args: {
    "aria-label": "Account",
    defaultValue: "claude",
    children: (
      <>
        <option value="claude">Claude</option>
        <option value="chatgpt">ChatGPT</option>
      </>
    ),
  },
  play: {
    Error: ({ canvasElement }: { canvasElement: HTMLElement }) => expect(within(canvasElement).getByRole("combobox", { name: "Account" }).getAttribute("aria-invalid")).toBe("true"),
  },
};
