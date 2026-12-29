//! `taki mcp`: Taki como servidor MCP (Model Context Protocol), para que un agente
//! (Claude, Codex, OpenCode, Cursor, Gemini CLI…) arme y cuide la biblioteca.
//!
//! Habla por stdio (JSON-RPC, un mensaje por línea) y no toca la biblioteca por su
//! cuenta: llama a la API del Taki que ya está abierto en esta compu
//! (`http://127.0.0.1:<puerto>`). Así vale lo mismo que en la pantalla de la
//! biblioteca: solo desde esta compu y nada que esa pantalla no deje hacer. No hay
//! herramientas para borrar ni para sacar gente: eso queda en manos de la persona.
//!
//! Por stdout sale solo el protocolo: cualquier otra cosa le rompe la conversación
//! al agente. Por eso este comando no prende los logs de consola.

#[cfg(test)]
mod tests;
mod tools;

use serde_json::{json, Value};
use std::future::Future;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

/// Versiones del protocolo que entiende, de la más nueva a la más vieja.
pub const PROTOCOL_VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS: &str = "Taki es un karaoke para la casa que corre en esta compu. Estas herramientas manejan \
su biblioteca de canciones: buscar, agregar desde YouTube, corregir datos y arreglar letras. Para agregar, \
busca primero con search_library (para no repetir) y con search_youtube, que marca lo que ya está; prefiere \
los videos oficiales o del sello. La carga sigue sola en segundo plano: mira cómo va con import_status. \
Para revisar cómo está todo, empieza con taki_status y search_library con problems. \
Habla con la persona en su idioma; Taki escribe en español.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    Get,
    Post,
    Patch,
}

/// A quién le piden las herramientas: la API de Taki (en las pruebas, una de mentira).
pub trait Taki: Sync {
    /// `Ok` con el JSON (un texto llega como `Value::String`); `Err` con un mensaje
    /// para la persona, listo para mostrar.
    fn request(&self, method: Method, path: &str, body: Option<Value>) -> impl Future<Output = Result<Value, String>> + Send;
}

/// La API del Taki abierto en esta compu.
pub struct Http {
    base: String,
    port: u16,
    client: reqwest::Client,
}

impl Http {
    pub fn new(port: u16) -> anyhow::Result<Self> {
        // Volver a analizar baja y separa la canción otra vez: puede tardar minutos.
        let client = reqwest::Client::builder().timeout(Duration::from_secs(900)).build()?;
        Ok(Self { base: format!("http://127.0.0.1:{port}"), port, client })
    }
}

impl Taki for Http {
    async fn request(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, String> {
        let url = format!("{}{path}", self.base);
        let req = match method {
            Method::Get => self.client.get(&url),
            Method::Post => self.client.post(&url),
            Method::Patch => self.client.patch(&url),
        };
        let req = match body {
            Some(b) => req.json(&b),
            None => req,
        };
        let res = req.send().await.map_err(|e| {
            if e.is_connect() {
                format!("Taki no está abierto en esta compu (puerto {}). Ábrelo y vuelve a intentar.", self.port)
            } else if e.is_timeout() {
                "Taki tardó demasiado en responder. Mira cómo va en la biblioteca.".to_string()
            } else {
                tracing::warn!(error = %e, path, "no pude hablar con Taki");
                "No pude hablar con Taki. Revisa que esté abierto.".to_string()
            }
        })?;
        let status = res.status();
        let json = res.headers().get(reqwest::header::CONTENT_TYPE).and_then(|c| c.to_str().ok()).is_some_and(|c| c.contains("json"));
        let text = res.text().await.map_err(|_| "Taki respondió a medias. Intenta otra vez.".to_string())?;
        let v = if json { serde_json::from_str(&text).unwrap_or(Value::String(text)) } else { Value::String(text) };
        if status.is_success() {
            Ok(v)
        } else {
            Err(v["error"].as_str().map(str::to_string).unwrap_or_else(|| format!("Taki respondió con un error ({status}).")))
        }
    }
}

/// Lee pedidos por stdin y contesta por stdout hasta que el agente cierre.
pub async fn serve_stdio(taki: impl Taki) -> anyhow::Result<()> {
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    let mut out = tokio::io::stdout();
    while let Some(line) = lines.next_line().await? {
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => handle(&taki, &msg).await,
            Err(e) => Some(error(Value::Null, -32700, format!("No entendí el mensaje: {e}"))),
        };
        if let Some(r) = reply {
            out.write_all(format!("{r}\n").as_bytes()).await?;
            out.flush().await?;
        }
    }
    Ok(())
}

/// Un mensaje del agente. `None`: no lleva respuesta (notificaciones y respuestas).
pub async fn handle(taki: &impl Taki, msg: &Value) -> Option<Value> {
    let method = msg.get("method").and_then(Value::as_str);
    let Some(id) = msg.get("id").cloned() else {
        // Notificación (`notifications/initialized`, `…/cancelled`): no se contesta.
        return None;
    };
    let Some(method) = method else {
        // Una respuesta a algo que preguntamos (nunca preguntamos) o un mensaje roto.
        let is_reply = msg.get("result").is_some() || msg.get("error").is_some();
        return (!is_reply).then(|| error(id, -32600, "Falta el método".into()));
    };
    let r = match method {
        "initialize" => Ok(initialize(&msg["params"])),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tools::list() })),
        "tools/call" => call(taki, &msg["params"]).await,
        _ => Err((-32601, format!("No conozco el método {method}"))),
    };
    Some(match r {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, m)) => error(id, code, m),
    })
}

fn error(id: Value, code: i64, message: String) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn initialize(params: &Value) -> Value {
    let asked = params["protocolVersion"].as_str().unwrap_or_default();
    let version = PROTOCOL_VERSIONS.iter().find(|v| **v == asked).unwrap_or(&PROTOCOL_VERSIONS[0]);
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": {} },
        "serverInfo": { "name": "taki", "title": "Taki", "version": crate::VERSION },
        "instructions": INSTRUCTIONS,
    })
}

/// Una herramienta que no existe es un error del pedido; una que falla (Taki
/// cerrado, canción que no está) es una respuesta con `isError`, para que el
/// agente lea el porqué y se lo cuente a la persona.
async fn call(taki: &impl Taki, params: &Value) -> Result<Value, (i64, String)> {
    let name = params["name"].as_str().ok_or((-32602, "Falta el nombre de la herramienta".to_string()))?;
    if !tools::exists(name) {
        return Err((-32602, format!("No hay una herramienta {name}")));
    }
    let args = params.get("arguments").filter(|a| a.is_object()).cloned().unwrap_or_else(|| json!({}));
    let (text, is_error) = match tools::call(taki, name, &args).await {
        Ok(t) => (t, false),
        Err(m) => (m, true),
    };
    Ok(json!({ "content": [{ "type": "text", "text": text }], "isError": is_error }))
}
