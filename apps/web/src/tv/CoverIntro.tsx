// La entrada de la canción (la misma de la ronda del Modo Equipos): la carátula
// grande con el fondo borroso, el título que sube, y la carátula que vuela arriba
// mientras aparece la pantalla de canto. Dura ~3 s y se va sola.
import type { Song } from "@taki/protocol";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { INK, SOFT, easing, soundKit, sx } from "./teams/anim";
import { useScale } from "./teams/Board";
import "./teams/teams.css";

const END = 3;

/** Dónde está el elemento `selector` en las medidas del tablero (1280×720 escalado al centro). */
function boardRect(selector: string, scale: number) {
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const ox = (innerWidth - 1280 * scale) / 2,
    oy = (innerHeight - 720 * scale) / 2;
  return { cx: (r.left + r.width / 2 - ox) / scale, cy: (r.top + r.height / 2 - oy) / scale, size: r.width / scale };
}

export function CoverIntro({ song, label, who, target }: { song: Song; label: string; who: string; target?: string }) {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [t, setT] = useState(0);
  const t0 = useRef(performance.now());
  const scale = useScale();
  // Adónde vuela: la carátula de arriba de la pantalla de canto (si la hay).
  const [dest, setDest] = useState<{ cx: number; cy: number; size: number } | null>(null);
  useEffect(() => {
    if (!target) return;
    const id = setTimeout(() => setDest(boardRect(target, scale)), 300);
    return () => clearTimeout(id);
  }, [target, scale]);

  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const loop = () => {
      const x = (performance.now() - t0.current) / 1000;
      setT(x);
      if (x < END) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // Los mismos golpes de la ronda: entra la carátula, dos pasos, y el «plac» al llegar arriba.
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const k = soundKit(ctx, ctx.currentTime + 0.05);
      k.riser(0, 0.2, 0.3);
      k.kick(0.2, 1.1);
      k.clap(0.2, 0.8);
      k.boom(0.2, 0.5);
      k.stab(0.2, 164.8, 0.3, 0.9);
      k.kick(0.7, 0.4);
      k.kick(1.2, 0.4);
      k.hat(0.95);
      k.hat(1.45);
      k.whoosh(1.85, 0.4, 0.45);
      k.kick(2.3, 0.9);
      k.clap(2.3, 0.6);
      k.tick(2.32, 2200, 0.3);
      k.bell(2.4);
    } catch {
      ctx = null;
    }
    return () => {
      cancelAnimationFrame(raf);
      if (ctx) setTimeout(() => void ctx!.close(), 2500);
    };
  }, []);

  if (reduced || t >= END) return null;
  const { eo, lerp, sp, pr } = easing(t);
  const upP = (a: number) => (1 - Math.min(sp(a), 1.05)) * 100;
  const fly = eo(pr(1.85, 2.3)),
    g = Math.min(sp(0.2), 1.08);
  // Vuela a la carátula de arriba y se queda ahí (la de la pantalla de canto la reemplaza).
  // Con transform (no con width/height): así no se redibuja la imagen en cada cuadro.
  const B = 340;
  const d = dest ?? { cx: 640, cy: 44, size: 40 };
  const size = lerp(B * (0.55 + 0.45 * g), d.size, fly),
    cx = lerp(640, d.cx, fly),
    cy = lerp(300, d.cy, fly);
  const landed = dest ? 1 - pr(2.4, 2.5) : 1 - pr(2.3, 2.6);
  const big = `position:absolute;z-index:15;left:0;top:0;width:${B}px;height:${B}px;will-change:transform,opacity;transform:translate(${(cx - size / 2).toFixed(1)}px,${(cy - size / 2).toFixed(1)}px) scale(${(size / B).toFixed(4)});transform-origin:0 0;border-radius:${(lerp(26, 12, fly) * (B / size)).toFixed(1)}px;overflow:hidden;box-shadow:0 30px 70px var(--shade);opacity:${t < 0.2 ? 0 : landed.toFixed(3)}`;
  const outT = eo(pr(1.6, 1.85)) * 110;
  const bigT = (a: number, c: string) => `display:inline-block;color:${c};transform:translateY(${(upP(a) - outT).toFixed(1)}%)`;
  const bgO = t < 0.2 ? 0 : t < 2.3 ? 0.6 + 0.25 * Math.exp(-8 * (t - 0.2)) : 0.6 * (1 - pr(2.3, 2.8));
  // La atmósfera tapa la pantalla de canto hasta que la carátula vuela.
  const veil = 1 - pr(1.85, 2.6);
  return (
    <div
      className="tm-fit"
      style={{ background: "transparent", zIndex: 50, pointerEvents: "none" }}
      data-testid="cover-intro"
      aria-hidden="true"
    >
      <div className="tm" style={{ "--tm-scale": scale, background: "transparent" } as CSSProperties}>
        <div className="tm-bg" style={{ opacity: veil, willChange: "opacity" }} />
        {song.cover && (
          <img
            alt=""
            src={song.cover}
            style={sx(
              `position:absolute;inset:-60px;width:1400px;height:840px;object-fit:cover;filter:blur(40px) saturate(1.4);will-change:opacity;opacity:${bgO.toFixed(3)}`,
            )}
          />
        )}
        <div style={sx(big)}>
          {song.cover ? (
            <img alt="" src={song.cover} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          ) : (
            <div className="ph" style={{ width: "100%", height: "100%" }} />
          )}
        </div>
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 538,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span className="mask lbl" style={{ height: 20 }}>
            <span style={sx(bigT(0.3, "var(--spark)"))}>{label}</span>
          </span>
          <span className="mask disp" style={{ height: 58, fontSize: 50, lineHeight: "58px", fontWeight: 700, letterSpacing: "-.03em" }}>
            <span style={sx(bigT(0.38, INK))}>{song.title}</span>
          </span>
          <span className="mask" style={{ height: 26, fontSize: 20, lineHeight: "26px" }}>
            <span style={sx(bigT(0.46, SOFT))}>
              {song.artist} · {who}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
