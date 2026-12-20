//! Taki para Mac y Windows. Al abrir:
//! 1. Prende los logs (carpeta de datos del sistema → `logs/`).
//! 2. Arranca el servidor (Doctor, actualización de yt-dlp, puerto 7777).
//! 3. Abre una ventana con la pantalla de la TV.
//! Si algo falla al arrancar, la ventana muestra el error y dónde están los logs.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

fn main() {
    let paths = taki_media::Paths::from_env();
    let _ = paths.ensure();
    let _guard = taki_logging::init(taki_logging::LogConfig {
        log_dir: paths.logs(),
        app_version: taki_server::VERSION.into(),
        git_commit: taki_server::GIT_COMMIT.into(),
        filter: None,
        keep_days: 14,
        buffer_capacity: 5000,
    })
    .map_err(|e| eprintln!("no se pudieron iniciar los logs: {e:#}"))
    .ok();

    tauri::Builder::default()
        .setup(move |app| {
            let web_dir = app.path().resource_dir().ok().map(|d| d.join("web")).filter(|d| d.join("index.html").is_file()).or_else(taki_server::find_web_dir);
            let port = std::env::var("TAKI_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7777);
            let cfg = taki_server::Config { port, demo: std::env::var("TAKI_DEMO").is_ok_and(|v| v == "1"), paths: paths.clone(), web_dir, auto_update: true };
            let url = match tauri::async_runtime::block_on(taki_server::start(cfg)) {
                Ok(r) => format!("http://localhost:{}/tv", r.addr.port()),
                Err(e) => {
                    tracing::error!(error = %format!("{e:#}"), "Taki no pudo arrancar");
                    let msg = format!("{e:#}").replace('<', "&lt;");
                    let logs = paths.logs().display().to_string().replace('\\', "/");
                    format!("data:text/html;charset=utf-8,<body style='background:#0B0A14;color:#F4F2FF;font:18px system-ui;padding:40px'><h1>Taki no pudo arrancar</h1><p>{msg}</p><p>Los logs están en <code>{logs}</code>. Mándale esa carpeta al desarrollador.</p></body>")
                }
            };
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse()?))
                .title("Taki")
                .inner_size(1280.0, 760.0)
                .min_inner_size(960.0, 600.0)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(error = %e, "la ventana de Taki se cerró con error");
            std::process::exit(1);
        });
}
