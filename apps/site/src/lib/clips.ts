// Los clips reales de Taki (modo demo) para la historia 3D. Los graba y codifica
// scripts/clips.mjs + scripts/encode-clips.sh; las medidas salen de ffprobe.
export type Clip = { src: string; webm: string; mp4: string; poster: string; width: number; height: number };

const clip = (name: string, width: number, height: number): Clip => ({
  src: `/clips/${name}.mp4`,
  webm: `/clips/${name}.webm`,
  mp4: `/clips/${name}.mp4`,
  poster: `/clips/${name}.avif`,
  width,
  height,
});

export const CLIPS: Record<"tvWelcome" | "phoneJoin" | "phoneAdd" | "tvSing", Clip> = {
  tvWelcome: clip("tv-welcome", 1280, 720),
  phoneJoin: clip("phone-join", 406, 682),
  phoneAdd: clip("phone-add", 406, 682),
  tvSing: clip("tv-sing", 1280, 720),
};
