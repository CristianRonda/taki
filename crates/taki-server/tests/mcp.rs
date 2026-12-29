//! El MCP contra un Taki de verdad (modo demo): que las rutas y las respuestas
//! de la API calcen con lo que esperan las herramientas.

use serde_json::{json, Value};
use taki_media::Paths;
use taki_server::mcp::{handle, Http};

async fn tool(http: &Http, name: &str, args: Value) -> (Value, bool) {
    let msg = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": name, "arguments": args } });
    let r = handle(http, &msg).await.unwrap();
    let text = r["result"]["content"][0]["text"].as_str().unwrap().to_string();
    let v = serde_json::from_str(&text).unwrap_or(Value::String(text));
    (v, r["result"]["isError"].as_bool().unwrap())
}

#[tokio::test]
async fn the_tools_work_against_a_running_taki() {
    taki_logging::init_for_tests();
    std::env::set_var("TAKI_DEMO_DELAY_MS", "50");
    let dir = tempfile::tempdir().unwrap();
    let cfg = taki_server::Config { port: 0, demo: true, paths: Paths { data: dir.path().into() }, web_dir: None, auto_update: false };
    let srv = taki_server::start(cfg).await.unwrap();
    let http = Http::new(srv.addr.port()).unwrap();

    let (status, err) = tool(&http, "taki_status", json!({})).await;
    assert!(!err, "{status}");
    assert_eq!(status["demo"], true);
    assert!(status["version"].is_string());

    let (genres, err) = tool(&http, "list_genres", json!({})).await;
    assert!(!err, "{genres}");
    assert!(genres["genres"].as_array().unwrap().iter().all(|g| g["id"].is_string()));

    // Agregar una y esperar a que quede en la biblioteca.
    let (msg, err) = tool(&http, "add_songs", json!({ "links": ["https://youtu.be/jO5CV3IKAMk"] })).await;
    assert!(!err && msg.as_str().unwrap().contains("Entraron 1"), "{msg}");
    let song = tokio::time::timeout(std::time::Duration::from_secs(20), async {
        loop {
            let (v, _) = tool(&http, "search_library", json!({})).await;
            if let Some(s) = v["songs"].as_array().and_then(|s| s.first()) {
                return s.clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
    })
    .await
    .expect("la canción no llegó a la biblioteca");
    let id = song["id"].as_str().unwrap().to_string();

    let (got, err) = tool(&http, "get_song", json!({ "id": id })).await;
    assert!(!err, "{got}");
    assert_eq!(got["id"], id.as_str());

    let (edited, err) = tool(&http, "edit_song", json!({ "id": id, "year": 1990 })).await;
    assert!(!err, "{edited}");
    assert_eq!(edited["song"]["year"], 1990);
    assert_eq!(edited["song"]["title"], song["title"], "lo que no se mandó queda igual");

    let (imports, err) = tool(&http, "import_status", json!({})).await;
    assert!(!err, "{imports}");
    assert!(imports["items"].is_array());

    let (doctor, err) = tool(&http, "run_doctor", json!({})).await;
    assert!(!err, "{doctor}");
    assert!(!doctor["checks"].as_array().unwrap().is_empty());

    let (review, err) = tool(&http, "lyrics_review_status", json!({})).await;
    assert!(!err, "{review}");

    let (logs, err) = tool(&http, "read_logs", json!({ "limit": 5 })).await;
    assert!(!err, "{logs}");
    assert!(logs["entries"].as_array().unwrap().len() <= 5);

    let (report, err) = tool(&http, "debug_report", json!({})).await;
    assert!(!err && report.as_str().is_some_and(|r| r.len() > 100), "{report}");

    let (missing, err) = tool(&http, "get_song", json!({ "id": "noexiste" })).await;
    assert!(err && missing.as_str().unwrap().contains("ya no está"), "{missing}");
}

#[tokio::test]
async fn with_taki_closed_the_tool_says_so() {
    // Un puerto libre donde no hay nadie.
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let (msg, err) = tool(&Http::new(port).unwrap(), "taki_status", json!({})).await;
    assert!(err);
    assert!(msg.as_str().unwrap().contains("no está abierto"), "{msg}");
}
