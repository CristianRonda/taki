//! Arreglos con un clic: corren los scripts de `scripts/install/`, que van
//! incluidos dentro del programa (no hace falta el repo para usarlos).

use crate::DoctorCtx;
use serde::Serialize;
use std::process::Stdio;
use std::time::Instant;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use ts_rs::TS;

pub struct FixScript {
    pub id: &'static str,
    pub sh: &'static str,
    pub ps1: &'static str,
}

pub const FIXES: [FixScript; 4] = [
    FixScript {
        id: "install-ytdlp",
        sh: include_str!("../../../scripts/install/install-ytdlp.sh"),
        ps1: include_str!("../../../scripts/install/install-ytdlp.ps1"),
    },
    FixScript {
        id: "install-ffmpeg",
        sh: include_str!("../../../scripts/install/install-ffmpeg.sh"),
        ps1: include_str!("../../../scripts/install/install-ffmpeg.ps1"),
    },
    FixScript {
        id: "install-whisper",
        sh: include_str!("../../../scripts/install/install-whisper.sh"),
        ps1: include_str!("../../../scripts/install/install-whisper.ps1"),
    },
    FixScript {
        id: "install-separator",
        sh: include_str!("../../../scripts/install/install-separator.sh"),
        ps1: include_str!("../../../scripts/install/install-separator.ps1"),
    },
];

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FixOutcome {
    pub id: String,
    pub ok: bool,
    pub exit_code: Option<i32>,
    pub output: Vec<String>,
    #[ts(type = "number")]
    pub ms: u64,
}

pub async fn run_fix(ctx: &DoctorCtx, id: &str) -> anyhow::Result<FixOutcome> {
    let fix = FIXES.iter().find(|f| f.id == id).ok_or_else(|| anyhow::anyhow!("no conozco el arreglo «{id}»"))?;
    ctx.paths.ensure()?;
    let dir = std::env::temp_dir().join(format!("taki-fix-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    let started = Instant::now();
    tracing::info!(target: "taki_doctor::fix", fix = id, bin_dir = %ctx.paths.bin().display(), "corriendo arreglo");

    let mut cmd = if cfg!(windows) {
        let path = dir.join(format!("{id}.ps1"));
        // BOM para que PowerShell 5 lea bien las tildes.
        std::fs::write(&path, format!("\u{feff}{}", fix.ps1))?;
        let mut c = Command::new("powershell");
        c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(path);
        c
    } else {
        let path = dir.join(format!("{id}.sh"));
        std::fs::write(&path, fix.sh)?;
        let mut c = Command::new("bash");
        c.arg(path);
        c
    };
    // Con el PATH de Taki: el instalador de la separación corre audio-separator, que
    // necesita encontrar el ffmpeg que instaló el Doctor (abierta desde el Finder no lo ve).
    let mut child = cmd
        .env("TAKI_BIN_DIR", ctx.paths.bin())
        .env("PATH", taki_media::tools::child_path(&[&ctx.paths.bin()]))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;
    let (out, err) = (child.stdout.take().expect("stdout"), child.stderr.take().expect("stderr"));
    let collect = |r: Box<dyn tokio::io::AsyncRead + Unpin + Send>, is_err: bool| {
        let id = id.to_string();
        tokio::spawn(async move {
            let mut lines = BufReader::new(r).lines();
            let mut v = vec![];
            while let Ok(Some(l)) = lines.next_line().await {
                // Las barras de progreso de curl ensucian el log.
                if l.contains('#') && l.contains('%') {
                    continue;
                }
                if is_err {
                    tracing::warn!(target: "taki_doctor::fix", fix = %id, "{l}");
                } else {
                    tracing::info!(target: "taki_doctor::fix", fix = %id, "{l}");
                }
                v.push(l);
            }
            v
        })
    };
    let (o, e) = (collect(Box::new(out), false), collect(Box::new(err), true));
    let status = tokio::time::timeout(std::time::Duration::from_secs(600), child.wait())
        .await
        .map_err(|_| anyhow::anyhow!("el arreglo tardó más de 10 minutos"))??;
    let mut output = o.await.unwrap_or_default();
    output.extend(e.await.unwrap_or_default());
    let _ = std::fs::remove_dir_all(&dir);
    let ok = status.success();
    let ms = started.elapsed().as_millis() as u64;
    if ok {
        tracing::info!(target: "taki_doctor::fix", fix = id, ms, "arreglo terminado");
    } else {
        tracing::error!(target: "taki_doctor::fix", fix = id, code = ?status.code(), ms, "el arreglo falló");
    }
    Ok(FixOutcome { id: id.into(), ok, exit_code: status.code(), output, ms })
}
