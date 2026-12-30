// El botón «Ponle música» de la barra. Nunca suena solo: el audio se pide la primera vez que
// tocas el botón, y suena con Web Audio (un AudioBufferSourceNode en loop) porque <audio loop>
// deja un huequito cada vez que vuelve al inicio. Mientras suena, la página late con los
// golpes de beats.json: el brillo de fondo aquí y las notas del logo en hero-notes, que
// escucha el evento «taki:beat». Con movimiento reducido suena igual, pero nada late.
import {
  type Beats,
  BEATS_URL,
  FADE_IN_S,
  FADE_OUT_S,
  MUSIC_GAIN,
  MUSIC_STORAGE_KEY,
  beatAt,
  formatOrder,
  musicUrl,
  parseBeats,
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

const button = document.querySelector<HTMLButtonElement>("[data-music-toggle]");
const glow = document.querySelector<HTMLElement>("[data-beat-glow]");
const reducedMq = matchMedia("(prefers-reduced-motion: reduce)");

let state: State = "off";
const currentState = (): State => state;
let ctx: AudioContext | undefined;
let gain: GainNode | undefined;
let source: AudioBufferSourceNode | undefined;
let startedAt = 0;
let beats: Beats | null = null;
let loading: Promise<AudioBuffer> | undefined;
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

async function decodeTrack(c: AudioContext): Promise<AudioBuffer> {
  const probe = document.createElement("audio");
  let lastError: unknown;
  for (const f of formatOrder((m) => probe.canPlayType(m))) {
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
  if (!ctx || !gain) return;
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(value, now + seconds);
}

async function turnOn(): Promise<void> {
  clearTimeout(suspendTimer);
  state = source ? "on" : "loading";
  render();
  remember(true);
  // El AudioContext se crea dentro del toque: Safari solo lo deja sonar así.
  ctx ??= new AudioContext();
  void ctx.resume();
  if (!source) {
    try {
      const c = ctx;
      loading ??= Promise.all([decodeTrack(c), loadBeats()]).then(([buffer, b]) => {
        beats = b;
        return buffer;
      });
      const buffer = await loading;
      if (source) return;
      gain = c.createGain();
      gain.gain.value = 0;
      gain.connect(c.destination);
      source = c.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start();
      startedAt = c.currentTime;
    } catch (e) {
      loading = undefined;
      console.warn("No se pudo cargar la música de fondo.", e);
      state = "off";
      remember(false);
      render();
      return;
    }
    // Si la apagaron mientras bajaba, queda lista pero callada. (Se lee con una función porque
    // TypeScript no sabe que el clic pudo cambiar `state` durante el await.)
    if (currentState() === "off") {
      void ctx.suspend();
      return;
    }
  }
  state = "on";
  render();
  fadeTo(MUSIC_GAIN, FADE_IN_S);
  startPulse();
}

function quiet(seconds: number): void {
  fadeTo(0, seconds);
  clearTimeout(suspendTimer);
  // Suspender el contexto deja de gastar CPU y congela el reloj: al volver sigue donde iba.
  suspendTimer = setTimeout(() => void ctx?.suspend(), seconds * 1000 + 50);
}

function turnOff(): void {
  state = "off";
  render();
  remember(false);
  quiet(FADE_OUT_S);
}

// Los segundos que lleva la canción, contando lo que tarda el sonido en salir por el parlante.
const elapsed = () => (ctx ? ctx.currentTime - startedAt - (ctx.outputLatency || ctx.baseLatency || 0) : 0);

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
    if (state === "off") void turnOn();
    else turnOff();
  });

  // Con la pestaña escondida no suena; al volver, sigue si la habías dejado prendida.
  document.addEventListener("visibilitychange", () => {
    if (state !== "on" || !ctx) return;
    if (document.hidden) quiet(HIDE_FADE_S);
    else {
      clearTimeout(suspendTimer);
      void ctx.resume();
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
      if (state === "off" && !button.contains(e.target as Node)) void turnOn();
    };
    window.addEventListener("pointerdown", resume, true);
    window.addEventListener("keydown", resume, true);
  }
}
