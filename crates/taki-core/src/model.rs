use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub type Id = String;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Gender {
    F,
    M,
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
    pub gender: Gender,
    pub connected: bool,
    #[ts(type = "number")]
    pub joined_at: u64,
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
    /// Ya bajó un puesto por no responder a tiempo.
    pub bumped: bool,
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
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlayedSong {
    pub song: Song,
    pub singers: Vec<Id>,
    pub reactions: ReactionCounts,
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
    /// Hora del servidor (ms) para calcular cuentas regresivas sin desfase.
    #[ts(type = "number")]
    pub server_now: u64,
}
