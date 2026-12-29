//! Leer el JSON que devuelve la IA aunque venga mal.
//!
//! Los modelos chicos (como `gpt-oss-20b`) casi siempre responden JSON, pero no
//! siempre el que se pidió. En la biblioteca de verdad pasaron tres cosas:
//! - Una lista en vez del objeto, mezclando elementos bien armados con otros
//!   partidos en pedazos sueltos: `"n", ":3", "datos", ":", [ … ]`.
//! - Un dato vacío (`{}`) entre los buenos, que tumbaba la respuesta entera.
//! - Respuestas cortadas al acabarse los tokens, con comillas y llaves abiertas.
//!
//! Aquí se arregla la sintaxis (`repair`) y se encuentran los elementos donde
//! estén (`items`). Lo que de verdad no se puede leer se sigue descartando.

use serde_json::{Map, Value};

/// Lo que puede traer un elemento de una tanda (además de su número `n`).
const ITEM_FIELDS: [&str; 4] = ["datos", "emojis", "contada", "parecidas"];

/// El JSON de la respuesta: tal cual, dentro de texto o de un bloque ```json, o
/// arreglado si viene cortado o con comas de más.
pub fn parse(content: &str) -> Option<Value> {
    let s = content.trim();
    if let Ok(v) = serde_json::from_str::<Value>(s) {
        return Some(v);
    }
    let start = s.find(['{', '['])?;
    let body = &s[start..];
    // Lo que va de la primera llave a la última (texto antes o después, o ```).
    let end = body.rfind(['}', ']']).map(|e| e + 1).unwrap_or(body.len());
    if let Ok(v) = serde_json::from_str::<Value>(&body[..end]) {
        return Some(v);
    }
    serde_json::from_str::<Value>(&repair(body)).ok()
}

/// Cierra lo que quedó abierto (comillas, llaves, corchetes), quita las comas
/// antes de cerrar y corta lo que sigue al terminar el primer valor.
pub fn repair(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    let mut stack: Vec<char> = vec![];
    let (mut in_str, mut escaped) = (false, false);
    for c in s.chars() {
        if in_str {
            out.push(c);
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_str = false;
            }
            continue;
        }
        match c {
            '"' => {
                in_str = true;
                out.push(c);
            }
            '{' | '[' => {
                stack.push(if c == '{' { '}' } else { ']' });
                out.push(c);
            }
            '}' | ']' => {
                // Un cierre que no corresponde: se cierra lo que falte antes; si no
                // abrió nunca, se ignora.
                if !stack.contains(&c) {
                    continue;
                }
                while let Some(top) = stack.pop() {
                    trim_dangling(&mut out);
                    out.push(top);
                    if top == c {
                        break;
                    }
                }
                if stack.is_empty() {
                    return out;
                }
            }
            '`' => {}
            _ => out.push(c),
        }
    }
    if in_str {
        if escaped {
            out.pop();
        }
        out.push('"');
    }
    while let Some(top) = stack.pop() {
        trim_dangling(&mut out);
        // Una clave sin valor (`{"a": 1, "b"`): se le pone `null`.
        if top == '}' && ends_with_bare_key(&out) {
            out.push_str(": null");
        }
        out.push(top);
    }
    out
}

/// Lo que no puede ir antes de cerrar: espacios, una coma o «:» sin valor.
fn trim_dangling(out: &mut String) {
    loop {
        let t = out.trim_end().len();
        out.truncate(t);
        match out.chars().last() {
            Some(',') => {
                out.pop();
            }
            Some(':') => out.push_str(" null"),
            _ => break,
        }
    }
}

/// `{"a": 1, "b"` o `{"b"`: termina en una cadena que es clave (no valor).
fn ends_with_bare_key(out: &str) -> bool {
    let t = out.trim_end();
    if !t.ends_with('"') || t.len() < 2 {
        return false;
    }
    // Dónde empieza esa cadena (saltando las comillas escapadas).
    let body = &t[..t.len() - 1];
    let mut i = body.len();
    let bytes = body.as_bytes();
    while i > 0 {
        i -= 1;
        if bytes[i] == b'"' && (i == 0 || bytes[i - 1] != b'\\') {
            break;
        }
    }
    matches!(body[..i].trim_end().chars().last(), Some('{') | Some(','))
}

/// Los elementos de una tanda, donde estén: en `items`, en una lista suelta, o
/// partidos en pedazos (`"n", ":3", "datos", ":", [ … ]`).
pub fn items(v: &Value) -> Vec<Map<String, Value>> {
    let mut out = vec![];
    walk(v, &mut out);
    out
}

fn walk(v: &Value, out: &mut Vec<Map<String, Value>>) {
    match v {
        Value::Object(o) => {
            if let Some(inner) = o.get("items") {
                walk(inner, out);
            }
            let rest: Map<String, Value> = o.iter().filter(|(k, _)| *k != "items").map(|(k, v)| (k.clone(), v.clone())).collect();
            if ITEM_FIELDS.iter().any(|f| rest.contains_key(*f)) {
                out.push(rest);
            }
        }
        Value::Array(list) => walk_list(list, out),
        _ => {}
    }
}

/// Una lista: lo bien armado se recorre; los pedazos sueltos se vuelven a juntar.
fn walk_list(list: &[Value], out: &mut Vec<Map<String, Value>>) {
    let mut piece: Map<String, Value> = Map::new();
    let flush = |piece: &mut Map<String, Value>, out: &mut Vec<Map<String, Value>>| {
        if ITEM_FIELDS.iter().any(|f| piece.contains_key(*f)) {
            out.push(std::mem::take(piece));
        } else {
            piece.clear();
        }
    };
    let mut i = 0;
    while i < list.len() {
        let Some(key) = list[i].as_str().map(|s| s.trim().trim_matches(['"', ':', ' ']).to_string()).filter(|k| is_key(k)) else {
            walk(&list[i], out);
            i += 1;
            continue;
        };
        // El valor: pegado a «:» («":3"») o en el elemento que sigue a «":"».
        let (value, used) = match list.get(i + 1) {
            Some(Value::String(s)) if s.trim() == ":" => (list.get(i + 2).cloned(), 3),
            Some(Value::String(s)) if s.trim().starts_with(':') => {
                let raw = s.trim()[1..].trim();
                (Some(serde_json::from_str(raw).unwrap_or_else(|_| Value::String(raw.to_string()))), 2)
            }
            Some(other) if !other.is_string() => (Some(other.clone()), 2),
            _ => (None, 1),
        };
        if key == "n" && piece.contains_key("n") {
            flush(&mut piece, out);
        }
        if let Some(v) = value {
            piece.insert(key, v);
        }
        i += used;
    }
    flush(&mut piece, out);
}

fn is_key(k: &str) -> bool {
    k == "n" || ITEM_FIELDS.contains(&k)
}

/// El número de un elemento (`n`), aunque venga como texto («"3"»).
pub fn item_number(it: &Map<String, Value>) -> Option<usize> {
    match it.get("n")? {
        Value::Number(n) => n.as_u64().map(|x| x as usize),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

/// Un campo de texto de la respuesta, esté en el objeto o en el primer elemento
/// de una lista (`[{"emojis": "…"}]`).
pub fn field<'a>(v: &'a Value, name: &str) -> Option<&'a str> {
    match v {
        Value::Object(o) => o.get(name).and_then(Value::as_str),
        Value::Array(list) => list.iter().find_map(|x| field(x, name)),
        _ => None,
    }
}

#[cfg(test)]
#[path = "ai_json_tests.rs"]
mod tests;
