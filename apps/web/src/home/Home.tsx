// La página de inicio (/): desde la compu se abre la TV, se entra desde el
// celular (con el QR) o se va a la biblioteca. De fondo, las portadas de la
// biblioteca.
import type { ServerInfo } from "@taki/protocol";
import { useEffect, useState } from "react";
import { getJson } from "../lib/api";
import { Logo } from "../ui/common";
import "./home.css";

type Listed = { id: string; title: string; artist: string; cover: string | null };

const TV = "M3 5h18v12H3zM8 21h8M12 17v4";
const PHONE = "M7 2h10v20H7zM11 18h2";
const DISC = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z";
const WRENCH = "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z";

function Ico({ d, size = 26 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export function Home() {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [covers, setCovers] = useState<Listed[]>([]);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    getJson<ServerInfo>("/api/info")
      .then(setInfo)
      .catch(() => setOffline(true));
    getJson<{ songs: Listed[] }>("/api/library/search?q=&page=1")
      .then((r) => setCovers(r.songs.filter((s) => s.cover)))
      .catch(() => {});
  }, []);

  // Suficientes portadas para llenar el fondo (se repiten si hay pocas).
  const wall = covers.length ? Array.from({ length: 28 }, (_, i) => covers[i % covers.length]) : [];
  const songs = info?.librarySongs ?? 0;

  return (
    <main className="home">
      <div className="home-wall" aria-hidden="true">
        {wall.map((s, i) => (
          <img key={i} src={s.cover!} alt="" style={{ animationDelay: `${(i % 7) * -3}s` }} />
        ))}
      </div>
      <div className="home-glow" aria-hidden="true" />

      <div className="home-inner">
        <header className="home-hero">
          <Logo size={88} />
          <h1>
            El karaoke de <em>la casa</em>
          </h1>
          <p>La tele canta, los celulares mandan. Pega un link de YouTube y en un minuto está lista, con letra y sin voz.</p>
          <span className={`home-status ${offline ? "off" : ""}`} data-testid="home-status">
            <i aria-hidden="true" />
            {offline
              ? "Taki no responde: revisa que el programa esté abierto"
              : info
                ? `Listo en tu WiFi · ${info.joinUrl.replace(/^https?:\/\//, "")}`
                : "Conectando…"}
          </span>
        </header>

        <section className="home-cards">
          <a className="home-card main" href="/tv" data-testid="home-tv">
            <span className="ico">
              <Ico d={TV} size={34} />
            </span>
            <b>Abrir la pantalla de la TV</b>
            <span>Ponla en la tele (pantalla completa con F11). Desde ahí se arma la noche.</span>
            <span className="go">Empezar →</span>
          </a>

          <div className="home-card phone">
            <span className="ico">
              <Ico d={PHONE} />
            </span>
            <b>Entrar desde el celular</b>
            <span>Escanea con la cámara, en la misma WiFi.</span>
            {info && (
              <img className="qr" src={`/api/qr?data=${encodeURIComponent(info.joinUrl)}`} alt={`Código QR para entrar: ${info.joinUrl}`} />
            )}
            <a href="/join" className="link">
              o ábrelo aquí
            </a>
          </div>

          <a className="home-card lib" href="/admin" data-testid="home-admin">
            <span className="ico">
              <Ico d={DISC} />
            </span>
            <b>Biblioteca</b>
            <span>
              {songs ? `${songs} ${songs === 1 ? "canción lista" : "canciones listas"}` : "Todavía vacía"} · revisa, corrige y ordena por
              artista, disco, año y género.
            </span>
            {covers.length > 0 && (
              <span className="stack" aria-hidden="true">
                {covers.slice(0, 5).map((s) => (
                  <img key={s.id} src={s.cover!} alt="" />
                ))}
              </span>
            )}
          </a>
        </section>

        <footer className="home-foot">
          {info?.lastHost && <span>La última vez mandó {info.lastHost}</span>}
          <a href="/debug">
            <Ico d={WRENCH} size={16} /> Doctor, logs y debug
          </a>
          <span>Taki {info?.version ?? ""}</span>
        </footer>
      </div>
    </main>
  );
}
