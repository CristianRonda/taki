import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import tokens from "../../../../packages/design-tokens/tokens.json" with { type: "json" };

// Marcas sobre una captura del manual: recuadros, flechas y badges con el
// número del paso, en el dorado de Taki (se ve sobre el rosa y el morado). Se dibujan en un SVG encima de la página (sin tocar la
// app), se toma la captura y se quita el SVG. Se guarda en WebP (con sharp).
// Copiado del manual de kiosk-platform.

export const OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../manual/src/assets/capturas");

type Side = "left" | "right" | "top" | "bottom";

export type Mark =
  /** Recuadro alrededor del elemento, con su número de paso y/o una etiqueta. */
  | { box: Locator; n?: number; label?: string; labelSide?: Side; pad?: number }
  /** Flecha que llega al elemento desde un lado, con número y/o etiqueta en la cola. */
  | { arrow: Locator; from: Side; n?: number; label?: string; length?: number }
  /** Solo el número, pegado al elemento. */
  | { badge: Locator; n: number; side?: Side };

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Drawn {
  kind: "box" | "arrow" | "badge";
  rect: Rect;
  n?: number;
  label?: string;
  side?: Side;
  pad?: number;
  length?: number;
}

const GOLD = tokens.color.tokens.find((c: { name: string }) => c.name === "gold")?.value ?? "#FFD23F";

async function rectOf(target: Locator): Promise<Rect | null> {
  try {
    await target.first().scrollIntoViewIfNeeded({ timeout: 5000 });
    const box = await target.first().boundingBox();
    if (box) return { x: box.x, y: box.y, w: box.width, h: box.height };
  } catch {
    /* se avisa abajo */
  }
  // Una marca sobre algo que no está no corta la tanda: se avisa y la captura sale sin ella.
  console.warn(`[manual] marca sin elemento: ${target.toString()}`);
  return null;
}

/** Dibuja las marcas (en coordenadas de la ventana) y devuelve cómo quitarlas. */
async function draw(page: Page, marks: Drawn[]): Promise<void> {
  await page.evaluate(
    ([items, COLOR]) => {
      const NS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(NS, "svg");
      svg.id = "__manual_marks";
      svg.setAttribute("width", String(innerWidth));
      svg.setAttribute("height", String(innerHeight));
      Object.assign(svg.style, {
        position: "fixed",
        inset: "0",
        zIndex: "2147483647",
        pointerEvents: "none",
        overflow: "visible",
      });
      // En la página desde el principio: fuera del DOM, getComputedTextLength() da 0 y las etiquetas quedan sin fondo.
      document.body.appendChild(svg);
      const el = (name: string, attrs: Record<string, string | number>, parent: Element = svg): SVGElement => {
        const node = document.createElementNS(NS, name);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
        parent.appendChild(node);
        return node;
      };
      const defs = el("defs", {});
      const marker = el(
        "marker",
        {
          id: "__head",
          viewBox: "0 0 10 10",
          refX: 8,
          refY: 5,
          markerWidth: 4.5,
          markerHeight: 4.5,
          orient: "auto-start-reverse",
        },
        defs,
      );
      el("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: COLOR }, marker);
      // Siempre dentro de la imagen: un badge pegado al borde salía cortado.
      const inside = (v: number, max: number): number => Math.min(Math.max(v, 17), max - 17);
      const badge = (x: number, y: number, n: number): void => {
        const cx = inside(x, innerWidth);
        const cy = inside(y, innerHeight);
        el("circle", { cx, cy, r: 14, fill: COLOR, stroke: "white", "stroke-width": 2.5 });
        const t = el("text", {
          x: cx,
          y: cy + 5,
          "text-anchor": "middle",
          "font-family": "system-ui, sans-serif",
          "font-size": 15,
          "font-weight": 700,
          fill: "white",
        });
        t.textContent = String(n);
      };
      const pill = (x: number, y: number, text: string, anchor: "start" | "middle" | "end"): void => {
        const t = el("text", {
          x: 0,
          y: 0,
          "font-family": "system-ui, sans-serif",
          "font-size": 13,
          "font-weight": 600,
          fill: "white",
        });
        t.textContent = text;
        const w = (t as SVGTextElement).getComputedTextLength() + 18;
        const left = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
        const r = el("rect", {
          x: left,
          y: y - 12,
          width: w,
          height: 24,
          rx: 12,
          fill: COLOR,
          stroke: "white",
          "stroke-width": 2,
        });
        svg.insertBefore(r, t);
        t.setAttribute("x", String(left + 9));
        t.setAttribute("y", String(y + 4.5));
      };
      for (const m of items) {
        const pad = m.pad ?? 6;
        // El recuadro tampoco se sale de la imagen (un menú que ocupa todo el alto).
        const x0 = Math.max(m.rect.x - pad, 3);
        const y0 = Math.max(m.rect.y - pad, 3);
        const x1 = Math.min(m.rect.x + m.rect.w + pad, innerWidth - 3);
        const y1 = Math.min(m.rect.y + m.rect.h + pad, innerHeight - 3);
        const r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        if (m.kind === "box") {
          el("rect", {
            x: r.x,
            y: r.y,
            width: r.w,
            height: r.h,
            rx: 10,
            fill: "none",
            stroke: "white",
            "stroke-width": 7,
          });
          el("rect", {
            x: r.x,
            y: r.y,
            width: r.w,
            height: r.h,
            rx: 10,
            fill: "rgba(234,88,12,0.06)",
            stroke: COLOR,
            "stroke-width": 3,
          });
          if (m.n !== undefined) badge(r.x, r.y, m.n);
          if (m.label) {
            // Al costado si entra (arriba suele tapar el título del campo); si no, arriba o abajo.
            const side = m.side ?? (r.x + r.w + 230 < innerWidth ? "right" : r.x > 230 ? "left" : r.y > 40 ? "top" : "bottom");
            if (side === "top") pill(r.x + (m.n !== undefined ? 20 : 0), r.y - 20, m.label, "start");
            else if (side === "bottom") pill(r.x, r.y + r.h + 20, m.label, "start");
            else if (side === "left") pill(r.x - 10, r.y + r.h / 2, m.label, "end");
            else pill(r.x + r.w + 10, r.y + r.h / 2, m.label, "start");
          }
        } else if (m.kind === "badge") {
          const side = m.side ?? "left";
          const cx = side === "left" ? r.x - 16 : side === "right" ? r.x + r.w + 16 : r.x + r.w / 2;
          const cy = side === "top" ? r.y - 16 : side === "bottom" ? r.y + r.h + 16 : r.y + r.h / 2;
          badge(cx, cy, m.n!);
        } else {
          const len = m.length ?? 90;
          const cx = r.x + r.w / 2;
          const cy = r.y + r.h / 2;
          const [tx, ty, sx, sy] =
            m.side === "left"
              ? [r.x, cy, r.x - len, cy]
              : m.side === "right"
                ? [r.x + r.w, cy, r.x + r.w + len, cy]
                : m.side === "top"
                  ? [cx, r.y, cx, r.y - len]
                  : [cx, r.y + r.h, cx, r.y + r.h + len];
          el("line", {
            x1: sx,
            y1: sy,
            x2: tx,
            y2: ty,
            stroke: "white",
            "stroke-width": 8,
            "stroke-linecap": "round",
          });
          el("line", {
            x1: sx,
            y1: sy,
            x2: tx,
            y2: ty,
            stroke: COLOR,
            "stroke-width": 4,
            "stroke-linecap": "round",
            "marker-end": "url(#__head)",
          });
          let lx = sx;
          if (m.n !== undefined) {
            badge(sx, sy, m.n);
            lx = m.side === "left" ? sx - 18 : sx + 18;
          }
          if (m.label) {
            if (m.side === "left") pill(lx - (m.n !== undefined ? 0 : 4), sy, m.label, "end");
            else if (m.side === "right") pill(lx + (m.n !== undefined ? 0 : 4), sy, m.label, "start");
            else pill(sx, m.side === "top" ? sy - (m.n !== undefined ? 30 : 14) : sy + (m.n !== undefined ? 30 : 14), m.label, "middle");
          }
        }
      }
    },
    [marks, GOLD] as const,
  );
}

/**
 * Lo que no va en un manual: animaciones y cursor (capturas estables) y la línea
 * de versión y commit (cambia en cada commit; se deja solo la versión).
 */
async function tidy(page: Page, keepToasts = false): Promise<void> {
  await page
    .addStyleTag({
      content:
        "*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important;caret-color:transparent!important}" +
        // Los avisos pasajeros («Agregada: …») tapan lo que la captura explica.
        (keepToasts ? "" : ".toast{display:none!important}"),
    })
    .catch(() => {});
  await page.evaluate(() => {
    // La carpeta temporal de la corrida se ve como la de una compu normal.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const v = n.nodeValue ?? "";
      if (v.includes("taki-manual-")) n.nodeValue = v.replace(/\S*taki-manual-[\w-]+/g, "/Users/ana/Library/Application Support/Taki");
    }
    for (const el of document.querySelectorAll<HTMLElement>("span, p, div, small")) {
      const m = /^(v\d+\.\d+\.\d+)\s*·\s*[0-9a-f]{7,40}$/.exec(el.textContent?.trim() ?? "");
      if (m && el.children.length <= 2) el.textContent = m[1]!;
    }
  });
}

export interface CaptureOptions {
  /** La página entera: la ventana se agranda al alto de la página para la captura. */
  tall?: boolean;
  /** Recorta la captura a este elemento (con margen). Sin esto, la ventana entera. */
  clip?: Locator;
  margin?: number;
  /** Deja ver los avisos pasajeros (`.toast`), que por defecto se esconden. */
  toasts?: boolean;
  /** Calidad del WebP (por defecto 80). */
  quality?: number;
}

/**
 * Guarda `<name>.webp` en las capturas del manual, con las marcas encima.
 * Las marcas se calculan después de desplazar la página, así que todas
 * tienen que verse a la vez en la ventana.
 */
export async function capture(page: Page, name: string, marks: Mark[] = [], options: CaptureOptions = {}): Promise<void> {
  await tidy(page, options.toasts);
  const viewport = page.viewportSize()!;
  if (options.tall) {
    const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
    await page.setViewportSize({ width: viewport.width, height: Math.min(height, 4000) });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.mouse.move(0, 0);
  const found: Array<{ mark: Mark; target: Locator; drawn: Drawn }> = [];
  for (const m of marks) {
    const target = "box" in m ? m.box : "arrow" in m ? m.arrow : m.badge;
    const rect = await rectOf(target);
    if (!rect) continue;
    const drawn: Drawn =
      "box" in m
        ? { kind: "box", rect, n: m.n, label: m.label, side: m.labelSide, pad: m.pad }
        : "arrow" in m
          ? {
              kind: "arrow",
              rect,
              n: m.n,
              label: m.label,
              side: m.from,
              length: m.length,
            }
          : { kind: "badge", rect, n: m.n, side: m.side, pad: 2 };
    found.push({ mark: m, target, drawn });
  }
  // Un elemento posterior pudo desplazar la página: se recalcula todo al final.
  for (const f of found) {
    const b = await f.target.first().boundingBox();
    if (b) f.drawn.rect = { x: b.x, y: b.y, w: b.width, h: b.height };
  }
  const drawn = found.map((f) => f.drawn);
  await draw(page, drawn);
  mkdirSync(OUT_DIR, { recursive: true });
  let clip: { x: number; y: number; width: number; height: number } | undefined;
  if (options.clip) {
    const b = await options.clip.first().boundingBox();
    if (b) {
      const m = options.margin ?? 24;
      const vp = page.viewportSize()!;
      const x = Math.max(0, b.x - m);
      const y = Math.max(0, b.y - m);
      clip = {
        x,
        y,
        width: Math.min(vp.width - x, b.width + 2 * m),
        height: Math.min(vp.height - y, b.height + 2 * m),
      };
    }
  }
  const png = await page.screenshot({ clip });
  await sharp(png)
    .webp({ quality: options.quality ?? 80, effort: 6 })
    .toFile(`${OUT_DIR}/${name}.webp`);
  await page.evaluate(() => document.getElementById("__manual_marks")?.remove());
  if (options.tall) await page.setViewportSize(viewport);
}
