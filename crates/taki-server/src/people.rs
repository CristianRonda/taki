//! Las personas, desde el admin de la compu: quiénes recuerda Taki (para
//! olvidarlas) y quiénes están ahora en la sala (para sacarlas).

use crate::state::{AppState, Audience};
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use std::sync::Arc;
use taki_core::protocol::ServerMsg;

type St = State<Arc<AppState>>;

fn err(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}

/// Las recordadas y las que están en la sala ahora.
pub async fn list(State(st): St) -> Response {
    let known = match st.library.all_players() {
        Ok(k) => k,
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "no se pudo leer la lista de personas");
            return err(StatusCode::INTERNAL_SERVER_ERROR, "No se pudo leer la lista de personas");
        }
    };
    let room = st.room().view(crate::state::now_ms());
    let here: Vec<_> = room
        .players
        .iter()
        .map(|p| {
            json!({
                "id": p.id, "name": p.name, "color": p.color, "character": p.character,
                "connected": p.connected, "host": room.host_id.as_deref() == Some(p.id.as_str()),
            })
        })
        .collect();
    Json(json!({ "known": known, "room": here, "code": room.code })).into_response()
}

/// Olvida a alguien (deja de sugerirse su nombre y se borra su historial).
pub async fn forget(State(st): St, Path(key): Path<String>) -> Response {
    match st.library.forget_player(&key) {
        Ok(true) => {
            tracing::info!(key, "persona olvidada");
            Json(json!({ "deleted": key })).into_response()
        }
        Ok(false) => err(StatusCode::NOT_FOUND, "Esa persona ya no estaba"),
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), key, "no se pudo olvidar a la persona");
            err(StatusCode::INTERNAL_SERVER_ERROR, "No se pudo borrar a esa persona")
        }
    }
}

/// Saca a alguien de la sala: su celular vuelve a la pantalla de entrar.
pub async fn kick(State(st): St, Path(id): Path<String>) -> Response {
    let res = st.room().kick(&id);
    match res {
        Ok(p) => {
            tracing::info!(player = %p.name, "sacado de la sala desde el admin");
            st.send(Audience::Kick(id), &ServerMsg::Kicked);
            st.broadcast_room();
            Json(json!({ "kicked": p.name })).into_response()
        }
        Err(_) => err(StatusCode::NOT_FOUND, "Esa persona ya no está en la sala"),
    }
}
