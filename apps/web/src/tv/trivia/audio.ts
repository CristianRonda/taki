// La música de la trivia en la TV. Mientras se responde suena el pedazo de la
// pregunta. Si tiene fin:
// - con «bed» (Solo voz, y Completa la letra si hay pista sin voz): se quita la
//   voz y sigue la música sola hasta revelar;
// - sin «bed»: se calla y entra el tic-tac.
// En Completa la letra, al revelar vuelve al corte para que se oiga lo que seguía.
// Sin pedazo (Portada borrosa) suena el tic-tac todo el rato.
// Al revelar sigue sonando la misma canción desde donde iba, o empieza otra (la de
// V o F), y sigue durante la culpa y «Así van». Se calla en la pregunta
// siguiente o al final.
import type { Clip, TriviaGame } from "@taki/protocol";
import { useEffect, useRef } from "react";
import { log } from "../../lib/logger";
import { startTick } from "./tick";

const VOL = 0.85;
/** Lo que tarda en callarse el pedazo al llegar a su fin. */
const FADE_MS = 120;

function fade(a: HTMLAudioElement, to: number, ms: number, done?: () => void) {
  const from = a.volume;
  const t0 = performance.now();
  const step = () => {
    const p = Math.min(1, (performance.now() - t0) / ms);
    a.volume = Math.max(0, Math.min(1, from + (to - from) * p));
    if (p < 1) requestAnimationFrame(step);
    else done?.();
  };
  requestAnimationFrame(step);
}

function newAudio() {
  if (typeof Audio === "undefined") return null;
  const a = new Audio();
  a.preload = "auto";
  return a;
}

/** Deja la pista lista en su comienzo, en silencio, para arrancarla sin esperar. */
function prepare(a: HTMLAudioElement, clip: Clip) {
  a.pause();
  a.volume = 0;
  const seek = () => {
    a.currentTime = clip.startMs / 1000;
  };
  if (a.src.endsWith(clip.url) && a.readyState >= 1) seek();
  else {
    a.src = clip.url;
    a.addEventListener("loadedmetadata", seek, { once: true });
    a.load();
  }
}

/** `offset`: la hora del servidor menos la de la TV (para el tiempo que queda). */
export function useTriviaAudio(g: TriviaGame, offset = 0) {
  const el = useRef<HTMLAudioElement | null>(null);
  /** La música sin voz que sigue a la voz sola. */
  const bedEl = useRef<HTMLAudioElement | null>(null);
  const playing = useRef<{ key: string; clip: Clip | null } | null>(null);
  /** El pedazo de música que va después, si la pregunta lo tiene. */
  const bed = useRef<{ key: string; clip: Clip; on: boolean } | null>(null);
  const stopTick = useRef<(() => void) | null>(null);
  const live = useRef({ deadline: g.deadline, paused: g.pausedAt != null, offset });
  live.current = { deadline: g.deadline, paused: g.pausedAt != null, offset };

  const q = g.questions[g.current] ?? null;
  const stage = g.stage;
  const paused = g.pausedAt != null;

  if (!el.current) el.current = newAudio();
  if (!bedEl.current) bedEl.current = newAudio();

  const tick = (on: boolean) => {
    if (on && !stopTick.current) {
      stopTick.current = startTick({
        left: () => live.current.deadline - (Date.now() + live.current.offset),
        paused: () => live.current.paused,
      });
    } else if (!on && stopTick.current) {
      stopTick.current();
      stopTick.current = null;
    }
  };

  const quietBed = (ms = 400) => {
    const b = bedEl.current;
    if (b && !b.paused) fade(b, 0, ms, () => b.pause());
    bed.current = null;
  };

  // Cortar el pedazo justo donde termina. Se mira en cada cuadro: «timeupdate»
  // llega cada ~¼ s y alcanzaba a sonar el comienzo de la respuesta.
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    let raf = 0;
    const watch = () => {
      const now = playing.current;
      const c = now?.clip;
      if (c?.endMs != null && !a.paused && a.currentTime * 1000 >= c.endMs - FADE_MS) {
        fade(a, 0, FADE_MS, () => a.pause());
        const b = bedEl.current;
        const next = bed.current;
        if (b && next && next.key === now?.key) {
          // Se quita la voz: la música sigue sola, en el mismo punto.
          next.on = true;
          b.volume = VOL;
          b.play().catch((e) => log("warn", "trivia: la TV no pudo seguir con la música", { error: String(e) }));
        } else if (now?.key.endsWith("-q")) {
          tick(true);
        }
        return;
      }
      raf = requestAnimationFrame(watch);
    };
    const onPlay = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(watch);
    };
    a.addEventListener("playing", onPlay);
    return () => {
      cancelAnimationFrame(raf);
      a.removeEventListener("playing", onPlay);
      a.pause();
      bedEl.current?.pause();
      tick(false);
    };
  }, []);

  const start = (clip: Clip, key: string, at?: number) => {
    const a = el.current;
    if (!a || !clip.url) return;
    playing.current = { key, clip };
    const go = () => {
      a.currentTime = (at ?? clip.startMs) / 1000;
      a.volume = 0;
      a.play()
        .then(() => fade(a, VOL, 600))
        .catch((e) => log("warn", "trivia: la TV no pudo sonar el pedazo", { error: String(e) }));
    };
    if (a.src.endsWith(clip.url)) go();
    else {
      a.src = clip.url;
      a.addEventListener("loadedmetadata", go, { once: true });
      a.load();
    }
  };

  const qkey = `${g.total}-${g.current}-${q?.id ?? ""}`;
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    if (stage === "question") {
      tick(false);
      quietBed(200);
      if (q?.clip?.url) {
        start(q.clip, `${qkey}-q`);
        if (q.bed?.url && bedEl.current) {
          bed.current = { key: `${qkey}-q`, clip: q.bed, on: false };
          prepare(bedEl.current, q.bed);
        }
      } else {
        // Sin música (Portada borrosa): el tic-tac.
        if (!a.paused) fade(a, 0, 400, () => a.pause());
        playing.current = { key: `${qkey}-q`, clip: null };
        tick(true);
      }
    } else if ((stage === "answer" || stage === "blame" || stage === "standings") && q?.after) {
      tick(false);
      const now = playing.current;
      const key = `${qkey}-a`;
      if (now?.key === key) return;
      const after = q.after;
      const b = bedEl.current;
      if (bed.current?.on && b && bed.current.clip.songId === after.songId && q.kind !== "lyric") {
        // De la música sola a la canción entera: mismo punto.
        start(after, key, b.currentTime * 1000);
        quietBed(500);
        return;
      }
      quietBed();
      const was = now?.clip;
      const same = was && now.key === `${qkey}-q` && was.songId === after.songId;
      if (same && was.track === after.track && was.endMs == null) {
        // La misma pista: sigue donde iba.
        playing.current = { key, clip: after };
        if (a.paused) a.play().catch(() => {});
      } else if (same && was.endMs == null) {
        // De la voz sola a la canción: misma canción, mismo punto.
        start(after, key, a.currentTime * 1000);
      } else {
        start(after, key);
      }
    } else if (stage === "final" || stage === "setup" || stage === "forming" || stage === "loading") {
      tick(false);
      quietBed(800);
      if (!a.paused) fade(a, 0, 800, () => a.pause());
      playing.current = null;
    }
  }, [stage, qkey]);

  // Pausa del anfitrión (el tic-tac se pausa solo).
  useEffect(() => {
    const a = el.current;
    const b = bedEl.current;
    if (!a) return;
    if (bed.current?.on && b) {
      if (paused) b.pause();
      else b.play().catch(() => {});
      return;
    }
    const c = playing.current?.clip;
    if (!c?.url) return;
    if (paused) a.pause();
    else if (a.paused && !(c.endMs != null && a.currentTime * 1000 >= c.endMs)) a.play().catch(() => {});
  }, [paused]);

  return el;
}
