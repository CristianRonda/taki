// Primitivas para dibujar los diagramas de la wiki como SVG a mano, sin Mermaid: cada
// diagrama (diagramas/<nombre>.mjs) fija sus coordenadas y este módulo arma el SVG.
// Los colores son variables CSS con un valor por defecto (el tema claro): en la wiki el
// SVG va incrustado en la página y src/styles/theme.css las redefine para el oscuro; en
// el editor se ve como imagen con los valores por defecto.

const FUENTE = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

// [clase, fondo, borde] por tipo de caja.
const TONOS = {
  base: ["--dg-caja", "#ffffff", "--dg-borde", "#6e7f92"],
  pub: ["--dg-pub", "#e2f4ef", "--dg-pub-b", "#23775f"],
  staff: ["--dg-staff", "#e6f0f9", "--dg-staff-b", "#3a78a8"],
  data: ["--dg-data", "#fcf0d9", "--dg-data-b", "#9a6b17"],
  infra: ["--dg-infra", "#eeeaf8", "--dg-infra-b", "#7558b0"],
  ok: ["--dg-ok", "#e5f4e3", "--dg-ok-b", "#3d8a37"],
  bad: ["--dg-bad", "#fbe6e4", "--dg-bad-b", "#b8483c"],
  note: ["--dg-nota", "#fff6d8", "--dg-nota-b", "#cba23c"],
};

const ESTILO = `
.dg-t{font-family:${FUENTE};font-size:13px;fill:var(--dg-texto,#17222d)}
.dg-s{font-size:11.5px;fill:var(--dg-suave,#5a6a7b)}
.dg-b{font-weight:650}
.dg-halo{stroke:var(--dg-fondo,#ffffff);stroke-width:5px;stroke-linejoin:round;paint-order:stroke}
.dg-h{font-size:14px;font-weight:700}
.dg-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px}
.dg-l{fill:none;stroke:var(--dg-linea,#5d6e80);stroke-width:1.4}
.dg-dash{stroke-dasharray:5 4}
.dg-vida{stroke:var(--dg-vida,#c3ced9);stroke-width:1.2;stroke-dasharray:3 4}
.dg-punta{fill:var(--dg-linea,#5d6e80)}
.dg-etq{fill:var(--dg-fondo,#ffffff)}
.dg-num{fill:var(--dg-linea,#5d6e80)}
.dg-numt{fill:var(--dg-fondo,#ffffff);font-size:10px;font-weight:700}
.dg-grupo{fill:var(--dg-grupo,#f3f6f9);stroke:var(--dg-grupo-b,#c9d4df);stroke-width:1;stroke-dasharray:4 4}
.dg-tab{fill:var(--dg-grupo-b,#c9d4df)}
${Object.entries(TONOS)
  .map(
    ([k, [vf, f, vb, b]]) =>
      `.dg-${k}{fill:var(${vf},${f});stroke:var(${vb},${b});stroke-width:1.3}` +
      `.dg-${k}-b{fill:var(${vb},${b})}.dg-${k}-s{stroke:var(${vb},${b})}`,
  )
  .join("\n")}
`;

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Ancho aproximado del texto (no hay medición real fuera del navegador): alcanza para
// dimensionar cajas con algo de aire.
export function ancho(texto, tam = 13) {
  let w = 0;
  for (const c of String(texto)) {
    if (c === " ") w += 0.3;
    else if (/[il.,:;'|!()[\]{}]/.test(c)) w += 0.3;
    else if (/[mwMW@]/.test(c)) w += 0.85;
    else if (/[A-ZÁÉÍÓÚÑ0-9#]/.test(c)) w += 0.66;
    else w += 0.55;
  }
  return w * tam;
}

/** Texto de varias líneas centrado (o alineado) en x; y es el centro vertical. */
export function texto(x, y, lineas, { clase = "", anchor = "middle", alto = 16 } = {}) {
  const ls = (Array.isArray(lineas) ? lineas : String(lineas).split("\n")).filter((l) => l !== undefined);
  const y0 = y - ((ls.length - 1) * alto) / 2;
  return ls
    .map((l, i) => {
      const cls = typeof l === "object" ? l.c : clase;
      const t = typeof l === "object" ? l.t : l;
      return `<text class="dg-t ${cls}" x="${x}" y="${(y0 + i * alto).toFixed(1)}" text-anchor="${anchor}" dominant-baseline="central">${esc(t)}</text>`;
    })
    .join("");
}

function marcadores(id) {
  return `<defs>
<marker id="${id}-f" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="dg-punta" d="M0,0 L10,5 L0,10 z"/></marker>
<marker id="${id}-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="dg-l" d="M1,1 L9,5 L1,9"/></marker>
<marker id="${id}-x" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path class="dg-l" d="M1,1 L9,9 M9,1 L1,9"/></marker>
</defs>`;
}

function envolver(id, titulo, w, h, cuerpo) {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="dg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="${id}-titulo">
<title id="${id}-titulo">${esc(titulo)}</title>
<style>${ESTILO}</style>
${marcadores(id)}
${cuerpo}
</svg>
`;
}

// ---------------------------------------------------------------------------------
// Diagramas de cajas: arquitectura, flujos, casos de uso, estados y entidades.

/**
 * @param {{id: string, titulo: string, w: number, h: number,
 *   grupos?: any[], nodos: any[], flechas?: any[], extra?: string}} d
 */
export function cajas(d) {
  const N = Object.fromEntries(d.nodos.map((n) => [n.id, n]));
  const fondo = [];
  const lineas = [];
  const frente = [];

  for (const g of d.grupos ?? []) {
    const tono = g.tono ? `dg-${g.tono}` : "dg-grupo";
    fondo.push(
      `<rect class="${tono}" x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="14" style="${g.tono ? "fill-opacity:.35;stroke-dasharray:5 4" : ""}"/>`,
      texto(g.x + 14, g.abajo ? g.y + g.h - 16 : g.y + 16, g.etiqueta, {
        clase: "dg-b dg-s",
        anchor: "start",
      }),
    );
  }

  for (const n of d.nodos) frente.push(nodo(n));

  for (const f of d.flechas ?? []) {
    const a = N[f.de];
    const b = N[f.a];
    if (!a || !b) throw new Error(`${d.id}: flecha ${f.de} → ${f.a} sin nodo`);
    const p0 = ancla(a, f.ds ?? "r");
    const p1 = ancla(b, f.as ?? "l");
    const pts = f.por ? [p0, ...f.por, p1] : f.recta ? [p0, p1] : ruta(p0, p1, f.ds ?? "r", f.as ?? "l");
    const fin = f.fin === "ninguna" ? "" : `marker-end="url(#${d.id}-${f.fin === "abierta" ? "a" : "f"})"`;
    const ini = f.doble ? `marker-start="url(#${d.id}-f)"` : "";
    lineas.push(`<path class="dg-l ${f.punteada ? "dg-dash" : ""}" d="${camino(pts)}" ${fin} ${ini}/>`);
    if (f.etiqueta) {
      const [lx, ly] = f.en ?? medio(pts);
      frente.push(etiqueta(lx, ly, f.etiqueta));
    }
    if (f.card) {
      // Cardinalidades de las entidades: [junto al origen, junto al destino].
      const [c0, c1] = f.card;
      frente.push(card(p0, pts[1], c0), card(p1, pts[pts.length - 2], c1));
    }
  }

  return envolver(d.id, d.titulo, d.w, d.h, [...fondo, ...lineas, ...frente, d.extra ?? ""].join("\n"));
}

function etiqueta(x, y, t) {
  const ls = String(t).split("\n");
  const w = Math.max(...ls.map((l) => ancho(l, 11.5))) + 12;
  const h = ls.length * 15 + 6;
  return `<rect class="dg-etq" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="4"/>${texto(x, y, ls, { clase: "dg-s", alto: 15 })}`;
}

function card(p, q, t) {
  if (!t) return "";
  const dx = Math.sign(q[0] - p[0]);
  const dy = Math.sign(q[1] - p[1]);
  const x = p[0] + dx * 14 + (dy ? 9 : 0);
  const y = p[1] + dy * 14 + (dx ? -9 : 0);
  return texto(x, y, t, { clase: "dg-b dg-s" });
}

function ancla(n, lado) {
  const [s, f = "0.5"] = lado.split("@");
  const k = Number(f);
  const { x, y, w, h } = n;
  if (s === "r") return [x + w, y + h * k];
  if (s === "l") return [x, y + h * k];
  if (s === "t") return [x + w * k, y];
  return [x + w * k, y + h];
}

function ruta(p0, p1, ds, as) {
  const hs = (s) => s[0] === "l" || s[0] === "r";
  if (p0[0] === p1[0] || p0[1] === p1[1]) return [p0, p1];
  if (hs(ds) && hs(as)) {
    const mx = (p0[0] + p1[0]) / 2;
    return [p0, [mx, p0[1]], [mx, p1[1]], p1];
  }
  if (!hs(ds) && !hs(as)) {
    const my = (p0[1] + p1[1]) / 2;
    return [p0, [p0[0], my], [p1[0], my], p1];
  }
  return hs(ds) ? [p0, [p1[0], p0[1]], p1] : [p0, [p0[0], p1[1]], p1];
}

function camino(pts) {
  // Esquinas redondeadas de 8 px en cada quiebre.
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const [cx, cy] = pts[i + 1];
    const r = Math.min(8, Math.hypot(bx - ax, by - ay) / 2, Math.hypot(cx - bx, cy - by) / 2);
    const u1 = [(ax - bx) / (Math.hypot(ax - bx, ay - by) || 1), (ay - by) / (Math.hypot(ax - bx, ay - by) || 1)];
    const u2 = [(cx - bx) / (Math.hypot(cx - bx, cy - by) || 1), (cy - by) / (Math.hypot(cx - bx, cy - by) || 1)];
    d += ` L${(bx + u1[0] * r).toFixed(1)},${(by + u1[1] * r).toFixed(1)} Q${bx},${by} ${(bx + u2[0] * r).toFixed(1)},${(by + u2[1] * r).toFixed(1)}`;
  }
  const u = pts[pts.length - 1];
  return `${d} L${u[0]},${u[1]}`;
}

function medio(pts) {
  let mejor = 0;
  let largo = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (l > largo) [largo, mejor] = [l, i];
  }
  const [a, b] = [pts[mejor], pts[mejor + 1]];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function nodo(n) {
  const tono = `dg-${n.tono ?? "base"}`;
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  const lineas = [
    ...(n.titulo
      ? String(n.titulo)
          .split("\n")
          .map((t) => ({ t, c: "dg-b" }))
      : []),
    ...(n.lineas ?? []).map((t) => ({ t, c: "dg-s" })),
  ];
  const txt = texto(cx, cy, lineas);
  switch (n.forma) {
    case "cil": {
      const ry = 9;
      return `<path class="${tono}" d="M${n.x},${n.y + ry} a${n.w / 2},${ry} 0 0 1 ${n.w},0 v${n.h - 2 * ry} a${n.w / 2},${ry} 0 0 1 ${-n.w},0 z"/><path class="${tono}" style="fill:none" d="M${n.x},${n.y + ry} a${n.w / 2},${ry} 0 0 0 ${n.w},0"/>${texto(cx, cy + ry / 2, lineas)}`;
    }
    case "elipse":
      return `<ellipse class="${tono}" cx="${cx}" cy="${cy}" rx="${n.w / 2}" ry="${n.h / 2}"/>${txt}`;
    case "rombo":
      return `<path class="${tono}" d="M${cx},${n.y} L${n.x + n.w},${cy} L${cx},${n.y + n.h} L${n.x},${cy} z"/>${txt}`;
    case "pildora":
      return `<rect class="${tono}" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${n.h / 2}"/>${txt}`;
    case "inicio":
      return `<circle class="dg-punta" cx="${cx}" cy="${cy}" r="${n.w / 2}"/>`;
    case "fin":
      return `<circle class="dg-etq dg-l" cx="${cx}" cy="${cy}" r="${n.w / 2}"/><circle class="dg-punta" cx="${cx}" cy="${cy}" r="${n.w / 2 - 4}"/>`;
    case "actor": {
      const s = `class="dg-l" style="stroke-width:1.8"`;
      const top = n.y + 4;
      return `<circle ${s} cx="${cx}" cy="${top + 9}" r="9" fill="none"/><path ${s} d="M${cx},${top + 18} v20 M${cx - 15},${top + 26} h30 M${cx},${top + 38} l-12,16 M${cx},${top + 38} l12,16"/>${texto(cx, top + 70, lineas)}`;
    }
    case "tabla":
      return tabla(n, tono);
    default:
      return `<rect class="${tono}" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="9"/>${txt}`;
  }
}

// Una tabla de la base: cabecera con el nombre y una fila por columna (nombre, tipo,
// PK/FK). Su alto lo fija el número de columnas: tablaAlto(n).
export const tablaAlto = (cols) => 30 + cols * 19 + 8;

function tabla(n, tono) {
  const filas = n.cols
    .map(([nombre, tipo, clave], i) => {
      const y = n.y + 30 + 4 + i * 19 + 9.5;
      const badge = clave
        ? `<text class="dg-t dg-b dg-mono ${tono}-b" style="font-size:9.5px" x="${n.x + 10}" y="${y}" dominant-baseline="central">${esc(clave)}</text>`
        : "";
      return `${badge}<text class="dg-t dg-mono" x="${n.x + 34}" y="${y}" dominant-baseline="central">${esc(nombre)}</text><text class="dg-t dg-mono dg-s" x="${n.x + n.w - 10}" y="${y}" text-anchor="end" dominant-baseline="central">${esc(tipo ?? "")}</text>`;
    })
    .join("");
  return `<rect class="${tono}" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8"/>
<path class="${tono}-b" d="M${n.x},${n.y + 8} a8,8 0 0 1 8,-8 h${n.w - 16} a8,8 0 0 1 8,8 v22 h${-n.w} z" style="opacity:.9"/>
<text class="dg-t dg-b" style="fill:var(--dg-cabecera,#ffffff)" x="${n.x + 10}" y="${n.y + 15}" dominant-baseline="central">${esc(n.titulo)}</text>${filas}`;
}

// ---------------------------------------------------------------------------------
// Diagramas de secuencia.

/**
 * Pasos: {de, a, t, tipo?: "sync"|"async"|"resp"|"corta"} · {nota, sobre: [ids]} ·
 * {grupo, pasos, tono?} · {alt: [{si, pasos}]} · {bucle, pasos}.
 * @param {{id: string, titulo: string, actores: any[], pasos: any[], separacion?: number}} d
 */
export function secuencia(d) {
  const sep = d.separacion ?? 190;
  const margen = 24 + Math.max(0, (sep - 170) / 2);
  const X = {};
  d.actores.forEach((a, i) => (X[a.id] = margen + sep / 2 + i * sep));
  const W = margen * 2 + sep * d.actores.length + (d.extraDerecha ?? 60);
  const fondo = [];
  const medio = [];
  const frente = [];
  let y = 92;
  let n = 0;

  const xs = (ids) => ids.map((i) => X[i]);

  function involucrados(pasos) {
    const s = new Set();
    for (const p of pasos) {
      if (p.de) (s.add(p.de), s.add(p.a));
      if (p.sobre) p.sobre.forEach((i) => s.add(i));
      if (p.pasos) involucrados(p.pasos).forEach((i) => s.add(i));
      if (p.alt) p.alt.forEach((r) => involucrados(r.pasos).forEach((i) => s.add(i)));
    }
    return [...s];
  }

  function caja(ids) {
    const v = xs(ids);
    return [Math.min(...v) - sep / 2 + 10, Math.max(...v) + sep / 2 - 10];
  }

  function correr(pasos) {
    for (const p of pasos) {
      if (p.nota !== undefined) {
        const ls = String(p.nota).split("\n");
        const v = xs(p.sobre);
        const tw = Math.max(...ls.map((l) => ancho(l))) + 24;
        let x0 = Math.min(...v) - 20;
        let x1 = Math.max(...v) + 20;
        if (x1 - x0 < tw) {
          const c = (x0 + x1) / 2;
          [x0, x1] = [c - tw / 2, c + tw / 2];
        }
        const h = ls.length * 16 + 12;
        y += 6;
        medio.push(
          `<rect class="dg-note" x="${x0.toFixed(1)}" y="${y}" width="${(x1 - x0).toFixed(1)}" height="${h}" rx="6"/>`,
          texto((x0 + x1) / 2, y + h / 2, ls),
        );
        y += h + 12;
      } else if (p.grupo !== undefined || p.bucle !== undefined) {
        const ids = involucrados(p.pasos);
        const [x0, x1] = caja(ids);
        const y0 = y;
        y += 30;
        correr(p.pasos);
        y += 4;
        const etq = p.grupo ?? `bucle · ${p.bucle}`;
        const tw = ancho(etq, 11.5) + 16;
        fondo.push(
          `<rect class="dg-grupo ${p.tono ? `dg-${p.tono}` : ""}" style="${p.tono ? "fill-opacity:.25;stroke-dasharray:4 4" : ""}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y - y0}" rx="8"/>`,
          `<path class="dg-tab" d="M${x0},${y0 + 8} a8,8 0 0 1 8,-8 h${tw - 8} v14 l-8,8 h${-tw} z"/>`,
          texto(x0 + 8, y0 + 11, etq, { clase: "dg-b dg-s", anchor: "start" }),
        );
        y += 14;
      } else if (p.alt) {
        const ids = involucrados(p.alt.flatMap((r) => r.pasos));
        const [x0, x1] = caja(ids);
        const y0 = y;
        p.alt.forEach((rama, i) => {
          if (i > 0) {
            fondo.push(`<line class="dg-l dg-dash" style="stroke-opacity:.5" x1="${x0}" x2="${x1}" y1="${y}" y2="${y}"/>`);
          }
          fondo.push(
            texto(x0 + (i ? 10 : 48), y + 11, `[${rama.si}]`, {
              clase: "dg-s",
              anchor: "start",
            }),
          );
          y += 30;
          correr(rama.pasos);
          y += 2;
        });
        fondo.push(
          `<rect class="dg-grupo" style="fill-opacity:.4" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y - y0}" rx="8"/>`,
          `<path class="dg-tab" d="M${x0},${y0 + 8} a8,8 0 0 1 8,-8 h28 v14 l-8,8 h-36 z"/>`,
          texto(x0 + 8, y0 + 11, "alt", { clase: "dg-b dg-s", anchor: "start" }),
        );
        y += 14;
      } else {
        mensaje(p);
      }
    }
  }

  function mensaje(p) {
    const ls = String(p.t).split("\n");
    const x0 = X[p.de];
    const x1 = X[p.a];
    n += 1;
    const punta = p.tipo === "corta" ? "x" : p.tipo === "async" || p.tipo === "resp" ? "a" : "f";
    const cls = `dg-l ${p.tipo === "resp" ? "dg-dash" : ""}`;
    if (x0 === x1) {
      const h = Math.max(ls.length * 16, 18) + 10;
      y += 4;
      medio.push(
        `<path class="${cls}" d="M${x0},${y} h34 v${h} h-30" marker-end="url(#${d.id}-${punta})"/>`,
        texto(x0 + 44, y + h / 2, ls, { anchor: "start", clase: "dg-halo" }),
        numero(x0, y),
      );
      y += h + 18;
      return;
    }
    y += ls.length * 16 + 12;
    const dir = Math.sign(x1 - x0);
    medio.push(
      texto((x0 + x1) / 2 + dir * 8, y - 13 - ((ls.length - 1) * 16) / 2, ls, {
        clase: "dg-halo",
      }),
      `<line class="${cls}" x1="${x0}" x2="${x1 - dir * 2}" y1="${y}" y2="${y}" marker-end="url(#${d.id}-${punta})"/>`,
      numero(x0 + dir * 11, y),
    );
    y += 20;
  }

  function numero(x, yy) {
    return `<circle class="dg-num" cx="${x}" cy="${yy}" r="8"/><text class="dg-t dg-numt" x="${x}" y="${yy}" text-anchor="middle" dominant-baseline="central">${n}</text>`;
  }

  correr(d.pasos);
  const H = y + 16;

  const cabeceras = d.actores.map((a) => {
    const x = X[a.id];
    const w = sep - 24;
    const ls = [
      ...String(a.t)
        .split("\n")
        .map((t) => ({ t, c: "dg-b" })),
      ...(a.sub ? [{ t: a.sub, c: "dg-s dg-mono" }] : []),
    ];
    return [
      `<line class="dg-vida" x1="${x}" x2="${x}" y1="70" y2="${H - 8}"/>`,
      a.persona
        ? `<circle class="dg-${a.tono ?? "base"}" cx="${x}" cy="22" r="10"/><path class="dg-${a.tono ?? "base"}" d="M${x - 17},58 a17,17 0 0 1 34,0 z"/>${texto(x, 66, ls[0].t, { clase: "dg-b" })}`
        : `<rect class="dg-${a.tono ?? "base"}" x="${x - w / 2}" y="12" width="${w}" height="50" rx="9"/>${texto(x, 37, ls)}`,
    ].join("");
  });

  return envolver(d.id, d.titulo, W, H, [...fondo, ...cabeceras, ...medio, ...frente].join("\n"));
}
