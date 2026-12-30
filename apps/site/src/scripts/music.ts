// El botón «Ponle música» de la barra. Nunca suena solo: el audio se pide la primera vez que
// tocas el botón. Para que suene al toque, primero toca un <audio> que va bajando el archivo;
// mientras, se baja y decodifica el archivo entero y se le pasa la posta a un
// AudioBufferSourceNode en loop, porque <audio loop> deja un huequito cada vez que vuelve al
// inicio. Los dos pasan por el mismo GainNode, así que el volumen, las entradas y salidas y
// el reloj de los golpes son uno solo. Mientras suena, la página late con los golpes de
// beats.json: el brillo de fondo aquí y las notas del logo en hero-notes, que escucha el
// evento «taki:beat». Con movimiento reducido suena igual, pero nada late.
import { track } from "@taki/site-kit/analytics";
import {
  type Beats,
  type MusicFormat,
  BEATS_URL,
  CROSSFADE_S,
  FADE_IN_S,
  FADE_OUT_S,
  HANDOVER_LEAD_S,
  MUSIC_GAIN,
  MUSIC_STORAGE_KEY,
  beatAt,
  followMedia,
  formatOrder,
  musicUrl,
  parseBeats,
  planHandover,
  pulseAt,
} from "../lib/music";

type State = "off" | "loading" | "on";

const LABEL: Record<State, { icon: string; text: string }> = {
  off: { icon: "🔊", text: "Ponle música" },
  loading: { icon: "🔇", text: "Quitar música" },
  on: { icon: "🔇", text: "Quitar música" },
};
// Cuánto se prende el brillo de fondo en el golpe más fuerte: apenas se nota, a propósito.
const GLOW_MAX = 0.45;
// Al esconder la pestaña la música se va más rápido que al apagarla a mano.
const HIDE_FADE_S = 0.25;
// El loop entero se empieza a bajar cuando el <audio> ya suena, para no quitarle ancho de
// banda al primer pedazo; si el <audio> se demora, se empieza igual pasado este rato.
const BUFFER_FALLBACK_MS = 2000;

const button = document.querySelector<HTMLButtonElement>("[data-music-toggle]");
const glow = document.querySelector<HTMLElement>("[data-beat-glow]");
const reducedMq = matchMedia("(prefers-reduced-motion: reduce)");

let state: State = "off";
const currentState = (): State => state;
let ctx: AudioContext | undefined;
let master: GainNode | undefined;
// La fase 1: el <audio> que suena mientras baja el loop.
let media: HTMLAudioElement | undefined;
let mediaNode: MediaElementAudioSourceNode | undefined;
let mediaGain: GainNode | undefined;
let mediaFormats: MusicFormat[] = [];
let mediaFailed = false;
// La fase 2: el loop sin huequito.
let source: AudioBufferSourceNode | undefined;
let bufferLoad: Promise<void> | undefined;
let bufferFailed = false;
let bufferTimer: ReturnType<typeof setTimeout> | undefined;
// Los segundos de la canción son ctx.currentTime - startedAt, en las dos fases.
let startedAt: number | null = null;
let beats: Beats | null = null;
let beatsLoad: Promise<void> | undefined;
let suspendTimer: ReturnType<typeof setTimeout> | undefined;
let pulseRunning = false;
let lastBeat = -1;
let lastGlow = -1;

function render(): void {
  if (!button) return;
  const { icon, text } = LABEL[state];
  button.setAttribute("aria-pressed", String(state !== "off"));
  button.setAttribute("aria-label", text);
  button.toggleAttribute("aria-busy", state === "loading");
  button.dataset.state = state;
  const iconEl = button.querySelector("[data-music-icon]");
  const textEl = button.querySelector("[data-music-label]");
  if (iconEl) iconEl.textContent = icon;
  if (textEl) textEl.textContent = text;
  document.documentElement.dataset.music = state;
}

const setSource = (s: "media" | "buffer" | null) => {
  if (s) document.documentElement.dataset.musicSource = s;
  else delete document.documentElement.dataset.musicSource;
};

const remember = (on: boolean) => {
  try {
    sessionStorage.setItem(MUSIC_STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Sin sessionStorage (modo privado estricto) la música funciona igual; solo no se recuerda.
  }
};
const remembered = () => {
  try {
    return sessionStorage.getItem(MUSIC_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
};

async function decodeTrack(c: AudioContext, order: MusicFormat[]): Promise<AudioBuffer> {
  let lastError: unknown;
  for (const f of order) {
    try {
      const res = await fetch(musicUrl(f));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await c.decodeAudioData(await res.arrayBuffer());
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

async function loadBeats(): Promise<Beats | null> {
  try {
    const res = await fetch(BEATS_URL);
    return res.ok ? parseBeats(await res.json()) : null;
  } catch {
    return null;
  }
}

function fadeTo(value: number, seconds: number): void {
  if (!ctx || !master) return;
  const now = ctx.currentTime;
  master.gain.cancelScheduledValues(now);
  master.gain.setValueAtTime(master.gain.value, now);
  master.gain.linearRampToValueAtTime(value, now + seconds);
}

// Ya suena algo: el botón pasa a prendido y la música entra.
function becomeOn(): void {
  if (currentState() !== "loading") return;
  state = "on";
  render();
  fadeTo(MUSIC_GAIN, FADE_IN_S);
  startPulse();
}

function fail(e: unknown): void {
  console.warn("No se pudo cargar la música de fondo.", e);
  releaseMedia();
  clearTimeout(bufferTimer);
  bufferLoad = undefined;
  bufferFailed = false;
  mediaFailed = false;
  setSource(null);
  void ctx?.suspend();
  state = "off";
  remember(false);
  render();
}

function releaseMedia(): void {
  if (!media) return;
  media.removeEventListener("playing", onMediaPlaying);
  media.removeEventListener("error", onMediaError);
  media.pause();
  // Sin src y con load(), el navegador suelta la conexión y lo que tenía bajado.
  media.removeAttribute("src");
  media.load();
  mediaNode?.disconnect();
  mediaGain?.disconnect();
  media = mediaNode = mediaGain = undefined;
}

function onMediaPlaying(): void {
  if (source) return;
  if (currentState() === "off") {
    media?.pause();
    return;
  }
  setSource("media");
  becomeOn();
  loadBuffer();
}

function onMediaError(): void {
  const el = media;
  if (!el) return;
  // Si el primer formato no le sirve, prueba el otro; si ninguno, queda esperar al loop.
  const next = mediaFormats.shift();
  if (next) {
    el.src = musicUrl(next);
    if (currentState() !== "off") void playMedia(el);
    return;
  }
  mediaFailed = true;
  releaseMedia();
  if (bufferFailed) fail(new Error("Ni el <audio> ni el loop cargaron"));
  else loadBuffer();
}

async function playMedia(el: HTMLAudioElement): Promise<void> {
  try {
    await el.play();
  } catch (e) {
    // Solo importa que el navegador no lo deje sonar. AbortError es que lo pausamos antes de que
    // sonara (lo apagaste, o llegó el loop), y un archivo que no sirve lo atiende onMediaError.
    if (!(e instanceof DOMException && e.name === "NotAllowedError") || el !== media) return;
    mediaFailed = true;
    releaseMedia();
    if (bufferFailed) fail(e);
    else loadBuffer();
  }
}

// Se llama dentro del toque: Safari solo deja sonar el <audio> si play() va ahí mismo.
function startMedia(c: AudioContext, out: GainNode): void {
  if (!media && !mediaFailed) {
    const probe = document.createElement("audio");
    const [first, ...rest] = formatOrder((m) => probe.canPlayType(m));
    mediaFormats = rest;
    const el = new Audio();
    el.preload = "auto";
    // Si llega al final antes de que esté el loop (con una red muy lenta), vuelve a empezar.
    el.loop = true;
    el.addEventListener("playing", onMediaPlaying);
    el.addEventListener("error", onMediaError);
    el.src = musicUrl(first as MusicFormat);
    mediaNode = c.createMediaElementSource(el);
    mediaGain = c.createGain();
    mediaNode.connect(mediaGain).connect(out);
    media = el;
  }
  if (media) void playMedia(media);
}

function loadBuffer(): void {
  clearTimeout(bufferTimer);
  if (bufferLoad || !ctx) return;
  const c = ctx;
  // El mismo formato que ya agarró el <audio>, para aprovechar lo que el navegador tenga guardado.
  const probe = document.createElement("audio");
  const order = formatOrder((m) => probe.canPlayType(m));
  bufferLoad = decodeTrack(c, order).then(
    (buffer) => handOver(c, buffer),
    (e) => {
      bufferFailed = true;
      bufferLoad = undefined;
      if (mediaFailed || !media) fail(e);
      else console.warn("El loop no cargó; sigue el <audio> con su huequito al dar la vuelta.", e);
    },
  );
}

// El relevo: el loop arranca justo donde va el <audio>, se cruzan unos milisegundos y el
// <audio> se suelta. Si el contexto está suspendido (lo apagaste o escondiste la pestaña),
// el reloj está congelado y el loop queda listo para seguir donde iba.
function handOver(c: AudioContext, buffer: AudioBuffer): void {
  if (source || !master) return;
  const sounding = media && !media.paused && media.currentTime > 0 && c.state === "running";
  const plan = planHandover(media?.currentTime ?? 0, c.currentTime, buffer.duration);
  const gain = c.createGain();
  gain.connect(master);
  const node = c.createBufferSource();
  node.buffer = buffer;
  node.loop = true;
  node.connect(gain);
  if (sounding && mediaGain) {
    gain.gain.setValueAtTime(0, c.currentTime);
    gain.gain.setValueAtTime(0, plan.when);
    gain.gain.linearRampToValueAtTime(1, plan.when + CROSSFADE_S);
    mediaGain.gain.setValueAtTime(1, plan.when);
    mediaGain.gain.linearRampToValueAtTime(0, plan.when + CROSSFADE_S);
    setTimeout(releaseMedia, (HANDOVER_LEAD_S + CROSSFADE_S) * 1000 + 100);
  } else releaseMedia();
  node.start(plan.when, plan.offset);
  source = node;
  startedAt = plan.startedAt;
  setSource("buffer");
  becomeOn();
}

function turnOn(): void {
  clearTimeout(suspendTimer);
  remember(true);
  // El AudioContext se crea y se despierta dentro del toque: Safari solo lo deja sonar así.
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
  }
  void ctx.resume();
  beatsLoad ??= loadBeats().then((b) => {
    beats = b;
  });
  if (source) {
    state = "loading";
    becomeOn();
    return;
  }
  const alreadySounding = media && !media.paused && media.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
  state = "loading";
  render();
  startMedia(ctx, master as GainNode);
  if (alreadySounding) becomeOn();
  if (mediaFailed) loadBuffer();
  else if (!bufferLoad) {
    clearTimeout(bufferTimer);
    bufferTimer = setTimeout(loadBuffer, BUFFER_FALLBACK_MS);
  }
}

function quiet(seconds: number): void {
  fadeTo(0, seconds);
  clearTimeout(suspendTimer);
  // Suspender el contexto deja de gastar CPU y congela el reloj: al volver sigue donde iba. El
  // <audio> se pausa junto, para que tampoco se adelante.
  suspendTimer = setTimeout(
    () => {
      media?.pause();
      void ctx?.suspend();
    },
    seconds * 1000 + 50,
  );
}

function turnOff(): void {
  state = "off";
  render();
  remember(false);
  quiet(FADE_OUT_S);
}

// Los segundos que lleva la canción, contando lo que tarda el sonido en salir por el parlante.
// Mientras suena el <audio>, el reloj se ancla a él; después del relevo ya no se mueve.
function elapsed(): number {
  if (!ctx) return 0;
  if (!source && media) startedAt = followMedia(startedAt, ctx.currentTime, media.currentTime);
  if (startedAt === null) return 0;
  return ctx.currentTime - startedAt - (ctx.outputLatency || ctx.baseLatency || 0);
}

function setGlow(v: number): void {
  if (!glow) return;
  const rounded = Math.round(v * 100) / 100;
  if (rounded === lastGlow) return;
  lastGlow = rounded;
  glow.style.opacity = String(rounded);
}

function pulseFrame(): void {
  if (state !== "on" || document.hidden || reducedMq.matches || !beats) {
    pulseRunning = false;
    setGlow(0);
    return;
  }
  const t = elapsed();
  setGlow(pulseAt(beats, t) * GLOW_MAX);
  const { index, downbeat } = beatAt(beats, t);
  if (index !== lastBeat) {
    lastBeat = index;
    window.dispatchEvent(new CustomEvent("taki:beat", { detail: { strength: downbeat ? 1 : 0.55 } }));
  }
  requestAnimationFrame(pulseFrame);
}

function startPulse(): void {
  if (pulseRunning) return;
  pulseRunning = true;
  requestAnimationFrame(pulseFrame);
}

if (button) {
  render();
  button.addEventListener("click", () => {
    if (state === "off") turnOn();
    else turnOff();
    // Solo los toques: la música que vuelve sola al cambiar de página no cuenta.
    track("site_music_toggled", { on: state !== "off" });
  });

  // Con la pestaña escondida no suena; al volver, sigue si la habías dejado prendida.
  document.addEventListener("visibilitychange", () => {
    if (state !== "on" || !ctx) return;
    if (document.hidden) quiet(HIDE_FADE_S);
    else {
      clearTimeout(suspendTimer);
      void ctx.resume();
      if (!source && media) void playMedia(media);
      fadeTo(MUSIC_GAIN, FADE_IN_S);
      startPulse();
    }
  });

  reducedMq.addEventListener("change", () => {
    if (!reducedMq.matches && state === "on") startPulse();
  });

  // Si la prendiste en esta pestaña y cambiaste de página, vuelve con tu primer toque o tecla:
  // el navegador no deja que suene sin uno, y así nunca arranca sola.
  if (remembered()) {
    const resume = (e: Event) => {
      window.removeEventListener("pointerdown", resume, true);
      window.removeEventListener("keydown", resume, true);
      if (state === "off" && !button.contains(e.target as Node)) turnOn();
    };
    window.addEventListener("pointerdown", resume, true);
    window.addEventListener("keydown", resume, true);
  }
}
