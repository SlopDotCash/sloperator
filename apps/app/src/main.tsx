import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./main.css";
import { isDemoLocation } from "./ui/route.ts";

if ("__TAURI_INTERNALS__" in globalThis || isDemoLocation()) {
  await import("./runtime.tsx");
} else {
  const mount = document.getElementById("root");
  if (!mount) throw new Error("Missing #root element");
  const { LandingPage } = await import("./ui/LandingPage.tsx");
  createRoot(mount).render(<StrictMode><LandingPage /></StrictMode>);
}
