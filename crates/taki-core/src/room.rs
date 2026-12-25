//! La sala: jugadores, anfitrión, cola, turnos, permisos y reacciones.
//!
//! Todas las funciones reciben `now` (ms) para que el tiempo se pueda simular
//! en los tests. El servidor guarda una `Room` por sala y, tras cada cambio,
//! manda `view()` a todos.

use crate::model::*;
use crate::score::{RefTrack, VoiceTracker};
use crate::{player_color_ok, MAX_PLAYERS, REACTION_COOLDOWN_MS, READY_TIMEOUT_MS};
use rand::Rng;
use std::collections::HashMap;

mod night;
mod teams;
mod trivia;
pub use night::RevealMode;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum CoreError {
    #[error("Escribe tu nombre (máximo 20 letras)")]
    BadName,
    #[error("Ese nombre ya está en la sala")]
    NameTaken,
    #[error("Ese color ya lo eligió alguien más")]
    ColorTaken,
    #[error("Ese color no es válido")]
    BadColor,
    #[error("La sala está llena")]
    RoomFull,
    #[error("Primero entra a la sala")]
    NotJoined,
    #[error("Eso solo lo puede hacer el anfitrión")]
    NotHost,
    #[error("No tienes permiso para eso")]
    NotAllowed,
    #[error("Ese código de anfitrión ya no sirve")]
    BadHostToken,
    #[error("Ya hay anfitrión: pídele el control")]
    HostPresent,
    #[error("Ya eres el anfitrión")]
    AlreadyHost,
    #[error("Esa canción ya no está en la cola")]
    ItemNotFound,
    #[error("Ese jugador no está en la sala")]
    PlayerNotFound,
    #[error("Ya está completa: no caben más personas en esa canción")]
    DuoFull,
    #[error("Esa canción no tiene esa voz")]
    NoSuchVoice,
    #[error("Esa voz ya la canta otra persona")]
    VoiceTaken,
    #[error("Ya estás en esa canción")]
    AlreadySinging,
    #[error("Espera un segundo entre reacciones")]
    TooFast,
    #[error("No puedes reaccionar a tu propia canción")]
    SelfReaction,
    #[error("Ahora no está sonando ninguna canción")]
    NotPlaying,
    #[error("No es tu turno")]
    NotYourTurn,
    #[error("Ya pediste un momento una vez")]
    AlreadyPostponed,
    #[error("Ese modo de juego todavía no está listo")]
    ModeNotReady,
    #[error("Esa categoría no existe")]
    BadCategory,
    #[error("Ahora no se está votando")]
    NotVoting,
    #[error("No puedes votar por ti")]
    SelfVote,
    #[error("Las estrellas van de 1 a 5")]
    BadStars,
    #[error("Todavía no hay canciones cantadas")]
    NothingSung,
    #[error("Eso no se puede hacer ahora")]
    WrongPhase,
    #[error("No eres quien puede revelar esos votos")]
    NotYourVotes,
    #[error("Ese equipo no existe")]
    NoSuchTeam,
    #[error("Ese equipo ya está completo (4 personas)")]
    TeamFull,
    #[error("Primero elige un equipo")]
    NotInTeam,
    #[error("Ya propusiste tus 2 canciones")]
    TooManyMine,
    #[error("Tu equipo ya tiene 8 canciones")]
    TooManyTeam,
    #[error("Tu equipo ya propuso esa canción")]
    AlreadyProposed,
    #[error("Esa canción no es de tu equipo")]
    NotYourTeamSong,
    #[error("Cada equipo necesita al menos una persona")]
    EmptyTeam,
    #[error("Todavía no hay canciones propuestas")]
    NoProposals,
    #[error("Esa canción todavía se está preparando")]
    SongNotReady,
    #[error("Esa respuesta no vale")]
    BadAnswer,
    #[error("Ya respondiste esta pregunta")]
    AlreadyAnswered,
}

impl From<crate::teams::TeamsError> for CoreError {
    fn from(e: crate::teams::TeamsError) -> Self {
        use crate::teams::TeamsError as T;
        match e {
            T::NoSuchTeam => Self::NoSuchTeam,
            T::TeamFull => Self::TeamFull,
            T::NotInTeam => Self::NotInTeam,
            T::WrongStage => Self::WrongPhase,
            T::TooManyMine => Self::TooManyMine,
            T::TooManyTeam => Self::TooManyTeam,
            T::AlreadyProposed => Self::AlreadyProposed,
            T::NoSuchSong => Self::ItemNotFound,
            T::NotYours => Self::NotYourTeamSong,
        }
    }
}

impl CoreError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::BadName => "bad_name",
            Self::NameTaken => "name_taken",
            Self::ColorTaken => "color_taken",
            Self::BadColor => "bad_color",
            Self::RoomFull => "room_full",
            Self::NotJoined => "not_joined",
            Self::NotHost => "not_host",
            Self::NotAllowed => "not_allowed",
            Self::BadHostToken => "bad_host_token",
            Self::HostPresent => "host_present",
            Self::AlreadyHost => "already_host",
            Self::ItemNotFound => "item_not_found",
            Self::PlayerNotFound => "player_not_found",
            Self::DuoFull => "duo_full",
            Self::NoSuchVoice => "no_such_voice",
            Self::VoiceTaken => "voice_taken",
            Self::AlreadySinging => "already_singing",
            Self::TooFast => "too_fast",
            Self::SelfReaction => "self_reaction",
            Self::NotPlaying => "not_playing",
            Self::NotYourTurn => "not_your_turn",
            Self::AlreadyPostponed => "already_postponed",
            Self::ModeNotReady => "mode_not_ready",
            Self::BadCategory => "bad_category",
            Self::NotVoting => "not_voting",
            Self::SelfVote => "self_vote",
            Self::BadStars => "bad_stars",
            Self::NothingSung => "nothing_sung",
            Self::WrongPhase => "wrong_phase",
            Self::NotYourVotes => "not_your_votes",
            Self::NoSuchTeam => "no_such_team",
            Self::TeamFull => "team_full",
            Self::NotInTeam => "not_in_team",
            Self::TooManyMine => "too_many_mine",
            Self::TooManyTeam => "too_many_team",
            Self::AlreadyProposed => "already_proposed",
            Self::NotYourTeamSong => "not_your_team_song",
            Self::EmptyTeam => "empty_team",
            Self::NoProposals => "no_proposals",
            Self::SongNotReady => "song_not_ready",
            Self::BadAnswer => "bad_answer",
            Self::AlreadyAnswered => "already_answered",
        }
    }
}

pub type CoreResult<T> = Result<T, CoreError>;

/// Cuántas personas pueden cantar una canción: dos en dúo o batalla; si la
/// canción tiene más voces, una por voz (hasta 4).
pub fn max_singers(it: &QueueItem) -> usize {
    if it.battle {
        2
    } else {
        it.song.voices.len().clamp(2, 4)
    }
}

/// Turnos de antes de existir los papeles: cada quien con su número.
fn fix_roles(it: &mut QueueItem) {
    if it.roles.len() != it.singers.len() {
        it.roles = (0..it.singers.len() as u8).collect();
    }
}

/// Quién hace la acción: la compu de la TV o un jugador.
#[derive(Debug, Clone, Copy)]
pub enum Actor<'a> {
    Tv,
    Player(&'a str),
}

/// Ganadores de "Los premios de la tribuna".
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CrowdAwards {
    /// (jugador, cantidad) de quien más mandó cada reacción.
    pub most_boo_sent: Option<(Id, u32)>,
    pub most_fire_sent: Option<(Id, u32)>,
    pub most_clap_sent: Option<(Id, u32)>,
    pub most_dale_sent: Option<(Id, u32)>,
    pub most_fire_received: Option<(Id, u32)>,
    pub most_boo_received: Option<(Id, u32)>,
    /// (de, para, cantidad): el dato polémico de la noche.
    pub top_boo_pair: Option<(Id, Id, u32)>,
}

#[derive(Debug, Default)]
struct Stats {
    sent: HashMap<Id, ReactionCounts>,
    received: HashMap<Id, ReactionCounts>,
    boo_pairs: HashMap<(Id, Id), u32>,
}

#[derive(Debug)]
pub struct Room {
    code: String,
    host_id: Option<Id>,
    host_token: String,
    started: bool,
    players: Vec<Player>,
    tokens: HashMap<String, Id>,
    queue: Vec<QueueItem>,
    phase: Phase,
    current_reactions: ReactionCounts,
    history: Vec<PlayedSong>,
    last_reaction: HashMap<Id, u64>,
    stats: Stats,
    open: bool,
    settings: NightSettings,
    stage: StageView,
    camera: Camera,
    guide: GuideVoice,
    position: Option<PlaybackPos>,
    /// canción (id) → votante → cantante → estrellas.
    song_votes: HashMap<Id, HashMap<Id, HashMap<Id, u8>>>,
    /// categoría → votante → nominado.
    award_votes: HashMap<AwardCategory, HashMap<Id, String>>,
    /// Puntaje de voz de la canción que suena, por cantante.
    voice: HashMap<Id, VoiceTracker>,
    /// Melodía y letra de la canción que suena (las carga el servidor).
    reference: Option<(Id, RefTrack, Vec<LyricLine>)>,
    /// Premios que faltan entregar en esta ronda.
    award_queue: Vec<AwardCategory>,
    awards_given: Vec<AwardGiven>,
    /// Votos que faltan mostrar en una revelación y a dónde volver después.
    reveal_pending: Vec<RevealedVote>,
    reveal_return: night::RevealReturn,
    /// Modo Equipos (si el anfitrión lo eligió).
    teams: Option<crate::teams::TeamGame>,
    /// Ronda (id del turno) → votante → por quién votó («¿Quién lo hizo mejor?»).
    team_votes: HashMap<Id, HashMap<Id, Option<Id>>>,
    /// Lo que oyó cada celular hace poco, para comparar entre celulares.
    heard: HashMap<Id, std::collections::VecDeque<crate::teams::Heard>>,
    /// Notas que esperan un momento (a que lleguen las de los otros celulares).
    pending_frames: HashMap<Id, Vec<crate::score::PitchFrame>>,
    /// Modo Trivia (si el anfitrión lo eligió).
    trivia: Option<crate::trivia::TriviaGame>,
    /// Los equipos de la noche (de Equipos o de otra trivia), para volver a usarlos.
    night_teams: Option<Vec<crate::teams::Team>>,
    /// Segundos por pregunta por defecto (los elige el administrador).
    trivia_secs: u8,
}

fn token() -> String {
    let mut r = rand::thread_rng();
    (0..24).map(|_| char::from(b"abcdefghijkmnpqrstuvwxyz23456789"[r.gen_range(0..32)])).collect()
}

fn new_id() -> Id {
    uuid::Uuid::new_v4().simple().to_string()[..12].to_string()
}

/// Código de sala fácil de dictar.
pub fn random_code() -> String {
    const WORDS: [&str; 20] = [
        "LUNA", "RISA", "FOCO", "VIDA", "ROCA", "NUBE", "PISO", "MIEL", "COCO", "RAYO", "LOBO", "GATO", "TACO", "PUMA", "SOLO", "FARO",
        "MORA", "NOTA", "DUNA", "OLLA",
    ];
    WORDS[rand::thread_rng().gen_range(0..WORDS.len())].to_string()
}

impl Room {
    pub fn new(code: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            host_id: None,
            host_token: token(),
            started: false,
            players: vec![],
            tokens: HashMap::new(),
            queue: vec![],
            phase: Phase::Lobby,
            current_reactions: ReactionCounts::default(),
            history: vec![],
            last_reaction: HashMap::new(),
            stats: Stats::default(),
            open: false,
            settings: NightSettings::default(),
            stage: StageView::Classic,
            camera: Camera::default(),
            guide: GuideVoice::Off,
            position: None,
            song_votes: HashMap::new(),
            award_votes: HashMap::new(),
            voice: HashMap::new(),
            reference: None,
            award_queue: vec![],
            awards_given: vec![],
            reveal_pending: vec![],
            reveal_return: night::RevealReturn::Lobby,
            teams: None,
            team_votes: HashMap::new(),
            heard: HashMap::new(),
            pending_frames: HashMap::new(),
            trivia: None,
            night_teams: None,
            trivia_secs: crate::trivia::DEFAULT_SECS,
        }
    }

    pub fn code(&self) -> &str {
        &self.code
    }
    pub fn host_token(&self) -> &str {
        &self.host_token
    }
    pub fn host_id(&self) -> Option<&str> {
        self.host_id.as_deref()
    }
    pub fn phase(&self) -> &Phase {
        &self.phase
    }
    pub fn queue(&self) -> &[QueueItem] {
        &self.queue
    }
    pub fn players(&self) -> &[Player] {
        &self.players
    }
    pub fn player(&self, id: &str) -> Option<&Player> {
        self.players.iter().find(|p| p.id == id)
    }
    pub fn item(&self, id: &str) -> Option<&QueueItem> {
        self.queue.iter().find(|i| i.id == id)
    }
    pub fn settings(&self) -> &NightSettings {
        &self.settings
    }
    pub fn history(&self) -> &[PlayedSong] {
        &self.history
    }
    pub fn player_by_token(&self, token: &str) -> Option<&Player> {
        self.tokens.get(token).and_then(|id| self.player(id))
    }

    pub fn view(&self, now: u64) -> RoomView {
        RoomView {
            code: self.code.clone(),
            host_id: self.host_id.clone(),
            started: self.started,
            players: self.players.clone(),
            queue: self.queue.clone(),
            phase: self.phase.clone(),
            reactions: self.current_reactions.clone(),
            history: self.history.clone(),
            open: self.open,
            settings: self.settings.clone(),
            stage: self.stage,
            camera: self.camera,
            guide: self.guide,
            position: self.position,
            voted: self.voted(),
            teams: self.teams_view(),
            trivia: self.trivia_view(),
            server_now: now,
        }
    }

    // ---------- jugadores ----------

    /// Entra a la sala. Devuelve el jugador y su token secreto (para volver a entrar).
    pub fn join(&mut self, name: &str, color: &str, character: Character, now: u64) -> CoreResult<(Player, String)> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 20 {
            return Err(CoreError::BadName);
        }
        if !player_color_ok(color) {
            return Err(CoreError::BadColor);
        }
        let color = color.to_uppercase();
        // Alguien que perdió su token (otro celular, borró datos): si su
        // nombre está desconectado, recupera su lugar.
        let reuse = self.players.iter().position(|p| !p.connected && p.name.eq_ignore_ascii_case(name));
        if self.players.iter().any(|p| p.connected && p.name.eq_ignore_ascii_case(name)) {
            return Err(CoreError::NameTaken);
        }
        let reuse_id = reuse.map(|i| self.players[i].id.clone());
        if self.players.iter().any(|p| p.connected && p.color == color && Some(&p.id) != reuse_id.as_ref()) {
            return Err(CoreError::ColorTaken);
        }
        let tok = token();
        let player = if let Some(i) = reuse {
            let p = &mut self.players[i];
            p.color = color;
            p.character = character;
            p.connected = true;
            p.removed = false;
            self.tokens.retain(|_, id| *id != p.id);
            p.clone()
        } else {
            if self.players.iter().filter(|p| !p.removed).count() >= MAX_PLAYERS {
                return Err(CoreError::RoomFull);
            }
            let p = Player { id: new_id(), name: name.to_string(), color, character, connected: true, joined_at: now, removed: false };
            self.players.push(p.clone());
            self.late_joiner(&p.id);
            p
        };
        self.tokens.insert(tok.clone(), player.id.clone());
        Ok((player, tok))
    }

    /// Vuelve a entrar con el token guardado en el celular.
    pub fn rejoin(&mut self, token: &str) -> Option<Player> {
        let id = self.tokens.get(token)?.clone();
        let p = self.players.iter_mut().find(|p| p.id == id)?;
        p.connected = true;
        Some(p.clone())
    }

    /// Cambia el color y el personaje de alguien que ya está en la sala.
    pub fn set_look(&mut self, id: &str, color: &str, character: Character) -> CoreResult<Player> {
        if !player_color_ok(color) {
            return Err(CoreError::BadColor);
        }
        let color = color.to_uppercase();
        if self.players.iter().any(|p| p.connected && p.id != id && p.color == color) {
            return Err(CoreError::ColorTaken);
        }
        let p = self.players.iter_mut().find(|p| p.id == id).ok_or(CoreError::NotJoined)?;
        p.color = color;
        p.character = character;
        Ok(p.clone())
    }

    /// Saca a alguien de la sala (desde el admin de la compu): pierde su token,
    /// sus canciones pendientes salen de la cola y, si no dejó rastro en la
    /// noche (canciones, equipos, trivia), su lugar queda libre.
    pub fn kick(&mut self, id: &str) -> CoreResult<Player> {
        let p = self.player(id).cloned().ok_or(CoreError::NotJoined)?;
        self.tokens.retain(|_, pid| pid != id);
        let current = self.current_item_id().map(str::to_string);
        self.queue.retain(|i| Some(&i.id) == current.as_ref() || !(i.singers.len() == 1 && i.singers[0] == id));
        if self.host_id.as_deref() == Some(id) {
            self.host_id = None;
        }
        if self.referenced(id) {
            // Ya dejó rastro: se esconde de la sala, pero sus resultados quedan.
            if let Some(p) = self.players.iter_mut().find(|p| p.id == id) {
                p.connected = false;
                p.removed = true;
            }
        } else {
            self.players.retain(|x| x.id != id);
        }
        Ok(p)
    }

    /// El anfitrión saca a alguien desde su celular (no a sí mismo).
    pub fn host_kick(&mut self, actor: Actor, id: &str) -> CoreResult<Player> {
        self.require_host(actor)?;
        if let Actor::Player(me) = actor {
            if me == id {
                return Err(CoreError::NotAllowed);
            }
        }
        self.kick(id)
    }

    /// ¿Aparece en algo de la noche que hay que poder seguir mostrando?
    fn referenced(&self, id: &str) -> bool {
        let in_teams = |ts: &[crate::teams::Team]| ts.iter().any(|t| t.members.iter().any(|m| m == id));
        self.history.iter().any(|h| h.singers.iter().any(|s| s == id))
            || self.queue.iter().any(|i| i.singers.iter().any(|s| s == id))
            || self.teams.as_ref().is_some_and(|g| in_teams(&g.teams))
            || self.trivia.as_ref().is_some_and(|g| in_teams(&g.teams) || in_teams(&g.roster.teams))
            || self.night_teams.as_ref().is_some_and(|ts| in_teams(ts))
    }

    /// Se fue de verdad (perdió la conexión y no volvió a tiempo): deja de contar
    /// para las votaciones y, si ya votaron todos los demás, se cierra la que va.
    /// `true` si cambió algo más que su estado.
    pub fn leave(&mut self, id: &str, now: u64) -> bool {
        self.set_connected(id, false);
        self.close_if_all_voted(now)
    }

    pub fn set_connected(&mut self, id: &str, connected: bool) {
        if let Some(p) = self.players.iter_mut().find(|p| p.id == id) {
            p.connected = connected;
        }
    }

    /// Si el anfitrión lleva rato desconectado, pasa a quien llegó primero.
    /// Devuelve el nuevo anfitrión si hubo cambio.
    pub fn reassign_host_if_gone(&mut self) -> Option<Id> {
        let host = self.host_id.as_deref()?;
        if self.player(host).is_some_and(|p| p.connected) {
            return None;
        }
        let next = self.players.iter().filter(|p| p.connected).min_by_key(|p| p.joined_at)?.id.clone();
        self.host_id = Some(next.clone());
        Some(next)
    }

    // ---------- anfitrión ----------

    /// Quien escanea el QR de anfitrión de la TV. El QR se renueva después.
    pub fn claim_host(&mut self, player_id: &str, host_token: &str) -> CoreResult<()> {
        if self.player(player_id).is_none() {
            return Err(CoreError::NotJoined);
        }
        if host_token != self.host_token {
            return Err(CoreError::BadHostToken);
        }
        self.host_id = Some(player_id.to_string());
        self.host_token = token();
        Ok(())
    }

    /// ¿Hay alguien mandando la noche ahora mismo (anfitrión conectado)?
    pub fn host_present(&self) -> bool {
        self.host_id.as_deref().and_then(|h| self.player(h)).is_some_and(|p| p.connected)
    }

    /// Tomar el control desde el celular, sin QR: solo si nadie manda (no hay
    /// anfitrión o el que había se desconectó).
    pub fn take_host(&mut self, player_id: &str) -> CoreResult<()> {
        if self.player(player_id).is_none() {
            return Err(CoreError::NotJoined);
        }
        if self.host_id.as_deref() == Some(player_id) {
            return Err(CoreError::AlreadyHost);
        }
        if self.host_present() {
            return Err(CoreError::HostPresent);
        }
        self.host_id = Some(player_id.to_string());
        Ok(())
    }

    /// Pedirle el control al anfitrión. Devuelve a quién se le pide (él decide
    /// con `transfer_host`). Si nadie manda, mejor `take_host`.
    pub fn ask_host(&self, player_id: &str) -> CoreResult<Id> {
        if self.player(player_id).is_none() {
            return Err(CoreError::NotJoined);
        }
        match self.host_id.as_deref() {
            Some(h) if h == player_id => Err(CoreError::AlreadyHost),
            Some(h) if self.host_present() => Ok(h.to_string()),
            _ => Err(CoreError::WrongPhase),
        }
    }

    pub fn transfer_host(&mut self, actor: Actor, to: &str) -> CoreResult<()> {
        self.require_host(actor)?;
        if self.player(to).is_none() {
            return Err(CoreError::PlayerNotFound);
        }
        self.host_id = Some(to.to_string());
        Ok(())
    }

    fn is_host(&self, actor: Actor) -> bool {
        match actor {
            Actor::Tv => true,
            Actor::Player(id) => self.host_id.as_deref() == Some(id),
        }
    }

    pub fn require_host(&self, actor: Actor) -> CoreResult<()> {
        if self.is_host(actor) {
            Ok(())
        } else {
            Err(CoreError::NotHost)
        }
    }

    /// Corregir el género de una canción: el anfitrión (o la TV), o quien la
    /// agregó o la canta mientras está en la cola.
    pub fn can_set_genre(&self, actor: Actor, song_id: &str) -> CoreResult<()> {
        if self.is_host(actor) {
            return Ok(());
        }
        let Actor::Player(p) = actor else { return Err(CoreError::NotAllowed) };
        let mine = self.queue.iter().any(|i| i.song.id == song_id && (i.added_by == p || i.singers.iter().any(|s| s == p)));
        if mine {
            Ok(())
        } else {
            Err(CoreError::NotAllowed)
        }
    }

    fn require_player(&self, actor: Actor) -> CoreResult<()> {
        match actor {
            Actor::Player(id) if self.player(id).is_none() => Err(CoreError::NotJoined),
            _ => Ok(()),
        }
    }

    // ---------- cola ----------

    /// Si la canción ya está en la cola (y no falló), devuelve ese turno.
    pub fn find_in_queue(&self, song_id: &str) -> Option<&QueueItem> {
        self.queue.iter().find(|i| i.song.id == song_id && !matches!(i.status, ItemStatus::Failed { .. }))
    }

    /// La misma canción en la cola aunque sea de otro video (mismo artista y título).
    pub fn find_similar(&self, song: &Song) -> Option<&QueueItem> {
        let key = crate::genre::song_key(&song.artist, &song.title);
        self.queue
            .iter()
            .filter(|i| !matches!(i.status, ItemStatus::Failed { .. }))
            .find(|i| i.song.id == song.id || crate::genre::song_key(&i.song.artist, &i.song.title) == key)
    }

    /// Agrega a la cola. `partner`: cantar a dúo con alguien desde el principio.
    pub fn add_item(&mut self, actor: Actor, song: Song, status: ItemStatus, partner: Option<&str>) -> CoreResult<Id> {
        let Actor::Player(by) = actor else { return Err(CoreError::NotJoined) };
        self.require_player(actor)?;
        let mut singers = vec![by.to_string()];
        if let Some(p) = partner {
            if p == by {
                return Err(CoreError::AlreadySinging);
            }
            if self.player(p).is_none() {
                return Err(CoreError::PlayerNotFound);
            }
            singers.push(p.to_string());
        }
        if self.teams.is_some() {
            self.teams.as_ref().map(|g| g.can_propose(by)).transpose()?;
            if partner.is_some() {
                return Err(CoreError::WrongPhase);
            }
        }
        let id = new_id();
        if let Some(g) = &mut self.teams {
            // Si otro equipo ya la propuso, queda una sola con los dos colores.
            if !g.propose(by, &id, &song)? {
                let same = g.proposals.iter().find(|p| p.song.id == song.id).map(|p| p.item_id.clone());
                return Ok(same.unwrap_or(id));
            }
        }
        let battle = self.settings.mode == GameMode::Battle;
        let roles = (0..singers.len() as u8).collect();
        self.queue.push(QueueItem {
            id: id.clone(),
            song,
            singers,
            added_by: by.to_string(),
            status,
            bumped: false,
            battle,
            roles,
            lyrics_doubt: false,
        });
        Ok(id)
    }

    /// Marca (o desmarca) la letra de esa canción como «por revisar» en todos sus turnos.
    pub fn set_lyrics_doubt(&mut self, song_id: &str, doubt: bool) {
        for it in self.queue.iter_mut().filter(|i| i.song.id == song_id) {
            it.lyrics_doubt = doubt;
        }
    }

    /// Cambia los datos de una canción en toda la cola (ej. el anfitrión corrige el género).
    pub fn update_song(&mut self, song: &Song) {
        for it in self.queue.iter_mut().filter(|i| i.song.id == song.id) {
            it.song = song.clone();
        }
    }

    /// Unirse a cantar. `role`: la voz de la canción que quiere cantar (si la
    /// canción tiene varias); sin elegir, la primera libre.
    pub fn join_duo(&mut self, player: &str, item_id: &str, role: Option<u8>) -> CoreResult<()> {
        if self.player(player).is_none() {
            return Err(CoreError::NotJoined);
        }
        let it = self.queue.iter_mut().find(|i| i.id == item_id).ok_or(CoreError::ItemNotFound)?;
        if it.singers.iter().any(|s| s == player) {
            return Err(CoreError::AlreadySinging);
        }
        if it.singers.len() >= max_singers(it) {
            return Err(CoreError::DuoFull);
        }
        fix_roles(it);
        let role = match role {
            Some(r) if (r as usize) >= max_singers(it) => return Err(CoreError::NoSuchVoice),
            Some(r) if it.roles.contains(&r) => return Err(CoreError::VoiceTaken),
            Some(r) => r,
            None => (0..).find(|r| !it.roles.contains(r)).unwrap_or(0),
        };
        it.singers.push(player.to_string());
        it.roles.push(role);
        Ok(())
    }

    /// Cambiar de voz en una canción donde ya canta. Si otra persona tenía esa
    /// voz, se la cambian (cada quien queda con una).
    pub fn set_role(&mut self, player: &str, item_id: &str, role: u8) -> CoreResult<()> {
        let it = self.queue.iter_mut().find(|i| i.id == item_id).ok_or(CoreError::ItemNotFound)?;
        let me = it.singers.iter().position(|s| s == player).ok_or(CoreError::NotAllowed)?;
        if (role as usize) >= max_singers(it) {
            return Err(CoreError::NoSuchVoice);
        }
        fix_roles(it);
        let mine = it.roles[me];
        if let Some(other) = it.roles.iter().position(|r| *r == role) {
            it.roles[other] = mine;
        }
        it.roles[me] = role;
        Ok(())
    }

    pub fn set_status(&mut self, item_id: &str, status: ItemStatus, now: u64) {
        if let Some(it) = self.queue.iter_mut().find(|i| i.id == item_id) {
            it.status = status;
        }
        self.advance(now);
    }

    /// Mismo avance para todos los turnos de esa canción que se están preparando
    /// (la misma canción puede estar dos veces: «Cantarla yo después»).
    pub fn set_status_for_song(&mut self, song_id: &str, status: ItemStatus, now: u64) {
        for it in self.queue.iter_mut().filter(|i| i.song.id == song_id && matches!(i.status, ItemStatus::Preparing { .. })) {
            it.status = status.clone();
        }
        self.advance(now);
    }

    /// ¿Ya se está preparando esta canción para otro turno?
    pub fn preparing(&self, song_id: &str) -> Option<ItemStatus> {
        self.queue.iter().find(|i| i.song.id == song_id && matches!(i.status, ItemStatus::Preparing { .. })).map(|i| i.status.clone())
    }

    pub fn set_song(&mut self, item_id: &str, song: Song) {
        if let Some(it) = self.queue.iter_mut().find(|i| i.id == item_id) {
            it.song = song;
        }
    }

    pub fn remove_item(&mut self, actor: Actor, item_id: &str, now: u64) -> CoreResult<()> {
        if self.teams.is_some() && self.current_item_id() != Some(item_id) {
            return self.withdraw_proposal(actor, item_id);
        }
        let it = self.item(item_id).ok_or(CoreError::ItemNotFound)?;
        let own = matches!(actor, Actor::Player(p) if it.added_by == p);
        if !own && !self.is_host(actor) {
            return Err(CoreError::NotAllowed);
        }
        if self.current_item_id() == Some(item_id) {
            return self.skip(Actor::Tv, now);
        }
        self.queue.retain(|i| i.id != item_id);
        Ok(())
    }

    /// Cualquiera de la sala puede ordenar la cola (alguien se fue, otro quiere
    /// cantar antes…). Lo que suena o sigue no se mueve.
    pub fn move_item(&mut self, actor: Actor, item_id: &str, to: usize) -> CoreResult<()> {
        self.require_player(actor)?;
        if self.current_item_id() == Some(item_id) {
            return Err(CoreError::NotAllowed);
        }
        let from = self.queue.iter().position(|i| i.id == item_id).ok_or(CoreError::ItemNotFound)?;
        // No se mueve lo que ya está sonando ni se pone algo delante.
        let min = usize::from(self.current_item_id().is_some());
        let to = to.clamp(min, self.queue.len() - 1);
        let it = self.queue.remove(from);
        self.queue.insert(to, it);
        Ok(())
    }

    // ---------- turnos ----------

    pub fn current_item_id(&self) -> Option<&str> {
        match &self.phase {
            Phase::UpNext { item_id, .. } | Phase::Playing { item_id, .. } => Some(item_id),
            _ => None,
        }
    }

    pub fn start_night(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        self.started = true;
        self.advance(now);
        Ok(())
    }

    /// Si no suena nada, llama al primero de la cola que esté listo.
    pub fn advance(&mut self, now: u64) {
        if self.trivia.is_some() {
            // En la trivia no se canta: la cola espera a que termine.
            return;
        }
        if self.teams.is_some() {
            // En equipos no hay cola: las rondas las arranca el anfitrión.
            self.round_over_if_done();
            return;
        }
        if !self.started || !matches!(self.phase, Phase::Lobby) {
            return;
        }
        if let Some(pos) = self.queue.iter().position(|i| i.status == ItemStatus::Ready) {
            let it = self.queue.remove(pos);
            let id = it.id.clone();
            self.queue.insert(0, it);
            self.phase = Phase::UpNext { item_id: id, deadline: now + READY_TIMEOUT_MS };
        }
    }

    /// "¡Estoy listo!" desde el celular de quien sigue.
    pub fn ready(&mut self, player: &str) -> CoreResult<()> {
        let Phase::UpNext { item_id, .. } = &self.phase else { return Err(CoreError::NotYourTurn) };
        let it = self.item(item_id).ok_or(CoreError::ItemNotFound)?;
        if !it.singers.iter().any(|s| s == player) {
            return Err(CoreError::NotYourTurn);
        }
        self.begin_playing();
        Ok(())
    }

    fn begin_playing(&mut self) {
        if let Phase::UpNext { item_id, .. } = &self.phase {
            self.phase = Phase::Playing { item_id: item_id.clone(), paused: false };
            self.current_reactions = ReactionCounts::default();
            self.voice.clear();
            self.position = None;
        }
    }

    /// «Dame un momento»: deja pasar a la siguiente canción lista (o pide 20 s
    /// más si no hay otra). Una sola vez por canción, como el plazo vencido.
    pub fn postpone(&mut self, player: &str, now: u64) -> CoreResult<()> {
        if self.teams.is_some() {
            return Err(CoreError::WrongPhase);
        }
        let pos = self.my_turn(player)?;
        if self.queue[pos].bumped {
            return Err(CoreError::AlreadyPostponed);
        }
        self.queue[pos].bumped = true;
        let next_ready = self.queue.iter().skip(pos + 1).position(|i| i.status == ItemStatus::Ready).map(|p| p + pos + 1);
        match next_ready {
            Some(np) => {
                self.queue.swap(pos, np);
                self.phase = Phase::Lobby;
                self.advance(now);
            }
            None => {
                if let Phase::UpNext { deadline, .. } = &mut self.phase {
                    *deadline = now + READY_TIMEOUT_MS;
                }
            }
        }
        Ok(())
    }

    /// «Pasar mi turno»: la canción va al final de la cola.
    pub fn pass_turn(&mut self, player: &str, now: u64) -> CoreResult<()> {
        if self.teams.is_some() {
            return Err(CoreError::WrongPhase);
        }
        let pos = self.my_turn(player)?;
        let it = self.queue.remove(pos);
        self.queue.push(it);
        self.phase = Phase::Lobby;
        // Si era la única lista, vuelve a tocarle: mejor esperar a otra.
        if self.queue.iter().filter(|i| i.status == ItemStatus::Ready).count() > 1 {
            self.advance(now);
        }
        Ok(())
    }

    /// Posición en la cola de la canción que espera «listo» de `player`.
    fn my_turn(&self, player: &str) -> CoreResult<usize> {
        let Phase::UpNext { item_id, .. } = &self.phase else { return Err(CoreError::NotYourTurn) };
        let pos = self.queue.iter().position(|i| &i.id == item_id).ok_or(CoreError::ItemNotFound)?;
        if !self.queue[pos].singers.iter().any(|s| s == player) {
            return Err(CoreError::NotYourTurn);
        }
        Ok(pos)
    }

    /// Revisa plazos vencidos. Devuelve `true` si algo cambió.
    ///
    /// Si quien sigue no responde a tiempo, baja un puesto (una sola vez) y
    /// pasa el siguiente. Si no hay nadie más listo, la canción arranca igual.
    pub fn tick(&mut self, now: u64) -> bool {
        if self.trivia_tick(now) {
            return true;
        }
        if self.tick_night(now) {
            return true;
        }
        let Phase::UpNext { item_id, deadline } = &self.phase else { return false };
        if now < *deadline {
            return false;
        }
        let id = item_id.clone();
        let Some(pos) = self.queue.iter().position(|i| i.id == id) else {
            self.phase = Phase::Lobby;
            self.advance(now);
            return true;
        };
        let next_ready = self.queue.iter().skip(pos + 1).position(|i| i.status == ItemStatus::Ready).map(|p| p + pos + 1);
        match next_ready.filter(|_| self.teams.is_none()) {
            Some(np) if !self.queue[pos].bumped => {
                self.queue[pos].bumped = true;
                self.queue.swap(pos, np);
                self.phase = Phase::Lobby;
                self.advance(now);
            }
            _ => self.begin_playing(),
        }
        true
    }

    fn can_control_playback(&self, actor: Actor) -> bool {
        if self.is_host(actor) {
            return true;
        }
        let (Actor::Player(p), Some(id)) = (actor, self.current_item_id()) else { return false };
        self.item(id).is_some_and(|i| i.singers.iter().any(|s| s == p))
    }

    pub fn set_paused(&mut self, actor: Actor, paused: bool) -> CoreResult<()> {
        if !self.can_control_playback(actor) {
            return Err(CoreError::NotAllowed);
        }
        match &mut self.phase {
            Phase::Playing { paused: p, .. } => {
                *p = paused;
                Ok(())
            }
            _ => Err(CoreError::NotPlaying),
        }
    }

    /// Salta la canción actual (sonando o esperando "listo").
    ///
    /// Los resultados y la revelación los puede «Omitir» cualquiera de la sala:
    /// es solo la pausa entre canciones, y quien sigue quizá ya quiere cantar.
    /// Los votos que ya llegaron cuentan igual.
    pub fn skip(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        let between = matches!(self.phase, Phase::Results { .. } | Phase::Reveal { .. });
        let joined = matches!(actor, Actor::Player(p) if self.player(p).is_some());
        if !(self.can_control_playback(actor) || (between && joined)) {
            return Err(CoreError::NotAllowed);
        }
        match self.phase.clone() {
            Phase::Playing { item_id, .. } => self.finish(&item_id, now, true),
            Phase::UpNext { item_id, .. } => {
                self.queue.retain(|i| i.id != item_id);
                self.phase = Phase::Lobby;
                self.advance(now);
            }
            // Saltar los resultados o una revelación: sigue la próxima canción.
            Phase::Results { .. } | Phase::Reveal { .. } => {
                self.close_votes();
                self.reveal_pending.clear();
                self.phase = Phase::Lobby;
                self.advance(now);
            }
            Phase::Lobby | Phase::Awards { .. } | Phase::Tribune => return Err(CoreError::NotPlaying),
        }
        Ok(())
    }

    /// La TV avisa que terminó el audio.
    pub fn song_ended(&mut self, item_id: &str, now: u64) {
        if matches!(&self.phase, Phase::Playing { item_id: cur, .. } if cur == item_id) {
            self.finish(item_id, now, false);
        }
    }

    // ---------- reacciones ----------

    /// Registra una reacción. Devuelve a quiénes va dirigida (quienes cantan).
    pub fn react(&mut self, player: &str, kind: ReactionKind, now: u64) -> CoreResult<Vec<Id>> {
        if self.player(player).is_none() {
            return Err(CoreError::NotJoined);
        }
        let Phase::Playing { item_id, .. } = &self.phase else { return Err(CoreError::NotPlaying) };
        let singers = self.item(item_id).map(|i| i.singers.clone()).unwrap_or_default();
        if singers.iter().any(|s| s == player) {
            return Err(CoreError::SelfReaction);
        }
        if self.last_reaction.get(player).is_some_and(|t| now < t + REACTION_COOLDOWN_MS) {
            return Err(CoreError::TooFast);
        }
        self.last_reaction.insert(player.to_string(), now);
        self.current_reactions.add(kind);
        self.stats.sent.entry(player.to_string()).or_default().add(kind);
        for s in &singers {
            self.stats.received.entry(s.clone()).or_default().add(kind);
            if kind == ReactionKind::Boo {
                *self.stats.boo_pairs.entry((player.to_string(), s.clone())).or_default() += 1;
            }
        }
        Ok(singers)
    }

    /// Calcula "Los premios de la tribuna" con todo lo de la noche.
    pub fn crowd_awards(&self) -> CrowdAwards {
        fn top(m: &HashMap<Id, ReactionCounts>, f: impl Fn(&ReactionCounts) -> u32) -> Option<(Id, u32)> {
            m.iter().map(|(id, c)| (id.clone(), f(c))).filter(|(_, n)| *n > 0).max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0)))
        }
        CrowdAwards {
            most_boo_sent: top(&self.stats.sent, |c| c.boo),
            most_fire_sent: top(&self.stats.sent, |c| c.fire),
            most_clap_sent: top(&self.stats.sent, |c| c.clap),
            most_dale_sent: top(&self.stats.sent, |c| c.dale),
            most_fire_received: top(&self.stats.received, |c| c.fire),
            most_boo_received: top(&self.stats.received, |c| c.boo),
            top_boo_pair: self.stats.boo_pairs.iter().max_by_key(|(_, n)| **n).map(|((a, b), n)| (a.clone(), b.clone(), *n)),
        }
    }
}

#[cfg(test)]
mod teams_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod trivia_tests;
