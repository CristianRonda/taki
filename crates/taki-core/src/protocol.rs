//! Mensajes del WebSocket `/ws`. Se exportan a TypeScript con `ts-rs`.

use crate::model::*;
use crate::room::RevealMode;
use crate::score::{PitchFrame, VoiceLive};
use crate::teams::TeamsSettings;
use crate::trivia::TriviaSettings;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ClientRole {
    Tv,
    Phone,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[ts(export)]
pub enum ClientMsg {
    /// Primer mensaje. `token` permite volver a entrar tras recargar la página.
    Hello {
        role: ClientRole,
        token: Option<String>,
    },
    Join {
        name: String,
        color: String,
        #[serde(default)]
        #[ts(optional)]
        character: Option<Character>,
    },
    ClaimHost {
        host_token: String,
    },
    /// Cambiar mi color y mi personaje sin salir de la sala.
    SetLook {
        color: String,
        character: Character,
    },
    AddSong {
        url: String,
        /// Cantarla a dúo con esta persona desde el principio.
        #[serde(default)]
        #[ts(optional)]
        partner: Option<Id>,
        /// Agregar aunque parezca repetida («No es la misma»).
        #[serde(default)]
        #[ts(optional)]
        force: Option<bool>,
    },
    AddFromLibrary {
        song_id: String,
        #[serde(default)]
        #[ts(optional)]
        partner: Option<Id>,
        /// Agregar aunque ya esté en la cola («Cantarla yo después»).
        #[serde(default)]
        #[ts(optional)]
        force: Option<bool>,
    },
    JoinDuo {
        item_id: Id,
        /// La voz de la canción que quiere cantar (si tiene varias).
        #[serde(default)]
        #[ts(optional)]
        role: Option<u8>,
    },
    /// Cambiar de voz en una canción donde ya canta.
    SetRole {
        item_id: Id,
        role: u8,
    },
    RemoveItem {
        item_id: Id,
    },
    MoveItem {
        item_id: Id,
        to: u32,
    },
    StartNight,
    Ready,
    /// «Dame un momento».
    Postpone,
    /// «Pasar mi turno».
    PassTurn,
    /// El anfitrión configura la noche.
    Configure {
        settings: NightSettings,
    },
    /// «Abrir la sala para todos».
    OpenRoom,
    /// Voto secreto (1–5 estrellas) para quien canta.
    Vote {
        singer: Id,
        stars: u8,
    },
    /// Quien cantó decide ver sus votos (en la TV o solo en su celular).
    Reveal {
        mode: RevealMode,
    },
    StartAwards,
    AwardVote {
        nominee: String,
    },
    CloseAwards,
    /// «No votar» en la categoría de Los Premios en curso.
    AwardSkip,
    /// «Saltar votación» (anfitrión): cierra ya la categoría en curso.
    SkipAward,
    /// «Terminar la noche» (anfitrión): vacía la cola y va a los resultados.
    EndNight,
    /// El anfitrión saca a alguien de la sala (por ejemplo, un celular que ya no se usa).
    KickPlayer {
        player: Id,
    },
    /// «Esta canción tiene un problema»: queda por revisar en la biblioteca y,
    /// con `skip`, se salta ya (si quien informa puede saltarla).
    ReportSong {
        song_id: String,
        reason: ReportReason,
        skip: bool,
    },
    SetStage {
        view: StageView,
    },
    SetCamera {
        camera: Camera,
    },
    SetGuide {
        level: GuideVoice,
    },
    /// La TV informa por dónde va el audio.
    Position {
        item_id: Id,
        #[ts(type = "number")]
        pos_ms: u64,
    },
    /// Notas que oyó el micrófono del celular de quien canta.
    Voice {
        frames: Vec<PitchFrame>,
    },
    /// El anfitrión corrige el género de una canción (`null`: tema Neón Taki).
    SetGenre {
        song_id: String,
        genre: Option<String>,
    },
    Pause,
    Resume,
    Skip,
    /// Volver a empezar la canción que suena.
    Restart,
    /// La letra va desfasada: moverla `delta_ms` (negativo = que salga antes).
    /// Quien canta, el anfitrión o la TV; queda guardado para esa canción.
    NudgeLyrics {
        delta_ms: i32,
    },
    SongEnded {
        item_id: Id,
    },
    React {
        kind: ReactionKind,
    },
    TransferHost {
        to: Id,
    },
    /// Tomar el control cuando nadie manda la noche.
    TakeHost,
    /// Pedirle el control al anfitrión.
    AskHost,
    /// El anfitrión dice que no (si dice que sí, manda `transferHost`).
    DeclineHost {
        to: Id,
    },
    // ---------- Modo Equipos ----------
    /// El anfitrión: cuántos equipos, cómo se arman, rondas, largo y modo de cantar.
    TeamsSetup {
        settings: TeamsSettings,
    },
    /// «Elige tu equipo» (`null`: a la tribuna).
    TeamJoin {
        team: Option<u8>,
    },
    /// El anfitrión mueve a alguien de equipo.
    TeamMove {
        player: Id,
        team: Option<u8>,
    },
    /// «Mezclar otra vez».
    TeamsShuffle,
    TeamRename {
        team: u8,
        name: String,
    },
    /// Cambiar el orden de las rondas.
    TeamsReorder {
        from: u32,
        to: u32,
    },
    /// «Siguiente»: a la próxima etapa (proponer, sorteo, rondas, marcador…).
    TeamsNext,
    /// «¿Quién lo hizo mejor?». Sin `singer`: «Omitir».
    TeamVote {
        singer: Option<Id>,
    },
    // ---------- Modo Trivia ----------
    /// «Armar la trivia»: el anfitrión elige quiénes juegan, de qué va, largo y tiempo.
    TriviaStart {
        settings: TriviaSettings,
    },
    /// «Siguiente»: de armar equipos a jugar; desde el final, otra partida.
    TriviaNext,
    /// La respuesta: índice de la opción, o el año.
    TriviaAnswer {
        choice: u16,
    },
    TriviaPause {
        paused: bool,
    },
    /// Saltar a la siguiente etapa (respuesta, culpa, «Así van», pregunta).
    TriviaSkip,
    /// Mostrar u ocultar «¿Quién tuvo la culpa?».
    TriviaBlame {
        on: bool,
    },
    Ping,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Me {
    pub player_id: Id,
    pub token: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ServerInfo {
    pub version: String,
    /// URL para que los celulares entren (IP de la compu en la red WiFi).
    pub join_url: String,
    /// La misma por HTTPS (para usar el micrófono), si está disponible.
    pub secure_join_url: Option<String>,
    /// La pantalla de la TV para abrirla en otro equipo de la red (un Android TV, otro navegador).
    /// Sin red no hay: `localhost` no le sirve a otra TV.
    pub tv_url: Option<String>,
    /// Quién fue anfitrión la última vez («La última vez mandó Ana»).
    pub last_host: Option<String>,
    /// Canciones listas en la biblioteca.
    pub library_songs: u32,
    /// Segundos por pregunta de la trivia (los elige el administrador).
    pub trivia_secs: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LibraryMatch {
    pub song_id: String,
    pub title: String,
    pub artist: String,
    pub duration_s: u32,
    pub plays: u32,
    /// Mejor puntaje de voz y quién lo hizo.
    pub record: Option<(u32, String)>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[ts(export)]
pub enum ServerMsg {
    Welcome {
        me: Option<Me>,
        room: RoomView,
        info: ServerInfo,
        /// Solo para la TV: token del QR de anfitrión.
        host_token: Option<String>,
    },
    Room {
        room: RoomView,
    },
    /// Solo TV: el QR de anfitrión cambió (se usó o se renovó).
    HostToken {
        host_token: String,
    },
    /// Respuesta a `AddSong`: la canción entró a la cola.
    Added {
        item_id: Id,
        title: String,
    },
    /// Reacción anónima: se sabe a quién va, no quién la mandó.
    Reaction {
        kind: ReactionKind,
        to: Vec<Id>,
    },
    /// Parece la misma canción que ya está en la cola o en la biblioteca.
    Duplicate {
        title: String,
        artist: String,
        /// El link que se pegó (para «No es la misma, prepararla de nuevo»).
        url: Option<String>,
        /// Turno en la cola con esa canción (para unirse a dúo).
        item_id: Option<Id>,
        singers: Vec<String>,
        /// Puesto en la cola (1 = la que suena o sigue).
        position: Option<u32>,
        /// La que ya está lista en la biblioteca.
        library: Option<LibraryMatch>,
    },
    /// Solo a quien cantó: sus votos (eligió «Ver solo yo»).
    MyVotes {
        title: String,
        votes: Vec<RevealedVote>,
    },
    /// Puntaje en vivo de alguien que canta con el micrófono.
    Voice {
        player: Id,
        live: VoiceLive,
    },
    /// Alguien le pide el control al anfitrión (`to`). Solo ese celular lo muestra.
    HostRequest {
        from: Id,
        to: Id,
    },
    /// Te sacaron de la sala desde el admin: el celular olvida su token.
    Kicked,
    /// El anfitrión no pasó el control: solo lo muestra el celular `to`.
    HostDeclined {
        to: Id,
        host_name: String,
    },
    /// La canción volvió a empezar: la TV la pone en 0:00.
    Restarted {
        item_id: Id,
    },
    /// La letra de esa canción se movió: hay que volver a pedirla.
    LyricsShifted {
        song_id: String,
        offset_ms: i32,
    },
    Toast {
        level: String,
        message: String,
    },
    Error {
        code: String,
        message: String,
    },
    Pong,
}
