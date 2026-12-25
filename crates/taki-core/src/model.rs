use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub type Id = String;

/// El personaje de peluche que elige cada jugador (se pinta con su color).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Character {
    #[default]
    Oso,
    Alpaca,
    Monstruo,
    Zorro,
}

impl Character {
    pub fn as_str(self) -> &'static str {
        match self {
            Character::Oso => "oso",
            Character::Alpaca => "alpaca",
            Character::Monstruo => "monstruo",
            Character::Zorro => "zorro",
        }
    }
    /// Lo guardado en la base; lo desconocido (o el género de antes) es el oso.
    pub fn parse(s: &str) -> Self {
        match s {
            "alpaca" => Character::Alpaca,
            "monstruo" => Character::Monstruo,
            "zorro" => Character::Zorro,
            _ => Character::Oso,
        }
    }
}

/// Qué está mal en una canción, según quien la cantó (o el anfitrión).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ReportReason {
    /// La letra sale antes o después de lo que se canta.
    LyricsOff,
    /// La letra es de otra canción (o no es la que suena).
    LyricsWrong,
    /// El audio está mal (otra canción, se corta, se oye la voz…).
    Audio,
    Other,
}

impl ReportReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::LyricsOff => "lyricsOff",
            Self::LyricsWrong => "lyricsWrong",
            Self::Audio => "audio",
            Self::Other => "other",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        [Self::LyricsOff, Self::LyricsWrong, Self::Audio, Self::Other].into_iter().find(|r| r.as_str() == s)
    }

    /// ¿Es de la letra? Entonces se olvida sola cuando la letra cambia.
    pub fn about_lyrics(self) -> bool {
        matches!(self, Self::LyricsOff | Self::LyricsWrong)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ReactionKind {
    Fire,
    Clap,
    Dale,
    Boo,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ReactionCounts {
    pub fire: u32,
    pub clap: u32,
    pub dale: u32,
    pub boo: u32,
}

impl ReactionCounts {
    pub fn add(&mut self, k: ReactionKind) {
        match k {
            ReactionKind::Fire => self.fire += 1,
            ReactionKind::Clap => self.clap += 1,
            ReactionKind::Dale => self.dale += 1,
            ReactionKind::Boo => self.boo += 1,
        }
    }
    pub fn total(&self) -> u32 {
        self.fire + self.clap + self.dale + self.boo
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Player {
    pub id: Id,
    pub name: String,
    pub color: String,
    pub character: Character,
    pub connected: bool,
    #[ts(type = "number")]
    pub joined_at: u64,
    /// El anfitrión lo quitó, pero ya había cantado (o estaba en un equipo):
    /// no sale en la sala ni cuenta, y sus canciones siguen en los resultados.
    #[serde(default)]
    pub removed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Song {
    /// ID del video de YouTube (o `demo-…` en modo demo).
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_s: u32,
    pub has_lyrics: bool,
    pub synced_lyrics: bool,
    pub has_instrumental: bool,
    /// Tema visual del género (`balada`, `rock`…). `None`: tema Neón Taki.
    #[serde(default)]
    pub genre: Option<String>,
    /// Género tal como vino de YouTube o del catálogo (para revisar los que no tienen tema).
    #[serde(default)]
    pub genre_label: Option<String>,
    #[serde(default)]
    pub year: Option<u16>,
    /// Disco de donde sale (MusicBrainz).
    #[serde(default)]
    pub album: Option<String>,
    /// Portada (`/media/<id>.cover.jpg`).
    #[serde(default)]
    pub cover: Option<String>,
    /// Género de la biblioteca (`bachata`, `pasillo`…, ver `genre::GenreDef`).
    /// `genre` es el tema visual que le toca en la TV.
    #[serde(default)]
    pub style: Option<String>,
    /// Las voces de la canción cuando la cantan varios («Romeo Santos», «Don
    /// Omar»). Vacía: una sola voz. Qué línea canta cada una va con la letra.
    #[serde(default)]
    pub voices: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LyricLine {
    #[ts(type = "number")]
    pub t_ms: u64,
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum PrepStage {
    Metadata,
    Download,
    Lyrics,
    Instrumental,
    /// Sacando la melodía de referencia para el puntaje de voz.
    Melody,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "state", rename_all = "camelCase")]
#[ts(export)]
pub enum ItemStatus {
    Preparing { stage: PrepStage, pct: u8 },
    Ready,
    Failed { reason: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QueueItem {
    pub id: Id,
    pub song: Song,
    /// Uno (solo) o dos (dúo) jugadores.
    pub singers: Vec<Id>,
    pub added_by: Id,
    pub status: ItemStatus,
    /// Ya bajó un puesto por no responder a tiempo (o con «Dame un momento»).
    pub bumped: bool,
    /// Modo «Batalla a dúo»: los dos cantan todo y se comparan los puntajes.
    #[serde(default)]
    pub battle: bool,
    /// Qué voz de la canción canta cada quien (mismo orden que `singers`).
    #[serde(default)]
    pub roles: Vec<u8>,
    /// La letra no calza con el audio (o no hay): conviene cantarla después,
    /// cuando el anfitrión la arregle en la biblioteca.
    #[serde(default)]
    pub lyrics_doubt: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "phase", rename_all = "camelCase")]
#[ts(export)]
pub enum Phase {
    /// Esperando canciones o que el anfitrión empiece.
    Lobby,
    /// Le toca a alguien: tiene hasta `deadline` para decir que está listo.
    #[serde(rename_all = "camelCase")]
    UpNext {
        item_id: Id,
        #[ts(type = "number")]
        deadline: u64,
    },
    #[serde(rename_all = "camelCase")]
    Playing { item_id: Id, paused: bool },
    /// Terminó una canción: se puede votar hasta `votes_close` y luego se ven
    /// los resultados hasta `deadline`.
    #[serde(rename_all = "camelCase")]
    Results {
        played_id: Id,
        #[ts(type = "number")]
        votes_close: u64,
        #[ts(type = "number")]
        deadline: u64,
    },
    /// Alguien decidió mostrar en la TV quién votó por él.
    #[serde(rename_all = "camelCase")]
    Reveal {
        reveal: RevealView,
        #[ts(type = "number")]
        next_at: u64,
    },
    /// «Los Premios de la noche»: una categoría a la vez.
    #[serde(rename_all = "camelCase")]
    Awards {
        category: AwardCategory,
        index: u32,
        total: u32,
        nominees: Vec<Nominee>,
        stage: AwardStage,
        #[ts(type = "number")]
        deadline: u64,
        /// Categorías ya entregadas: (categoría, ganador).
        given: Vec<AwardGiven>,
    },
    /// «Los premios de la tribuna»: quién reaccionó a qué. Cierra la noche.
    Tribune,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum AwardStage {
    Voting,
    Winner,
}

/// Las 5 categorías de «Los Premios de la noche».
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum AwardCategory {
    AngelVoice,
    BestDuo,
    MoreHeartThanTalent,
    DramaKing,
    CrowdFavorite,
}

impl AwardCategory {
    pub const ALL: [AwardCategory; 5] = [Self::AngelVoice, Self::BestDuo, Self::MoreHeartThanTalent, Self::DramaKing, Self::CrowdFavorite];
    pub fn label(self) -> &'static str {
        match self {
            Self::AngelVoice => "Voz de ángel",
            Self::BestDuo => "Mejor dúo",
            Self::MoreHeartThanTalent => "Le puso más ganas que talento",
            Self::DramaKing => "Rey del drama",
            Self::CrowdFavorite => "Favorito del público",
        }
    }
}

/// Nominado: un jugador o, en «Mejor dúo», una pareja.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Nominee {
    /// `id` del jugador, o `id1+id2` para un dúo.
    pub key: String,
    pub players: Vec<Id>,
    /// Se llena al anunciar al ganador.
    pub votes: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AwardGiven {
    pub category: AwardCategory,
    pub winner: Option<Nominee>,
}

/// Lo que la TV muestra de una revelación de votos.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RevealView {
    /// Quién decidió revelar.
    pub owner: Id,
    pub title: String,
    /// Votos ya mostrados (de a uno).
    pub shown: Vec<RevealedVote>,
    pub remaining: u32,
    /// Promedio de estrellas (votos de canción) o cantidad de votos (premios).
    pub summary: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RevealedVote {
    pub voter: Id,
    /// Estrellas (1–5) en una canción; 0 en un premio.
    pub stars: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VoiceScore {
    /// 0 – 10.000.
    pub points: u32,
    /// % de notas afinadas.
    pub tuning: u8,
    /// % de las líneas en las que cantó a tiempo.
    pub rhythm: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SingerScore {
    pub player: Id,
    /// `None` si no cantó con el micrófono del celular.
    pub voice: Option<VoiceScore>,
    /// Promedio de estrellas del público (1–5). `None` si nadie votó.
    pub public: Option<f32>,
    pub votes: u32,
    /// Mejor momento (ej. «el coro, 100% afinado»).
    pub best_moment: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlayedSong {
    /// El mismo id que tenía en la cola.
    pub id: Id,
    pub song: Song,
    pub singers: Vec<Id>,
    pub reactions: ReactionCounts,
    #[serde(default)]
    pub battle: bool,
    /// Se completa al cerrar la votación.
    #[serde(default)]
    pub scores: Vec<SingerScore>,
    /// Se saltó antes de terminar.
    #[serde(default)]
    pub skipped: bool,
}

/// Modos de juego. Trivia está diseñado pero aún no se juega.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum GameMode {
    Free,
    Battle,
    Teams,
    Trivia,
}

impl GameMode {
    pub fn playable(self) -> bool {
        matches!(self, Self::Free | Self::Battle | Self::Teams | Self::Trivia)
    }
}

/// Qué cuenta para el puntaje de la noche.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum ScoreMode {
    Voice,
    VoicePublic,
    Public,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NightSettings {
    pub mode: GameMode,
    /// Ids de `CATEGORIES` (ej. `mix`, `c90`, `regg`).
    pub categories: Vec<String>,
    pub scoring: ScoreMode,
    /// `false`: «Sin votación». No hay votos de la gente: ni estrellas, ni voto
    /// por ronda en Equipos, ni Los Premios (al terminar se va directo a la tribuna).
    #[serde(default = "yes")]
    pub voting: bool,
}

fn yes() -> bool {
    true
}

impl Default for NightSettings {
    fn default() -> Self {
        Self { mode: GameMode::Free, categories: vec!["mix".into()], scoring: ScoreMode::VoicePublic, voting: true }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum StageView {
    Classic,
    Stage3d,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CameraPreset {
    /// De frente, todos los avatares.
    Front,
    /// Cerca de quien canta.
    Singer,
    /// Desde el costado.
    Side,
    /// Desde atrás del público.
    Crowd,
    /// Cámara libre que mueve el anfitrión.
    Free,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Camera {
    pub preset: CameraPreset,
    /// Grados alrededor del escenario (−180 … 180).
    pub yaw: f32,
    /// Grados hacia arriba (0 … 60).
    pub pitch: f32,
    /// 0.5 (lejos) … 2 (cerca).
    pub zoom: f32,
}

impl Default for Camera {
    fn default() -> Self {
        Self { preset: CameraPreset::Front, yaw: 0.0, pitch: 12.0, zoom: 1.0 }
    }
}

/// Cuánto se escucha la voz original mientras alguien canta.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum GuideVoice {
    Off,
    Low,
    High,
}

/// Posición del audio que reporta la TV (para que los celulares sigan la letra).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlaybackPos {
    #[ts(type = "number")]
    pub pos_ms: u64,
    /// Hora del servidor en que se midió.
    #[ts(type = "number")]
    pub at: u64,
}

/// Lo que ven todos de la sala (sin tokens ni secretos).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RoomView {
    pub code: String,
    pub host_id: Option<Id>,
    pub started: bool,
    pub players: Vec<Player>,
    pub queue: Vec<QueueItem>,
    pub phase: Phase,
    /// Reacciones de la canción que suena ahora.
    pub reactions: ReactionCounts,
    pub history: Vec<PlayedSong>,
    /// El anfitrión ya configuró la noche y abrió la sala para todos.
    pub open: bool,
    pub settings: NightSettings,
    pub stage: StageView,
    pub camera: Camera,
    pub guide: GuideVoice,
    pub position: Option<PlaybackPos>,
    /// Quién ya votó en la canción actual o en el premio en curso (sin decir por quién).
    pub voted: Vec<Id>,
    /// Modo Equipos: equipos, canciones propuestas, rondas y puntajes.
    pub teams: Option<crate::teams::TeamGame>,
    /// Modo Trivia: equipos, preguntas (sin las respuestas que faltan) y puntos.
    pub trivia: Option<crate::trivia::TriviaGame>,
    /// Hora del servidor (ms) para calcular cuentas regresivas sin desfase.
    #[ts(type = "number")]
    pub server_now: u64,
}
