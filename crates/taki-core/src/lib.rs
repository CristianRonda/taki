//! Reglas del juego de Taki. Sin red ni disco: todo se prueba con tests.
//!
//! - [`model`]: tipos que viajan entre servidor, TV y celulares.
//! - [`protocol`]: mensajes del WebSocket.
//! - [`room`]: la sala y todas sus reglas (turnos, permisos, reacciones…).
//! - [`youtube`]: reconocer y normalizar links de YouTube.
//! - [`score`]: puntaje de voz (afinación, ritmo, combo).
//! - [`genre`]: temas por género, categorías de la noche y canciones repetidas.
//! - [`teams`]: Modo Equipos (sorteo, relevo, puntaje por ronda, filtro de voces).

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

/// Colores de jugador (tokens `player-1` … `player-6` del design system).
pub const PALETTE: [&str; 6] = ["#FF4FA3", "#3FD8FF", "#C6FF4A", "#FFB547", "#B892FF", "#FF7A59"];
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
