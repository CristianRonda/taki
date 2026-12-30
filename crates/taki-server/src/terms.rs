//! Términos de uso y política de privacidad: hay que aceptarlos antes de que
//! el Doctor instale algo o se abra la sala. Se guarda qué versión se aceptó y
//! cuándo; si los textos cambian (otra `VERSION`), se piden otra vez.
//!
//! Los textos viven en `docs/legal/` y se meten en el ejecutable al compilar.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::RwLock;

/// Sube esta versión cada vez que cambien los textos: obliga a aceptarlos de nuevo.
pub const VERSION: &str = "2026-12-30.1";
pub const TERMS_MD: &str = include_str!("../../../docs/legal/terminos.md");
pub const PRIVACY_MD: &str = include_str!("../../../docs/legal/privacidad.md");

/// Lo que se muestra al usuario cuando intenta algo sin aceptar.
pub const NOT_ACCEPTED: &str = "Primero acepta los términos de Taki en el Doctor";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Accepted {
    pub version: String,
    /// RFC 3339.
    pub at: String,
}

pub struct Terms {
    file: Option<PathBuf>,
    accepted: RwLock<Option<Accepted>>,
}

impl Terms {
    /// Lee la aceptación guardada en `file`. Con `file = None` (modo demo) quedan
    /// aceptados en memoria, para que las pruebas y el demo abran la sala solos.
    pub fn load(file: Option<PathBuf>) -> Self {
        let accepted = match &file {
            None => Some(Accepted { version: VERSION.into(), at: chrono::Local::now().to_rfc3339() }),
            Some(f) => match std::fs::read_to_string(f) {
                Ok(s) => serde_json::from_str(&s)
                    .inspect_err(|e| tracing::warn!(error = %e, "no pude leer la aceptación de los términos; los pido otra vez"))
                    .ok(),
                Err(_) => None,
            },
        };
        Self { file, accepted: RwLock::new(accepted) }
    }

    /// Aceptó la versión de ahora.
    pub fn ok(&self) -> bool {
        self.accepted.read().unwrap().as_ref().is_some_and(|a| a.version == VERSION)
    }

    pub fn accepted(&self) -> Option<Accepted> {
        self.accepted.read().unwrap().clone()
    }

    /// Acepta `version`; tiene que ser la de ahora (los textos que se leyeron).
    pub fn accept(&self, version: &str) -> anyhow::Result<Accepted> {
        anyhow::ensure!(version == VERSION, "los términos cambiaron mientras los leías ({version} → {VERSION})");
        let a = Accepted { version: VERSION.into(), at: chrono::Local::now().to_rfc3339() };
        if let Some(f) = &self.file {
            if let Some(dir) = f.parent() {
                std::fs::create_dir_all(dir)?;
            }
            std::fs::write(f, serde_json::to_string_pretty(&a)?)?;
        }
        *self.accepted.write().unwrap() = Some(a.clone());
        tracing::info!(version = VERSION, "términos aceptados");
        Ok(a)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sin_aceptar_no_hay_permiso_y_al_aceptar_queda_guardado() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("terms.json");
        let t = Terms::load(Some(f.clone()));
        assert!(!t.ok());
        assert!(t.accept("1999-01-01").is_err(), "una versión vieja no vale");
        assert!(!t.ok());
        t.accept(VERSION).unwrap();
        assert!(t.ok());
        assert!(Terms::load(Some(f)).ok(), "al reabrir Taki sigue aceptado");
    }

    #[test]
    fn una_version_nueva_los_pide_otra_vez() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("terms.json");
        std::fs::write(&f, r#"{"version":"2020-01-01","at":"2020-01-01T00:00:00Z"}"#).unwrap();
        assert!(!Terms::load(Some(f)).ok());
    }

    #[test]
    fn el_demo_los_trae_aceptados() {
        assert!(Terms::load(None).ok());
    }

    #[test]
    fn los_textos_avisan_del_registro_obligatorio() {
        assert!(TERMS_MD.contains(VERSION) && PRIVACY_MD.contains(VERSION), "la versión de los textos y la del código deben coincidir");
        assert!(TERMS_MD.contains("PostHog") && TERMS_MD.contains("no se puede apagar"));
    }

    // Los textos son públicos (el repo es abierto): el contacto es la dirección de Taki,
    // nunca un correo personal.
    #[test]
    fn los_textos_usan_el_contacto_publico_de_taki() {
        for md in [TERMS_MD, PRIVACY_MD] {
            assert!(md.contains("taki@de-ley.com"));
            assert!(!md.contains("@gmail.com"), "los textos legales no deben llevar un correo personal");
        }
    }
}
