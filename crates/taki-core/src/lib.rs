//! Reglas del juego de Taki. Sin red ni disco: todo se prueba con tests.
//!
//! - [`model`]: tipos que viajan entre servidor, TV y celulares.
//! - [`protocol`]: mensajes del WebSocket.
//! - [`room`]: la sala y todas sus reglas (turnos, permisos, reacciones…).
//! - [`youtube`]: reconocer y normalizar links de YouTube.

pub mod model;
pub mod protocol;
pub mod room;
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
