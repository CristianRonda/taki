//! Las herramientas del MCP. Cada una es una llamada (o dos) a la API de Taki y
//! devuelve solo lo que el agente necesita: las respuestas de la pantalla traen
//! mucho más (portadas, vistas previas) y gastarían su contexto.

use super::{Method, Taki};
use serde_json::{json, Map, Value};

struct Def {
    name: &'static str,
    title: &'static str,
    description: &'static str,
    schema: Value,
    /// Solo mira: no cambia nada en la biblioteca.
    read_only: bool,
    /// Sale a internet (YouTube), no solo a esta compu.
    open_world: bool,
}

fn args(props: Value, required: &[&str]) -> Value {
    json!({ "type": "object", "properties": props, "required": required, "additionalProperties": false })
}

fn no_args() -> Value {
    args(json!({}), &[])
}

fn id_arg() -> Value {
    args(json!({ "id": { "type": "string", "description": "Id de la canción (el de search_library)." } }), &["id"])
}

fn defs() -> Vec<Def> {
    vec![
        Def {
            name: "taki_status",
            title: "Estado de Taki",
            description: "Versión, cuántas canciones hay, las direcciones para la TV y los celulares, y lo que Taki está haciendo en segundo plano (cargas, separación de voz, revisión de letras).",
            schema: no_args(),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "search_library",
            title: "Buscar en la biblioteca",
            description: "Busca canciones en la biblioteca de Taki, con filtros. Úsala antes de agregar para no repetir, y con `problems` para ver qué hay que arreglar (cada canción trae sus `issues`). Devuelve páginas de hasta 100.",
            schema: args(
                json!({
                    "query": { "type": "string", "description": "Texto libre: título, artista o disco." },
                    "artist": { "type": "string", "description": "Solo de este artista (nombre exacto)." },
                    "album": { "type": "string", "description": "Solo de este disco (nombre exacto)." },
                    "genre": { "type": "string", "description": "Id de un género (ver list_genres) o `none` para las que no tienen." },
                    "decade": { "type": "integer", "description": "Década, como 1980. 0: sin año." },
                    "year": { "type": "integer", "description": "Año exacto." },
                    "problems": { "type": "string", "enum": ["all", "serious", "lyrics", "data"], "description": "Solo las que tienen algo por revisar: todo, lo grave, la letra o los datos." },
                    "sort": { "type": "string", "enum": ["recent", "title", "artist", "year", "plays", "issues"], "description": "Orden. Por defecto, las más recientes." },
                    "page": { "type": "integer", "minimum": 1 },
                    "size": { "type": "integer", "minimum": 1, "maximum": 100, "description": "Canciones por página (24 por defecto)." }
                }),
                &[],
            ),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "get_song",
            title: "Ver una canción",
            description: "Todo lo de una canción: datos, problemas, de dónde salió la letra, el resultado de la revisión y las primeras líneas.",
            schema: id_arg(),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "list_genres",
            title: "Géneros",
            description: "Los géneros de la biblioteca, con su id (el que usan search_library y edit_song) y cuántas canciones tiene cada uno.",
            schema: no_args(),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "search_youtube",
            title: "Buscar en YouTube",
            description: "Busca videos de karaoke o canciones en YouTube. Cada resultado trae su link (para add_songs), si es del canal oficial o del sello y si ya está en la biblioteca (`inLibrary`).",
            schema: args(json!({ "query": { "type": "string", "description": "Artista y canción, como «Soda Stereo De música ligera»." } }), &["query"]),
            read_only: true,
            open_world: true,
        },
        Def {
            name: "add_songs",
            title: "Agregar canciones",
            description: "Agrega canciones a la biblioteca con sus links de YouTube. Se preparan solas en segundo plano (bajar, quitar la voz, buscar la letra): sigue cómo van con import_status. Los links repetidos o que ya se están cargando no se agregan dos veces.",
            schema: args(
                json!({ "links": { "type": "array", "items": { "type": "string" }, "minItems": 1, "maxItems": 50, "description": "Links de YouTube (youtube.com/watch?v=… o youtu.be/…)." } }),
                &["links"],
            ),
            read_only: false,
            open_world: true,
        },
        Def {
            name: "import_status",
            title: "Cómo va la carga",
            description: "Las canciones que se están agregando: en espera, preparándose (con su etapa y porcentaje), listas o con error.",
            schema: no_args(),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "edit_song",
            title: "Corregir datos",
            description: "Corrige título, artista, disco, año o género de una canción. Manda solo lo que cambia. Un texto vacío borra el disco o el género; 0 borra el año.",
            schema: args(
                json!({
                    "id": { "type": "string", "description": "Id de la canción." },
                    "title": { "type": "string" },
                    "artist": { "type": "string" },
                    "album": { "type": "string" },
                    "year": { "type": "integer", "minimum": 0, "maximum": 2100 },
                    "genre": { "type": "string", "description": "Id de un género de list_genres." }
                }),
                &["id"],
            ),
            read_only: false,
            open_world: false,
        },
        Def {
            name: "resync_lyrics",
            title: "Sincronizar la letra con el audio",
            description: "Escucha la voz de la canción y acomoda los tiempos de cada línea de la letra. Sirve para las letras de otra versión o corridas. Si casi no se oye la letra, avisa que parece de otra canción y no la cambia.",
            schema: id_arg(),
            read_only: false,
            open_world: false,
        },
        Def {
            name: "reanalyze_song",
            title: "Volver a analizar",
            description: "Vuelve a buscar los datos, la letra y la portada de una canción, y la separación de voz si falta. Puede tardar unos minutos.",
            schema: id_arg(),
            read_only: false,
            open_world: true,
        },
        Def {
            name: "lyrics_review_status",
            title: "Revisión de letras",
            description: "Cómo va la revisión de letras: cuántas faltan, cuántas se pueden arreglar solas y si hay un arreglo corriendo.",
            schema: no_args(),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "fix_all_lyrics",
            title: "Arreglar todas las letras",
            description: "Como «Arreglar todas» en Con problemas → Letras: a las letras que no calzan les prueba otras versiones, las alinea con la voz o las saca del audio. Corre en segundo plano: sigue con lyrics_review_status.",
            schema: no_args(),
            read_only: false,
            open_world: true,
        },
        Def {
            name: "run_doctor",
            title: "Correr el Doctor",
            description: "Revisa la compu como al abrir Taki: yt-dlp, ffmpeg, disco, red WiFi, internet, letras, separación de voz. Dice qué está bien, qué falta y cuál es su arreglo (que se instala desde la app).",
            schema: no_args(),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "read_logs",
            title: "Leer los logs",
            description: "Los últimos logs de Taki (del servidor, la TV y los celulares), para entender un error.",
            schema: args(
                json!({
                    "level": { "type": "string", "enum": ["error", "warn", "info", "debug"], "description": "Desde este nivel para arriba." },
                    "query": { "type": "string", "description": "Solo los que tienen este texto." },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 300, "description": "Cuántos (50 por defecto)." }
                }),
                &[],
            ),
            read_only: true,
            open_world: false,
        },
        Def {
            name: "debug_report",
            title: "Reporte de debug",
            description: "El reporte completo para mandar cuando algo falla: sistema, versiones, Doctor y los últimos logs, en texto.",
            schema: no_args(),
            read_only: true,
            open_world: false,
        },
    ]
}

pub fn list() -> Vec<Value> {
    defs()
        .into_iter()
        .map(|d| {
            json!({
                "name": d.name,
                "title": d.title,
                "description": d.description,
                "inputSchema": d.schema,
                "annotations": {
                    "title": d.title,
                    "readOnlyHint": d.read_only,
                    // Ninguna borra: las que cambian algo se pueden corregir después.
                    "destructiveHint": false,
                    "idempotentHint": d.read_only,
                    "openWorldHint": d.open_world,
                },
            })
        })
        .collect()
}

pub fn exists(name: &str) -> bool {
    defs().iter().any(|d| d.name == name)
}

pub async fn call(taki: &impl Taki, name: &str, a: &Value) -> Result<String, String> {
    match name {
        "taki_status" => {
            let info = taki.request(Method::Get, "/api/info", None).await?;
            // Sin la actividad igual sirve el resto.
            let tasks = taki.request(Method::Get, "/api/admin/activity", None).await.map(|v| v["tasks"].clone()).unwrap_or(Value::Null);
            out(json!({
                "version": info["version"],
                "demo": info["demo"],
                "songs": info["librarySongs"],
                "tvUrl": info["tvUrl"],
                "phonesJoinUrl": info["joinUrl"],
                "background": tasks,
            }))
        }
        "search_library" => {
            let mut q = vec![];
            for (arg, param) in [("query", "q"), ("artist", "artist"), ("album", "album"), ("genre", "genre"), ("sort", "sort")] {
                if let Some(s) = text(a, arg) {
                    q.push((param, s));
                }
            }
            for (arg, param) in [("decade", "decade"), ("year", "year"), ("page", "page"), ("size", "size")] {
                if let Some(n) = a[arg].as_u64() {
                    q.push((param, n.to_string()));
                }
            }
            if let Some(p) = text(a, "problems") {
                // En la API, cualquier valor que no sea un tipo es «todo».
                q.push(("issues", if p == "all" { "any".into() } else { p }));
            }
            let v = get(taki, with_query("/api/admin/songs", &q)).await?;
            let songs: Vec<Value> = v["songs"].as_array().into_iter().flatten().map(slim_song).collect();
            out(json!({ "songs": songs, "page": v["page"], "counts": v["counts"] }))
        }
        "get_song" => {
            let v = get(taki, format!("/api/admin/songs/{}", song_id(a)?)).await?;
            let mut s = slim_song(&v);
            for k in ["lyricsPreview", "lyricsBy", "review", "report", "voices", "lyricsOffsetMs"] {
                if !v[k].is_null() {
                    s[k] = v[k].clone();
                }
            }
            out(s)
        }
        "list_genres" => {
            let v = taki.request(Method::Get, "/api/admin/genres", None).await?;
            let genres: Vec<Value> = v["genres"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|g| json!({ "id": g["id"], "name": g["name"], "songs": g["songs"] }))
                .collect();
            out(json!({ "genres": genres }))
        }
        "search_youtube" => {
            let query = text(a, "query").ok_or("Falta qué buscar")?;
            let v = get(taki, with_query("/api/youtube/search", &[("q", query)])).await?;
            let results: Vec<Value> = v["results"].as_array().into_iter().flatten().map(slim_found).collect();
            if results.is_empty() {
                if let Some(e) = v["error"].as_str() {
                    return Err(e.to_string());
                }
            }
            out(json!({ "results": results }))
        }
        "add_songs" => {
            let links: Vec<&str> =
                a["links"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).collect();
            if links.is_empty() {
                return Err("Pásame al menos un link de YouTube".into());
            }
            let v = taki.request(Method::Post, "/api/admin/import", Some(json!({ "text": links.join("\n") }))).await?;
            let (added, bad) = (v["added"].as_u64().unwrap_or(0), v["bad"].as_u64().unwrap_or(0));
            let mut msg = format!("Entraron {added} a la carga; se preparan solas en segundo plano (míralas con import_status).");
            if bad > 0 {
                msg += &format!(" {bad} no parecían links de YouTube.");
            }
            let repeated = links.len() as u64 - added - bad;
            if repeated > 0 {
                msg += &format!(" {repeated} ya estaban en la carga o venían repetidos.");
            }
            Ok(msg)
        }
        "import_status" => {
            let v = taki.request(Method::Get, "/api/admin/import", None).await?;
            let items: Vec<Value> = v["items"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|i| pick(i, &["url", "title", "artist", "state", "stage", "pct", "error"]))
                .collect();
            out(json!({ "running": v["running"], "waitingFor": v["waitingFor"], "items": items }))
        }
        "edit_song" => {
            let id = song_id(a)?;
            let keys = ["title", "artist", "album", "year", "genre"];
            if !keys.iter().any(|k| !a[*k].is_null()) {
                return Err("No hay nada que cambiar: manda title, artist, album, year o genre".into());
            }
            let cur = get(taki, format!("/api/admin/songs/{id}")).await?;
            let body = edit_body(&cur, a);
            let v = taki.request(Method::Patch, &format!("/api/admin/songs/{id}"), Some(body)).await?;
            out(json!({ "saved": true, "song": slim_song(&v) }))
        }
        "resync_lyrics" => {
            let v = taki.request(Method::Post, &format!("/api/admin/songs/{}/lyrics/resync", song_id(a)?), None).await?;
            Ok(v["message"].as_str().map(str::to_string).unwrap_or_else(|| v.to_string()))
        }
        "reanalyze_song" => {
            let v = taki.request(Method::Post, &format!("/api/admin/songs/{}/reanalyze", song_id(a)?), None).await?;
            out(json!({ "notes": v["notes"], "song": v.get("song").filter(|s| !s.is_null()).map(slim_song) }))
        }
        "lyrics_review_status" => out(taki.request(Method::Get, "/api/admin/lyrics-review", None).await?),
        "fix_all_lyrics" => {
            let v = taki.request(Method::Post, "/api/admin/lyrics-review/fix-all", None).await?;
            out(json!({ "started": true, "note": "Corre en segundo plano: sigue con lyrics_review_status.", "status": v }))
        }
        "run_doctor" => {
            let v = taki.request(Method::Post, "/api/doctor/run", None).await?;
            let checks: Vec<Value> = v["checks"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|c| json!({ "id": c["id"], "title": c["title"], "status": c["status"], "detail": c["detail"], "blocking": c["blocking"], "fix": c["fix"] }))
                .collect();
            out(json!({ "ready": v["ready"], "checks": checks }))
        }
        "read_logs" => {
            let mut q = vec![("limit", a["limit"].as_u64().unwrap_or(50).min(300).to_string())];
            if let Some(l) = text(a, "level") {
                q.push(("level", l));
            }
            if let Some(s) = text(a, "query") {
                q.push(("q", s));
            }
            let v = get(taki, with_query("/api/logs", &q)).await?;
            out(json!({ "entries": v["entries"], "counts": v["counts"] }))
        }
        "debug_report" => {
            let v = taki.request(Method::Get, "/api/debug/report", None).await?;
            Ok(v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string()))
        }
        _ => Err(format!("No hay una herramienta {name}")),
    }
}

async fn get(taki: &impl Taki, path: String) -> Result<Value, String> {
    taki.request(Method::Get, &path, None).await
}

fn out(v: Value) -> Result<String, String> {
    serde_json::to_string_pretty(&v).map_err(|e| e.to_string())
}

fn text(a: &Value, k: &str) -> Option<String> {
    a[k].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

/// El id va en la ruta: solo letras, números, `-` y `_` (los de YouTube y los del
/// modo demo), para que un id raro no cambie a qué ruta se llama.
fn song_id(a: &Value) -> Result<String, String> {
    let id = text(a, "id").ok_or("Falta el id de la canción")?;
    if id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(format!("«{id}» no es un id de canción: búscalo con search_library"));
    }
    Ok(id)
}

fn with_query(path: &str, q: &[(&str, String)]) -> String {
    if q.is_empty() {
        return path.to_string();
    }
    let mut s = reqwest::Url::parse("http://taki").expect("url fija");
    s.query_pairs_mut().extend_pairs(q.iter().map(|(k, v)| (*k, v.as_str())));
    format!("{path}?{}", s.query().unwrap_or_default())
}

fn pick(v: &Value, keys: &[&str]) -> Value {
    let mut m = Map::new();
    for k in keys {
        if let Some(x) = v.get(*k).filter(|x| !x.is_null()) {
            m.insert((*k).to_string(), x.clone());
        }
    }
    Value::Object(m)
}

/// Lo que importa de una canción para decidir qué hacer con ella.
fn slim_song(v: &Value) -> Value {
    pick(
        v,
        &[
            "id",
            "title",
            "artist",
            "album",
            "year",
            "style",
            "durationS",
            "plays",
            "bestScore",
            "issues",
            "inQueue",
            "syncedLyrics",
            "lyricLines",
            "aiSeparated",
            "audioMissing",
            "reviewPending",
        ],
    )
}

fn slim_found(v: &Value) -> Value {
    let mut r = pick(v, &["id", "videoTitle", "artist", "title", "channel", "durationS", "official", "inLibrary"]);
    if let Some(id) = v["id"].as_str() {
        r["link"] = json!(format!("https://www.youtube.com/watch?v={id}"));
    }
    r
}

/// La API pide todos los datos juntos: lo que no viene se queda como está.
fn edit_body(cur: &Value, a: &Value) -> Value {
    let keep = |k: &str| cur[k].clone();
    let text_or = |arg: &str, k: &str| match a[arg].as_str() {
        Some(s) => json!(s.trim()),
        None => keep(k),
    };
    let optional = |arg: &str, k: &str| match a[arg].as_str() {
        Some(s) if s.trim().is_empty() => Value::Null,
        Some(s) => json!(s.trim()),
        None => keep(k),
    };
    let year = match a["year"].as_u64() {
        Some(0) => Value::Null,
        Some(y) => json!(y),
        None => keep("year"),
    };
    json!({
        "title": text_or("title", "title"),
        "artist": text_or("artist", "artist"),
        "album": optional("album", "album"),
        "year": year,
        // El tema visual sale del género; si se quita el género, queda el que tenía.
        "genre": keep("genre"),
        "style": optional("genre", "style"),
    })
}
