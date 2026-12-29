//! Reglas del juego de Taki. Sin red ni disco: todo se prueba con tests.
//!
//! - [`model`]: tipos que viajan entre servidor, TV y celulares.
//! - [`protocol`]: mensajes del WebSocket.
//! - [`room`]: la sala y todas sus reglas (turnos, permisos, reacciones…).
//! - [`youtube`]: reconocer y normalizar links de YouTube.
//! - [`score`]: puntaje de voz (afinación, ritmo, combo).
//! - [`genre`]: temas por género, categorías de la noche y canciones repetidas.
//! - [`teams`]: Modo Equipos (sorteo, relevo, puntaje por ronda, filtro de voces).

pub mod ai;
pub mod ai_json;
pub mod extract;
pub mod genre;
pub mod model;
pub mod protocol;
pub mod room;
pub mod score;
pub mod sync;
pub mod teams;
pub mod trivia;
pub mod youtube;

pub use model::*;
pub use room::{CoreError, Room};

/// Colores de jugador sugeridos (tokens `player-1` … `player-12` del design
/// system). También vale cualquier otro color vivo: ver [`player_color_ok`].
pub const PALETTE: [&str; 12] =
    ["#FF4FA3", "#3FD8FF", "#C6FF4A", "#FFB547", "#B892FF", "#FF7A59", "#2EE6B8", "#FFE45C", "#5C8CFF", "#FF4D5E", "#E35CFF", "#5CFF8A"];

/// ¿Sirve como color de jugador? `#RRGGBB` con luz suficiente para verse sobre
/// el fondo oscuro (el selector del celular solo ofrece colores vivos).
pub fn player_color_ok(c: &str) -> bool {
    let Some(hex) = c.strip_prefix('#') else { return false };
    if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return false;
    }
    let Ok(n) = u32::from_str_radix(hex, 16) else { return false };
    let (r, g, b) = ((n >> 16) & 255, (n >> 8) & 255, n & 255);
    (299 * r + 587 * g + 114 * b) / 1000 >= 90
}
pub const MAX_PLAYERS: usize = 12;
/// Tiempo que tiene quien sigue para decir "¡Estoy listo!".
pub const READY_TIMEOUT_MS: u64 = 20_000;
/// Mínimo entre dos reacciones de la misma persona.
pub const REACTION_COOLDOWN_MS: u64 = 1_000;
/// Se puede votar hasta 10 s después de que termina la canción.
pub const VOTE_GRACE_MS: u64 = 10_000;
/// Cuánto se ven los resultados después de cerrar la votación.
pub const RESULTS_MS: u64 = 10_000;
/// Un voto revelado cada 3 s.
pub const REVEAL_STEP_MS: u64 = 3_000;
/// Tiempo para votar cada categoría de Los Premios.
pub const AWARD_VOTE_MS: u64 = 25_000;
/// Cuánto se muestra el ganador de cada categoría.
pub const AWARD_WINNER_MS: u64 = 8_000;
