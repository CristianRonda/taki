use super::*;

/// Lo que dura la carga con las 2 preguntas de `game_with` (tapa a `trivia::LOADING_MS`).
const LOADING_MS: u64 = 6_325;

fn line(t: u64, s: &str) -> LyricLine {
    LyricLine { t_ms: t, text: s.into() }
}

fn song(i: usize, artist: &str, year: u16, style: &str) -> SongFacts {
    SongFacts {
        id: format!("s{i}"),
        title: format!("Canción {i}"),
        artist: artist.into(),
        year: Some(year),
        album: Some(format!("Disco {i}")),
        cover: Some(format!("/media/s{i}.cover.jpg")),
        style: Some(style.into()),
        duration_ms: 200_000,
        lyrics: vec![
            line(10_000, &format!("Primera línea de la canción {i}")),
            line(20_000, &format!("Segunda línea que sigue {i}")),
            line(30_000, "Este es el coro que se repite"),
            line(40_000, &format!("Después del coro viene esto {i}")),
            line(50_000, "Este es el coro que se repite"),
            line(60_000, &format!("Y así se termina todo {i}")),
        ],
        has_vocals: i.is_multiple_of(2),
        has_instrumental: true,
        emojis: i.is_multiple_of(3).then(|| "🐶⚫".to_string()),
        retold: (i % 3 == 1)
            .then(|| Retold { line: format!("Segunda línea que sigue {i}"), text: format!("Lo que viene luego, número {i}") }),
        facts: if i.is_multiple_of(4) {
            vec![FactRef {
                id: i as i64,
                text: format!("La {i} salió en un disco"),
                falso: format!("La {i} salió en otro disco"),
                approved: i.is_multiple_of(8),
                quiz: None,
            }]
        } else {
            vec![]
        },
        artist_facts: vec![],
        emoji_lookalikes: vec![],
    }
}

fn library() -> Vec<SongFacts> {
    let artists = ["Ana Torres", "Los Mora", "Sin Nombre", "Carla", "Diego Ruiz", "Banda Sol"];
    (0..12).map(|i| song(i, artists[i % artists.len()], 1990 + i as u16, if i % 2 == 0 { "pop" } else { "rock" })).collect()
}

#[test]
fn speed_points_go_from_1000_to_500() {
    assert_eq!(speed_points(0, 15_000), 1000);
    assert_eq!(speed_points(15_000, 15_000), 500);
    assert_eq!(speed_points(7_500, 15_000), 750);
    assert_eq!(speed_points(99_000, 15_000), 500);
}

#[test]
fn year_points_lose_100_per_year_and_with_time() {
    assert_eq!(year_points(1997, 1997, 0, 20_000), 1000);
    assert_eq!(year_points(1999, 1997, 0, 20_000), 800);
    assert_eq!(year_points(1999, 1997, 20_000, 20_000), 400);
    assert_eq!(year_points(1980, 1997, 0, 20_000), 0);
}

#[test]
fn team_goes_with_the_most_voted() {
    assert_eq!(team_pick(&[(0, 600), (0, 900), (1, 3100)]), Some((0, 750)));
}

#[test]
fn tie_goes_to_the_fastest_on_average() {
    // Vale (B) a 0,9 s y Luis (A) a 2,2 s: se van con B.
    assert_eq!(team_pick(&[(1, 900), (0, 2200)]), Some((1, 900)));
    assert_eq!(team_pick(&[]), None);
}

#[test]
fn year_is_the_median_or_the_average_of_two() {
    assert_eq!(team_year(&[(1996, 3000), (1999, 4200), (2008, 6800)]), Some((1999, 4666)));
    assert_eq!(team_year(&[(1997, 2100), (1985, 4400)]), Some((1991, 3250)));
    assert_eq!(team_year(&[(2000, 1000)]), Some((2000, 1000)));
}

fn v(p: &str, c: u16, ms: u32) -> Vote {
    Vote { player: p.into(), choice: c, ms, tag: None }
}

#[test]
fn blame_tags_when_the_team_got_it_wrong() {
    let r = score_team(2, QuestionKind::Intro, 0, 15_000, vec![v("luis", 0, 2200), v("vale", 1, 900)]);
    assert_eq!(r.choice, Some(1));
    assert!(!r.correct);
    assert_eq!(r.points, 0);
    assert_eq!(r.votes[0].player, "vale", "de la más rápida a la más lenta");
    assert_eq!(r.votes[0].tag, Some(BlameTag::Blame));
    assert_eq!(r.votes[1].tag, Some(BlameTag::Right));
}

#[test]
fn saved_when_the_team_got_it_right() {
    let r = score_team(0, QuestionKind::Intro, 0, 15_000, vec![v("diego", 0, 600), v("ana", 0, 900), v("majo", 1, 3100)]);
    assert!(r.correct);
    assert_eq!(r.points, speed_points(750, 15_000));
    let majo = r.votes.iter().find(|v| v.player == "majo").unwrap();
    assert_eq!(majo.tag, Some(BlameTag::Saved));
    assert!(r.votes.iter().filter(|v| v.player != "majo").all(|v| v.tag.is_none()));
}

#[test]
fn nobody_to_blame_when_everyone_was_wrong() {
    let r = score_team(0, QuestionKind::Cover, 2, 15_000, vec![v("a", 0, 600), v("b", 0, 900)]);
    assert!(r.votes.iter().all(|v| v.tag.is_none()));
}

#[test]
fn year_tags_near_and_far() {
    let r = score_team(0, QuestionKind::Year, 1997, 20_000, vec![v("diego", 1996, 3000), v("ana", 1999, 4200), v("majo", 2008, 6800)]);
    assert_eq!(r.choice, Some(1999));
    assert_eq!(r.points, year_points(1999, 1997, 4666, 20_000));
    assert_eq!(r.votes.iter().find(|v| v.player == "diego").unwrap().tag, Some(BlameTag::Near));
    assert_eq!(r.votes.iter().find(|v| v.player == "majo").unwrap().tag, Some(BlameTag::Far));
}

#[test]
fn no_answer_no_points() {
    let r = score_team(1, QuestionKind::Intro, 0, 15_000, vec![]);
    assert_eq!((r.choice, r.points, r.correct), (None, 0, false));
}

#[test]
fn chorus_is_the_most_repeated_line() {
    let s = song(1, "X", 2000, "pop");
    assert_eq!(chorus_ms(&s.lyrics), 30_000);
    assert_eq!(chorus_ms(&[]), 30_000);
    let plain: Vec<LyricLine> = (0..9).map(|i| line(i * 1000, &format!("línea distinta número {i}"))).collect();
    assert_eq!(chorus_ms(&plain), 3000);
}

#[test]
fn compilations_are_skipped() {
    assert!(is_compilation("Gold"));
    assert!(is_compilation("Las Más Grandes"));
    assert!(is_compilation("Greatest Hits"));
    assert!(is_compilation("Singles"));
    assert!(is_compilation("Sus Grandes Éxitos"));
    assert!(!is_compilation("Bipolar"));
    assert!(!is_compilation("Dreaming Of You"));
}

#[test]
fn templates_have_the_right_answer_among_the_options() {
    let lib = library();
    for s in &lib {
        for q in templates_for(s, &lib, 0) {
            let a = q.answer.expect("respuesta");
            match q.kind {
                QuestionKind::Year => assert_eq!(Some(a), s.year),
                QuestionKind::Intro | QuestionKind::Vocals => assert_eq!(q.options[a as usize], s.artist),
                QuestionKind::Cover => assert_eq!(q.options[a as usize], s.title),
                QuestionKind::Lyric => {
                    assert_eq!(q.options.len(), 4);
                    let i = s.lyrics.iter().position(|l| Some(l.text.as_str()) == q.line.as_deref()).unwrap();
                    assert_eq!(q.options[a as usize], s.lyrics[i + 1].text);
                    // El pedazo se corta antes de que se cante la respuesta.
                    let c = q.clip.as_ref().unwrap();
                    assert!(c.end_ms.unwrap() < s.lyrics[i + 1].t_ms);
                }
                QuestionKind::TrueFalse => assert_eq!(q.options, vec!["Verdadero", "Falso"]),
                QuestionKind::Emoji => {
                    assert_eq!(q.options[a as usize], s.title);
                    assert_eq!(q.line, s.emojis);
                }
                QuestionKind::Retold => {
                    assert_eq!(q.options[a as usize], s.title);
                    // Al revelar suena desde la línea original.
                    assert_eq!(q.after.as_ref().unwrap().start_ms, 20_000 - 1_200);
                }
                QuestionKind::Fact => {
                    let f = &s.facts[0];
                    assert_eq!(q.line.as_deref(), Some(if a == 0 { f.text.as_str() } else { f.falso.as_str() }));
                    // Al revelar se ve el dato de verdad.
                    assert_eq!(q.fact.as_ref().unwrap().text, f.text);
                    assert!(q.hidden().fact.is_none());
                }
            }
            if !q.options.is_empty() && !matches!(q.kind, QuestionKind::TrueFalse | QuestionKind::Fact) {
                assert_eq!(q.options.len(), 4);
                let mut o = q.options.clone();
                o.sort();
                o.dedup();
                assert_eq!(o.len(), 4, "sin opciones repetidas: {:?}", q.options);
            }
        }
    }
}

#[test]
fn vocals_only_with_the_separated_voice() {
    let lib = library();
    assert!(template(QuestionKind::Vocals, &lib[1], &lib, 0).is_none());
    let q = template(QuestionKind::Vocals, &lib[2], &lib, 0).unwrap();
    assert_eq!(q.clip.unwrap().track, Track::Vocals);
    assert_eq!(q.after.unwrap().track, Track::Original);
}

#[test]
fn true_false_plays_another_song_by_the_artist() {
    let lib = library();
    // s0 y s6 son de «Ana Torres».
    let q = template(QuestionKind::TrueFalse, &lib[0], &lib, 0).unwrap();
    assert_eq!(q.after.unwrap().song_id, "s6");
    assert_eq!(q.playing.unwrap().id, "s6");
}

#[test]
fn templates_are_stable_and_variants_change() {
    let lib = library();
    let a = template(QuestionKind::Intro, &lib[3], &lib, 0);
    assert_eq!(a, template(QuestionKind::Intro, &lib[3], &lib, 0));
    let differs = (1..6).any(|v| template(QuestionKind::Intro, &lib[3], &lib, v) != a);
    assert!(differs);
}

#[test]
fn hidden_question_has_no_answer() {
    let lib = library();
    let q = template(QuestionKind::Intro, &lib[0], &lib, 0).unwrap().hidden();
    assert!(q.answer.is_none() && q.song.is_none() && q.after.is_none());
    assert!(q.clip.is_some());
    // En la del año la canción se ve (lo que se pregunta es el año).
    let y = template(QuestionKind::Year, &lib[0], &lib, 0).unwrap().hidden();
    assert!(y.answer.is_none() && y.song.is_some());
}

fn cand(id: &str, song: &str, kind: QuestionKind, asked: u32, recent: bool) -> Candidate {
    Candidate { id: id.into(), song_id: song.into(), kind, asked, recent }
}

#[test]
fn picks_unseen_first_and_never_the_same_song_twice() {
    let mut cs = vec![];
    for s in 0..20 {
        for (k, kind) in QuestionKind::ALL.into_iter().enumerate() {
            cs.push(cand(&format!("{s}-{k}"), &format!("s{s}"), kind, if s < 10 { 1 } else { 0 }, false));
        }
    }
    let got = pick_questions(&cs, 8, 7);
    assert_eq!(got.len(), 8);
    assert!(got.iter().all(|&i| cs[i].asked == 0), "las nunca vistas primero");
    let songs: HashSet<&str> = got.iter().map(|&i| cs[i].song_id.as_str()).collect();
    assert_eq!(songs.len(), 8);
    let kinds: HashSet<QuestionKind> = got.iter().map(|&i| cs[i].kind).collect();
    assert!(kinds.len() >= 4, "bien mezcladas: {kinds:?}");
    for w in got.windows(2) {
        assert_ne!(cs[w[0]].kind, cs[w[1]].kind, "dos seguidas del mismo tipo");
    }
}

#[test]
fn recent_ones_only_when_nothing_else() {
    let cs = vec![
        cand("a", "s1", QuestionKind::Intro, 0, true),
        cand("b", "s2", QuestionKind::Intro, 3, false),
        cand("c", "s3", QuestionKind::Year, 0, false),
    ];
    let got = pick_questions(&cs, 2, 1);
    let ids: HashSet<&str> = got.iter().map(|&i| cs[i].id.as_str()).collect();
    assert_eq!(ids, HashSet::from(["b", "c"]));
    assert_eq!(fresh_count(&cs), 1);
    // Si no alcanza, también las recientes.
    assert_eq!(pick_questions(&cs, 3, 1).len(), 3);
}

// ---------- la partida ----------

fn players(n: usize) -> Vec<(Id, String, String)> {
    (0..n).map(|i| (format!("p{i}"), format!("P{i}"), "#FF4FA3".to_string())).collect()
}

fn game_with(versus: bool, blame: bool) -> TriviaGame {
    let lib = library();
    let mut g = TriviaGame::new(TriviaSettings { versus, blame, length: 8, ..Default::default() }, None);
    if !versus {
        let _ = g.roster.put("p0", Some(0));
        let _ = g.roster.put("p1", Some(0));
        let _ = g.roster.put("p2", Some(1));
    }
    g.start(g.settings.clone(), &players(3), 0).unwrap();
    assert_eq!(g.stage, TriviaStage::Loading);
    let qs = vec![template(QuestionKind::Intro, &lib[0], &lib, 0).unwrap(), template(QuestionKind::Year, &lib[1], &lib, 0).unwrap()];
    g.load(qs, vec![]);
    g
}

const ON: &dyn Fn(&str) -> bool = &|_| true;

#[test]
fn loading_lasts_like_the_animation() {
    assert_eq!(loading_ms(1), 5_800);
    assert!(loading_ms(12) > 10_000 && loading_ms(12) < 11_500);
    assert!(loading_ms(20) > loading_ms(12));
}

#[test]
fn a_whole_game_with_teams() {
    let mut g = game_with(false, true);
    assert!(!g.tick(1000, ON), "la animación de carga dura un rato");
    assert_eq!(g.until, loading_ms(2));
    assert!(g.tick(LOADING_MS, ON));
    assert_eq!(g.stage, TriviaStage::Question);
    assert!(g.questions[0].answer.is_none(), "la respuesta no se ve mientras se responde");
    let right = g.all[0].answer.unwrap();
    let t0 = LOADING_MS;
    g.answer("p0", right, t0 + 1000).unwrap();
    assert_eq!(g.answer("p0", right, t0 + 1100), Err(TriviaError::AlreadyAnswered));
    g.answer("p1", (right + 1) % 4, t0 + 2000).unwrap();
    assert_eq!(g.answer("intruso", 0, t0 + 2000), Err(TriviaError::NotPlaying));
    assert!(!g.tick(t0 + 2500, ON), "falta p2");
    g.answer("p2", (right + 1) % 4, t0 + 3000).unwrap();
    assert!(g.tick(t0 + 3000, ON), "ya respondieron todos");
    assert_eq!(g.stage, TriviaStage::Answer);
    assert_eq!(g.questions[0].answer, Some(right));
    let r = &g.results[0];
    // Empate 1 a 1 en Rojo: se van con p0, que respondió más rápido.
    assert!(r[0].correct);
    assert_eq!(r[0].points, speed_points(1000, 15_000));
    assert!(!r[1].correct);
    g.tick(t0 + 3000 + ANSWER_MS, ON);
    assert_eq!(g.stage, TriviaStage::Blame);
    g.skip(t0 + 12_000).unwrap();
    assert_eq!(g.stage, TriviaStage::Standings);
    g.skip(t0 + 13_000).unwrap();
    assert_eq!(g.stage, TriviaStage::Question);
    assert_eq!(g.current, 1);
    assert_eq!(g.deadline - g.started_at, 20_000, "la del año tiene 5 s más");
    // Nadie responde: se cierra sola.
    assert!(g.tick(g.deadline, ON));
    assert_eq!(g.stage, TriviaStage::Answer);
    assert!(g.results[1].iter().all(|r| r.points == 0));
    g.tick(g.until, ON);
    assert_eq!(g.stage, TriviaStage::Standings, "sin votos no hay a quién echarle la culpa");
    g.tick(g.until, ON);
    assert_eq!(g.stage, TriviaStage::Final);
    assert_eq!(g.winners, vec![0]);
}

#[test]
fn versus_skips_blame_and_each_one_plays_alone() {
    let mut g = game_with(true, true);
    assert_eq!(g.teams.len(), 3);
    g.tick(LOADING_MS, ON);
    g.answer("p1", g.all[0].answer.unwrap(), LOADING_MS + 500).unwrap();
    g.skip(LOADING_MS + 600).unwrap();
    g.skip(LOADING_MS + 700).unwrap();
    assert_eq!(g.stage, TriviaStage::Standings);
    assert_eq!(g.totals(), vec![0, speed_points(500, 15_000), 0]);
}

#[test]
fn blame_can_be_turned_off_mid_game() {
    let mut g = game_with(false, true);
    g.tick(LOADING_MS, ON);
    g.answer("p0", 0, LOADING_MS + 500).unwrap();
    g.skip(LOADING_MS + 600).unwrap();
    g.skip(LOADING_MS + 700).unwrap();
    assert_eq!(g.stage, TriviaStage::Blame);
    g.set_blame(false, LOADING_MS + 800);
    assert_eq!(g.stage, TriviaStage::Standings);
}

#[test]
fn pause_moves_the_deadline() {
    let mut g = game_with(false, true);
    g.tick(LOADING_MS, ON);
    let d = g.deadline;
    g.pause(LOADING_MS + 1000);
    assert!(!g.tick(d + 50_000, ON));
    assert!(g.answer("p0", 0, d).is_err(), "en pausa no se responde");
    g.resume(LOADING_MS + 11_000);
    assert_eq!(g.deadline, d + 10_000);
    assert_eq!(g.stage, TriviaStage::Question);
}

#[test]
fn year_answers_must_be_years() {
    let mut g = game_with(false, true);
    g.tick(LOADING_MS, ON);
    g.skip(LOADING_MS).unwrap();
    g.skip(LOADING_MS).unwrap();
    g.skip(LOADING_MS).unwrap();
    assert_eq!(g.all[g.current as usize].kind, QuestionKind::Year);
    assert_eq!(g.answer("p0", 3, LOADING_MS + 100), Err(TriviaError::BadAnswer));
    assert!(g.answer("p0", 1999, LOADING_MS + 100).is_ok());
}

#[test]
fn forming_first_when_there_are_no_teams() {
    let mut g = TriviaGame::new(TriviaSettings::default(), None);
    g.start(TriviaSettings::default(), &players(4), 0).unwrap();
    assert_eq!(g.stage, TriviaStage::Forming);
    assert_eq!(g.teams_done(0), Err(TriviaError::EmptyTeam));
    g.roster.shuffle(&["p0".into(), "p1".into(), "p2".into(), "p3".into()], 3);
    g.teams_done(0).unwrap();
    assert_eq!(g.stage, TriviaStage::Loading);
    assert_eq!(g.teams.len(), 2);
}

#[test]
fn reuses_the_teams_of_the_night() {
    let teams = vec![
        Team { name: "Los Duros".into(), color: "#FF7A59".into(), members: vec!["p0".into(), "p1".into()] },
        Team { name: "Azul".into(), color: "#3FD8FF".into(), members: vec!["p2".into()] },
    ];
    let mut g = TriviaGame::new(TriviaSettings::default(), Some(teams));
    g.start(TriviaSettings::default(), &players(3), 0).unwrap();
    assert_eq!(g.stage, TriviaStage::Loading);
    assert_eq!(g.teams[0].name, "Los Duros");
}

#[test]
fn late_joiner_in_versus_gets_a_place() {
    let mut g = game_with(true, false);
    g.tick(LOADING_MS, ON);
    g.skip(LOADING_MS).unwrap();
    g.late_joiner("p9", "Kevin", "#FFB547");
    assert_eq!(g.teams.len(), 4);
    assert_eq!(g.results[0].len(), 4);
    assert_eq!(g.totals().len(), 4);
}

#[test]
fn view_hides_the_secrets() {
    let mut g = game_with(false, true);
    g.tick(LOADING_MS, ON);
    g.answer("p0", 1, LOADING_MS + 100).unwrap();
    let v = g.view();
    assert!(v.all.is_empty() && v.votes.is_empty());
    assert_eq!(v.answered, vec!["p0".to_string()]);
    assert_eq!(v.questions.len(), 1);
    assert!(v.questions[0].answer.is_none());
    let json = serde_json::to_string(&v).unwrap();
    assert!(!json.contains("\"votes\":{"));
}

#[test]
fn lyric_options_skip_instrumental_marks() {
    let mut lib = library();
    for s in &mut lib {
        s.lyrics.insert(1, LyricLine { t_ms: s.lyrics[0].t_ms + 1, text: "♪ (instrumental) ♪".into() });
    }
    for s in &lib {
        if let Some(q) = template(QuestionKind::Lyric, s, &lib, 0) {
            assert!(q.options.iter().all(|o| !o.contains('♪')), "{:?}", q.options);
            assert!(!q.line.unwrap_or_default().contains('♪'));
        }
    }
}

#[test]
fn the_lyric_clip_starts_at_the_line_and_stops_before_the_answer() {
    let lib = library();
    let mut seen = 0;
    for s in &lib {
        let Some(q) = template(QuestionKind::Lyric, s, &lib, 0) else { continue };
        let i = s.lyrics.iter().position(|l| Some(l.text.trim()) == q.line.as_deref()).unwrap();
        let (line, next) = (s.lyrics[i].t_ms, s.lyrics[i + 1].t_ms);
        let c = q.clip.clone().unwrap();
        assert!(c.start_ms <= line && line - c.start_ms <= 1_500, "arranca en la línea: {} vs {line}", c.start_ms);
        assert!(c.end_ms.unwrap() < next, "se calla antes de la respuesta");
        assert_eq!(q.after.clone().unwrap().start_ms, c.end_ms.unwrap(), "al revelar sigue desde ahí");
        // Mientras responden sigue la música sin voz desde el corte (no el tic-tac).
        match &q.bed {
            Some(b) => assert!(s.has_instrumental && b.track == Track::Instrumental && b.start_ms == c.end_ms.unwrap()),
            None => assert!(!s.has_instrumental),
        }
        seen += 1;
    }
    assert!(seen > 0);
}

#[test]
fn retime_follows_the_lyrics_of_today() {
    let lib = library();
    let s = lib.iter().find(|s| template(QuestionKind::Lyric, s, &lib, 0).is_some()).unwrap();
    let mut q = template(QuestionKind::Lyric, s, &lib, 0).unwrap();
    // Una pregunta vieja: empezaba 9 s antes.
    q.clip.as_mut().unwrap().start_ms = 0;
    let mut moved = s.clone();
    for l in &mut moved.lyrics {
        l.t_ms += 2_000;
    }
    assert!(retime(&mut q, &moved, None));
    let i = moved.lyrics.iter().position(|l| Some(l.text.trim()) == q.line.as_deref()).unwrap();
    let c = q.clip.unwrap();
    assert!(moved.lyrics[i].t_ms - c.start_ms <= 1_500);
    assert!(c.end_ms.unwrap() < moved.lyrics[i + 1].t_ms);
    // «Año» suena desde el coro: se corre con la letra.
    let mut y = template(QuestionKind::Year, s, &lib, 0).unwrap();
    let before = y.clip.clone().unwrap().start_ms;
    assert!(retime(&mut y, &moved, None));
    assert_eq!(y.clip.unwrap().start_ms, before + 2_000);
    // «¿Quién la canta?» desde el comienzo: no se toca.
    let mut intro = template(QuestionKind::Intro, s, &lib, 0).unwrap();
    let before = intro.clone();
    assert!(retime(&mut intro, &moved, None));
    assert_eq!(intro, before);
}

#[test]
fn retime_moves_everything_that_plays_the_chorus() {
    let lib = library();
    let mut moved: Vec<SongFacts> = lib.clone();
    for s in &mut moved {
        for l in &mut s.lyrics {
            l.t_ms += 3_000;
        }
    }
    let by = |id: &str| moved.iter().find(|s| s.id == id);
    for (i, s) in lib.iter().enumerate() {
        for mut q in templates_for(s, &lib, 0) {
            let fresh = match q.kind {
                QuestionKind::Fact => s.facts.iter().find_map(|f| (fact_id(f.id) == q.id).then(|| fact_question(&moved[i], f, 0))),
                k => Some(template(k, &moved[i], &moved, 0)),
            }
            .flatten()
            .unwrap();
            let other = q.playing.as_ref().and_then(|p| by(&p.id));
            assert!(retime(&mut q, &moved[i], other), "{:?}", q.kind);
            // Con la letra corrida, lo que suena queda igual que si se armara hoy.
            assert_eq!((&q.clip, &q.bed, &q.after), (&fresh.clip, &fresh.bed, &fresh.after), "{:?} de {}", q.kind, s.id);
        }
    }
}

#[test]
fn retime_says_when_the_line_is_gone() {
    let lib = library();
    let s = &lib[0];
    let mut q = template(QuestionKind::Lyric, s, &lib, 0).unwrap();
    let before = q.clone();
    // Otra letra: la línea de la pregunta ya no está.
    let mut other = s.clone();
    for l in &mut other.lyrics {
        l.text = format!("{} (otra versión)", l.text).replace("línea", "frase");
    }
    other.lyrics[2].text = "Una letra completamente distinta".into();
    other.lyrics[4].text = "Una letra completamente distinta".into();
    assert!(!retime(&mut q, &other, None));
    assert_eq!(q, before, "lo que suena se deja como estaba");
    // La línea sigue, pero ahora sigue otra cosa: tampoco vale (la respuesta cambió).
    let i = s.lyrics.iter().position(|l| Some(l.text.trim()) == q.line.as_deref()).unwrap();
    let mut next = s.clone();
    for j in 0..next.lyrics.len() {
        if next.lyrics[j].text.trim() == s.lyrics[i + 1].text.trim() {
            next.lyrics[j].text = "Ahora aquí va otra cosa".into();
        }
    }
    assert!(!retime(&mut q, &next, None));
    // «Letra contada raro»: si su línea ya no está, al revelar suena el coro.
    let r = lib.iter().find(|s| s.retold.is_some()).unwrap();
    let mut t = template(QuestionKind::Retold, r, &lib, 0).unwrap();
    assert!(retime(&mut t, r, None));
    let mut gone = r.clone();
    gone.lyrics.retain(|l| !has_line(std::slice::from_ref(l), &r.retold.as_ref().unwrap().line));
    assert!(!retime(&mut t, &gone, None));
    assert_eq!(t.after.unwrap().start_ms, chorus_ms(&gone.lyrics) - 2_000);
}

#[test]
fn retold_is_asked_again_only_when_its_line_is_gone() {
    let lyrics = vec![
        line(1_000, "Así que no te vayas de mi lado amor"),
        line(5_000, "Que la noche es larga y fría"),
        line(9_000, "Así que no te vayas de mi lado amor"),
    ];
    // La línea sigue (aunque con otras mayúsculas o tildes): se conserva.
    assert!(!retold_is_stale(Some("así que no te vayas de mi lado amor "), true, "Mi lado", &lyrics));
    // Ya no está: se vuelve a pedir.
    assert!(retold_is_stale(Some("Tú me dejaste sola en la ciudad"), true, "Mi lado", &lyrics));
    // Se le pasó a la IA y no la contó: si la línea sigue, no se gasta otra consulta.
    assert!(!retold_is_stale(Some("Que la noche es larga y fría"), false, "Mi lado", &lyrics));
    // No había línea buena y ahora sí: se pide.
    assert!(retold_is_stale(None, false, "Mi lado", &lyrics));
    // Ni ahora la hay (todas tienen el título): se queda como intentada.
    assert!(!retold_is_stale(None, false, "No te vayas", &lyrics[..1]));
    // Contada sin la línea guardada (de antes): no se sabe, se conserva.
    assert!(!retold_is_stale(None, true, "Mi lado", &lyrics));
    // Sin letra no se decide nada.
    assert!(!retold_is_stale(Some("Tú me dejaste sola en la ciudad"), true, "Mi lado", &[]));
}

#[test]
fn only_the_questions_still_to_come_can_change() {
    let mut g = game_with(false, true);
    assert_eq!(g.upcoming_mut().len(), 2, "cargando: todas");
    g.tick(LOADING_MS, ON);
    assert_eq!(g.stage, TriviaStage::Question);
    // La que está en pantalla ya no se toca.
    let up = g.upcoming_mut();
    assert_eq!(up.len(), 1);
    assert_eq!(up[0].kind, QuestionKind::Year);
}

#[test]
fn retime_picks_the_repeated_line_followed_by_the_answer() {
    let lib = library();
    let mut s = lib[0].clone();
    let at = |t: u64, x: &str| LyricLine { t_ms: t, text: x.into() };
    s.lyrics = vec![
        at(0, "Muchacho malo de mi vida"),
        at(4_000, "no me dejes así de sola"),
        at(30_000, "Muchacho malo de mi vida"),
        at(34_000, "vuelve que te estoy esperando"),
    ];
    let mut q = Question {
        id: "lyric:x".into(),
        kind: QuestionKind::Lyric,
        prompt: "¿Qué sigue?".into(),
        line: Some("Muchacho malo de mi vida".into()),
        options: vec!["no me dejes así de sola".into(), "vuelve que te estoy esperando".into()],
        answer: Some(1),
        clip: None,
        bed: None,
        after: None,
        picture: None,
        song: Some(s.song_ref()),
        playing: None,
        fact: None,
    };
    assert!(retime(&mut q, &s, None));
    let c = q.clip.unwrap();
    assert!(c.start_ms >= 28_000 && c.end_ms.unwrap() < 34_000, "{c:?}");
}

#[test]
fn solo_voz_then_the_music_keeps_going() {
    let lib = library();
    let s = lib.iter().find(|s| s.has_vocals).unwrap();
    let q = template(QuestionKind::Vocals, s, &lib, 0).unwrap();
    let voice = q.clip.clone().unwrap();
    assert_eq!(voice.track, Track::Vocals);
    let end = voice.end_ms.expect("la voz sola se corta");
    assert!(end > voice.start_ms + 4_000 && end <= voice.start_ms + 9_500, "{voice:?}");
    let bed = q.bed.clone().expect("después, la música");
    assert_eq!((bed.track, bed.start_ms, bed.end_ms), (Track::Instrumental, end, None));
    // Se ve mientras se responde (no es la respuesta).
    assert!(q.hidden().bed.is_some());
    // Sin pista de karaoke, la voz sigue sola.
    let mut solo = s.clone();
    solo.has_instrumental = false;
    let q = template(QuestionKind::Vocals, &solo, &lib, 0).unwrap();
    assert!(q.clip.unwrap().end_ms.is_none() && q.bed.is_none());
}

#[test]
fn true_false_plays_its_song() {
    let lib = library();
    for s in &lib {
        let Some(q) = template(QuestionKind::TrueFalse, s, &lib, 0) else { continue };
        assert_eq!(q.clip.as_ref().map(|c| c.song_id.as_str()), Some(s.id.as_str()));
        // Una vieja, armada en silencio, la recibe al jugarse.
        let mut old = Question { clip: None, ..q };
        assert!(retime(&mut old, s, None));
        assert!(old.clip.is_some());
        return;
    }
    panic!("ninguna de verdadero o falso");
}

#[test]
fn emoji_options_are_the_lookalikes_the_ai_picked() {
    let mut all = library();
    all[0].emojis = Some("🌙✨".into());
    // Una que ya no está en la biblioteca no sale; las otras dos sí, y la tercera se completa.
    all[0].emoji_lookalikes = vec!["Canción 3".into(), "canción 7".into(), "Una que borraron".into()];
    for v in 0..6 {
        let q = template(QuestionKind::Emoji, &all[0], &all, v).unwrap();
        let wrong: Vec<&String> = q.options.iter().enumerate().filter(|(i, _)| Some(*i as u16) != q.answer).map(|(_, o)| o).collect();
        assert_eq!(q.options[q.answer.unwrap() as usize], "Canción 0");
        assert!(wrong.iter().any(|o| *o == "Canción 3") && wrong.iter().any(|o| *o == "Canción 7"), "variante {v}: {wrong:?}");
        assert!(!q.options.iter().any(|o| o == "Una que borraron"));
        assert_eq!(q.options.len(), 4);
    }
}

#[test]
fn a_fact_with_a_question_plays_with_four_options_and_old_ones_as_true_or_false() {
    let s = song(4, "Ana Torres", 1994, "pop");
    let quiz = FactQuiz {
        question: "¿Con quién la cantó a dúo?".into(),
        answer: "Carla".into(),
        wrong: vec!["Diego".into(), "Mora".into(), "Sol".into()],
    };
    let f = FactRef { id: 9, text: "La cantó a dúo con Carla.".into(), falso: String::new(), approved: true, quiz: Some(quiz) };
    for v in 0..6 {
        let q = fact_question(&s, &f, v).unwrap();
        assert_eq!((q.prompt.as_str(), q.line.as_deref()), ("¿Te la sabes?", Some("¿Con quién la cantó a dúo?")));
        assert_eq!(q.options.len(), 4);
        assert_eq!(q.options[q.answer.unwrap() as usize], "Carla", "variante {v}");
        assert_eq!(q.fact.as_ref().unwrap().text, "La cantó a dúo con Carla.");
    }
    // Las opciones se mezclan: la correcta no queda siempre en el mismo lugar.
    let spots: std::collections::HashSet<u16> = (0..12).map(|v| fact_question(&s, &f, v).unwrap().answer.unwrap()).collect();
    assert!(spots.len() > 1);
    // Un dato de antes, sin pregunta: «¿verdadero o falso?»; sin versión falsa, no sale.
    let old = FactRef { quiz: None, falso: "La cantó sola.".into(), ..f.clone() };
    assert_eq!(fact_question(&s, &old, 0).unwrap().options, ["Verdadero", "Falso"]);
    assert!(fact_question(&s, &FactRef { falso: String::new(), ..old }, 0).is_none());
}
