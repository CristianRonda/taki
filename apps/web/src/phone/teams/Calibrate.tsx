// Calibrar el micrófono (Modo Equipos): «aaa» 2 segundos y luego 2 segundos de
// silencio. Así cada celular sabe qué tan fuerte llega su voz y qué tan fuerte es la sala.
import { useEffect, useRef, useState } from "react";
import { MIN_SPREAD_DB, loadCalib, saveCalib, summarize, toDb, type Calib } from "../../lib/calib";
import { log } from "../../lib/logger";
import { rms } from "../../lib/pitch";
import { Shell } from "./PhoneTeams";

type Step = "intro" | "voice" | "quiet" | "done" | "retry" | "denied";
const STEP_MS = 2000;

export function useCalib() {
  const [c, setC] = useState<Calib | null>(() => loadCalib());
  return { calib: c, set: (x: Calib) => (saveCalib(x), setC(x)) };
}

export function Calibrate({ onDone, onSkip }: { onDone: (c: Calib) => void; onSkip?: () => void }) {
  const [step, setStep] = useState<Step>("intro");
  const [level, setLevel] = useState(0);
  const [left, setLeft] = useState(STEP_MS);
  const stopRef = useRef<() => void>(() => {});
  useEffect(() => () => stopRef.current(), []);

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setStep("denied");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) {
      log("warn", "Calibración: no se pudo abrir el micrófono", { error: String(e) });
      return setStep("denied");
    }
    // El mismo camino que al cantar (paso alto incluido), para que los números se parezcan.
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    src
      .connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: 150 }))
      .connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: 150 }))
      .connect(an);
    const buf = new Float32Array(an.fftSize);
    const voice: number[] = [];
    const quiet: number[] = [];
    const t0 = performance.now();
    setStep("voice");
    const timer = window.setInterval(() => {
      an.getFloatTimeDomainData(buf);
      const r = rms(buf);
      setLevel(Math.min(1, r * 8));
      const el = performance.now() - t0;
      // Un respiro entre los dos pasos para que no se cuele el final del «aaa».
      if (el < STEP_MS) {
        voice.push(toDb(r));
        setLeft(STEP_MS - el);
      } else if (el < STEP_MS + 300) setStep("quiet");
      else if (el < 2 * STEP_MS + 300) {
        quiet.push(toDb(r));
        setLeft(2 * STEP_MS + 300 - el);
      } else {
        stop();
        const c = { voiceDb: summarize(voice, true), ambientDb: summarize(quiet, false), at: Date.now() };
        log("info", "Calibración del micrófono", c);
        if (c.voiceDb - c.ambientDb < MIN_SPREAD_DB) setStep("retry");
        else {
          setStep("done");
          onDone(c);
        }
      }
    }, 100);
    const stop = () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
    };
    stopRef.current = stop;
  };

  const title =
    step === "voice"
      ? "Di «aaaaa»"
      : step === "quiet"
        ? "Ahora, silencio"
        : step === "retry"
          ? "No te escuchamos bien"
          : step === "denied"
            ? "Sin micrófono"
            : step === "done"
              ? "¡Listo!"
              : "Calibra tu micrófono";
  const lead =
    step === "voice"
      ? "Fuerte y parejo, como si cantaras."
      : step === "quiet"
        ? "Un momento sin hablar, para escuchar la sala."
        : step === "retry"
          ? "Acerca el celular a tu boca, como un micrófono, y prueba otra vez."
          : step === "denied"
            ? "Dale permiso al micrófono en tu navegador para que cuente tu voz."
            : "Acerca el celular a tu boca, como un micrófono. Así en la ronda solo cuenta tu voz, no la de al lado.";
  const busy = step === "voice" || step === "quiet";
  return (
    <Shell testId="calibrate">
      <span className="lbl" style={{ color: "var(--spark)" }}>
        Modo equipos · micrófono
      </span>
      <div>
        <h1 className="disp">{title}</h1>
        <p className="ptm-lead">{lead}</p>
      </div>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div
          aria-hidden="true"
          className="g"
          style={{
            width: 200,
            height: 200,
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `scale(${(1 + (busy ? level * 0.25 : 0)).toFixed(3)})`,
            boxShadow:
              step === "voice" ? `0 0 ${Math.round(20 + level * 60)}px color-mix(in srgb, var(--brand) 60%, transparent)` : undefined,
            transition: "transform .1s linear",
          }}
        >
          <span
            className="disp"
            style={{
              fontSize: busy ? 64 : 48,
              fontWeight: 700,
              color: step === "voice" ? "var(--brand)" : step === "done" ? "var(--lime)" : "var(--ink)",
            }}
          >
            {busy ? Math.ceil(left / 1000) : step === "done" ? "✓" : <MicIcon />}
          </span>
        </div>
      </div>
      <div className="ptm-foot">
        {!busy && step !== "done" && (
          <button type="button" className="ptm-go" onClick={start} data-testid="calibrate-start">
            {step === "intro" ? "Empezar" : "Probar otra vez"}
          </button>
        )}
        {!busy && onSkip && (
          <button type="button" className="gs" onClick={onSkip} style={{ height: 44, borderRadius: 999, fontSize: 14, fontWeight: 700 }}>
            {step === "done" ? "Seguir" : "Ahora no"}
          </button>
        )}
      </div>
    </Shell>
  );
}

function MicIcon() {
  return (
    <svg
      width="56"
      height="56"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}
