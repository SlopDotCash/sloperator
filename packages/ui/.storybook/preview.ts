import "./preview.css";

/** The toolbar's theme switch sets the class the tokens' dark values hang on. */
export default {
  globalTypes: { theme: { toolbar: { icon: "contrast", items: ["light", "dark"], dynamicTitle: true } } },
  initialGlobals: { theme: "light" },
  beforeEach: (context: { globals?: { theme?: string } }) => {
    const theme = context.globals?.theme ?? "light";
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.classList.toggle("light", theme === "light");
  },
};
