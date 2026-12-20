//! Mensajes del WebSocket `/ws`. Se exportan a TypeScript con `ts-rs`.

use crate::model::*;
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
        gender: Gender,
    },
    ClaimHost {
        host_token: String,
    },
    AddSong {
        url: String,
    },
    AddFromLibrary {
        song_id: String,
    },
    JoinDuo {
        item_id: Id,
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
    Pause,
    Resume,
    Skip,
    SongEnded {
        item_id: Id,
    },
    React {
        kind: ReactionKind,
    },
    TransferHost {
        to: Id,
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
    /// La canción ya está en la cola: el celular ofrece cantarla a dúo.
    Duplicate {
        item_id: Id,
        title: String,
        singers: Vec<String>,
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
