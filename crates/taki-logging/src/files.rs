//! Leer los logs desde el disco, para cuando el servidor no está abierto
//! (`taki report` sin servidor).

use std::path::{Path, PathBuf};

fn newest(dir: &Path, prefix: &str) -> Option<PathBuf> {
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with(prefix))
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
        .map(|e| e.path())
}

/// Convierte una línea JSON del archivo de log en texto legible.
pub fn format_json_line(line: &str) -> String {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { return line.to_string() };
    let mut fields = String::new();
    let mut msg = String::new();
    if let Some(obj) = v.get("fields").and_then(|f| f.as_object()) {
        for (k, val) in obj {
            let s = val.as_str().map(str::to_string).unwrap_or_else(|| val.to_string());
            if k == "message" {
                msg = s;
            } else {
                fields += &format!(" {k}={s}");
            }
        }
    }
    let get = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("");
    format!("{} {:<5} {}: {msg}{fields}", get("timestamp"), get("level"), get("target"))
}

/// Últimas `n` líneas del log más reciente y el último crash, si hay.
pub fn tail_from_disk(dir: &Path, n: usize) -> String {
    let mut out = String::new();
    match newest(dir, "taki.log") {
        Some(f) => {
            let text = std::fs::read_to_string(&f).unwrap_or_default();
            let lines: Vec<&str> = text.lines().collect();
            out += &format!("\n## Últimos {} logs (archivo {})\n```\n", n.min(lines.len()), f.display());
            for l in &lines[lines.len().saturating_sub(n)..] {
                out += &format_json_line(l);
                out.push('\n');
            }
            out += "```\n";
        }
        None => out += &format!("\n(No hay archivos de log en {})\n", dir.display()),
    }
    if let Some(c) = newest(dir, "crash-") {
        out += &format!("\n## Último crash ({})\n```\n{}\n```\n", c.display(), std::fs::read_to_string(&c).unwrap_or_default());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_json_lines_and_reads_newest_file() {
        let l = r#"{"timestamp":"2026-01-01T00:00:00Z","level":"ERROR","target":"taki_server","fields":{"message":"falló","port":7777}}"#;
        assert_eq!(format_json_line(l), "2026-01-01T00:00:00Z ERROR taki_server: falló port=7777");
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("taki.log.2026-01-01"), format!("{l}\n{l}\n")).unwrap();
        let t = tail_from_disk(d.path(), 1);
        assert!(t.contains("Últimos 1 logs") && t.contains("falló port=7777"));
    }
}
