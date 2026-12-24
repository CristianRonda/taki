// Imagen para redes con la calificación (1080×1350, el formato vertical de Instagram).
// Se dibuja en un canvas con los colores de los tokens y el logo de Taki.

export type ShareSpec = {
  /** Modo de juego: «Karaoke libre», «Batalla a dúo», «Modo equipos», «Trivia musical». */
  mode: string;
  headline: string;
  /** Quién (o qué equipo) y su color (hex o var(--…)). */
  name: string;
  color: string;
  /** Canción o detalle debajo del título. */
  detail?: string;
  stats: { label: string; value: string }[];
  stars?: number;
  rows?: { name: string; value: string; color: string; me?: boolean }[];
  /** Carátula grande en el centro (la canción, o la de más puntaje de la noche). */
  cover?: string | null;
  /** Pared de carátulas de fondo (toda la noche), como la del inicio. */
  wall?: (string | null)[];
};

const W = 1080;
const H = 1350;

function token(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Acepta «var(--x)» o un color directo. */
function resolve(c: string) {
  const m = c.match(/^var\((--[^),]+)/);
  return m ? token(m[1], "#FF4FA3") : c;
}

function alpha(hex: string, a: number) {
  const h = hex.replace("#", "");
  if (h.length !== 6) return hex;
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + rad * Math.cos(a), cy + rad * Math.sin(a));
  }
  ctx.closePath();
}

/** Parte el texto en líneas que entren en `max` (como mucho `lines`). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines = 2) {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    const keep = out.slice(0, lines);
    keep[lines - 1] = keep[lines - 1].replace(/\s*\S*$/, "") + "…";
    return keep;
  }
  return out;
}

/** Carga una imagen del mismo servidor (las carátulas son `/media/…`); null si falla. */
function load(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });
}

/** Dibuja la imagen recortada a un cuadrado (como object-fit: cover). */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number, r: number) {
  const s = Math.min(img.width, img.height);
  ctx.save();
  roundRect(ctx, x, y, size, size, r);
  ctx.clip();
  ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, x, y, size, size);
  ctx.restore();
}

export async function drawShareCard(spec: ShareSpec): Promise<Blob> {
  const display = token("--font-display", '"Space Grotesk", system-ui, sans-serif');
  const body = token("--font-sans", "Inter, system-ui, sans-serif");
  await Promise.all([document.fonts.load(`700 80px ${display}`), document.fonts.load(`600 30px ${body}`)]).catch(() => {});
  const ink = token("--ink", "#F4F2FF");
  const soft = token("--ink-soft", "#CFCBE6");
  const muted = token("--ink-muted", "#A8A3C7");
  const brand = token("--brand", "#FF4FA3");
  const brand2 = token("--brand-2", "#3FD8FF");
  const gold = token("--gold", "#FFB547");
  const onBrand = token("--on-brand", "#0B0A14");
  const color = resolve(spec.color);

  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d")!;

  // Fondo: la atmósfera de Taki con la luz del color de quien juega.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, token("--atmo-plum-mid", "#1F0A22"));
  bg.addColorStop(0.6, token("--atmo-plum-low", "#0C0611"));
  bg.addColorStop(1, token("--atmo-deep", "#07060D"));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, c: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W / 2, 360, 620, alpha(color, 0.38));
  glow(0, H, 700, alpha(brand2, 0.18));
  glow(W, 0, 600, alpha(brand, 0.22));

  // Con pocas carátulas de la noche, la pared se completa con las de la
  // biblioteca (como en la pantalla de inicio).
  let wallSrc = (spec.wall ?? []).filter((x): x is string => !!x);
  if (spec.wall && wallSrc.length < 12) {
    try {
      const r = await fetch("/api/library/search?q=&page=1");
      const lib = ((await r.json()) as { songs: { cover: string | null }[] }).songs.map((x) => x.cover).filter((x): x is string => !!x);
      wallSrc = [...new Set([...wallSrc, ...lib])].slice(0, 16);
    } catch {
      // Sin biblioteca: la pared queda con lo que haya.
    }
  }
  const [coverImg, ...wallImgs] = await Promise.all([load(spec.cover), ...wallSrc.map(load)]);

  // Pared de carátulas inclinada, apagada para que se lea encima.
  const tiles = wallImgs.filter((x): x is HTMLImageElement => !!x);
  if (tiles.length) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-0.14);
    const T = 250;
    const G = 18;
    ctx.globalAlpha = 0.5;
    ctx.filter = "blur(5px) saturate(1.2)";
    let k = 0;
    for (let row = -4; row <= 4; row++) {
      for (let col = -3; col <= 3; col++) {
        const off = row % 2 ? T / 2 : 0;
        drawCover(ctx, tiles[k++ % tiles.length], col * (T + G) - T / 2 + off, row * (T + G) - T / 2, T, 26);
      }
    }
    ctx.restore();
    const veil = ctx.createLinearGradient(0, 0, 0, H);
    veil.addColorStop(0, alpha(token("--atmo-deep", "#07060D"), 0.6));
    veil.addColorStop(0.5, alpha(token("--atmo-deep", "#07060D"), 0.62));
    veil.addColorStop(1, alpha(token("--atmo-deep", "#07060D"), 0.92));
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);
    glow(W / 2, 420, 520, alpha(color, 0.3));
  }

  // Logo «taki» con la i rosada, arriba a la izquierda.
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 76px ${display}`;
  ctx.fillStyle = ink;
  ctx.fillText("tak", 72, 132);
  const tw = ctx.measureText("tak").width;
  ctx.fillStyle = brand;
  ctx.fillText("i", 72 + tw, 132);

  // Modo, arriba a la derecha.
  ctx.font = `700 30px ${body}`;
  const mw = ctx.measureText(spec.mode).width + 52;
  roundRect(ctx, W - 72 - mw, 82, mw, 64, 32);
  ctx.fillStyle = "rgba(255,255,255,.08)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.18)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = soft;
  ctx.textAlign = "center";
  ctx.fillText(spec.mode, W - 72 - mw / 2, 125);

  // Alto del contenido, para centrarlo entre el logo y el pie.
  ctx.font = `700 80px ${display}`;
  const headLines = wrap(ctx, spec.headline, W - 160).length;
  ctx.font = `500 36px ${body}`;
  const detailLines = spec.detail ? wrap(ctx, spec.detail, W - 200, 2).length : 0;
  const art = coverImg ? 400 : 240;
  const tall =
    art +
    110 +
    headLines * 88 +
    detailLines * 48 +
    30 +
    (spec.stats.length ? 250 : 0) +
    (spec.stars != null ? 100 : 0) +
    Math.min(4, spec.rows?.length ?? 0) * 92;
  const shift = Math.max(0, (H - 140 - 190 - tall) / 2);

  if (coverImg) {
    // Carátula grande con brillo y la inicial de quien canta en la esquina.
    const S = 380;
    const x = (W - S) / 2;
    const top = 190 + shift;
    ctx.save();
    ctx.shadowColor = alpha(color, 0.6);
    ctx.shadowBlur = 70;
    roundRect(ctx, x, top, S, S, 40);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
    drawCover(ctx, coverImg, x, top, S, 40);
    roundRect(ctx, x, top, S, S, 40);
    ctx.strokeStyle = "rgba(255,255,255,.25)";
    ctx.lineWidth = 3;
    ctx.stroke();
    const bx = x + S - 20;
    const by = top + S - 20;
    ctx.beginPath();
    ctx.arc(bx, by, 58, 0, Math.PI * 2);
    ctx.fillStyle = token("--surface-0", "#0B0A14");
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bx, by, 48, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = onBrand;
    ctx.font = `700 52px ${display}`;
    ctx.textBaseline = "middle";
    ctx.fillText((spec.name.trim()[0] ?? "?").toUpperCase(), bx, by + 3);
    ctx.textBaseline = "alphabetic";
  } else {
    // Círculo con la inicial.
    const cy = 330 + shift;
    ctx.beginPath();
    ctx.arc(W / 2, cy, 120, 0, Math.PI * 2);
    ctx.fillStyle = alpha(color, 0.25);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(W / 2, cy, 100, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = onBrand;
    ctx.font = `700 100px ${display}`;
    ctx.textBaseline = "middle";
    ctx.fillText((spec.name.trim()[0] ?? "?").toUpperCase(), W / 2, cy + 6);
    ctx.textBaseline = "alphabetic";
  }

  // Titular y detalle.
  ctx.font = `700 80px ${display}`;
  ctx.fillStyle = ink;
  let y = (coverImg ? 720 : 560) + shift;
  for (const line of wrap(ctx, spec.headline, W - 160)) {
    ctx.fillText(line, W / 2, y);
    y += 88;
  }
  if (spec.detail) {
    ctx.font = `500 36px ${body}`;
    ctx.fillStyle = soft;
    for (const line of wrap(ctx, spec.detail, W - 200, 2)) {
      ctx.fillText(line, W / 2, y - 8);
      y += 48;
    }
  }
  y += 30;

  // Cifras en tarjetas de vidrio.
  const stats = spec.stats.slice(0, 3);
  if (stats.length) {
    const gap = 28;
    const bw = (W - 144 - gap * (stats.length - 1)) / stats.length;
    stats.forEach((s, i) => {
      const x = 72 + i * (bw + gap);
      roundRect(ctx, x, y, bw, 200, 36);
      ctx.fillStyle = alpha(token("--surface-1", "#14121F"), 0.82);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.16)";
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.font = `700 28px ${body}`;
      ctx.fillText(s.label.toUpperCase(), x + bw / 2, y + 62);
      ctx.fillStyle = i === 0 ? color : ink;
      ctx.font = `700 ${s.value.length > 6 ? 64 : 84}px ${display}`;
      ctx.fillText(s.value, x + bw / 2, y + 158);
    });
    y += 250;
  }

  // Estrellas del público.
  if (spec.stars != null) {
    const r = 40;
    for (let i = 0; i < 5; i++) {
      star(ctx, W / 2 + (i - 2) * 104, y + 20, r);
      if (i < Math.round(spec.stars)) {
        ctx.fillStyle = gold;
        ctx.fill();
      } else {
        ctx.strokeStyle = alpha(ink, 0.35);
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
    y += 100;
  }

  // Tabla (equipos o puestos).
  if (spec.rows?.length) {
    ctx.textAlign = "left";
    for (const [n, r] of spec.rows.slice(0, 4).entries()) {
      roundRect(ctx, 72, y, W - 144, 76, 24);
      ctx.fillStyle = r.me ? alpha(resolve(r.color), 0.18) : "rgba(255,255,255,.05)";
      ctx.fill();
      if (r.me) {
        ctx.strokeStyle = resolve(r.color);
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.fillStyle = n === 0 ? gold : muted;
      ctx.font = `700 32px ${display}`;
      ctx.fillText(`${n + 1}.º`, 100, y + 50);
      ctx.beginPath();
      ctx.arc(190, y + 38, 12, 0, Math.PI * 2);
      ctx.fillStyle = resolve(r.color);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.font = `700 34px ${body}`;
      ctx.fillText(r.name, 220, y + 50);
      ctx.textAlign = "right";
      ctx.font = `700 34px ${display}`;
      ctx.fillText(r.value, W - 100, y + 50);
      ctx.textAlign = "left";
      y += 92;
    }
    ctx.textAlign = "center";
  }

  // Pie: de dónde salió.
  ctx.textAlign = "center";
  ctx.fillStyle = muted;
  ctx.font = `600 30px ${body}`;
  const date = new Date().toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" });
  ctx.fillText(`Karaoke en casa con Taki · ${date}`, W / 2, H - 72);

  return new Promise((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error("No se pudo crear la imagen"))), "image/png"));
}
