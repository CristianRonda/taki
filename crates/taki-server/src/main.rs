//! `taki` — servidor de karaoke y Doctor desde la consola.
//!
//! ```text
//! taki                    # abre el servidor (igual que `taki serve`)
//! taki serve --demo       # canciones de prueba, sin internet
//! taki doctor             # revisa que todo esté listo
//! taki doctor --fix-all   # instala lo que falte
//! taki report             # imprime el reporte de debug
//! taki mcp                # servidor MCP por stdio para agentes (Claude, Codex…)
//! ```

use clap::{Parser, Subcommand};
use taki_media::Paths;
use taki_server::{find_web_dir, Config};

#[derive(Parser)]
#[command(name = "taki", version, about = "Taki — karaoke para la casa")]
struct Cli {
    #[command(subcommand)]
    cmd: Option<Cmd>,
}

#[derive(Subcommand)]
enum Cmd {
    /// Abre el servidor de la sala.
    Serve {
        #[arg(long, env = "TAKI_PORT", default_value_t = 7777)]
        port: u16,
        /// Canciones inventadas, sin internet ni yt-dlp.
        #[arg(long, env = "TAKI_DEMO", value_parser = clap::builder::FalseyValueParser::new())]
        demo: bool,
        /// No actualizar yt-dlp solo al arrancar.
        #[arg(long)]
        no_auto_update: bool,
    },
    /// Revisa la compu y (opcional) arregla lo que falte.
    Doctor {
        /// Corre un arreglo puntual (ej. install-ytdlp).
        #[arg(long)]
        fix: Option<String>,
        /// Corre todos los arreglos necesarios.
        #[arg(long)]
        fix_all: bool,
        /// Salida en JSON.
        #[arg(long)]
        json: bool,
        /// Acepta los términos de uso y la política de privacidad (docs/legal/).
        #[arg(long)]
        accept_terms: bool,
        #[arg(long, env = "TAKI_DEMO", value_parser = clap::builder::FalseyValueParser::new())]
        demo: bool,
        #[arg(long, env = "TAKI_PORT", default_value_t = 7777)]
        port: u16,
    },
    /// Imprime el reporte de debug (sistema + logs) para mandarlo.
    Report {
        #[arg(long, env = "TAKI_PORT", default_value_t = 7777)]
        port: u16,
    },
    /// Servidor MCP por stdio: un agente (Claude, Codex, OpenCode…) maneja la
    /// biblioteca del Taki que está abierto en esta compu.
    Mcp {
        #[arg(long, env = "TAKI_PORT", default_value_t = 7777)]
        port: u16,
    },
}

fn init_logs(paths: &Paths) -> anyhow::Result<taki_logging::LogGuard> {
    paths.ensure()?;
    taki_logging::init(taki_logging::LogConfig {
        log_dir: paths.logs(),
        app_version: taki_server::VERSION.into(),
        git_commit: taki_server::GIT_COMMIT.into(),
        filter: None,
        keep_days: 14,
        buffer_capacity: 5000,
    })
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    let paths = Paths::from_env();
    match cli.cmd.unwrap_or(Cmd::Serve {
        port: 7777,
        demo: std::env::var("TAKI_DEMO").is_ok_and(|v| v == "1" || v == "true"),
        no_auto_update: false,
    }) {
        Cmd::Serve { port, demo, no_auto_update } => {
            let _g = init_logs(&paths)?;
            let cfg = Config { port, demo, paths, web_dir: find_web_dir(), auto_update: !no_auto_update };
            let running =
                taki_server::start(cfg).await.inspect_err(|e| tracing::error!(error = %format!("{e:#}"), "no se pudo arrancar"))?;
            let info = running.state.info();
            println!("\n  🎤 Taki v{} listo\n", taki_server::VERSION);
            println!("  TV (esta compu):   http://localhost:{}/tv", running.addr.port());
            println!("  Celulares:         {}", info.join_url);
            println!("  Debug / logs:      http://localhost:{}/debug\n", running.addr.port());
            tokio::select! {
                _ = running.task => {}
                _ = tokio::signal::ctrl_c() => tracing::info!("cerrando Taki (Ctrl+C)"),
            }
            Ok(())
        }
        Cmd::Doctor { fix, fix_all, json, demo, port, accept_terms } => {
            taki_logging::init_for_tests();
            let terms = taki_server::terms::Terms::load((!demo).then(|| paths.data.join("terms.json")));
            if accept_terms {
                terms.accept(taki_server::terms::VERSION)?;
                eprintln!("✓ Términos de Taki aceptados (versión {}).", taki_server::terms::VERSION);
            }
            if (fix.is_some() || fix_all) && !terms.ok() {
                eprintln!(
                    "Para instalar algo primero acepta los términos de Taki y su política de privacidad\n\
                     (docs/legal/terminos.md y docs/legal/privacidad.md, o en el Doctor de la TV).\n\
                     Incluyen el registro de uso y de errores con PostHog. Para aceptarlos aquí: taki doctor --accept-terms --fix-all"
                );
                std::process::exit(2);
            }
            let http = reqwest::Client::builder().user_agent("Taki-Doctor").build()?;
            let ctx = taki_doctor::DoctorCtx { paths, http, demo, port, https_port: None, server_running: false };
            let mut fixes = vec![];
            if let Some(id) = fix {
                fixes.push(id);
            }
            if fix_all {
                let r = taki_doctor::run_all(&ctx).await;
                fixes.extend(
                    r.checks
                        .iter()
                        .filter(|c| matches!(c.status, taki_doctor::Status::Warn | taki_doctor::Status::Error))
                        .filter_map(|c| c.fix.as_ref().map(|f| f.id.clone())),
                );
            }
            for id in fixes {
                eprintln!("→ Corriendo arreglo {id}…");
                let o = taki_doctor::run_fix(&ctx, &id).await?;
                for l in &o.output {
                    eprintln!("   {l}");
                }
                eprintln!("{} {id}", if o.ok { "✓" } else { "✗ falló" });
            }
            let r = taki_doctor::run_all(&ctx).await;
            if json {
                println!("{}", serde_json::to_string_pretty(&r)?);
            } else {
                print!("{}", taki_doctor::render_table(&r));
            }
            std::process::exit(if r.ready { 0 } else { 1 });
        }
        Cmd::Mcp { port } => {
            // Sin logs de consola: stdout es del protocolo.
            taki_server::mcp::serve_stdio(taki_server::mcp::Http::new(port)?).await
        }
        Cmd::Report { port } => {
            // Si el servidor está abierto, trae su reporte (tiene los logs en memoria).
            let url = format!("http://localhost:{port}/api/debug/report");
            let http = reqwest::Client::builder().timeout(std::time::Duration::from_secs(5)).build()?;
            match http.get(&url).send().await {
                Ok(r) if r.status().is_success() => print!("{}", r.text().await?),
                _ => {
                    // Servidor cerrado o colgado: sistema + logs leídos del disco.
                    taki_logging::init_for_tests();
                    eprintln!("(Taki no responde en el puerto {port}: reporte con los logs del disco, carpeta {})", paths.logs().display());
                    let mut ctx = taki_logging::ReportContext::default();
                    ctx.sections.push((
                        "Servidor".into(),
                        format!("- No respondió en http://localhost:{port}/api/debug/report\n- Datos: {}", paths.data.display()),
                    ));
                    print!("{}", taki_logging::report(&ctx, 0));
                    print!("{}", taki_logging::tail_from_disk(&paths.logs(), 300));
                }
            }
            Ok(())
        }
    }
}
