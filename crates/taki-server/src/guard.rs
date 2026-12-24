//! Guarda contra otras páginas web.
//!
//! Taki no pide clave: confía en quien está en el WiFi de la casa. Pero el
//! navegador de la compu o de un celular también abre páginas de internet, y una
//! página así podría:
//! - mandar pedidos a `http://localhost:7777` (CSRF). Como llegan desde la misma
//!   compu, pasarían la guarda del admin;
//! - apuntar su propio dominio a la IP de la casa («DNS rebinding») y leer las
//!   respuestas;
//! - abrir el WebSocket de la sala.
//!
//! Por eso se revisan dos cabeceras que el navegador pone y la página no puede cambiar:
//! - `Host` tiene que ser una IP, `localhost`, un nombre `.local` o
//!   `TAKI_PUBLIC_HOST`. Un dominio de internet no pasa.
//! - `Origin`, en lo que cambia algo y en el WebSocket, tiene que ser la misma
//!   página de Taki, esta compu o la red de la casa.

use axum::extract::Request;
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use std::net::IpAddr;

pub async fn same_site(req: Request, next: Next) -> Response {
    let host = req.headers().get(header::HOST).and_then(|v| v.to_str().ok()).map(host_name);
    if let Some(h) = &host {
        if !allowed_host(h) {
            tracing::warn!(host = %h, path = %req.uri().path(), "pedido con un Host que no es de Taki (¿DNS rebinding?)");
            return refuse();
        }
    }
    let changes = !matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    let upgrade = req.headers().contains_key(header::UPGRADE);
    if changes || upgrade {
        if let Some(origin) = req.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
            if !allowed_origin(origin, host.as_deref()) {
                tracing::warn!(%origin, path = %req.uri().path(), "pedido desde otra página web");
                return refuse();
            }
        }
    }
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    // Ninguna página de afuera puede meter a Taki en un marco (clickjacking).
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("SAMEORIGIN"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    // Las carátulas de YouTube no se enteran de la IP de la casa ni del código de la sala.
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    res
}

fn refuse() -> Response {
    (StatusCode::FORBIDDEN, Json(json!({ "error": "Este pedido no viene de Taki" }))).into_response()
}

/// `192.168.1.5:7777` → `192.168.1.5`; `[::1]:7777` → `::1`; en minúsculas.
fn host_name(h: &str) -> String {
    let h = h.trim();
    let name = if let Some(rest) = h.strip_prefix('[') {
        rest.split(']').next().unwrap_or(rest)
    } else if h.matches(':').count() == 1 {
        h.split(':').next().unwrap_or(h)
    } else {
        h
    };
    name.trim_end_matches('.').to_ascii_lowercase()
}

/// Nombres por los que se llega a Taki. Un dominio de internet no está.
fn allowed_host(h: &str) -> bool {
    if h.parse::<IpAddr>().is_ok() || h == "localhost" || h.ends_with(".localhost") || h.ends_with(".local") {
        return true;
    }
    let public = std::env::var("TAKI_PUBLIC_HOST").ok().map(|p| host_name(&p));
    public.is_some_and(|p| p == h)
}

/// La página que manda el pedido: la misma de Taki, esta compu o la red de la casa.
fn allowed_origin(origin: &str, host: Option<&str>) -> bool {
    let Some(rest) = origin.split_once("://").map(|(_, r)| r) else { return false };
    let o = host_name(rest.split('/').next().unwrap_or(rest));
    if host == Some(o.as_str()) || o == "localhost" || o.ends_with(".localhost") || o.ends_with(".local") {
        return true;
    }
    if std::env::var("TAKI_PUBLIC_HOST").ok().map(|p| host_name(&p)).is_some_and(|p| p == o) {
        return true;
    }
    match o.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        // fc00::/7 (local única) y fe80::/10 (enlace local).
        Ok(IpAddr::V6(ip)) => ip.is_loopback() || (ip.segments()[0] & 0xfe00) == 0xfc00 || (ip.segments()[0] & 0xffc0) == 0xfe80,
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_host_names() {
        assert_eq!(host_name("192.168.1.5:7777"), "192.168.1.5");
        assert_eq!(host_name("[::1]:7777"), "::1");
        assert_eq!(host_name("LocalHost"), "localhost");
        assert_eq!(host_name("fe80::1"), "fe80::1");
    }

    #[test]
    fn only_home_hosts() {
        for ok in ["localhost", "127.0.0.1", "192.168.1.5", "::1", "mi-mac.local", "tauri.localhost"] {
            assert!(allowed_host(ok), "{ok}");
        }
        for bad in ["evil.example", "taki.com", "localhost.evil.com"] {
            assert!(!allowed_host(bad), "{bad}");
        }
    }

    #[test]
    fn only_home_origins() {
        assert!(allowed_origin("http://192.168.1.5:7777", Some("192.168.1.5")));
        assert!(allowed_origin("http://localhost:5173", Some("localhost")));
        assert!(allowed_origin("https://10.0.0.8:7443", Some("10.0.0.8")));
        assert!(allowed_origin("http://mi-mac.local:7777", Some("192.168.1.5")));
        assert!(!allowed_origin("https://evil.example", Some("localhost")));
        assert!(!allowed_origin("http://8.8.8.8", Some("192.168.1.5")));
        assert!(!allowed_origin("null", Some("localhost")));
    }
}
