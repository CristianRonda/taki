import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./styles.css";
import "./ui/night.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DebugScreen } from "./debug/DebugScreen";
import { initLogger } from "./lib/logger";
import { PhoneApp } from "./phone/PhoneApp";
import { TvApp } from "./tv/TvApp";
import { ErrorBoundary, Logo } from "./ui/common";

const path = location.pathname.replace(/\/+$/, "") || "/";
const screen = path.startsWith("/tv")
  ? "tv"
  : path.startsWith("/join") || path.startsWith("/phone")
    ? "phone"
    : path.startsWith("/debug")
      ? "debug"
      : "home";
initLogger(screen === "phone" ? "phone" : screen === "tv" ? "tv" : "web");

function Home() {
  return (
    <main className="col" style={{ padding: 32, maxWidth: 480, margin: "0 auto", minHeight: "100%", justifyContent: "center" }}>
      <Logo size={56} />
      <a className="btn btn-primary" href="/tv">
        Abrir la pantalla de la TV
      </a>
      <a className="btn" href="/join">
        Entrar desde el celular
      </a>
      <a className="btn btn-ghost" href="/debug">
        Debug y logs
      </a>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      {screen === "tv" ? <TvApp /> : screen === "phone" ? <PhoneApp /> : screen === "debug" ? <DebugScreen /> : <Home />}
    </ErrorBoundary>
  </StrictMode>,
);
