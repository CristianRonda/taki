use super::*;
use crate::ai::{parse_emoji_batch, parse_emojis, parse_facts, parse_facts_batch, parse_retold_batch};
use serde_json::json;

#[test]
fn a_cut_answer_is_closed() {
    // Se acabaron los tokens en medio de una cadena.
    assert_eq!(
        parse(r#"{"datos": [{"dato": "Salió en 1997", "cita": "salió en"#),
        Some(json!({"datos": [{"dato": "Salió en 1997", "cita": "salió en"}]}))
    );
    // … después de una coma, de «:» o de una clave.
    assert_eq!(parse(r#"{"a": 1, "b": [1, 2,"#), Some(json!({"a": 1, "b": [1, 2]})));
    assert_eq!(parse(r#"{"a": 1, "b":"#), Some(json!({"a": 1, "b": null})));
    assert_eq!(parse(r#"{"a": 1, "b""#), Some(json!({"a": 1, "b": null})));
    // Una barra al final de la cadena cortada no se come la comilla que se agrega.
    assert_eq!(parse(r#"{"a": "uno \"#), Some(json!({"a": "uno "})));
}

#[test]
fn fences_extra_text_and_trailing_commas_are_ignored() {
    let v = parse("Aquí va:\n```json\n{\"emojis\": \"🎤🔥\",}\n```\nListo.").unwrap();
    assert_eq!(v, json!({"emojis": "🎤🔥"}));
    // Un cierre de más o que no corresponde.
    assert_eq!(parse(r#"{"a": [1, 2}"#), Some(json!({"a": [1, 2]})));
    assert_eq!(parse(r#"{"a": "x"}]}"#), Some(json!({"a": "x"})));
    // Llaves dentro de las cadenas no cuentan.
    assert_eq!(parse(r#"{"a": "{[no]}", "b": 2"#), Some(json!({"a": "{[no]}", "b": 2})));
    assert_eq!(parse("sin json"), None);
}

/// Lo que devolvió `gpt-oss-20b` en la biblioteca de verdad (acortado): una lista
/// con `items` adentro y, después, el resto de elementos sueltos o en pedazos.
#[test]
fn a_shuffled_batch_from_the_real_library_is_put_back_in_order() {
    let real = r#"[
{"items":[{"n":1,"datos":[{"dato":"Uno","cita":"cita uno"}]},"n",":2","datos",":",[{"dato":"Dos","cita":"cita dos"}]]},
"n",":3","datos",":",[{"dato":"Tres","cita":"cita tres"}],
{"n":4,"datos":[{"dato":"Cuatro","cita":"cita cuatro"}]}
]"#;
    let got = parse_facts_batch(real, 4).expect("se lee");
    let firsts: Vec<&str> = got.iter().map(|d| d.first().map(|f| f.dato.as_str()).unwrap_or("")).collect();
    assert_eq!(firsts, ["Uno", "Dos", "Tres", "Cuatro"]);
}

#[test]
fn an_empty_fact_does_not_throw_away_the_good_ones() {
    // Respuesta real: cinco datos y dos vacíos. Antes se perdían todos.
    let raw = r#"{"datos":[{"dato":"A","cita":"ca"},{},{"dato":"B","cita":"cb"},{},{"dato":"C","cita":"cc"}]}"#;
    let got = parse_facts(raw).unwrap();
    assert_eq!(got.iter().map(|f| f.dato.as_str()).collect::<Vec<_>>(), ["A", "B", "C"]);
    // Y si viene dentro de una lista o de una tanda de una sola canción.
    assert_eq!(parse_facts(r#"[{"datos":[{"dato":"A","cita":"ca"}]}]"#).unwrap().len(), 1);
    assert_eq!(parse_facts(r#"{"items":[{"n":1,"datos":[{"dato":"A","cita":"ca"}]}]}"#).unwrap().len(), 1);
}

#[test]
fn a_cut_batch_keeps_what_arrived() {
    // Se cortó en la tercera canción: las dos primeras sirven.
    let cut = r#"{"items": [{"n": 1, "datos": [{"dato": "Uno", "cita": "c1"}]}, {"n": 2, "datos": [{"dato": "Dos", "cita": "c2"}]}, {"n": 3, "datos": [{"dato": "Tr"#;
    let got = parse_facts_batch(cut, 3).unwrap();
    assert_eq!((got[0].len(), got[1].len()), (1, 1));
    // La tercera llegó sin cita: no sirve.
    assert!(got[2].is_empty());
}

#[test]
fn emojis_and_retold_are_found_even_if_shuffled() {
    assert_eq!(parse_emojis(r#"[{"emojis": "🌙✨"}]"#).as_deref(), Some("🌙✨"));
    let raw = r#"["n", ":1", "emojis", ":", "🐶⚫", {"n": "2", "emojis": "🌊☀️"}]"#;
    let got = parse_emoji_batch(raw, &["Perro negro", "Playa"], &[]).unwrap();
    assert_eq!(got.iter().map(|e| e.as_ref().map(|e| e.emojis.as_str())).collect::<Vec<_>>(), [Some("🐶⚫"), Some("🌊☀️")]);
    let retold =
        parse_retold_batch(r#"{"items": [{"n": 1, "contada": "Un señor serio explica que extraña"#, &[("Te extraño mucho", "Amor")])
            .unwrap();
    assert_eq!(retold[0].as_deref(), Some("Un señor serio explica que extraña"));
}
