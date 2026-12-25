//! Link → canción lista: metadatos, audio, letra y pista instrumental.
//! Cada paso queda en el log con su duración para saber dónde se trabó.

use crate::{
    catalog::{Catalog, Details},
    demo, instrumental,
    library::StoredSong,
    lyrics::{LrcLib, Lyrics},
    melody,
    separate::{self, Separator},
    tools::{self, Tool},
    transcribe::LocalWhisper,
    ytdlp::YtDlp,
    Library, Paths,
};
use async_trait::async_trait;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use taki_core::score::RefTrack;
use taki_core::{PrepStage, Song};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Progress {
    pub stage: PrepStage,
    pub pct: u8,
}

#[derive(Debug, Clone, Default)]
pub struct Meta {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_s: u32,
    /// Lo que YouTube dice del género y el año (puede venir vacío).
    pub details: Details,
}

impl Meta {
    fn of(song: &Song) -> Self {
        Self {
            id: song.id.clone(),
            title: song.title.clone(),
            artist: song.artist.clone(),
            duration_s: song.duration_s,
            details: Details {
                labels: song.genre_label.iter().cloned().collect(),
                year: song.year,
                album: song.album.clone(),
                cover_url: None,
                artists: song.voices.clone(),
            },
        }
    }
}

/// De dónde salen las canciones: YouTube de verdad o el modo demo.
#[async_trait]
pub trait MediaSource: Send + Sync {
    fn name(&self) -> &'static str;
    async fn metadata(&self, id: &str) -> anyhow::Result<Meta>;
    /// Título y artista al toque (sin duración ni género), para que la canción
    /// entre a la cola sin esperar a `metadata`. `None` si no hay forma rápida.
    async fn quick_metadata(&self, _id: &str) -> anyhow::Result<Option<Meta>> {
        Ok(None)
    }
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf>;
    /// Letra sincronizada. `audio` sirve para sacarla con IA si no está publicada.
    async fn lyrics(&self, meta: &Meta, audio: &Path) -> anyhow::Result<Option<Lyrics>>;
    /// Género y año cuando YouTube no los dice.
    async fn details(&self, _meta: &Meta) -> anyhow::Result<Details> {
        Ok(Details::default())
    }
    /// `None` si no se puede (por ejemplo, falta ffmpeg). No es un error grave.
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>>;
    /// Melodía de referencia para el puntaje de voz. `audio` es la voz sola
    /// si `src` es [`melody::Source::Vocals`].
    async fn melody(&self, id: &str, audio: &Path, src: melody::Source) -> anyhow::Result<Option<RefTrack>>;
    /// Portada: la del disco (`from`) o, si no hay, la miniatura del video.
    /// Queda en `dir` y devuelve su dirección (`/media/<id>.cover.jpg`).
    async fn cover(&self, _id: &str, _from: Option<&str>, _dir: &Path) -> anyhow::Result<Option<String>> {
        Ok(None)
    }
    /// Cada palabra que se oye en `vocals`, con su tiempo (Whisper local).
    /// `None`: Whisper no está instalado.
    async fn heard(&self, _vocals: &Path, _lang: Option<&str>) -> anyhow::Result<Option<Vec<crate::resync::Heard>>> {
        Ok(None)
    }
    /// ¿Está instalado lo que hace falta para `heard`?
    fn can_hear(&self) -> bool {
        false
    }
    /// Lo que se canta en `vocals`, en frases con su tiempo (Whisper local).
    async fn phrases(&self, _vocals: &Path) -> anyhow::Result<Option<Vec<(u64, String)>>> {
        Ok(None)
    }
    /// Las versiones de la letra que hay en LRCLIB (para elegir a mano).
    /// Canciones de YouTube para una búsqueda por nombre, ya ordenadas.
    async fn search(&self, _q: &str) -> anyhow::Result<Vec<crate::ytsearch::Found>> {
        Ok(vec![])
    }
    /// La dirección directa del audio de un video, para escuchar un pedazo
    /// antes de elegirlo (`None`: esta fuente no tiene).
    async fn audio_url(&self, _id: &str) -> anyhow::Result<Option<String>> {
        Ok(None)
    }
    async fn lyrics_candidates(&self, _meta: &Meta) -> anyhow::Result<Vec<crate::lyrics::Candidate>> {
        Ok(vec![])
    }
    /// Una letra de LRCLIB por su número.
    async fn lyrics_by_id(&self, _id: i64) -> anyhow::Result<Option<Lyrics>> {
        Ok(None)
    }
    /// Las versiones con tiempos de la letra (enteras), para calificarlas contra el audio.
    async fn lyrics_versions(&self, _meta: &Meta) -> anyhow::Result<Vec<(i64, Lyrics)>> {
        Ok(vec![])
    }
    /// Qué voz canta cada línea (con la voz separada). `None`: no está instalado.
    async fn detect_voices(&self, _vocals: &Path, _lines: &[taki_core::LyricLine], _voices: usize) -> anyhow::Result<Option<Vec<i8>>> {
        Ok(None)
    }
    /// Separación con IA: `(instrumental, voz)`. `None` si no está instalada.
    /// `background`: nadie la está esperando (va con prioridad baja).
    async fn separate(&self, _audio: &Path, _background: bool) -> anyhow::Result<Option<(PathBuf, PathBuf)>> {
        Ok(None)
    }
    /// Vuelve a guardar una pista con la calidad justa (ahorra espacio). Bytes ahorrados.
    async fn compact(&self, _file: &Path, _duration_s: u32, _track: separate::Track) -> anyhow::Result<u64> {
        Ok(0)
    }
}

/// Una letra sacada del audio (transcrita): por dónde, si salió y cuánto tardó.
fn lyrics_metric(via: &str, ok: bool, t: Instant) {
    taki_logging::metric("lyrics_transcribed", serde_json::json!({ "via": via, "ok": ok, "seconds": t.elapsed().as_secs() }));
}

pub struct YoutubeSource {
    /// Para sacar la letra con Groq (si el administrador lo eligió) y anotar su costo.
    pub ai: Option<Arc<crate::ai::Ai>>,
    pub paths: Paths,
    pub lrclib: LrcLib,
    pub http: reqwest::Client,
    pub catalog: Catalog,
}

impl YoutubeSource {
    pub fn new(paths: Paths, http: reqwest::Client) -> Self {
        Self { ai: None, paths, lrclib: LrcLib::new(http.clone()), catalog: Catalog::new(http.clone()), http }
    }

    pub fn with_ai(mut self, ai: Arc<crate::ai::Ai>) -> Self {
        self.ai = Some(ai);
        self
    }
    fn ytdlp(&self) -> anyhow::Result<YtDlp> {
        let exe = tools::find(Tool::YtDlp, &self.paths.bin())
            .ok_or_else(|| anyhow::anyhow!("No encuentro yt-dlp. Ábrelo en el Doctor y toca «Instalar»."))?;
        Ok(YtDlp { exe })
    }
    fn ffmpeg(&self) -> Option<PathBuf> {
        tools::find(Tool::Ffmpeg, &self.paths.bin())
    }

    /// Plan B de la letra: en esta compu (whisper.cpp, gratis) salvo que el
    /// administrador haya elegido Groq; si Groq falla, sigue en esta compu.
    async fn lyrics_with_ai(&self, meta: &Meta, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
        if let Some(ai) = self.ai.as_ref().filter(|ai| ai.settings().lyrics_at == "groq") {
            let t = Instant::now();
            match ai.transcribe((&meta.id, &meta.title), audio, meta.duration_s as f64).await {
                Ok(l) => {
                    tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, found = l.is_some(), "letra sacada con Groq");
                    lyrics_metric("groq", l.is_some(), t);
                    if l.is_some() {
                        return Ok(l);
                    }
                }
                Err(e) => {
                    tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "Groq no pudo sacar la letra; pruebo en esta compu");
                    lyrics_metric("groq", false, t);
                }
            }
        }
        let (Some(w), Some(ff)) = (LocalWhisper::find(&self.paths.bin()), self.ffmpeg()) else {
            tracing::info!(id = %meta.id, "sin Groq ni whisper.cpp: la canción queda sin letra");
            return Ok(None);
        };
        let t = Instant::now();
        let l = w.transcribe(&ff, audio).await.inspect_err(|_| lyrics_metric("whisper", false, t))?;
        tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, found = l.is_some(), "letra sacada con whisper.cpp");
        lyrics_metric("whisper", l.is_some(), t);
        Ok(l)
    }
}

#[async_trait]
impl MediaSource for YoutubeSource {
    fn name(&self) -> &'static str {
        "youtube"
    }
    async fn search(&self, q: &str) -> anyhow::Result<Vec<crate::ytsearch::Found>> {
        let entries = self.ytdlp()?.search(q, 15).await?;
        Ok(crate::ytsearch::rank(entries, q, 8))
    }
    async fn audio_url(&self, id: &str) -> anyhow::Result<Option<String>> {
        Ok(Some(self.ytdlp()?.audio_url(id).await?))
    }
    async fn metadata(&self, id: &str) -> anyhow::Result<Meta> {
        let m = self.ytdlp()?.metadata(&format!("https://www.youtube.com/watch?v={id}")).await?;
        let (artist, title) = m.artist_and_track();
        Ok(Meta {
            details: Details { labels: m.genre_labels(), year: m.year(), artists: m.credits(), ..Default::default() },
            id: m.id,
            title,
            artist,
            duration_s: m.duration.unwrap_or(0.0).round() as u32,
        })
    }
    async fn quick_metadata(&self, id: &str) -> anyhow::Result<Option<Meta>> {
        // oEmbed de YouTube responde en menos de un segundo; yt-dlp tarda ~15 s.
        #[derive(serde::Deserialize)]
        struct OEmbed {
            title: String,
            author_name: String,
        }
        let url = format!("https://www.youtube.com/watch?v={id}");
        let r: OEmbed = self
            .http
            .get("https://www.youtube.com/oembed")
            .query(&[("url", url.as_str()), ("format", "json")])
            .timeout(std::time::Duration::from_secs(4))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let vm = crate::ytdlp::VideoMeta { id: id.into(), title: r.title, channel: Some(r.author_name), ..Default::default() };
        let (artist, title) = vm.artist_and_track();
        Ok(Some(Meta { id: id.into(), title, artist, duration_s: 0, details: Details::default() }))
    }
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf> {
        match self.ytdlp()?.download_audio(id, dir, on_pct).await {
            // YouTube a veces responde 403 a la primera; a la segunda suele pasar.
            Err(e) if format!("{e:#}").contains("403") => {
                tracing::warn!(id, error = %format!("{e:#}"), "YouTube respondió 403; pruebo otra vez");
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                self.ytdlp()?.download_audio(id, dir, on_pct).await
            }
            r => r,
        }
    }
    async fn lyrics(&self, meta: &Meta, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
        match self.lrclib.find(&meta.artist, &meta.title, meta.duration_s).await {
            Ok(Some(l)) if l.synced => {
                taki_logging::metric("lyrics_found", serde_json::json!({ "via": "lrclib", "synced": true }));
                return Ok(Some(l));
            }
            Ok(found) => {
                // Sin letra o sin tiempos: la IA puede dar una sincronizada.
                if let Some(ai) = self.lyrics_with_ai(meta, audio).await? {
                    return Ok(Some(ai));
                }
                Ok(found)
            }
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "LRCLIB falló; pruebo con IA");
                self.lyrics_with_ai(meta, audio).await
            }
        }
    }
    async fn details(&self, meta: &Meta) -> anyhow::Result<Details> {
        self.catalog.details(&meta.artist, &meta.title).await
    }
    async fn cover(&self, id: &str, from: Option<&str>, dir: &Path) -> anyhow::Result<Option<String>> {
        // Solo la portada del disco: la miniatura del video no es la portada.
        let Some(url) = from else { return Ok(None) };
        let res = match self.http.get(url).timeout(std::time::Duration::from_secs(10)).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                tracing::debug!(id, url, status = %r.status(), "sin portada ahí");
                return Ok(None);
            }
            Err(e) => {
                tracing::debug!(id, url, error = %e, "no se pudo bajar la portada");
                return Ok(None);
            }
        };
        let is_image = res.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|t| t.starts_with("image/"));
        let bytes = res.bytes().await?;
        if !is_image || bytes.len() < 1_000 {
            return Ok(None);
        }
        let file = format!("{id}.cover.jpg");
        std::fs::write(dir.join(&file), &bytes)?;
        // La versión en la dirección: si la portada cambia, el navegador no
        // muestra la vieja que tenía guardada (las imágenes se guardan un día).
        let v = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        Ok(Some(format!("/media/{file}?v={v}")))
    }
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
        let Some(ff) = self.ffmpeg() else {
            tracing::warn!("sin ffmpeg: la canción sonará con la voz original");
            return Ok(None);
        };
        // Con la IA instalada, la canción espera a que quite la voz: así siempre
        // suena limpia (el filtro rápido suena robótico y deja la voz de fondo).
        // El filtro rápido queda para cuando no está instalada o falla.
        match self.separate(audio, false).await {
            Ok(Some((instr, _))) => return Ok(Some(instr)),
            Ok(None) => {}
            Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "la separación con IA falló; uso el filtro rápido"),
        }
        Ok(Some(instrumental::center_cancel(&ff, audio).await?))
    }
    async fn separate(&self, audio: &Path, background: bool) -> anyhow::Result<Option<(PathBuf, PathBuf)>> {
        let (Some(sep), Some(ff)) = (Separator::find(&self.paths.bin()), self.ffmpeg()) else { return Ok(None) };
        let t = Instant::now();
        let out = sep.separate(&ff, audio, background).await.inspect_err(|_| {
            taki_logging::metric("voice_separated", serde_json::json!({ "ok": false, "background": background }));
        })?;
        tracing::info!(audio = %audio.display(), model = sep.model(), ms = t.elapsed().as_millis() as u64, "voz separada con IA");
        taki_logging::metric(
            "voice_separated",
            serde_json::json!({ "ok": true, "background": background, "seconds": t.elapsed().as_secs(), "model": sep.model() }),
        );
        Ok(Some(out))
    }
    async fn compact(&self, file: &Path, duration_s: u32, track: separate::Track) -> anyhow::Result<u64> {
        let Some(ff) = self.ffmpeg() else { return Ok(0) };
        separate::compact(&ff, file, duration_s, track).await
    }
    fn can_hear(&self) -> bool {
        LocalWhisper::find(&self.paths.bin()).is_some() && self.ffmpeg().is_some()
    }
    async fn heard(&self, vocals: &Path, lang: Option<&str>) -> anyhow::Result<Option<Vec<crate::resync::Heard>>> {
        let (Some(w), Some(ff)) = (LocalWhisper::find(&self.paths.bin()), self.ffmpeg()) else { return Ok(None) };
        Ok(Some(w.words(&ff, vocals, lang).await?))
    }
    async fn phrases(&self, vocals: &Path) -> anyhow::Result<Option<Vec<(u64, String)>>> {
        let (Some(w), Some(ff)) = (LocalWhisper::find(&self.paths.bin()), self.ffmpeg()) else { return Ok(None) };
        Ok(Some(w.phrases(&ff, vocals).await?))
    }
    async fn lyrics_candidates(&self, meta: &Meta) -> anyhow::Result<Vec<crate::lyrics::Candidate>> {
        self.lrclib.candidates(&meta.artist, &meta.title, meta.duration_s).await
    }
    async fn lyrics_by_id(&self, id: i64) -> anyhow::Result<Option<Lyrics>> {
        self.lrclib.by_id(id).await
    }
    async fn lyrics_versions(&self, meta: &Meta) -> anyhow::Result<Vec<(i64, Lyrics)>> {
        self.lrclib.versions(&meta.artist, &meta.title, meta.duration_s).await
    }
    async fn detect_voices(&self, vocals: &Path, lines: &[taki_core::LyricLine], voices: usize) -> anyhow::Result<Option<Vec<i8>>> {
        let (Some(det), Some(ff)) = (crate::voices::VoiceDetector::find(&self.paths.bin()), self.ffmpeg()) else { return Ok(None) };
        Ok(Some(det.detect(&ff, vocals, lines, voices).await?))
    }
    async fn melody(&self, _id: &str, audio: &Path, src: melody::Source) -> anyhow::Result<Option<RefTrack>> {
        let Some(ff) = self.ffmpeg() else { return Ok(None) };
        Ok(Some(melody::extract(&ff, audio, src).await?))
    }
}

/// Fuente de prueba. `delay_ms` simula lo que tarda una descarga real.
pub struct DemoSource {
    pub delay_ms: u64,
}

#[async_trait]
impl MediaSource for DemoSource {
    fn name(&self) -> &'static str {
        "demo"
    }
    /// Sin internet: una versión de cada canción de prueba (con ids que dan esa canción).
    async fn search(&self, q: &str) -> anyhow::Result<Vec<crate::ytsearch::Found>> {
        let q = crate::library::fold(q);
        Ok(demo::CATALOG
            .iter()
            .filter(|s| {
                let hay = crate::library::fold(&format!("{} {}", s.title, s.artist));
                q.split_whitespace().any(|w| hay.contains(w))
            })
            .filter_map(|s| {
                let id = (0..200).map(|n| format!("DemoBusca{n:02}")).find(|id| demo::pick(id).title == s.title)?;
                Some(crate::ytsearch::Found {
                    video_title: format!("{} - {} (Audio Oficial)", s.artist, s.title),
                    artist: s.artist.into(),
                    title: s.title.into(),
                    channel: s.artist.into(),
                    duration_s: demo::duration_s(s),
                    views: Some(1_000),
                    thumb: String::new(),
                    official: true,
                    id,
                })
            })
            .collect())
    }
    async fn metadata(&self, id: &str) -> anyhow::Result<Meta> {
        let s = demo::pick(id);
        Ok(Meta {
            id: id.into(),
            title: s.title.into(),
            artist: s.artist.into(),
            duration_s: demo::duration_s(s),
            details: Details { labels: vec![s.genre.into()], year: Some(s.year), ..Default::default() },
        })
    }
    async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf> {
        for p in (0..=100).step_by(20) {
            on_pct(p as u8);
            tokio::time::sleep(std::time::Duration::from_millis(self.delay_ms / 6)).await;
        }
        let path = dir.join(format!("{id}.wav"));
        demo::write_wav(demo::pick(id), &path, true)?;
        Ok(path)
    }
    async fn lyrics(&self, meta: &Meta, _audio: &Path) -> anyhow::Result<Option<Lyrics>> {
        Ok(Some(Lyrics { lines: demo::lyrics(demo::pick(&meta.id)), synced: true, source_duration_s: None, origin: "demo" }))
    }
    async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
        let path = audio.with_file_name(format!("{id}.instrumental.wav"));
        demo::write_wav(demo::pick(id), &path, false)?;
        Ok(Some(path))
    }
    async fn melody(&self, id: &str, _audio: &Path, _src: melody::Source) -> anyhow::Result<Option<RefTrack>> {
        Ok(Some(melody::demo_track(demo::pick(id))))
    }
}

/// Cuánto mejor tiene que calzar la letra del audio para reemplazar a la otra.
const FIT_MARGIN: f32 = 0.1;

/// Lo que hizo [`LyricsFix::Chosen`], dicho para la biblioteca.
fn chosen_note(version: usize, of: usize, changed_version: bool, shift_ms: i64, resynced: bool) -> String {
    let what =
        if changed_version { format!("Se eligió la versión {} de {of} de la letra", version + 1) } else { "La letra se dejó".into() };
    let how = if resynced {
        " y se sincronizó con el audio".to_string()
    } else if shift_ms != 0 {
        format!(" corrida {:+.1} s para que calce con la voz", shift_ms as f64 / 1000.0)
    } else {
        String::new()
    };
    format!("{what}{how}")
}

/// Una versión de la letra para calificar contra el audio.
struct LyricsVersion {
    lines: Vec<taki_core::LyricLine>,
    src_s: Option<f64>,
    /// De dónde sale, para guardarlo así (`lrclib`, `ia`, `resync`).
    by: &'static str,
    lrclib: Option<i64>,
    /// ¿Es la que ya tenía la canción?
    current: bool,
}

/// Qué hizo `fix_lyrics`.
#[derive(Debug, Clone, PartialEq)]
pub enum LyricsFix {
    /// Hecha a mano, del audio, sin letra o sin voz separada: no se mira.
    Untouched,
    /// Calza con la voz.
    Fits,
    /// Se reemplazó por la que se oye en el audio.
    FromAudio { lines: usize },
    /// Se usó la versión `version` de `of` (0: la que ya estaba), corrida
    /// `shift_ms` o resincronizada con el audio.
    Chosen { version: usize, of: usize, changed_version: bool, shift_ms: i64, resynced: bool },
    /// No calza bien, pero lo del audio no era mejor: queda como estaba.
    Kept,
}

#[derive(Debug, Clone, Copy)]
pub struct ResyncOutcome {
    /// Palabras de la letra que se oyeron en el audio (0–1).
    pub matched: f32,
    /// Calzó bastante y se guardó.
    pub saved: bool,
}

/// Lo que hizo «Volver a analizar».
#[derive(Debug, Clone)]
pub struct Reanalysis {
    pub song: Song,
    pub lyrics_changed: bool,
    /// Qué cambió, para mostrarlo tal cual.
    pub notes: Vec<String>,
}

pub struct Pipeline {
    pub library: Arc<Library>,
    pub source: Arc<dyn MediaSource>,
    pub songs_dir: PathBuf,
}

fn to_song(m: &Meta, lyrics: Option<&Lyrics>, instrumental: bool) -> Song {
    let (genre, genre_label) = m.details.genre();
    Song {
        id: m.id.clone(),
        title: m.title.clone(),
        artist: m.artist.clone(),
        duration_s: m.duration_s,
        has_lyrics: lyrics.is_some_and(|l| !l.lines.is_empty()),
        synced_lyrics: lyrics.is_some_and(|l| l.synced),
        has_instrumental: instrumental,
        genre: genre.map(String::from),
        genre_label,
        year: m.details.year,
        album: m.details.album.clone(),
        cover: None,
        style: None,
        // Varios artistas acreditados: la canción tiene varias voces.
        voices: if m.details.artists.len() >= 2 { m.details.artists.clone() } else { vec![] },
    }
}

impl Pipeline {
    /// Carpeta de las que se bajaron por adelantado (`songs/prefetch`).
    pub fn prefetch_dir(&self) -> PathBuf {
        self.songs_dir.join("prefetch")
    }

    /// Baja el audio de una canción que viene después en la carga, mientras la
    /// IA separa la actual: bajar solo usa internet, casi nada de compu. Se baja
    /// a una carpeta propia y se mueve al terminar, así una descarga cortada
    /// nunca se confunde con una completa.
    pub async fn prefetch(&self, id: &str) -> anyhow::Result<()> {
        if self.library.song(id)?.is_some() || self.prefetched(id).is_some() {
            return Ok(());
        }
        let t = Instant::now();
        let tmp = self.prefetch_dir().join(format!("{id}.bajando"));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp)?;
        let file = self.source.download(id, &tmp, &|_| {}).await?;
        let name = file.file_name().ok_or_else(|| anyhow::anyhow!("descarga sin nombre de archivo"))?;
        std::fs::rename(&file, self.prefetch_dir().join(name))?;
        let _ = std::fs::remove_dir_all(&tmp);
        tracing::info!(id, ms = t.elapsed().as_millis() as u64, "audio bajado por adelantado");
        Ok(())
    }

    /// El audio ya bajado por adelantado, si está.
    fn prefetched(&self, id: &str) -> Option<PathBuf> {
        let prefix = format!("{id}.");
        std::fs::read_dir(self.prefetch_dir())
            .ok()?
            .flatten()
            .map(|e| e.path())
            .find(|p| p.is_file() && p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(&prefix)))
    }

    /// Mueve el audio bajado por adelantado a la carpeta de canciones.
    fn take_prefetched(&self, id: &str) -> Option<PathBuf> {
        let from = self.prefetched(id)?;
        let to = self.songs_dir.join(from.file_name()?);
        match std::fs::rename(&from, &to) {
            Ok(()) => Some(to),
            Err(e) => {
                tracing::warn!(id, error = %e, "no se pudo usar el audio bajado por adelantado; lo bajo otra vez");
                None
            }
        }
    }

    /// Borra lo que quedó bajado por adelantado (al arrancar o al detener la carga).
    pub fn clear_prefetch(&self) {
        let _ = std::fs::remove_dir_all(self.prefetch_dir());
    }

    /// Datos rápidos para mostrar la canción en la cola mientras se prepara.
    pub async fn lookup(&self, id: &str) -> anyhow::Result<(Song, bool)> {
        if let Some(s) = self.library.song(id)? {
            // Sin letra: pasa por `prepare`, que la vuelve a buscar (quizá ahora sí está).
            let ready = s.song.has_lyrics;
            return Ok((s.song, ready));
        }
        let t = Instant::now();
        match self.source.quick_metadata(id).await {
            Ok(Some(m)) => {
                tracing::info!(id, title = %m.title, artist = %m.artist, ms = t.elapsed().as_millis() as u64, "datos rápidos listos (el resto llega al preparar)");
                return Ok((to_song(&m, None, false), false));
            }
            Ok(None) => {}
            Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "no hubo datos rápidos; uso yt-dlp"),
        }
        let m = self.source.metadata(id).await?;
        tracing::info!(id, title = %m.title, artist = %m.artist, duration_s = m.duration_s, labels = ?m.details.labels, year = ?m.details.year, ms = t.elapsed().as_millis() as u64, source = self.source.name(), "metadatos listos");
        Ok((to_song(&m, None, false), false))
    }

    pub async fn prepare(&self, song: &Song, on: impl Fn(Progress) + Send + Sync) -> anyhow::Result<StoredSong> {
        if let Some(mut s) = self.library.song(&song.id)? {
            if !s.song.has_lyrics {
                // Se guardó sin letra: otra vez, con el título limpio de ruido
                // («Canción Sub. Español +» → «Canción»).
                on(Progress { stage: PrepStage::Lyrics, pct: 0 });
                let mut meta = Meta::of(&s.song);
                meta.title = crate::ytdlp::strip_noise(&meta.title);
                match self.source.lyrics(&meta, &s.audio).await {
                    Ok(Some(l)) if !l.lines.is_empty() => {
                        tracing::info!(id = %song.id, title = %meta.title, lines = l.lines.len(), "letra encontrada en el segundo intento");
                        s.song.title = meta.title;
                        s.song.has_lyrics = true;
                        s.song.synced_lyrics = l.synced;
                        s.lyrics = l.lines;
                        self.library.save_song(&s)?;
                    }
                    Ok(_) => tracing::info!(id = %song.id, title = %meta.title, "sigue sin letra"),
                    Err(e) => tracing::warn!(id = %song.id, error = %format!("{e:#}"), "falló otra vez la búsqueda de letra"),
                }
            }
            tracing::debug!(id = %song.id, "ya estaba en la biblioteca");
            return Ok(s);
        }
        let started = Instant::now();
        let mut meta = Meta::of(song);

        on(Progress { stage: PrepStage::Download, pct: 0 });
        let t = Instant::now();
        let on_pct = |p: u8| on(Progress { stage: PrepStage::Download, pct: p });
        // Entró con datos rápidos (sin duración): los completos llegan junto con la descarga.
        let quick = meta.duration_s == 0;
        let ready = self.take_prefetched(&meta.id);
        let (full, audio) = tokio::join!(
            async {
                if quick {
                    Some(self.source.metadata(&meta.id).await)
                } else {
                    None
                }
            },
            async {
                match ready {
                    Some(p) => {
                        tracing::info!(id = %meta.id, "uso el audio bajado por adelantado");
                        on_pct(100);
                        Ok(p)
                    }
                    None => self.source.download(&meta.id, &self.songs_dir, &on_pct).await,
                }
            }
        );
        let audio = audio?;
        match full {
            Some(Ok(m)) => {
                tracing::info!(id = %m.id, title = %m.title, artist = %m.artist, duration_s = m.duration_s, labels = ?m.details.labels, year = ?m.details.year, "metadatos completos");
                meta = m;
            }
            Some(Err(e)) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudieron leer los datos completos; sigo con los rápidos")
            }
            None => {}
        }
        tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, file = %audio.display(), "audio descargado");

        on(Progress { stage: PrepStage::Lyrics, pct: 0 });
        let t = Instant::now();
        // Letra y catálogo a la vez: los dos esperan a internet.
        let need_details = song.genre.is_none() || song.year.is_none() || song.album.is_none();
        let (lyrics, details) = tokio::join!(self.source.lyrics(&meta, &audio), async {
            if need_details {
                Some(self.source.details(&meta).await)
            } else {
                None
            }
        });
        let mut lyrics_meta: Option<(Option<f64>, &'static str)> = None;
        let lyrics = match lyrics {
            Ok(Some(l)) => {
                lyrics_meta = Some((l.source_duration_s, l.origin));
                tracing::info!(id = %meta.id, lines = l.lines.len(), synced = l.synced, ms = t.elapsed().as_millis() as u64, "letra encontrada");
                Some(l)
            }
            Ok(None) => {
                tracing::warn!(id = %meta.id, artist = %meta.artist, title = %meta.title, "no hay letra para esta canción");
                None
            }
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "falló la búsqueda de letra");
                None
            }
        };
        match details {
            Some(Ok(d)) => {
                tracing::info!(id = %meta.id, labels = ?d.labels, year = ?d.year, "género y año del catálogo");
                if song.genre.is_none() {
                    // Lo de YouTube primero; lo del catálogo completa.
                    meta.details.labels.extend(d.labels);
                }
                // El año de YouTube puede ser el de subida del video (una
                // resubida de 2026 de una canción de 2004): el más antiguo gana.
                meta.details.year = match (meta.details.year, d.year) {
                    (Some(a), Some(b)) => Some(a.min(b)),
                    (a, b) => a.or(b),
                };
                meta.details.album = meta.details.album.clone().or(d.album);
                meta.details.cover_url = d.cover_url;
                if meta.details.artists.len() < 2 && d.artists.len() >= 2 {
                    meta.details.artists = d.artists;
                }
            }
            Some(Err(e)) => tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo consultar el género y el año"),
            None => {}
        }

        on(Progress { stage: PrepStage::Instrumental, pct: 0 });
        let t = Instant::now();
        let instrumental = match self.source.instrumental(&meta.id, &audio).await {
            Ok(p) => p,
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo crear la pista instrumental; se usa la original");
                None
            }
        };
        if instrumental.is_some() {
            tracing::info!(id = %meta.id, ms = t.elapsed().as_millis() as u64, "pista instrumental lista");
        }

        let cover = match self.source.cover(&meta.id, meta.details.cover_url.as_deref(), &self.songs_dir).await {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo guardar la portada");
                None
            }
        };
        let mut song_out = to_song(&meta, lyrics.as_ref(), instrumental.is_some());
        song_out.cover = cover;
        self.apply_genre(&mut song_out, &meta.details.labels);
        let stored = StoredSong { song: song_out, audio, instrumental, lyrics: lyrics.map(|l| l.lines).unwrap_or_default() };
        on(Progress { stage: PrepStage::Melody, pct: 0 });
        self.melody(&stored).await;
        self.library.save_song(&stored)?;
        let (src_s, by) = lyrics_meta.unwrap_or((None, "lrclib"));
        if let Err(e) = self.library.set_lyrics(&stored.song.id, &stored.lyrics, stored.song.synced_lyrics, src_s, by, None) {
            tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo guardar de dónde salió la letra");
        }
        // ¿La letra calza con lo que se canta? Si es de otra versión (en vivo,
        // dúo…) se arregla escuchando el audio; si no se puede, queda marcada.
        let mut stored = stored;
        match self.fix_lyrics(&stored).await {
            Ok(LyricsFix::FromAudio { .. } | LyricsFix::Chosen { .. }) => {
                if let Ok(Some(s)) = self.library.song(&stored.song.id) {
                    stored = s;
                }
            }
            Ok(_) => {}
            Err(e) => tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudo revisar la letra con el audio"),
        }
        if let Err(e) = self.library.set_labels(&stored.song.id, &meta.details.labels) {
            tracing::warn!(id = %meta.id, error = %format!("{e:#}"), "no se pudieron guardar las etiquetas de género");
        }
        tracing::info!(id = %meta.id, genre = ?stored.song.genre, year = ?stored.song.year, total_ms = started.elapsed().as_millis() as u64, "canción lista para cantar");
        Ok(stored)
    }

    /// Melodía de referencia: la guardada o la saca (y la guarda) ahora.
    /// «Volver a analizar» desde la biblioteca: limpia el título y vuelve a buscar
    /// lo que falte (letra, género, año, disco, portada). No vuelve a bajar el
    /// audio ni reemplaza una letra sincronizada que ya está.
    pub async fn reanalyze(&self, id: &str) -> anyhow::Result<Reanalysis> {
        let mut s = self.library.song(id)?.ok_or_else(|| anyhow::anyhow!("La canción no está en la biblioteca"))?;
        let mut notes = vec![];
        let mut meta = Meta::of(&s.song);
        let clean = crate::ytdlp::strip_noise(&meta.title);
        if !clean.is_empty() && clean != meta.title {
            notes.push(format!("Título corregido: «{}» → «{clean}»", meta.title));
            meta.title = clean.clone();
            s.song.title = clean;
        }

        let mut lyrics_changed = false;
        let mut new_origin: Option<(Option<f64>, &'static str)> = None;
        if s.lyrics.is_empty() || !s.song.synced_lyrics {
            match self.source.lyrics(&meta, &s.audio).await {
                Ok(Some(l)) if !l.lines.is_empty() && (s.lyrics.is_empty() || l.synced) => {
                    notes.push(format!(
                        "Letra encontrada: {} líneas{}",
                        l.lines.len(),
                        if l.synced { " con tiempos" } else { " sin tiempos" }
                    ));
                    s.song.has_lyrics = true;
                    s.song.synced_lyrics = l.synced;
                    new_origin = Some((l.source_duration_s, l.origin));
                    s.lyrics = l.lines;
                    lyrics_changed = true;
                }
                Ok(_) => notes.push("Sigue sin letra: no está en LRCLIB y la IA no la sacó".into()),
                Err(e) => {
                    tracing::warn!(id, error = %format!("{e:#}"), "falló la búsqueda de letra al volver a analizar");
                    notes.push("No se pudo buscar la letra (¿sin internet?)".into());
                }
            }
        }

        match self.source.details(&meta).await {
            Ok(d) => {
                if s.song.style.is_none() {
                    let labels: Vec<String> = d.labels.iter().cloned().chain(s.song.genre_label.clone()).collect();
                    if let Some(name) = self.apply_genre(&mut s.song, &labels) {
                        notes.push(format!("Género: {name}"));
                    } else if s.song.genre.is_none() {
                        let (genre, label) = Details { labels: d.labels.clone(), ..Default::default() }.genre();
                        if let Some(g) = genre {
                            notes.push(format!("Tema visual: {g}"));
                            s.song.genre = Some(g.into());
                        }
                        s.song.genre_label = s.song.genre_label.take().or(label);
                    }
                    let _ = self.library.set_labels(id, &labels);
                }
                if s.song.year.is_none() && d.year.is_some() {
                    notes.push(format!("Año: {}", d.year.unwrap_or_default()));
                    s.song.year = d.year;
                }
                if s.song.voices.is_empty() && d.artists.len() >= 2 {
                    notes.push(format!("Voces: {}", d.artists.join(", ")));
                    s.song.voices = d.artists.clone();
                }
                if s.song.album.is_none() && d.album.is_some() {
                    notes.push(format!("Disco: {}", d.album.as_deref().unwrap_or_default()));
                    s.song.album = d.album.clone();
                }
                // La portada del disco siempre gana (antes se guardaba la miniatura del video).
                meta.details.cover_url = d.cover_url;
            }
            Err(e) => {
                tracing::warn!(id, error = %format!("{e:#}"), "falló el catálogo al volver a analizar");
                notes.push("No se pudo consultar el catálogo (iTunes y MusicBrainz)".into());
            }
        }
        if meta.details.cover_url.is_some() {
            match self.source.cover(id, meta.details.cover_url.as_deref(), &self.songs_dir).await {
                Ok(Some(c)) => {
                    notes.push("Portada guardada".into());
                    s.song.cover = Some(c);
                }
                Ok(None) => {}
                Err(e) => tracing::warn!(id, error = %format!("{e:#}"), "no se pudo guardar la portada"),
            }
        }
        self.library.save_song(&s)?;
        if let Some((src, origin)) = new_origin {
            self.library.set_lyrics(id, &s.lyrics, s.song.synced_lyrics, src, origin, None)?;
        }
        // ¿La letra calza con lo que se canta? Si no, se arregla con el audio.
        let fresh = self.library.song(id)?.unwrap_or(s.clone());
        match self.fix_lyrics(&fresh).await {
            Ok(LyricsFix::FromAudio { lines }) => {
                notes.push(format!("La letra no calzaba con la voz: sacada del audio ({lines} líneas)"));
                lyrics_changed = true;
            }
            Ok(LyricsFix::Chosen { version, of, changed_version, shift_ms, resynced }) => {
                notes.push(chosen_note(version, of, changed_version, shift_ms, resynced));
                lyrics_changed = true;
            }
            Ok(LyricsFix::Kept) => notes.push("La letra no calza del todo con la voz: revísala en «Editar letra»".into()),
            Ok(_) => {}
            Err(e) => {
                tracing::warn!(id, error = %format!("{e:#}"), "no se pudo revisar la letra con el audio");
                notes.push("No se pudo revisar la letra con el audio".into());
            }
        }
        tracing::info!(id, notes = ?notes, "canción analizada de nuevo");
        Ok(Reanalysis { song: s.song, lyrics_changed, notes })
    }

    /// Le pone a la canción el género de la biblioteca que mejor calza con sus
    /// etiquetas (y el tema visual de ese género). Devuelve el nombre si encontró.
    /// No toca una canción que ya tiene género (pudo elegirse a mano).
    pub fn apply_genre(&self, song: &mut Song, labels: &[String]) -> Option<String> {
        if song.style.is_some() {
            return None;
        }
        let defs = self.library.genre_defs().unwrap_or_default();
        // YouTube suele poner el título o el artista como etiqueta («Serenata Rap»):
        // eso no dice el género.
        let (title, artist) = (taki_core::genre::fold(&song.title), taki_core::genre::fold(&song.artist));
        let useful = labels.iter().map(String::as_str).filter(|l| {
            let l = taki_core::genre::fold(l);
            !(title.len() >= 4 && l.contains(&title)) && !(artist.len() >= 3 && l.contains(&artist))
        });
        let (g, label) = taki_core::genre::classify_genre(useful, &defs)?;
        song.style = Some(g.id.clone());
        song.genre = Some(g.theme.clone()).filter(|t| t != "neon");
        song.genre_label = Some(label);
        Some(g.name.clone())
    }

    /// Clasifica las canciones que todavía no tienen género con sus etiquetas
    /// guardadas (por ejemplo, después de crear un género nuevo). Devuelve cuántas.
    pub fn classify_library(&self) -> anyhow::Result<usize> {
        let mut n = 0;
        for r in self.library.admin_list()? {
            if r.song.style.is_some() {
                continue;
            }
            let mut song = r.song.clone();
            let labels: Vec<String> = r.labels.iter().cloned().chain(song.genre_label.clone()).collect();
            if self.apply_genre(&mut song, &labels).is_some() {
                self.library.set_style(&song.id, song.style.as_deref(), song.genre.as_deref())?;
                n += 1;
            }
        }
        if n > 0 {
            tracing::info!(songs = n, "canciones clasificadas con los géneros de la biblioteca");
        }
        Ok(n)
    }

    /// La letra que sale de lo que se canta: Whisper escucha la voz separada
    /// (tiempos y orden reales) y cada frase se corrige con la letra publicada
    /// si hay. `None`: falta la voz separada o Whisper. Sin guardar.
    async fn audio_lyrics(&self, s: &StoredSong) -> anyhow::Result<Option<Vec<taki_core::LyricLine>>> {
        // La letra publicada (aunque sea de otra versión) para corregir palabras.
        let mut reference = s.lyrics.clone();
        if reference.is_empty() {
            if let Some(c) = self.lyrics_candidates(&s.song).await.unwrap_or_default().first() {
                reference = self.source.lyrics_by_id(c.id).await.ok().flatten().map(|l| l.lines).unwrap_or_default();
            }
        }
        self.audio_lyrics_with(s, &reference).await
    }

    /// Como [`Self::audio_lyrics`], con la letra de referencia ya elegida.
    async fn audio_lyrics_with(
        &self,
        s: &StoredSong,
        reference: &[taki_core::LyricLine],
    ) -> anyhow::Result<Option<Vec<taki_core::LyricLine>>> {
        let vocals = separate::vocals_path(&s.audio);
        if !vocals.is_file() {
            return Ok(None);
        }
        let t0 = Instant::now();
        let Some(phrases) = self.source.phrases(&vocals).await? else { return Ok(None) };
        let lines = crate::fromaudio::build(&phrases, reference);
        tracing::info!(
            id = %s.song.id,
            lines = lines.len(),
            heard = phrases.len(),
            reference = reference.len(),
            ms = t0.elapsed().as_millis() as u64,
            "letra escuchada en el audio"
        );
        Ok(Some(lines))
    }

    /// «Sacar la letra del audio» (a pedido): se guarda lo que se oye.
    /// Devuelve cuántas líneas (0: casi no se entendió).
    pub async fn lyrics_from_audio(&self, s: &StoredSong) -> anyhow::Result<Option<usize>> {
        let Some(lines) = self.audio_lyrics(s).await? else { return Ok(None) };
        if lines.len() < 3 {
            tracing::warn!(id = %s.song.id, "casi no se entendió la letra en el audio");
            return Ok(Some(0));
        }
        let (src, _) = self.library.lyrics_origin(&s.song.id)?;
        self.library.set_lyrics(&s.song.id, &lines, true, src, "audio", Some(0))?;
        tracing::info!(id = %s.song.id, lines = lines.len(), "letra sacada del audio");
        Ok(Some(lines.len()))
    }

    /// Elige sola la letra que mejor calza con lo que se canta (con la voz
    /// separada) y la deja a tiempo:
    /// 1. Califica la de ahora y las otras versiones con tiempos de LRCLIB contra
    ///    el audio (Whisper si está; si no, la melodía de la voz). Ver [`crate::pick`].
    /// 2. A la ganadora la corre lo que haga falta y, si las palabras están pero
    ///    los tiempos son de otra versión, la resincroniza (como «Sincronizar con
    ///    el audio»).
    /// 3. Si ninguna calza (o no hay letra), la saca del audio con Whisper.
    ///
    /// No toca una letra hecha a mano ni una que ya salió del audio.
    pub async fn fix_lyrics(&self, s: &StoredSong) -> anyhow::Result<LyricsFix> {
        let (src, by) = self.library.lyrics_origin(&s.song.id)?;
        if matches!(by.as_deref(), Some("manual" | "audio")) || !separate::vocals_path(&s.audio).is_file() {
            return Ok(LyricsFix::Untouched);
        }
        let t0 = Instant::now();
        let versions = self.lyrics_versions_for(s, src, by.as_deref()).await;
        let track = self.melody(s).await;
        let lang = crate::review::guess_language(versions.first().map_or(&s.lyrics, |v| &v.lines));
        let heard = if self.can_hear() {
            match self.heard(s, lang).await {
                Ok(h) => h.map(|h| h.words),
                Err(e) => {
                    tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "Whisper no pudo escuchar la voz; califico con la melodía");
                    None
                }
            }
        } else {
            None
        };
        let ratings: Vec<Option<crate::pick::Rating>> =
            versions.iter().map(|v| crate::pick::rate(&v.lines, heard.as_deref(), track.as_ref())).collect();
        let summary: Vec<String> = ratings
            .iter()
            .map(|r| {
                r.as_ref().map_or("—".into(), |r| {
                    format!("{:.2}{}", r.score, if r.shift_ms != 0 { format!(" ({:+} ms)", r.shift_ms) } else { String::new() })
                })
            })
            .collect();
        let pick = crate::pick::choose(&ratings);
        tracing::info!(id = %s.song.id, versions = versions.len(), whisper = heard.is_some(), ratings = ?summary, pick = ?pick, ms = t0.elapsed().as_millis() as u64, "versiones de la letra calificadas");

        let chosen = pick.and_then(|i| ratings[i].clone().map(|r| (i, r)));
        let (i, r) = match chosen {
            Some((i, r)) if !r.wrong() && (r.good() || r.needs_resync() || heard.is_none()) => (i, r),
            // Ninguna calza (o no hay letra con tiempos): lo que se oye en el audio.
            other => {
                let reference =
                    other.as_ref().map(|(i, _)| versions[*i].lines.clone()).or_else(|| (!s.lyrics.is_empty()).then(|| s.lyrics.clone()));
                return self
                    .lyrics_from_audio_instead(s, src, reference, track.as_ref(), other.map(|(i, r)| (versions[i].lines.clone(), r)))
                    .await;
            }
        };
        let v = &versions[i];
        // Un corrimiento enorme solo vale si con él la letra calza; si no (otra
        // versión que no se pudo resincronizar), mejor dejarla donde estaba.
        let shift_ms = if r.good() || r.shift_ms.abs() <= taki_core::sync::MAX_MANUAL_MS { r.shift_ms } else { 0 };
        let mut lines = taki_core::sync::shift(&v.lines, shift_ms);
        let mut how = v.by;
        let mut resynced = false;
        if r.needs_resync() {
            if let Some(h) = heard.as_deref() {
                let onsets: Vec<u64> = track
                    .as_ref()
                    .map(|t| taki_core::sync::voice_onsets(t).into_iter().map(|o| o.max(0) as u64).collect())
                    .unwrap_or_default();
                let rs = crate::resync::resync(&v.lines, h, &onsets);
                if rs.matched >= crate::resync::MIN_MATCH {
                    lines = rs.lines;
                    how = "resync";
                    resynced = true;
                }
            }
        }
        if i == 0 && shift_ms == 0 && !resynced && v.current {
            return Ok(if r.good() { LyricsFix::Fits } else { LyricsFix::Kept });
        }
        self.library.set_lyrics(&s.song.id, &lines, true, v.src_s, how, Some(0))?;
        tracing::info!(id = %s.song.id, version = i, of = versions.len(), lrclib = ?v.lrclib, shift_ms, resynced, "letra elegida y alineada con el audio");
        Ok(LyricsFix::Chosen {
            version: i,
            of: versions.len(),
            changed_version: !v.current,
            shift_ms: if resynced { 0 } else { shift_ms },
            resynced,
        })
    }

    /// La letra de ahora (tal como se canta, con su desfase) y las otras versiones
    /// con tiempos de LRCLIB, sin repetidas. La de ahora va primero.
    async fn lyrics_versions_for(&self, s: &StoredSong, src: Option<f64>, by: Option<&str>) -> Vec<LyricsVersion> {
        let mut out = vec![];
        if s.song.synced_lyrics && !s.lyrics.is_empty() {
            let offset = self.library.lyrics_offset(&s.song.id).ok().flatten().unwrap_or(0);
            let by = match by {
                Some("ia") => "ia",
                Some("resync") => "resync",
                _ => "lrclib",
            };
            out.push(LyricsVersion { lines: taki_core::sync::shift(&s.lyrics, offset), src_s: src, by, lrclib: None, current: true });
        }
        let mut meta = Meta::of(&s.song);
        meta.title = crate::ytdlp::strip_noise(&meta.title);
        match self.source.lyrics_versions(&meta).await {
            Ok(list) => {
                for (id, l) in list {
                    if !out.iter().any(|v: &LyricsVersion| v.lines == l.lines) {
                        out.push(LyricsVersion {
                            lines: l.lines,
                            src_s: l.source_duration_s,
                            by: "lrclib",
                            lrclib: Some(id),
                            current: false,
                        });
                    }
                }
            }
            Err(e) => tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudieron traer las versiones de la letra"),
        }
        out
    }

    /// Ninguna versión calza: la letra que se oye en el audio, si sale bastante y
    /// calza mejor con la voz que la mejor versión (`best`).
    async fn lyrics_from_audio_instead(
        &self,
        s: &StoredSong,
        src: Option<f64>,
        reference: Option<Vec<taki_core::LyricLine>>,
        track: Option<&RefTrack>,
        best: Option<(Vec<taki_core::LyricLine>, crate::pick::Rating)>,
    ) -> anyhow::Result<LyricsFix> {
        let reference = reference.unwrap_or_default();
        let Some(lines) = self.audio_lyrics_with(s, &reference).await? else { return Ok(LyricsFix::Kept) };
        let sung = reference.iter().filter(|l| !l.text.trim().is_empty()).count();
        let enough = lines.len() >= 3 && lines.len() * 2 >= sung.min(40);
        let now = best.as_ref().and_then(|(l, _)| track.and_then(|t| taki_core::sync::fit(t, l)));
        let new = track.and_then(|t| taki_core::sync::fit(t, &lines));
        // Si la mejor versión es de otra canción, cualquier cosa del audio es mejor;
        // si no, la del audio tiene que calzar claramente mejor con la voz.
        let better = best.as_ref().is_none_or(|(_, r)| r.wrong())
            || match (now, new) {
                (None, _) => true,
                (Some(a), Some(b)) => b >= a + FIT_MARGIN,
                (Some(_), None) => false,
            };
        tracing::info!(id = %s.song.id, before = ?now, after = ?new, lines = lines.len(), enough, better, "letra del audio comparada");
        if !(enough && better) {
            return Ok(LyricsFix::Kept);
        }
        self.library.set_lyrics(&s.song.id, &lines, true, src, "audio", Some(0))?;
        Ok(LyricsFix::FromAudio { lines: lines.len() })
    }

    /// Las versiones de la letra en LRCLIB para esta canción.
    pub async fn lyrics_candidates(&self, song: &Song) -> anyhow::Result<Vec<crate::lyrics::Candidate>> {
        let mut meta = Meta::of(song);
        meta.title = crate::ytdlp::strip_noise(&meta.title);
        self.source.lyrics_candidates(&meta).await
    }

    /// Usa la letra de LRCLIB que se eligió a mano. Si es de otra versión, la
    /// resincroniza con el audio. Devuelve qué pasó, para mostrarlo.
    pub async fn use_lrclib_lyrics(&self, id: &str, lrclib_id: i64) -> anyhow::Result<String> {
        let l = self.source.lyrics_by_id(lrclib_id).await?.ok_or_else(|| anyhow::anyhow!("LRCLIB no tiene esa letra"))?;
        self.library.set_lyrics(id, &l.lines, l.synced, l.source_duration_s, "lrclib", None)?;
        let s = self.library.song(id)?.ok_or_else(|| anyhow::anyhow!("la canción ya no está"))?;
        if !l.synced || !crate::lyrics::other_version(s.song.duration_s, l.source_duration_s) {
            return Ok("Letra cambiada ✓".into());
        }
        Ok(match self.resync_lyrics(&s).await? {
            Some(r) if r.saved => format!("Letra cambiada y sincronizada con el audio ({:.0}% de las palabras)", r.matched * 100.0),
            Some(_) => "Letra cambiada, pero casi no se oye en el audio: revisa que sea la canción correcta".into(),
            None => "Letra cambiada (es de otra versión: para sincronizarla hace falta Whisper)".into(),
        })
    }

    /// Vuelve a poner los tiempos de la letra escuchando el audio (Whisper sobre
    /// la voz separada + arranques de la voz). Guarda solo si calzó bastante.
    /// `None`: falta la voz separada o Whisper.
    pub async fn resync_lyrics(&self, s: &StoredSong) -> anyhow::Result<Option<ResyncOutcome>> {
        let vocals = separate::vocals_path(&s.audio);
        if !vocals.is_file() || s.lyrics.is_empty() {
            return Ok(None);
        }
        let t0 = Instant::now();
        let Some(heard) = self.heard(s, crate::review::guess_language(&s.lyrics)).await?.map(|h| h.words) else { return Ok(None) };
        let onsets: Vec<u64> = match self.melody(s).await {
            Some(track) => taki_core::sync::voice_onsets(&track).into_iter().map(|o| o.max(0) as u64).collect(),
            None => vec![],
        };
        let r = crate::resync::resync(&s.lyrics, &heard, &onsets);
        let saved = r.matched >= crate::resync::MIN_MATCH;
        if saved {
            let (src, _) = self.library.lyrics_origin(&s.song.id)?;
            self.library.set_lyrics(&s.song.id, &r.lines, true, src, "resync", Some(0))?;
        }
        tracing::info!(
            id = %s.song.id,
            words = heard.len(),
            matched = format!("{:.0}%", r.matched * 100.0),
            saved,
            ms = t0.elapsed().as_millis() as u64,
            "letra resincronizada con el audio"
        );
        Ok(Some(ResyncOutcome { matched: r.matched, saved }))
    }

    /// Reconoce qué voz canta cada línea (`lines`: la letra ya alineada) y lo
    /// guarda. `None`: falta la voz separada o el reconocedor no está instalado.
    pub async fn detect_voices(&self, s: &StoredSong, lines: &[taki_core::LyricLine], voices: usize) -> anyhow::Result<Option<Vec<i8>>> {
        let vocals = separate::vocals_path(&s.audio);
        if !vocals.is_file() || voices < 2 || lines.is_empty() {
            return Ok(None);
        }
        let t = Instant::now();
        let Some(parts) = self.source.detect_voices(&vocals, lines, voices).await? else { return Ok(None) };
        let names: Vec<String> = (0..voices).map(|i| s.song.voices.get(i).cloned().unwrap_or_else(|| format!("Voz {}", i + 1))).collect();
        self.library.set_voices(&s.song.id, &names, &parts)?;
        tracing::info!(id = %s.song.id, voices, ms = t.elapsed().as_millis() as u64, "voces reconocidas por línea");
        Ok(Some(parts))
    }

    /// Lo que oyó Whisper en la voz separada, si ya se guardó (y la voz no
    /// cambió después).
    pub fn heard_saved(&self, s: &StoredSong) -> Option<crate::review::HeardFile> {
        let vocals = separate::vocals_path(&s.audio);
        let path = crate::review::heard_path(&vocals);
        let newer = |p: &Path| std::fs::metadata(p).and_then(|m| m.modified()).ok();
        if newer(&path)? < newer(&vocals)? {
            return None;
        }
        // Las escuchadas con tiempos de antes se vuelven a escuchar.
        crate::review::HeardFile::parse(&std::fs::read(&path).ok()?).filter(|h| h.current())
    }

    /// Cada palabra que se oye en la voz separada, con su tiempo: la guardada
    /// si ya se escuchó (en el idioma que sea) o la escucha Whisper (~25 s).
    /// `None`: falta la voz separada o Whisper.
    pub async fn heard(&self, s: &StoredSong, lang: Option<&str>) -> anyhow::Result<Option<crate::review::HeardFile>> {
        if let Some(h) = self.heard_saved(s) {
            return Ok(Some(h));
        }
        self.hear(s, lang).await
    }

    /// Whisper escucha la voz separada (aunque ya se haya escuchado) y se guarda.
    pub async fn hear(&self, s: &StoredSong, lang: Option<&str>) -> anyhow::Result<Option<crate::review::HeardFile>> {
        let vocals = separate::vocals_path(&s.audio);
        if !vocals.is_file() {
            return Ok(None);
        }
        let t0 = Instant::now();
        let Some(words) = self.source.heard(&vocals, lang).await? else { return Ok(None) };
        let h = crate::review::HeardFile { lang: lang.map(Into::into), words, v: crate::review::HEARD_VERSION };
        if let Err(e) = std::fs::write(crate::review::heard_path(&vocals), serde_json::to_vec(&h)?) {
            tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudo guardar lo que oyó Whisper");
        }
        tracing::info!(id = %s.song.id, words = h.words.len(), lang = ?lang, ms = t0.elapsed().as_millis() as u64, "Whisper escuchó la voz");
        Ok(Some(h))
    }

    /// ¿Hay Whisper en esta compu para revisar letras?
    pub fn can_hear(&self) -> bool {
        self.source.can_hear()
    }

    pub async fn search(&self, q: &str) -> anyhow::Result<Vec<crate::ytsearch::Found>> {
        self.source.search(q).await
    }

    pub async fn audio_url(&self, id: &str) -> anyhow::Result<Option<String>> {
        self.source.audio_url(id).await
    }

    /// ¿Esta canción ya tiene la voz separada con IA?
    pub fn has_vocals(&self, s: &StoredSong) -> bool {
        separate::vocals_path(&s.audio).is_file()
    }

    /// Separa con IA una canción que se preparó antes de instalarla.
    /// `Some(instrumental)` si se pudo; `None` si la separación no está instalada.
    /// Achica las pistas de la IA guardadas con más calidad de la necesaria.
    /// Devuelve los bytes ahorrados.
    pub async fn compact_song(&self, s: &StoredSong) -> anyhow::Result<u64> {
        let mut saved = 0;
        let vocals = separate::vocals_path(&s.audio);
        if vocals.is_file() {
            saved += self.source.compact(&vocals, s.song.duration_s, separate::Track::Vocals).await?;
        }
        if let Some(instr) = s.instrumental.as_ref().filter(|p| **p != s.audio) {
            saved += self.source.compact(instr, s.song.duration_s, separate::Track::Instrumental).await?;
        }
        Ok(saved)
    }

    pub async fn separate_existing(&self, s: &StoredSong) -> anyhow::Result<Option<PathBuf>> {
        Ok(self.source.separate(&s.audio, true).await?.map(|(instr, _)| instr))
    }

    /// Si hay voz separada con IA, la melodía sale de ahí (sin instrumentos).
    pub async fn melody(&self, s: &StoredSong) -> Option<RefTrack> {
        let vocals = separate::vocals_path(&s.audio);
        let (from, src) = if vocals.is_file() { (vocals, melody::Source::Vocals) } else { (s.audio.clone(), melody::Source::Mix) };
        let path = melody::path_for(&from);
        if let Some(t) = melody::load(&path) {
            return Some(t);
        }
        let t0 = Instant::now();
        match self.source.melody(&s.song.id, &from, src).await {
            Ok(Some(t)) => {
                tracing::info!(id = %s.song.id, ?src, notes = t.notes.iter().filter(|n| n.is_some()).count(), ms = t0.elapsed().as_millis() as u64, "melodía de referencia lista");
                if let Err(e) = melody::save(&path, &t) {
                    tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudo guardar la melodía");
                }
                Some(t)
            }
            Ok(None) => None,
            Err(e) => {
                tracing::warn!(id = %s.song.id, error = %format!("{e:#}"), "no se pudo sacar la melodía; el puntaje de voz queda apagado para esta canción");
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[tokio::test]
    async fn prefetched_audio_is_used_instead_of_downloading_again() {
        let dir = tempfile::tempdir().unwrap();
        let p = Pipeline {
            library: Arc::new(Library::in_memory().unwrap()),
            source: Arc::new(DemoSource { delay_ms: 0 }),
            songs_dir: dir.path().into(),
        };
        p.prefetch("dQw4w9WgXcQ").await.unwrap();
        let ready = p.prefetched("dQw4w9WgXcQ").expect("quedó bajada");
        assert!(!p.prefetch_dir().join("dQw4w9WgXcQ.bajando").exists(), "la carpeta temporal se borra");
        let (song, _) = p.lookup("dQw4w9WgXcQ").await.unwrap();
        let s = p.prepare(&song, |_| {}).await.unwrap();
        assert_eq!(s.audio, dir.path().join(ready.file_name().unwrap()), "se movió a la carpeta de canciones");
        assert!(p.prefetched("dQw4w9WgXcQ").is_none());
        // Ya en la biblioteca: no se vuelve a bajar.
        p.prefetch("dQw4w9WgXcQ").await.unwrap();
        assert!(p.prefetched("dQw4w9WgXcQ").is_none());
        p.clear_prefetch();
        assert!(!p.prefetch_dir().exists());
    }

    #[tokio::test]
    async fn demo_pipeline_end_to_end_and_cache() {
        let dir = tempfile::tempdir().unwrap();
        let p = Pipeline {
            library: Arc::new(Library::in_memory().unwrap()),
            source: Arc::new(DemoSource { delay_ms: 0 }),
            songs_dir: dir.path().into(),
        };
        let (song, cached) = p.lookup("dQw4w9WgXcQ").await.unwrap();
        assert!(!cached);
        let seen = Mutex::new(vec![]);
        let s = p.prepare(&song, |pr| seen.lock().unwrap().push(pr.stage)).await.unwrap();
        assert!(s.audio.is_file() && s.instrumental.is_some());
        assert!(s.song.synced_lyrics && s.song.has_instrumental);
        let seen = seen.into_inner().unwrap();
        assert_eq!(seen.first(), Some(&PrepStage::Download));
        assert_eq!(seen.last(), Some(&PrepStage::Melody));
        assert!(s.song.genre.is_some() && s.song.year.is_some(), "las demo traen género y año");
        assert!(melody::path_for(&s.audio).is_file(), "la melodía queda guardada");
        assert!(p.melody(&s).await.unwrap().has_notes());
        let (_, cached) = p.lookup("dQw4w9WgXcQ").await.unwrap();
        assert!(cached, "la segunda vez sale de la biblioteca");

        // «Volver a analizar»: se guardó sin letra y con ruido en el título.
        let mut broken = s.clone();
        broken.song.title = format!("{} Sub. Español +", s.song.title);
        broken.lyrics.clear();
        broken.song.has_lyrics = false;
        p.library.save_song(&broken).unwrap();
        let r = p.reanalyze("dQw4w9WgXcQ").await.unwrap();
        assert_eq!(r.song.title, s.song.title, "título sin ruido");
        assert!(r.lyrics_changed && r.song.has_lyrics, "{:?}", r.notes);
        assert!(!p.library.song("dQw4w9WgXcQ").unwrap().unwrap().lyrics.is_empty());

        // El título como etiqueta no decide el género.
        let mut song = r.song.clone();
        song.style = None;
        song.title = "Serenata Rap".into();
        assert_eq!(p.apply_genre(&mut song, &["serenata rap".into()]), None);
        assert_eq!(p.apply_genre(&mut song, &["serenata rap".into(), "pop latino".into()]).as_deref(), Some("Pop latino"));
    }

    /// La demo, más versiones de LRCLIB y un Whisper que oye `sung`.
    struct Versions {
        demo: DemoSource,
        versions: Vec<(i64, Lyrics)>,
        sung: Vec<taki_core::LyricLine>,
    }

    #[async_trait]
    impl MediaSource for Versions {
        fn name(&self) -> &'static str {
            "versiones"
        }
        async fn metadata(&self, id: &str) -> anyhow::Result<Meta> {
            self.demo.metadata(id).await
        }
        async fn download(&self, id: &str, dir: &Path, on_pct: &(dyn Fn(u8) + Send + Sync)) -> anyhow::Result<PathBuf> {
            self.demo.download(id, dir, on_pct).await
        }
        async fn lyrics(&self, meta: &Meta, audio: &Path) -> anyhow::Result<Option<Lyrics>> {
            self.demo.lyrics(meta, audio).await
        }
        async fn instrumental(&self, id: &str, audio: &Path) -> anyhow::Result<Option<PathBuf>> {
            self.demo.instrumental(id, audio).await
        }
        async fn melody(&self, _id: &str, _audio: &Path, _src: melody::Source) -> anyhow::Result<Option<RefTrack>> {
            Ok(None)
        }
        fn can_hear(&self) -> bool {
            true
        }
        async fn heard(&self, _vocals: &Path, _lang: Option<&str>) -> anyhow::Result<Option<Vec<crate::resync::Heard>>> {
            Ok(Some(
                self.sung
                    .iter()
                    .flat_map(|l| {
                        l.text.split(' ').enumerate().map(move |(k, w)| crate::resync::Heard {
                            t_ms: l.t_ms + k as u64 * 400,
                            word: w.into(),
                            end_ms: None,
                        })
                    })
                    .collect(),
            ))
        }
        async fn lyrics_versions(&self, _meta: &Meta) -> anyhow::Result<Vec<(i64, Lyrics)>> {
            Ok(self.versions.clone())
        }
    }

    #[tokio::test]
    async fn picks_the_lrclib_version_that_fits_the_voice_and_aligns_it() {
        const W: [&str; 10] = ["sol", "luna", "mar", "cielo", "fuego", "tierra", "viento", "noche", "flor", "monte"];
        let sung: Vec<taki_core::LyricLine> = (0..16)
            .map(|i| taki_core::LyricLine {
                t_ms: 12_000 + i as u64 * 4_000,
                text: format!("{} {} {} n{i}", W[i % 10], W[(i + 3) % 10], W[(i + 7) % 10]),
            })
            .collect();
        let lyr = |lines: Vec<taki_core::LyricLine>, d: f64| Lyrics { lines, synced: true, source_duration_s: Some(d), origin: "lrclib" };
        // 1.ª: los tiempos de otra versión (estirados). 2.ª: la buena, pero 2 s antes.
        let stretched =
            sung.iter().enumerate().map(|(i, l)| taki_core::LyricLine { t_ms: 3_000 + i as u64 * 5_500, text: l.text.clone() }).collect();
        let early = taki_core::sync::shift(&sung, -2_000);
        let dir = tempfile::tempdir().unwrap();
        let p = Pipeline {
            library: Arc::new(Library::in_memory().unwrap()),
            source: Arc::new(Versions {
                demo: DemoSource { delay_ms: 0 },
                versions: vec![(1, lyr(stretched, 200.0)), (2, lyr(early, 201.0))],
                sung: sung.clone(),
            }),
            songs_dir: dir.path().into(),
        };
        let (song, _) = p.lookup("dQw4w9WgXcQ").await.unwrap();
        let mut s = p.prepare(&song, |_| {}).await.unwrap();
        // La letra que trajo la búsqueda es de otra canción; ya hay voz separada.
        s.lyrics = (0..16).map(|i| taki_core::LyricLine { t_ms: 1_000 + i * 3_000, text: format!("otra cosa distinta x{i}") }).collect();
        p.library.save_song(&s).unwrap();
        p.library.set_lyrics(&s.song.id, &s.lyrics, true, None, "lrclib", None).unwrap();
        std::fs::write(separate::vocals_path(&s.audio), b"voz").unwrap();

        let fix = p.fix_lyrics(&p.library.song(&s.song.id).unwrap().unwrap()).await.unwrap();
        assert!(matches!(fix, LyricsFix::Chosen { version: 2, changed_version: true, resynced: false, .. }), "{fix:?}");
        let saved = p.library.song(&s.song.id).unwrap().unwrap().lyrics;
        let err: Vec<i64> = saved.iter().zip(&sung).map(|(a, b)| (a.t_ms as i64 - b.t_ms as i64).abs()).collect();
        assert!(err.iter().all(|e| *e <= 300), "quedó a tiempo: {err:?}");
        assert_eq!(p.library.lyrics_offset(&s.song.id).unwrap(), Some(0));

        // Una letra hecha a mano no se toca.
        p.library.set_lyrics(&s.song.id, &s.lyrics, true, None, "manual", None).unwrap();
        assert_eq!(p.fix_lyrics(&p.library.song(&s.song.id).unwrap().unwrap()).await.unwrap(), LyricsFix::Untouched);
    }
}
