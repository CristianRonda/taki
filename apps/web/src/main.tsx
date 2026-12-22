import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./styles.css";
import "./ui/night.css";
import "./ui/glass.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AdminApp } from "./admin/AdminApp";
import { Home } from "./home/Home";
import { DebugScreen } from "./debug/DebugScreen";
import { initLogger } from "./lib/logger";
import { PhoneApp } from "./phone/PhoneApp";
import { TvApp } from "./tv/TvApp";
import { ErrorBoundary } from "./ui/common";

const path = location.pathname.replace(/\/+$/, "") || "/";
const screen = path.startsWith("/tv")
  ? "tv"
  : path.startsWith("/join") || path.startsWith("/phone")
    ? "phone"
    : path.startsWith("/debug")
      ? "debug"
      : path.startsWith("/admin")
        ? "admin"
        : "home";
initLogger(screen === "phone" ? "phone" : screen === "tv" ? "tv" : "web");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      {screen === "tv" ? (
        <TvApp />
      ) : screen === "phone" ? (
        <PhoneApp />
      ) : screen === "debug" ? (
        <DebugScreen />
      ) : screen === "admin" ? (
        <AdminApp />
      ) : (
        <Home />
      )}
    </ErrorBoundary>
  </StrictMode>,
);
