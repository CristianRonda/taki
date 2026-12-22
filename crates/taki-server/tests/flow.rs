//! Prueba de punta a punta del servidor en modo demo: una TV y dos celulares
//! por WebSocket, como en una noche real.

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::time::Duration;
use taki_media::Paths;
use tokio_tungstenite::{connect_async, tungstenite::Message};

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn send(ws: &mut Ws, v: Value) {
    ws.send(Message::Text(v.to_string().into())).await.unwrap();
}

/// Lee mensajes hasta que uno cumpla `pred` (máx. 10 s).
async fn until(ws: &mut Ws, pred: impl Fn(&Value) -> bool) -> Value {
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let msg = ws.next().await.expect("se cerró el WebSocket").unwrap();
            let Message::Text(t) = msg else { continue };
            let v: Value = serde_json::from_str(&t).unwrap();
            if pred(&v) {
                return v;
            }
        }
    })
    .await
    .expect("no llegó el mensaje esperado")
}

fn is(t: &'static str) -> impl Fn(&Value) -> bool {
    move |v| v["type"] == t
}

#[tokio::test]
async fn full_night_in_demo_mode() {
    taki_logging::init_for_tests();
    std::env::set_var("TAKI_DEMO_DELAY_MS", "50");
    let dir = tempfile::tempdir().unwrap();
    let cfg = taki_server::Config { port: 0, demo: true, paths: Paths { data: dir.path().into() }, web_dir: None, auto_update: false };
    let srv = taki_server::start(cfg).await.unwrap();
    let base = format!("http://127.0.0.1:{}", srv.addr.port());
    let wsu = format!("ws://127.0.0.1:{}/ws", srv.addr.port());

    let health: Value = reqwest::get(format!("{base}/api/health")).await.unwrap().json().await.unwrap();
    assert_eq!(health["ok"], true);

    // TV
    let (mut tv, _) = connect_async(&wsu).await.unwrap();
    send(&mut tv, json!({"type":"hello","role":"tv","token":null})).await;
    let w = until(&mut tv, is("welcome")).await;
    let host_token = w["hostToken"].as_str().unwrap().to_string();

    // Ana entra y escanea el QR de anfitrión
    let (mut ana, _) = connect_async(&wsu).await.unwrap();
    send(&mut ana, json!({"type":"hello","role":"phone","token":null})).await;
    until(&mut ana, is("welcome")).await;
    send(&mut ana, json!({"type":"join","name":"Ana","color":"#FF4FA3","character":"oso"})).await;
    let w = until(&mut ana, |v| v["type"] == "welcome" && !v["me"].is_null()).await;
    let ana_id = w["me"]["playerId"].as_str().unwrap().to_string();
    let ana_token = w["me"]["token"].as_str().unwrap().to_string();
    send(&mut ana, json!({"type":"claimHost","hostToken":host_token})).await;
    let new_tok = until(&mut tv, is("hostToken")).await;
    assert_ne!(new_tok["hostToken"], host_token.as_str(), "el QR cambia después de usarse");

    // Diego entra; el color de Ana ya está ocupado
    let (mut diego, _) = connect_async(&wsu).await.unwrap();
    send(&mut diego, json!({"type":"hello","role":"phone"})).await;
    until(&mut diego, is("welcome")).await;
    send(&mut diego, json!({"type":"join","name":"Diego","color":"#ff4fa3","character":"zorro"})).await;
    let e = until(&mut diego, is("error")).await;
    assert_eq!(e["code"], "color_taken");
    send(&mut diego, json!({"type":"join","name":"Diego","color":"#3FD8FF","character":"zorro"})).await;
    until(&mut diego, |v| v["type"] == "welcome" && !v["me"].is_null()).await;

    // Link malo, link bueno, y el mismo link otra vez → ofrece dúo
    send(&mut ana, json!({"type":"addSong","url":"https://example.com/x"})).await;
    assert_eq!(until(&mut ana, is("error")).await["code"], "bad_link");
    send(&mut ana, json!({"type":"addSong","url":"https://youtu.be/dQw4w9WgXcQ"})).await;
    let added = until(&mut ana, is("added")).await;
    let item = added["itemId"].as_str().unwrap().to_string();
    send(&mut diego, json!({"type":"addSong","url":"https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3"})).await;
    let d = until(&mut diego, is("duplicate")).await;
    assert_eq!(d["singers"][0], "Ana");
    send(&mut diego, json!({"type":"joinDuo","itemId":item})).await;

    // Se prepara sola (modo demo) y queda lista
    until(&mut tv, |v| {
        v["type"] == "room"
            && v["room"]["queue"][0]["status"]["state"] == "ready"
            && v["room"]["queue"][0]["singers"].as_array().unwrap().len() == 2
    })
    .await;
    let song: Value = reqwest::get(format!("{base}/api/songs/dQw4w9WgXcQ")).await.unwrap().json().await.unwrap();
    assert!(song["lyrics"].as_array().unwrap().len() > 3);
    let audio = reqwest::Client::new()
        .get(format!("{base}{}", song["audioUrl"].as_str().unwrap()))
        .header("Range", "bytes=0-99")
        .send()
        .await
        .unwrap();
    assert_eq!(audio.status(), 206, "el audio acepta rangos");

    // Ana empieza la noche, le toca, dice listo
    send(&mut ana, json!({"type":"startNight"})).await;
    until(&mut ana, |v| v["type"] == "room" && v["room"]["phase"]["phase"] == "upNext").await;
    send(&mut ana, json!({"type":"ready"})).await;
    until(&mut tv, |v| v["type"] == "room" && v["room"]["phase"]["phase"] == "playing").await;

    // Majo entra y reacciona; la TV recibe la reacción anónima
    let (mut majo, _) = connect_async(&wsu).await.unwrap();
    send(&mut majo, json!({"type":"hello","role":"phone"})).await;
    send(&mut majo, json!({"type":"join","name":"Majo","color":"#C6FF4A","character":"oso"})).await;
    until(&mut majo, |v| v["type"] == "welcome" && !v["me"].is_null()).await;
    send(&mut majo, json!({"type":"react","kind":"boo"})).await;
    let r = until(&mut tv, is("reaction")).await;
    assert_eq!(r["kind"], "boo");
    assert!(r.get("from").is_none(), "las reacciones son anónimas");
    send(&mut majo, json!({"type":"react","kind":"fire"})).await;
    assert_eq!(until(&mut majo, is("error")).await["code"], "too_fast");

    // Majo no puede pausar; Diego (canta) sí
    send(&mut majo, json!({"type":"pause"})).await;
    assert_eq!(until(&mut majo, is("error")).await["code"], "not_allowed");
    send(&mut diego, json!({"type":"pause"})).await;
    until(&mut tv, |v| v["type"] == "room" && v["room"]["phase"]["paused"] == true).await;

    // La TV avisa que terminó
    send(&mut tv, json!({"type":"songEnded","itemId":item})).await;
    let room = until(&mut tv, |v| v["type"] == "room" && v["room"]["history"].as_array().is_some_and(|h| h.len() == 1)).await;
    assert_eq!(room["room"]["history"][0]["reactions"]["boo"], 1);
    let aw: Value = reqwest::get(format!("{base}/api/awards")).await.unwrap().json().await.unwrap();
    assert_eq!(aw["mostBooSent"]["player"]["name"], "Majo");

    // Ana recarga la página y vuelve con su token
    drop(ana);
    let (mut ana2, _) = connect_async(&wsu).await.unwrap();
    send(&mut ana2, json!({"type":"hello","role":"phone","token":ana_token})).await;
    let w = until(&mut ana2, is("welcome")).await;
    assert_eq!(w["me"]["playerId"], ana_id.as_str());

    // Biblioteca, autocompletar y logs del cliente
    let lib: Value = reqwest::get(format!("{base}/api/library/search?q=")).await.unwrap().json().await.unwrap();
    assert_eq!(lib["songs"].as_array().unwrap().len(), 1);
    let pl: Value = reqwest::get(format!("{base}/api/players?q=di")).await.unwrap().json().await.unwrap();
    assert_eq!(pl["players"][0]["name"], "Diego");
    let c = reqwest::Client::new();
    let res = c.post(format!("{base}/api/logs")).json(&json!([{"source":"phone","level":"error","message":"prueba de error del celular","ts":"2026-01-01T00:00:00Z","context":{"ua":"test"}}])).send().await.unwrap();
    assert_eq!(res.status(), 204);
    let logs: Value = reqwest::get(format!("{base}/api/logs?source=phone")).await.unwrap().json().await.unwrap();
    assert!(logs["entries"].as_array().unwrap().iter().any(|e| e["message"].as_str().unwrap().contains("prueba de error")));
    let report = reqwest::get(format!("{base}/api/debug/report")).await.unwrap().text().await.unwrap();
    for must in ["# Reporte de Taki", "## Sistema", "CPU", "Idioma", "## Sala", "## Doctor", "prueba de error del celular"] {
        assert!(report.contains(must), "al reporte le falta «{must}»:\n{report}");
    }
    let doc: Value = reqwest::get(format!("{base}/api/doctor")).await.unwrap().json().await.unwrap();
    assert_eq!(doc["ready"], true);
    let qr = reqwest::get(format!("{base}/api/qr?data=hola")).await.unwrap();
    assert_eq!(qr.headers()["content-type"], "image/svg+xml");
}
