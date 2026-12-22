//! «Censo» de la compu antes de cada paso pesado de la carga de canciones.
//!
//! Lo que más pesa es separar la voz con la IA (GPU y 4–5 GB de RAM). Dos a la
//! vez en una compu de 16 GB la hacen usar disco virtual y todo va más lento,
//! así que eso sigue de una en una. Lo que sí se adelanta es **bajar** las
//! siguientes (solo usa internet). Y antes de cada canción se mira cómo está la
//! compu: si alguien está cantando o le falta memoria, la carga espera para que
//! la noche de karaoke no se trabe.

use std::time::Duration;

/// Cómo está la compu ahora.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Census {
    /// Memoria que el sistema puede dar sin apretar a nadie (MB).
    pub avail_mb: u64,
    /// Disco virtual (swap) usado, 0–100. 0 si no hay.
    pub swap_pct: u8,
    /// Carga del procesador por núcleo (1,0 = todos ocupados).
    pub load: f32,
}

/// Por qué la carga está esperando.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wait {
    /// Alguien está cantando: la IA esperaría por la misma compu que suena.
    Singing,
    /// Poca memoria libre o el procesador lleno.
    Busy,
}

impl Wait {
    pub fn as_str(self) -> &'static str {
        match self {
            Wait::Singing => "singing",
            Wait::Busy => "busy",
        }
    }
}

/// Lo que necesita la separación con IA para no mandar todo al disco virtual.
const HEAVY_MB: u64 = 1_200;
/// Con menos que esto se espera aunque no haya disco virtual.
const CRITICAL_MB: u64 = 500;
/// Cuánto esperar como mucho a que se desocupe (después sigue igual, más lento,
/// para que la carga nunca se quede parada para siempre).
pub const BUSY_MAX: Duration = Duration::from_secs(180);
/// Cada cuánto se vuelve a mirar mientras espera.
pub const RECHECK: Duration = Duration::from_secs(5);

/// ¿Se puede arrancar ya la siguiente canción?
pub fn heavy(c: &Census, singing: bool) -> Option<Wait> {
    if singing {
        return Some(Wait::Singing);
    }
    let tight = c.avail_mb < CRITICAL_MB || (c.avail_mb < HEAVY_MB && c.swap_pct >= 80) || c.load >= 1.5;
    tight.then_some(Wait::Busy)
}

/// Cuántas canciones bajar por adelantado. Bajar casi no usa memoria, pero cada
/// una ocupa disco y conexión: con la compu apretada, solo la siguiente.
pub fn ahead(c: &Census, singing: bool) -> usize {
    if singing || c.avail_mb < HEAVY_MB {
        1
    } else if c.avail_mb >= 3_000 && c.swap_pct < 50 {
        3
    } else {
        2
    }
}

/// Mide la compu ahora (memoria, disco virtual y carga del procesador).
pub fn now() -> Census {
    use sysinfo::{MemoryRefreshKind, RefreshKind, System};
    let sys = System::new_with_specifics(RefreshKind::nothing().with_memory(MemoryRefreshKind::everything()));
    let mb = |b: u64| b / (1024 * 1024);
    let swap_pct = if sys.total_swap() > 0 { (sys.used_swap() * 100 / sys.total_swap()).min(100) as u8 } else { 0 };
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1) as f32;
    let load = (System::load_average().one as f32 / cores).max(0.0);
    Census { avail_mb: mb(sys.available_memory()), swap_pct, load }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOMY: Census = Census { avail_mb: 6_000, swap_pct: 10, load: 0.4 };

    #[test]
    fn waits_while_someone_sings() {
        assert_eq!(heavy(&ROOMY, true), Some(Wait::Singing));
        assert_eq!(heavy(&ROOMY, false), None);
    }

    #[test]
    fn waits_when_memory_is_tight() {
        // Lo que se midió en la compu del usuario: ~150 MB libres y el disco virtual casi lleno.
        let full = Census { avail_mb: 150, swap_pct: 87, load: 0.4 };
        assert_eq!(heavy(&full, false), Some(Wait::Busy));
        // Poca memoria pero sin disco virtual lleno: todavía alcanza.
        assert_eq!(heavy(&Census { avail_mb: 900, swap_pct: 20, ..ROOMY }, false), None);
        assert_eq!(heavy(&Census { avail_mb: 900, swap_pct: 85, ..ROOMY }, false), Some(Wait::Busy));
        assert_eq!(heavy(&Census { load: 2.0, ..ROOMY }, false), Some(Wait::Busy));
    }

    #[test]
    fn downloads_more_ahead_with_room() {
        assert_eq!(ahead(&ROOMY, false), 3);
        assert_eq!(ahead(&Census { avail_mb: 2_000, ..ROOMY }, false), 2);
        assert_eq!(ahead(&Census { avail_mb: 400, ..ROOMY }, false), 1);
        assert_eq!(ahead(&ROOMY, true), 1);
    }

    #[test]
    fn measures_something() {
        // Con la compu llena la memoria libre puede ser 0: solo que sea creíble.
        let c = now();
        let total_mb =
            sysinfo::System::new_with_specifics(sysinfo::RefreshKind::nothing().with_memory(sysinfo::MemoryRefreshKind::everything()))
                .total_memory()
                / (1024 * 1024);
        assert!(total_mb > 0 && c.avail_mb <= total_mb);
        assert!(c.swap_pct <= 100);
    }
}
