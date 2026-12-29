use super::*;

const MD: &str = "# Supported Models

## Production Models

| MODEL ID | SPEED (T/SEC) | PRICE PER 1M TOKENS | RATE LIMITS (DEVELOPER PLAN) | CONTEXT WINDOW (TOKENS) | MAX COMPLETION TOKENS | MAX FILE SIZE |
| ----- | ----- | ----- | ----- | ----- | ----- | ----- |
| [![Meta](https://console.groq.com/_next/image?url=x.png)Llama 3.1 8B](/docs/model/llama-3.1-8b-instant)Enterprisellama-3.1-8b-instant | 560 | ContactSales | 250K TPM1K RPM | 131,072 | 131,072 | \\- |
| [![OpenAI](https://console.groq.com/_next/image?url=y.png)GPT OSS 20B](/docs/model/openai/gpt-oss-20b)openai/gpt-oss-20b | 1000 | $0.17 input$0.36 output | 250K TPM1K RPM | 131,072 | 65,536 | \\- |
| [![OpenAI](https://console.groq.com/_next/image?url=y.png)GPT OSS 120B](/docs/model/gpt-oss-120b)openai/gpt-oss-120b | 500 | $0.33 input$0.71 output | 250K TPM1K RPM | 131,072 | 65,536 | \\- |
| [![OpenAI](https://console.groq.com/_next/image?url=z.png)Whisper Large V3 Turbo](/docs/model/whisper-large-v3-turbo)whisper-large-v3-turbo | \\- | $0.04 per hour | 200K ASH300 RPM | \\- | \\- | 100 MB |

## Preview Models

| MODEL ID | SPEED (T/SEC) | PRICE PER 1M TOKENS  | RATE LIMITS | CONTEXT WINDOW (TOKENS) | MAX COMPLETION TOKENS | MAX FILE SIZE |
| ----- | ----- | ----- | ----- | ----- | ----- | ----- |
| [![Qwen](https://x)Qwen 3.8 27B](/docs/model/qwen/qwen3.8-27b)qwen/qwen3.8-27b | 450 | $0.80 input$4.00 output | 250K TPM1K RPM | 131,072 | 40,960 | \\- |
| [![Canopy](https://x)Orpheus V1 English](/docs/model/canopylabs/orpheus-v1-english)canopylabs/orpheus-v1-english | \\- | $22.00 per 1M characters | 50K TPM250 RPM | 4,000 | 50,000 | \\- |
";

#[test]
fn reads_groq_price_table() {
    let rows = parse_price_table(MD);
    let by = |id: &str| rows.iter().find(|r| r.id == id).unwrap_or_else(|| panic!("falta {id}: {rows:#?}"));
    let g = by("openai/gpt-oss-20b");
    assert_eq!((g.price_in, g.price_out, g.tps, g.preview), (Some(0.17), Some(0.36), Some(1000), false));
    assert_eq!(g.name, "GPT OSS 20B");
    // El link sin dueño: el id se completa con lo que viene pegado.
    assert_eq!(by("openai/gpt-oss-120b").price_out, Some(0.71));
    let l = by("llama-3.1-8b-instant");
    assert_eq!((l.price_in, l.tps), (None, Some(560)), "«ContactSales»: sin precio");
    let w = by("whisper-large-v3-turbo");
    assert_eq!((w.per_hour, w.tps), (Some(0.04), None));
    let q = by("qwen/qwen3.8-27b");
    assert!(q.preview && q.price_out == Some(4.0));
    assert_eq!(by("canopylabs/orpheus-v1-english").price_in, None);
    assert_eq!(rows.len(), 6);
}

#[test]
fn kinds_and_quality_by_name() {
    assert_eq!(kind_of("whisper-large-v3"), ModelKind::Audio);
    assert_eq!(kind_of("canopylabs/orpheus-v1-english"), ModelKind::Other);
    assert_eq!(kind_of("meta-llama/llama-prompt-guard-2-22m"), ModelKind::Other);
    assert_eq!(kind_of("openai/gpt-oss-safeguard-20b"), ModelKind::Other);
    assert_eq!(kind_of("openai/gpt-oss-20b"), ModelKind::Text);
    assert_eq!(quality_of("openai/gpt-oss-20b"), 3);
    assert_eq!(quality_of("openai/gpt-oss-120b"), 4);
    assert_eq!(quality_of("llama-3.1-8b-instant"), 2);
    assert_eq!(quality_of("whisper-large-v3"), 4);
}

#[test]
fn cost_and_cap() {
    let c = text_cost(0.17, 0.36, 500, 120);
    assert!((c - 0.0001282).abs() < 1e-9, "{c}");
    assert!((audio_cost(0.04, 3600.0) - 0.04).abs() < 1e-9);
    assert!((audio_cost(0.04, 2.0) - audio_cost(0.04, 10.0)).abs() < 1e-12, "mínimo 10 s");
    assert!(can_spend(1.99, 2.0));
    assert!(!can_spend(2.0, 2.0));
    assert!(!can_spend(0.0, 0.0), "tope 0: apagada");
}

#[test]
fn emojis_must_not_spell_the_title() {
    assert_eq!(parse_emojis(r#"{"emojis": "🐶⚫"}"#).as_deref(), Some("🐶⚫"));
    assert_eq!(parse_emojis("```json\n{\"emojis\": \"💔🎸\"}\n```").as_deref(), Some("💔🎸"));
    assert!(parse_emojis(r#"{"emojis": "🐶 PERRO"}"#).is_none());
    assert!(parse_emojis("¡Claro! Aquí tienes unos emojis").is_none());
    assert!(parse_emojis(r#"{"emojis": ""}"#).is_none());
}

#[test]
fn retold_must_not_give_the_answer() {
    let ok = parse_retold(
        r#"{"contada": "Me niego rotundamente a ofrecerte una despedida con los labios"}"#,
        "Me Rehúso",
        "Me rehúso a darte un último beso",
    );
    assert!(ok.is_some());
    // Repite «rehúso» (del título) o «último» (de la línea): no sirve.
    assert!(parse_retold(r#"{"contada": "Me rehúso, señora"}"#, "Me Rehúso", "Me rehúso a darte un último beso").is_none());
    assert!(parse_retold(r#"{"contada": "No te doy el último besito"}"#, "Me Rehúso", "Me rehúso a darte un último beso").is_none());
}

#[test]
fn facts_need_a_real_quote() {
    let src = "== Historia ==\nMás es un álbum de Alejandro Sanz publicado en 1997. Es uno de los álbumes más vendidos de la historia en España, con más de dos millones de copias.";
    let raw = r#"{"datos": [{"dato": "Salió en «Más» (1997), uno de los discos más vendidos en España.", "cita": "es uno de los álbumes más vendidos de la historia en España", "falso": "Salió en «Más» (2001)."}, {"dato": "Ganó un Grammy.", "cita": "ganó tres premios Grammy en 1998"}]}"#;
    let facts = parse_facts(raw).unwrap();
    assert_eq!(facts.len(), 2);
    let r = find_quote(src, &facts[0].cita).expect("la primera está");
    assert_eq!(&src[r.0..r.1], "Es uno de los álbumes más vendidos de la historia en España");
    assert!(find_quote(src, &facts[1].cita).is_none(), "la IA inventó la segunda");
    let (pre, hit, post) = quote_context(src, r);
    assert!(pre.ends_with("1997. "), "{pre:?}");
    assert_eq!(hit, "Es uno de los álbumes más vendidos de la historia en España");
    assert_eq!(post, ", con más de dos millones de copias.");
    assert_eq!(section_at(src, r.0).as_deref(), Some("Historia"));
    // Sin tildes, con comillas y espacios distintos también vale.
    assert!(find_quote(src, "  ES UNO de los albumes  «más vendidos» de la historia").is_some());
    assert!(find_quote(src, "corto").is_none());
}

#[test]
fn groq_limits_are_read_and_respected() {
    assert_eq!(parse_reset("7.66s"), Some(7.66));
    assert!((parse_reset("2m59.56s").unwrap() - 179.56).abs() < 1e-9);
    assert_eq!(parse_reset("1h2m"), Some(3720.0));
    assert!((parse_reset("320ms").unwrap() - 0.32).abs() < 1e-9);
    assert_eq!(parse_reset("12"), Some(12.0));
    assert_eq!(parse_reset("ayer"), None);
    let mut info = RateInfo { tok_left: Some(900), tok_reset_s: Some(14.0), ..Default::default() };
    assert_eq!(wait_for_tokens(&info, 1500), Some(14.0), "no alcanza: espera a que se renueve");
    assert_eq!(wait_for_tokens(&info, 600), None);
    info.tok_left = None;
    assert_eq!(wait_for_tokens(&info, 1500), None, "sin datos no se inventa una espera");
    assert!(!is_daily(&RateInfo::default(), 30.0));
    assert!(is_daily(&RateInfo { req_left: Some(0), ..Default::default() }, 30.0));
    assert!(is_daily(&RateInfo::default(), 3600.0));
}

#[test]
fn a_batch_of_emojis_is_one_request_and_each_answer_is_checked_alone() {
    let titles = ["Aquí", "La Incondicional"];
    let pool = ["Aquí", "La Incondicional", "Anillo de compromiso", "Corazón partío", "Luna"];
    let song = |title, artist| BatchSong { title, artist, emojis: true, line: None };
    let p = trivia_batch_prompt(&[song("Aquí", "Berny Herrera"), song("La Incondicional", "Luis Miguel")], &pool);
    assert!(p.contains("1. «Aquí» (Berny Herrera) · Pide: emojis") && p.contains("2. «La Incondicional»") && p.contains(BATCH_MARK));
    assert!(p.contains("- Anillo de compromiso") && p.contains("parecidas"));
    // Sin letra contada en la tanda, ni la pide.
    assert!(!p.contains("contada"));
    // Una con letras no sirve; las demás sí. El orden va por «n», no por lugar.
    // Parecidas: solo las de la lista, con su escritura real, sin la suya ni repetidas.
    let r = r#"{"items": [
        {"n": 2, "emojis": "💍❤️", "parecidas": ["anillo de compromiso", "La Incondicional", "Inventada", "Corazón Partío", "Luna", "Anillo de compromiso"]},
        {"n": 1, "emojis": "AQUI 📍", "parecidas": ["Luna"]},
        {"n": 3, "emojis": "🎸"}]}"#;
    let got = parse_emoji_batch(r, &titles, &pool).unwrap();
    assert_eq!(got[0], None);
    let two = got[1].clone().unwrap();
    assert_eq!(two.emojis, "💍❤️");
    assert_eq!(two.lookalikes, vec!["Anillo de compromiso", "Corazón partío", "Luna"]);
    // Sin «n»: por su lugar en la lista. Sin parecidas también sirve. Las que faltan, None.
    let got = parse_emoji_batch(r#"{"items": [{"emojis": "🌙"}]}"#, &["Luna", "A", "B"], &pool).unwrap();
    assert_eq!(got, vec![Some(EmojiPick { emojis: "🌙".into(), lookalikes: vec![] }), None, None]);
    // Sin la lista, la respuesta de la única canción también sirve; sin nada de lo pedido, nada.
    assert_eq!(parse_emoji_batch(r#"{"emojis": "🌙"}"#, &["Luna"], &pool).unwrap()[0].as_ref().map(|e| e.emojis.as_str()), Some("🌙"));
    assert_eq!(parse_emoji_batch(r#"{"otra": 1}"#, &["Luna"], &pool), None);
}

#[test]
fn a_batch_of_retold_lines_keeps_the_rules_of_each_song() {
    let items = [("Hace tiempo me di cuenta", "Aquí"), ("Contigo aprendí", "Contigo")];
    // Las dos cosas en la misma consulta: cada canción pide solo lo que le falta.
    let p = trivia_batch_prompt(
        &[
            BatchSong { title: "Aquí", artist: "Berny", emojis: true, line: Some("Hace tiempo me di cuenta") },
            BatchSong { title: "Contigo", artist: "Luis", emojis: false, line: Some("Contigo aprendí") },
        ],
        &["Aquí", "Contigo"],
    );
    assert!(p.contains("1. «Aquí» (Berny) · Pide: emojis · Línea: «Hace tiempo me di cuenta»"));
    assert!(p.contains("2. «Contigo» (Luis) · Línea: «Contigo aprendí»\n") && p.contains("\"contada\"") && p.contains("\"emojis\""));
    let r = r#"{"items": [{"n": 1, "contada": "Un señor serio reconoce algo con retraso"}, {"n": 2, "contada": "Contigo descubrí muchas cosas"}]}"#;
    // La segunda usa una palabra de su título: se descarta solo esa.
    assert_eq!(parse_retold_batch(r, &items), Some(vec![Some("Un señor serio reconoce algo con retraso".to_string()), None]));
}

#[test]
fn facts_for_several_songs_come_back_in_their_place() {
    let p = facts_batch_prompt(&[("Aquí", "Berny", "Texto uno."), ("Luna", "Ana", "Texto dos.")]);
    assert!(p.contains("### 1. «Aquí» de Berny\nTexto uno.") && p.contains("### 2. «Luna» de Ana") && p.contains(BATCH_MARK));
    let r = r#"{"items": [
        {"n": 2, "datos": [{"dato": "D", "cita": "C", "falso": "F"}, {"dato": "", "cita": "x"}]},
        {"n": 1, "datos": []}]}"#;
    let got = parse_facts_batch(r, 3).unwrap();
    assert_eq!(got.len(), 3);
    assert!(got[0].is_empty() && got[2].is_empty());
    assert_eq!(got[1].len(), 1);
    assert_eq!(got[1][0].dato, "D");
    assert_eq!(parse_facts_batch(r#"{"otra": 1}"#, 1), None);
}

#[test]
fn background_goes_at_the_set_pace_and_keeps_a_reserve() {
    let r = |left| RateInfo { req_limit: Some(100), req_left: Some(left), ..Default::default() };
    // 30 por hora: una cada 120 s, sepa o no los límites de Groq (sin ráfagas).
    assert_eq!(background_pace(&RateInfo::default(), 0.0, 30), Some(Pace::Drip(120.0)));
    assert_eq!(background_pace(&r(80), 20.0, 30), Some(Pace::Drip(100.0)));
    assert_eq!(background_pace(&r(80), 120.0, 30), None);
    assert_eq!(background_pace(&r(80), f64::MAX, 30), None, "la primera va ya");
    // Más por hora, más rápido; 0 cuenta como 1 y hay un tope.
    assert_eq!(background_pace(&r(80), 0.0, 120), Some(Pace::Drip(30.0)));
    assert_eq!(background_pace(&r(80), 0.0, 0), Some(Pace::Drip(3600.0)));
    assert_eq!(background_pace(&r(80), 0.0, 10_000), Some(Pace::Drip(6.0)));
    // El 20 % del día es para lo que pide el administrador.
    assert_eq!(background_pace(&r(20), 5000.0, 30), Some(Pace::Reserve(864.0)));
    assert_eq!(background_pace(&r(21), 5000.0, 30), None);
    // Con un límite grande, la reserva igual espera al menos un minuto.
    let big = RateInfo { req_limit: Some(14_400), req_left: Some(100), ..Default::default() };
    assert_eq!(background_pace(&big, 0.0, 30), Some(Pace::Reserve(60.0)));
}

fn quiz_raw(pregunta: &str, respuesta: &str, otras: &[&str]) -> RawFact {
    RawFact {
        dato: "Fue número uno en España durante 12 semanas.".into(),
        cita: "estuvo doce semanas en el número uno".into(),
        falso: String::new(),
        pregunta: pregunta.into(),
        respuesta: respuesta.into(),
        otras: otras.iter().map(|o| o.to_string()).collect(),
    }
}

#[test]
fn the_ai_writes_a_short_question_with_four_options() {
    let p = facts_prompt("Aquí", "Berny", "Texto.");
    assert!(p.contains("«pregunta»") && p.contains("«otras»") && p.contains("tuteo") && !p.contains("«falso»"), "{p}");
    let raw = r#"{"datos": [{"pregunta": "¿Cuántas semanas fue número uno en España?", "respuesta": "12", "otras": ["4", "8", "20"], "dato": "D", "cita": "C"}]}"#;
    let f = &parse_facts(raw).unwrap()[0];
    let q = check_quiz(f).expect("sirve");
    assert_eq!(q.question, "¿Cuántas semanas fue número uno en España?");
    assert_eq!((q.answer.as_str(), q.wrong.len()), ("12", 3));
}

#[test]
fn a_question_that_gives_away_the_answer_or_is_long_is_left_out() {
    let ok = ["Italia", "Francia", "México"];
    // Sin «¿» se agrega; las comillas y el punto de la respuesta se quitan.
    let q = check_quiz(&quiz_raw("En qué país se grabó el video?", "«España».", &ok)).unwrap();
    assert_eq!((q.question.as_str(), q.answer.as_str()), ("¿En qué país se grabó el video?", "España"));
    // La respuesta en la pregunta (sin importar tildes ni mayúsculas).
    assert!(check_quiz(&quiz_raw("¿Se grabó en ESPAÑA o en otro país?", "España", &ok)).is_none());
    // No es pregunta, o es muy larga.
    assert!(check_quiz(&quiz_raw("Dónde se grabó el video", "España", &ok)).is_none());
    let long = "¿Es cierto que ".to_string() + &"palabra ".repeat(20) + "?";
    assert!(check_quiz(&quiz_raw(&long, "España", &ok)).is_none());
    // Opciones repetidas o iguales a la respuesta: no alcanzan tres.
    assert!(check_quiz(&quiz_raw("¿Dónde se grabó?", "España", &["Italia", "italia", "ESPAÑA"])).is_none());
    // Una respuesta muy larga no cabe en un botón.
    assert!(check_quiz(&quiz_raw("¿Dónde se grabó?", "en una casa vieja de la costa de Italia", &ok)).is_none());
    // Respuestas cortas («EE. UU.») sí sirven.
    assert_eq!(check_quiz(&quiz_raw("¿Dónde se grabó?", "EE. UU.", &ok)).unwrap().answer, "EE. UU");
}
