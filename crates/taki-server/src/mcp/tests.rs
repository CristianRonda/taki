use super::*;
use std::sync::Mutex;

/// Un Taki de mentira: anota lo que le piden y contesta según la ruta.
#[derive(Default)]
struct Fake {
    calls: Mutex<Vec<(Method, String, Option<Value>)>>,
    replies: Vec<(&'static str, Result<Value, String>)>,
}

impl Fake {
    fn with(replies: Vec<(&'static str, Result<Value, String>)>) -> Self {
        Self { replies, ..Default::default() }
    }
    fn calls(&self) -> Vec<(Method, String, Option<Value>)> {
        self.calls.lock().unwrap().clone()
    }
}

impl Taki for Fake {
    async fn request(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, String> {
        self.calls.lock().unwrap().push((method, path.to_string(), body));
        self.replies.iter().find(|(p, _)| path.starts_with(p)).map(|(_, r)| r.clone()).unwrap_or(Ok(json!({})))
    }
}

fn req(id: i64, method: &str, params: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })
}

async fn tool(taki: &Fake, name: &str, args: Value) -> (String, bool) {
    let r = handle(taki, &req(1, "tools/call", json!({ "name": name, "arguments": args }))).await.unwrap();
    let res = &r["result"];
    (res["content"][0]["text"].as_str().unwrap().to_string(), res["isError"].as_bool().unwrap())
}

#[tokio::test]
async fn initialize_answers_with_a_version_the_agent_knows() {
    let t = Fake::default();
    let r = handle(&t, &req(1, "initialize", json!({ "protocolVersion": "2025-03-26" }))).await.unwrap();
    assert_eq!(r["id"], 1);
    assert_eq!(r["result"]["protocolVersion"], "2025-03-26");
    assert!(r["result"]["capabilities"]["tools"].is_object());
    assert_eq!(r["result"]["serverInfo"]["name"], "taki");
    // Una versión que no conoce: la más nueva que sí.
    let r = handle(&t, &req(2, "initialize", json!({ "protocolVersion": "1999-01-01" }))).await.unwrap();
    assert_eq!(r["result"]["protocolVersion"], PROTOCOL_VERSIONS[0]);
}

#[tokio::test]
async fn notifications_and_replies_get_no_answer() {
    let t = Fake::default();
    assert!(handle(&t, &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await.is_none());
    assert!(handle(&t, &json!({ "jsonrpc": "2.0", "id": 9, "result": {} })).await.is_none());
    assert_eq!(handle(&t, &req(3, "ping", json!({}))).await.unwrap()["result"], json!({}));
    let r = handle(&t, &req(4, "resources/list", json!({}))).await.unwrap();
    assert_eq!(r["error"]["code"], -32601);
    let r = handle(&t, &json!({ "jsonrpc": "2.0", "id": 5 })).await.unwrap();
    assert_eq!(r["error"]["code"], -32600);
}

#[tokio::test]
async fn the_tools_are_described_and_none_deletes() {
    let r = handle(&Fake::default(), &req(1, "tools/list", json!({}))).await.unwrap();
    let list = r["result"]["tools"].as_array().unwrap();
    let names: Vec<&str> = list.iter().map(|t| t["name"].as_str().unwrap()).collect();
    let mut unique = names.clone();
    unique.sort();
    unique.dedup();
    assert_eq!(unique.len(), names.len(), "nombres repetidos: {names:?}");
    for t in list {
        assert_eq!(t["inputSchema"]["type"], "object", "{}", t["name"]);
        assert!(t["description"].as_str().unwrap().len() > 20, "{} necesita una descripción", t["name"]);
        assert_eq!(t["annotations"]["destructiveHint"], false);
    }
    // Borrar y sacar gente quedan para la persona, en la pantalla.
    assert!(!names.iter().any(|n| n.contains("delete") || n.contains("remove") || n.contains("kick")));
    let ro = |n: &str| list.iter().find(|t| t["name"] == n).unwrap()["annotations"]["readOnlyHint"].as_bool().unwrap();
    assert!(ro("search_library") && ro("run_doctor"));
    assert!(!ro("add_songs") && !ro("edit_song") && !ro("fix_all_lyrics"));
}

#[tokio::test]
async fn an_unknown_tool_is_a_protocol_error() {
    let r = handle(&Fake::default(), &req(1, "tools/call", json!({ "name": "delete_everything" }))).await.unwrap();
    assert_eq!(r["error"]["code"], -32602);
}

#[tokio::test]
async fn search_library_turns_the_arguments_into_the_library_filters() {
    let t = Fake::with(vec![(
        "/api/admin/songs",
        Ok(json!({
            "songs": [{ "id": "abc", "title": "Lamento boliviano", "artist": "Enanitos Verdes", "cover": "/media/abc.cover.jpg", "issues": ["noLyrics"] }],
            "page": { "page": 1 }, "counts": { "all": 1 }
        })),
    )]);
    let (text, err) =
        tool(&t, "search_library", json!({ "query": "lamento boliviano", "decade": 1990, "problems": "all", "size": 5 })).await;
    assert!(!err);
    let path = &t.calls()[0].1;
    assert!(path.starts_with("/api/admin/songs?"), "{path}");
    for part in ["q=lamento+boliviano", "decade=1990", "issues=any", "size=5"] {
        assert!(path.contains(part), "falta {part} en {path}");
    }
    let v: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(v["songs"][0]["title"], "Lamento boliviano");
    assert_eq!(v["songs"][0]["issues"][0], "noLyrics");
    assert!(v["songs"][0].get("cover").is_none(), "lo que no sirve al agente no se manda");
}

#[tokio::test]
async fn edit_song_sends_only_what_changes_and_keeps_the_rest() {
    let cur = json!({ "id": "abc", "title": "De musica ligera", "artist": "Soda Stereo", "album": "Canción animal", "year": 1990, "genre": "rock", "style": "rock-latino" });
    let t = Fake::with(vec![("/api/admin/songs/abc", Ok(cur))]);
    let (_, err) = tool(&t, "edit_song", json!({ "id": "abc", "title": "De música ligera", "album": "" })).await;
    assert!(!err);
    let calls = t.calls();
    assert_eq!(calls[0].0, Method::Get);
    let (m, path, body) = &calls[1];
    assert_eq!((*m, path.as_str()), (Method::Patch, "/api/admin/songs/abc"));
    assert_eq!(
        body.as_ref().unwrap(),
        &json!({ "title": "De música ligera", "artist": "Soda Stereo", "album": null, "year": 1990, "genre": "rock", "style": "rock-latino" })
    );
    // Sin nada que cambiar no se llama a Taki.
    let t = Fake::default();
    let (text, err) = tool(&t, "edit_song", json!({ "id": "abc" })).await;
    assert!(err && text.contains("nada que cambiar"));
    assert!(t.calls().is_empty());
}

#[tokio::test]
async fn an_odd_song_id_never_reaches_the_api() {
    let t = Fake::default();
    for id in ["../people", "abc/delete", "a b", ""] {
        let (_, err) = tool(&t, "get_song", json!({ "id": id })).await;
        assert!(err, "{id:?} tenía que fallar");
    }
    assert!(t.calls().is_empty());
}

#[tokio::test]
async fn when_taki_is_closed_the_agent_reads_why() {
    let t = Fake::with(vec![("/api/info", Err("Taki no está abierto en esta compu (puerto 7777). Ábrelo y vuelve a intentar.".into()))]);
    let (text, err) = tool(&t, "taki_status", json!({})).await;
    assert!(err);
    assert!(text.contains("no está abierto"));
}

#[tokio::test]
async fn add_songs_says_how_many_went_in() {
    let t = Fake::with(vec![("/api/admin/import", Ok(json!({ "added": 1, "bad": 1 })))]);
    let (text, err) =
        tool(&t, "add_songs", json!({ "links": ["https://youtu.be/jO5CV3IKAMk", "hola", "https://youtu.be/jO5CV3IKAMk"] })).await;
    assert!(!err);
    assert_eq!(t.calls()[0].2.as_ref().unwrap()["text"], "https://youtu.be/jO5CV3IKAMk\nhola\nhttps://youtu.be/jO5CV3IKAMk");
    assert!(text.contains("Entraron 1") && text.contains("1 no parecían") && text.contains("1 ya estaban"), "{text}");
}

#[tokio::test]
async fn youtube_errors_reach_the_agent() {
    let t = Fake::with(vec![(
        "/api/youtube/search",
        Ok(json!({ "results": [], "error": "YouTube no está respondiendo. Intenta en un minuto." })),
    )]);
    let (text, err) = tool(&t, "search_youtube", json!({ "query": "soda stereo" })).await;
    assert!(err && text.contains("YouTube no está respondiendo"));
    let t = Fake::with(vec![(
        "/api/youtube/search",
        Ok(
            json!({ "results": [{ "id": "jO5CV3IKAMk", "videoTitle": "Soda Stereo - De Música Ligera", "thumb": "x", "official": true, "inLibrary": null }] }),
        ),
    )]);
    let (text, err) = tool(&t, "search_youtube", json!({ "query": "soda stereo" })).await;
    assert!(!err);
    let v: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(v["results"][0]["link"], "https://www.youtube.com/watch?v=jO5CV3IKAMk");
    assert!(v["results"][0].get("thumb").is_none());
}
