use crate::buffer::{level_rank, LogQuery};
use crate::system::system_info;
use std::fmt::Write as _;

/// Información extra que el servidor agrega al reporte (doctor, sala, red…).
#[derive(Debug, Default, Clone)]
pub struct ReportContext {
    pub sections: Vec<(String, String)>,
}

/// Reporte en Markdown, pensado para copiar y pegar en un chat o un issue.
pub fn report(ctx: &ReportContext, max_lines: usize) -> String {
    let sys = system_info();
    let meta = crate::meta();
    let buf = crate::buffer();
    let mut s = String::new();
    let now = chrono::Local::now();
    let _ = writeln!(s, "# Reporte de Taki");
    let _ = writeln!(s, "Generado: {}", now.format("%Y-%m-%d %H:%M:%S %:z"));
    if let Some(m) = meta {
        let up = (now - m.started_at).num_seconds();
        let _ = writeln!(s, "App: v{} ({}, commit {}) · abierta hace {}", m.app_version, m.build_profile, m.git_commit, fmt_dur(up));
        let _ = writeln!(s, "Carpeta de logs: {}", m.log_dir.display());
    }
    let _ = writeln!(s, "\n## Sistema");
    let _ = writeln!(s, "- SO: {} {} (kernel {}) · {}", sys.os_name, sys.os_version, sys.kernel, sys.arch);
    let _ = writeln!(
        s,
        "- CPU: {} · {} núcleos · uso {:.0}% (Taki {:.0}%)",
        sys.cpu_brand, sys.cpu_cores, sys.cpu_usage_pct, sys.process_cpu_pct
    );
    let _ = writeln!(s, "- RAM: {} / {} MB usados (Taki {} MB)", sys.memory_used_mb, sys.memory_total_mb, sys.process_memory_mb);
    let _ = writeln!(s, "- Idioma: {} · Zona horaria: {} · Hora local: {}", sys.locale, sys.timezone, sys.local_time);
    for d in sys.disks.iter().filter(|d| d.total_gb >= 1.0) {
        let _ = writeln!(s, "- Disco {}: {:.1} GB libres de {:.1} GB", d.mount, d.free_gb, d.total_gb);
    }
    for (title, body) in &ctx.sections {
        let _ = writeln!(s, "\n## {title}\n{body}");
    }
    let counts = buf.counts();
    let _ = writeln!(
        s,
        "\n## Resumen de logs\nERROR {} · WARN {} · INFO {} · DEBUG {}",
        counts.get("ERROR").unwrap_or(&0),
        counts.get("WARN").unwrap_or(&0),
        counts.get("INFO").unwrap_or(&0),
        counts.get("DEBUG").unwrap_or(&0)
    );
    let problems: Vec<_> = buf
        .query(&LogQuery { level: Some("warn".into()), limit: Some(50), ..Default::default() })
        .into_iter()
        .filter(|e| level_rank(&e.level) >= 3)
        .collect();
    if !problems.is_empty() {
        let _ = writeln!(s, "\n## Errores y advertencias recientes");
        s.push_str("```\n");
        for e in &problems {
            s.push_str(&line(e));
        }
        s.push_str("```\n");
    }
    let _ = writeln!(s, "\n## Últimos {max_lines} logs");
    s.push_str("```\n");
    for e in buf.query(&LogQuery { limit: Some(max_lines), ..Default::default() }) {
        s.push_str(&line(&e));
    }
    s.push_str("```\n");
    s
}

fn line(e: &crate::LogEntry) -> String {
    let mut l = format!("{} {:<5} [{}] {}: {}", e.ts, e.level, e.source, e.target, e.message);
    for (k, v) in &e.fields {
        let v = if v.len() > 1500 { format!("{}…", &v[..v.char_indices().nth(1500).map(|c| c.0).unwrap_or(v.len())]) } else { v.clone() };
        let _ = write!(l, " {k}={v}");
    }
    l.push('\n');
    l
}

fn fmt_dur(s: i64) -> String {
    let (h, m, sec) = (s / 3600, (s % 3600) / 60, s % 60);
    if h > 0 {
        format!("{h} h {m} min")
    } else if m > 0 {
        format!("{m} min {sec} s")
    } else {
        format!("{sec} s")
    }
}
