//! Abrir una página en el navegador de esta compu. Lo pide la app de escritorio
//! («Abrir en el navegador») para que la TV corra en Chrome, Safari o Edge, con
//! pantalla completa y sin la ventana de Taki.

use anyhow::{bail, Context};
use std::process::Command;

/// El programa del sistema que abre un link con el navegador de siempre.
fn opener(url: &str) -> Command {
    if cfg!(target_os = "macos") {
        let mut c = Command::new("open");
        c.arg(url);
        c
    } else if cfg!(windows) {
        // `start` es de cmd; el "" vacío es el título de la ventana (si no, toma el link).
        let mut c = Command::new("cmd");
        c.args(["/C", "start", "", url]);
        // Sin esto se asoma una ventana negra de consola un instante.
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        c
    } else {
        let mut c = Command::new("xdg-open");
        c.arg(url);
        c
    }
}

/// Abre `url` en el navegador. Solo links de esta misma compu: nadie de la red puede
/// hacer que la compu abra una página de afuera.
pub fn open_in_browser(url: &str) -> anyhow::Result<()> {
    if !is_local(url) {
        bail!("solo se abren páginas de Taki en esta compu: {url}");
    }
    let mut c = opener(url);
    // No espera: el navegador sigue abierto después.
    c.spawn().with_context(|| format!("no se pudo abrir el navegador con {url}"))?;
    tracing::info!(url, "abrí la TV en el navegador");
    Ok(())
}

fn is_local(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://localhost:").or_else(|| url.strip_prefix("http://127.0.0.1:")) else {
        return false;
    };
    let (port, path) = rest.split_once('/').unwrap_or((rest, ""));
    !port.is_empty()
        && port.bytes().all(|b| b.is_ascii_digit())
        && path.bytes().all(|b| b.is_ascii_alphanumeric() || b"/-_?=&".contains(&b))
}

#[cfg(test)]
mod tests {
    use super::is_local;

    #[test]
    fn only_taki_on_this_computer() {
        assert!(is_local("http://localhost:7777/tv"));
        assert!(is_local("http://127.0.0.1:7777/tv"));
        assert!(!is_local("https://example.com/tv"));
        assert!(!is_local("http://localhost.example.com:7777/tv"));
        assert!(!is_local("http://localhost:7777/tv\" & calc"));
        assert!(!is_local("file:///etc/passwd"));
    }
}
