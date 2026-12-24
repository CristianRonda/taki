use super::*;

const ARTICLE: &str = "«Luna de Neón» es una canción del grupo Los Takis, incluida en su álbum Noches de 1994.

== Historia ==
La canción fue escrita en una sola noche por Ana Mora después de un apagón en Guayaquil, en 1993.
El grupo ensayaba los martes en una bodega del centro.
Originalmente se llamaba «Luz de vela» y la discográfica pidió cambiarle el nombre.

== Recepción ==
Fue el primer número uno del grupo y vendió más de dos millones de copias en América Latina.
La crítica la describió como una canción bonita.

== Lista de canciones ==
Luna de Neón (versión radio) 3:45 minutos de duración total en el disco.
Luna de Neón (versión extendida del año 1994 con premio incluido) 6:10.

== Referencias ==
Consultado el 12 de marzo de 2010 en el archivo del diario El Universo de Guayaquil.";

#[test]
fn keeps_the_curious_sentences_and_skips_lists_and_references() {
    let got = pick_sentences(ARTICLE, &["Luna de Neón", "Los Takis"], 600);
    // Lo curioso: el apagón (año), el nombre original y el número uno (récord, millones).
    assert!(got.contains("después de un apagón en Guayaquil, en 1993."), "{got}");
    assert!(got.contains("Originalmente se llamaba «Luz de vela»"), "{got}");
    assert!(got.contains("Fue el primer número uno del grupo"), "{got}");
    // Lo de relleno no va: la definición, las listas y las referencias.
    assert!(!got.contains("es una canción del grupo"), "{got}");
    assert!(!got.contains("versión radio") && !got.contains("Consultado el"), "{got}");
    // Con su sección y en el orden del artículo.
    let h = got.find("== Historia ==").unwrap();
    let r = got.find("== Recepción ==").unwrap();
    assert!(h < got.find("apagón").unwrap() && got.find("apagón").unwrap() < r && r < got.find("número uno").unwrap());
}

#[test]
fn respects_the_budget_and_keeps_the_best_first() {
    let got = pick_sentences(ARTICLE, &["Luna de Neón"], 130);
    assert!(got.len() <= 130 + 40, "con sus títulos de sección: {got}");
    // Entra lo de más puntos (año + «escrita»), no lo primero que aparece.
    assert!(got.contains("apagón") || got.contains("número uno"), "{got}");
    assert!(!got.contains("ensayaba los martes"), "{got}");
}

#[test]
fn every_kept_sentence_is_verbatim_so_the_quote_can_be_checked() {
    let got = pick_sentences(ARTICLE, &["Luna de Neón"], 2000);
    for line in got.lines().filter(|l| !l.starts_with("==") && !l.trim().is_empty()) {
        assert!(ARTICLE.contains(line), "no está tal cual: {line}");
    }
}

#[test]
fn splits_sentences_without_breaking_on_initials_or_numbers() {
    assert_eq!(sentences("Grabó en 1993. Después vino «Otra». Fin"), vec!["Grabó en 1993.", "Después vino «Otra».", "Fin"]);
    // «3.45» y «n.º» no cortan.
    assert_eq!(sentences("Dura 3.45 minutos y fue n.º 1 en ventas."), vec!["Dura 3.45 minutos y fue n.º 1 en ventas."]);
}

#[test]
fn with_nothing_curious_it_falls_back_to_the_start() {
    let plain = "Texto corto sin nada especial aquí dentro.";
    assert_eq!(pick_sentences(plain, &[], 1000), plain);
}

/// Para mirar a mano con un artículo de verdad:
/// `TAKI_EXTRACT_FILE=… cargo test -p taki-core real_article -- --ignored --nocapture`
#[test]
#[ignore]
fn real_article() {
    let text = std::fs::read_to_string(std::env::var("TAKI_EXTRACT_FILE").unwrap()).unwrap();
    let got = pick_sentences(&text, &["Corazón partío", "Alejandro Sanz"], 2400);
    println!("de {} a {} caracteres\n{got}", text.len(), got.len());
}
