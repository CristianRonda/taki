//! La sala: jugadores, anfitrión, cola, turnos, permisos y reacciones.
//!
//! Todas las funciones reciben `now` (ms) para que el tiempo se pueda simular
//! en los tests. El servidor guarda una `Room` por sala y, tras cada cambio,
//! manda `view()` a todos.

use crate::model::*;
use crate::{MAX_PLAYERS, PALETTE, REACTION_COOLDOWN_MS, READY_TIMEOUT_MS};
use rand::Rng;
use std::collections::HashMap;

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
    #[error("Esa canción ya no está en la cola")]
    ItemNotFound,
    #[error("Ese jugador no está en la sala")]
    PlayerNotFound,
    #[error("Ya hay dos personas cantando esa canción")]
    DuoFull,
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
            Self::ItemNotFound => "item_not_found",
            Self::PlayerNotFound => "player_not_found",
            Self::DuoFull => "duo_full",
            Self::AlreadySinging => "already_singing",
            Self::TooFast => "too_fast",
            Self::SelfReaction => "self_reaction",
            Self::NotPlaying => "not_playing",
            Self::NotYourTurn => "not_your_turn",
        }
    }
}

pub type CoreResult<T> = Result<T, CoreError>;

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
            server_now: now,
        }
    }

    // ---------- jugadores ----------

    /// Entra a la sala. Devuelve el jugador y su token secreto (para volver a entrar).
    pub fn join(&mut self, name: &str, color: &str, gender: Gender, now: u64) -> CoreResult<(Player, String)> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 20 {
            return Err(CoreError::BadName);
        }
        if !PALETTE.iter().any(|c| c.eq_ignore_ascii_case(color)) {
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
            p.gender = gender;
            p.connected = true;
            self.tokens.retain(|_, id| *id != p.id);
            p.clone()
        } else {
            if self.players.len() >= MAX_PLAYERS {
                return Err(CoreError::RoomFull);
            }
            let p = Player { id: new_id(), name: name.to_string(), color, gender, connected: true, joined_at: now };
            self.players.push(p.clone());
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

    fn require_host(&self, actor: Actor) -> CoreResult<()> {
        if self.is_host(actor) {
            Ok(())
        } else {
            Err(CoreError::NotHost)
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

    pub fn add_item(&mut self, actor: Actor, song: Song, status: ItemStatus) -> CoreResult<Id> {
        let Actor::Player(by) = actor else { return Err(CoreError::NotJoined) };
        self.require_player(actor)?;
        let id = new_id();
        self.queue.push(QueueItem { id: id.clone(), song, singers: vec![by.to_string()], added_by: by.to_string(), status, bumped: false });
        Ok(id)
    }

    pub fn join_duo(&mut self, player: &str, item_id: &str) -> CoreResult<()> {
        if self.player(player).is_none() {
            return Err(CoreError::NotJoined);
        }
        let it = self.queue.iter_mut().find(|i| i.id == item_id).ok_or(CoreError::ItemNotFound)?;
        if it.singers.iter().any(|s| s == player) {
            return Err(CoreError::AlreadySinging);
        }
        if it.singers.len() >= 2 {
            return Err(CoreError::DuoFull);
        }
        it.singers.push(player.to_string());
        Ok(())
    }

    pub fn set_status(&mut self, item_id: &str, status: ItemStatus, now: u64) {
        if let Some(it) = self.queue.iter_mut().find(|i| i.id == item_id) {
            it.status = status;
        }
        self.advance(now);
    }

    pub fn set_song(&mut self, item_id: &str, song: Song) {
        if let Some(it) = self.queue.iter_mut().find(|i| i.id == item_id) {
            it.song = song;
        }
    }

    pub fn remove_item(&mut self, actor: Actor, item_id: &str, now: u64) -> CoreResult<()> {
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

    pub fn move_item(&mut self, actor: Actor, item_id: &str, to: usize) -> CoreResult<()> {
        self.require_host(actor)?;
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
            Phase::Lobby => None,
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
        }
    }

    /// Revisa plazos vencidos. Devuelve `true` si algo cambió.
    ///
    /// Si quien sigue no responde a tiempo, baja un puesto (una sola vez) y
    /// pasa el siguiente. Si no hay nadie más listo, la canción arranca igual.
    pub fn tick(&mut self, now: u64) -> bool {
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
        match next_ready {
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
    pub fn skip(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        if !self.can_control_playback(actor) {
            return Err(CoreError::NotAllowed);
        }
        match self.phase.clone() {
            Phase::Playing { item_id, .. } => self.finish(&item_id, now),
            Phase::UpNext { item_id, .. } => {
                self.queue.retain(|i| i.id != item_id);
                self.phase = Phase::Lobby;
                self.advance(now);
            }
            Phase::Lobby => return Err(CoreError::NotPlaying),
        }
        Ok(())
    }

    /// La TV avisa que terminó el audio.
    pub fn song_ended(&mut self, item_id: &str, now: u64) {
        if matches!(&self.phase, Phase::Playing { item_id: cur, .. } if cur == item_id) {
            self.finish(item_id, now);
        }
    }

    fn finish(&mut self, item_id: &str, now: u64) {
        if let Some(pos) = self.queue.iter().position(|i| i.id == item_id) {
            let it = self.queue.remove(pos);
            self.history.push(PlayedSong { song: it.song, singers: it.singers, reactions: std::mem::take(&mut self.current_reactions) });
        }
        self.phase = Phase::Lobby;
        self.advance(now);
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
mod tests;
