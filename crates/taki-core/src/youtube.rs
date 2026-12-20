//! Reconocer links de YouTube y sacar el ID del video sin tocar la red.

/// Devuelve el ID (11 caracteres) de un link de YouTube, en cualquiera de sus formas.
pub fn video_id(input: &str) -> Option<String> {
    let s = input.trim();
    if is_id(s) {
        return Some(s.to_string());
    }
    let s = s.trim_start_matches("https://").trim_start_matches("http://");
    let s = s.trim_start_matches("www.").trim_start_matches("m.").trim_start_matches("music.");
    let (host, rest) = s.split_once('/')?;
    let candidate = match host {
        "youtu.be" => rest.split(['?', '&', '#', '/']).next()?.to_string(),
        "youtube.com" | "youtube-nocookie.com" => {
            if let Some(q) = rest.strip_prefix("watch").and_then(|r| r.split_once('?')).map(|(_, q)| q) {
                q.split(['&', '#']).find_map(|kv| kv.strip_prefix("v=")).map(str::to_string)?
            } else {
                let mut parts = rest.split('/');
                match parts.next()? {
                    "shorts" | "embed" | "live" | "v" => parts.next()?.split(['?', '&', '#']).next()?.to_string(),
                    _ => return None,
                }
            }
        }
        _ => return None,
    };
    is_id(&candidate).then_some(candidate)
}

fn is_id(s: &str) -> bool {
    s.len() == 11 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Normaliza título/artista para comparar si dos videos son la misma canción.
pub fn normalize_title(s: &str) -> String {
    let lower = s.to_lowercase();
    let mut out = String::new();
    let mut depth = 0;
    for c in lower.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth > 0 => {}
            _ => out.push(match c {
                'á' | 'à' | 'ä' => 'a',
                'é' | 'è' | 'ë' => 'e',
                'í' | 'ì' | 'ï' => 'i',
                'ó' | 'ò' | 'ö' => 'o',
                'ú' | 'ù' | 'ü' => 'u',
                c if c.is_alphanumeric() => c,
                _ => ' ',
            }),
        }
    }
    let noise = ["official", "video", "oficial", "lyrics", "letra", "audio", "hd", "4k", "remastered", "remaster"];
    out.split_whitespace().filter(|w| !noise.contains(w)).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_ids_from_every_link_shape() {
        for url in [
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=10",
            "https://youtu.be/dQw4w9WgXcQ?si=abc",
            "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x",
            "https://www.youtube.com/shorts/dQw4w9WgXcQ",
            "youtube.com/embed/dQw4w9WgXcQ",
            "dQw4w9WgXcQ",
        ] {
            assert_eq!(video_id(url).as_deref(), Some("dQw4w9WgXcQ"), "{url}");
        }
        assert_eq!(video_id("https://vimeo.com/123"), None);
        assert_eq!(video_id("hola"), None);
    }

    #[test]
    fn normalizes_titles() {
        assert_eq!(normalize_title("Queen – Bohemian Rhapsody (Official Video Remastered)"), "queen bohemian rhapsody");
        assert_eq!(normalize_title("Corazón Espinado [Letra]"), "corazon espinado");
    }
}
