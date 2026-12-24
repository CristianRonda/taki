use super::*;
use crate::score::{PitchFrame, RefTrack};
use crate::teams::*;

fn song(id: &str) -> Song {
    Song {
        id: id.into(),
        title: format!("Canción {id}"),
        artist: "Artista".into(),
        duration_s: 200,
        has_lyrics: true,
        synced_lyrics: true,
        has_instrumental: false,
        genre: None,
        genre_label: None,
        year: None,
        album: None,
        cover: None,
        style: None,
        voices: vec![],
    }
}

/// Sala con 5 personas en modo equipos (Ana es la anfitriona).
fn room() -> (Room, Vec<Id>) {
    let mut r = Room::new("LUNA");
    let mut ids = vec![];
    for (i, n) in ["Ana", "Diego", "Majo", "Luis", "Vale"].iter().enumerate() {
        ids.push(r.join(n, crate::PALETTE[i], Character::Oso, 1).unwrap().0.id);
    }
    let t = r.host_token().to_string();
    r.claim_host(&ids[0], &t).unwrap();
    let s = NightSettings { mode: GameMode::Teams, ..NightSettings::default() };
    r.configure(Actor::Player(&ids[0]), s).unwrap();
    (r, ids)
}

fn host(ids: &[Id]) -> Actor<'_> {
    Actor::Player(&ids[0])
}

/// Dos equipos (Ana, Diego, Majo / Luis, Vale) y una canción por equipo, ya listas.
fn ready_to_sing() -> (Room, Vec<Id>) {
    let (mut r, ids) = room();
    for (i, p) in ids.iter().enumerate() {
        r.team_join(p, Some(if i < 3 { 0 } else { 1 })).unwrap();
    }
    r.teams_next(host(&ids), 0, 1).unwrap();
    for (p, s) in [(&ids[0], "a"), (&ids[3], "b")] {
        let it = r.add_item(Actor::Player(p), song(s), ItemStatus::Ready, None).unwrap();
        assert!(r.item(&it).is_some());
    }
    r.teams_next(host(&ids), 0, 1).unwrap();
    r.teams_next(host(&ids), 0, 1).unwrap();
    (r, ids)
}

fn frames(from: u64, n: u64, cents: i32, level: f32) -> Vec<PitchFrame> {
    (0..n).map(|i| PitchFrame { t_ms: from + i * 100, cents: Some(cents), level: Some(level) }).collect()
}

#[test]
fn choosing_teams_and_late_comers() {
    let (mut r, ids) = room();
    let g = r.teams().unwrap();
    assert_eq!((g.stage, g.teams.len()), (TeamsStage::Forming, 2));
    r.team_join(&ids[1], Some(0)).unwrap();
    assert_eq!(r.team_join(&ids[1], Some(7)).unwrap_err(), CoreError::NoSuchTeam);
    assert_eq!(r.teams_next(Actor::Player(&ids[1]), 0, 1).unwrap_err(), CoreError::NotHost);
    assert_eq!(r.teams_next(host(&ids), 0, 1).unwrap_err(), CoreError::EmptyTeam);
    r.team_join(&ids[2], Some(1)).unwrap();
    // El anfitrión puede mover a cualquiera.
    r.team_move(host(&ids), &ids[2], Some(0)).unwrap();
    r.team_move(host(&ids), &ids[3], Some(1)).unwrap();
    r.teams_next(host(&ids), 0, 1).unwrap();
    // Ya no se elige: quien llega entra al equipo más chico.
    assert_eq!(r.team_join(&ids[4], Some(0)).unwrap_err(), CoreError::WrongPhase);
    let (late, _) = r.join("Rosa", "#FF7A59", Character::Oso, 9).unwrap();
    assert_eq!(r.teams().unwrap().team_of(&late.id), Some(1));
    // Un equipo con menos de 2 conectados queda marcado.
    r.set_connected(&ids[3], false);
    assert_eq!(r.view(0).teams.unwrap().short, vec![1]);
}

#[test]
fn shuffle_mode_splits_everyone() {
    let (mut r, ids) = room();
    let s = TeamsSettings { teams: 2, assign: TeamAssign::Shuffle, ..Default::default() };
    r.teams_setup(host(&ids), s, 5).unwrap();
    let sizes: Vec<usize> = r.teams().unwrap().teams.iter().map(|t| t.members.len()).collect();
    assert_eq!(sizes.iter().sum::<usize>(), 5);
    assert!(sizes.iter().all(|s| *s >= 2));
    assert_eq!(r.team_join(&ids[1], Some(0)).unwrap_err(), CoreError::WrongPhase, "se mezcla solo");
    r.teams_shuffle(host(&ids), 6).unwrap();
}

#[test]
fn proposals_merge_duplicates_and_respect_limits() {
    let (mut r, ids) = room();
    for (i, p) in ids.iter().enumerate() {
        r.team_join(p, Some((i % 2) as u8)).unwrap();
    }
    assert_eq!(r.add_item(Actor::Player(&ids[0]), song("x"), ItemStatus::Ready, None).unwrap_err(), CoreError::WrongPhase);
    r.teams_next(host(&ids), 0, 1).unwrap();
    let a = r.add_item(Actor::Player(&ids[0]), song("x"), ItemStatus::Ready, None).unwrap();
    // El otro equipo propone la misma: queda una sola con los dos colores.
    let b = r.add_item(Actor::Player(&ids[1]), song("x"), ItemStatus::Ready, None).unwrap();
    assert_eq!(a, b);
    assert_eq!(r.queue().len(), 1);
    assert_eq!(r.teams().unwrap().proposals[0].teams, vec![0, 1]);
    r.add_item(Actor::Player(&ids[0]), song("y"), ItemStatus::Ready, None).unwrap();
    assert_eq!(r.add_item(Actor::Player(&ids[0]), song("z"), ItemStatus::Ready, None).unwrap_err(), CoreError::TooManyMine);
    // Quitarla: sigue siendo del otro equipo.
    r.remove_item(Actor::Player(&ids[0]), &a, 0).unwrap();
    assert_eq!(r.queue().len(), 2);
    r.remove_item(Actor::Player(&ids[1]), &a, 0).unwrap();
    assert_eq!(r.queue().len(), 1);
}

#[test]
fn a_whole_night_with_votes_and_scoreboard() {
    let (mut r, ids) = ready_to_sing();
    let g = r.teams().unwrap();
    assert_eq!(g.stage, TeamsStage::Rounds);
    assert_eq!(g.suggested_rounds(), 3, "el equipo más grande tiene 3");
    assert_eq!(g.rounds.len(), 2, "pero hay solo 2 canciones");
    r.teams_next(host(&ids), 0, 1).unwrap();
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    assert_eq!(r.item(&item_id).unwrap().singers, vec![ids[0].clone(), ids[3].clone()]);
    r.ready(&ids[3]).unwrap();
    r.load_reference(&item_id, RefTrack { step_ms: 100, notes: vec![Some(6000); 400] }, vec![LyricLine { t_ms: 0, text: "la la".into() }]);
    // Ana afinada; Luis desafinado.
    r.voice(&ids[0], &frames(0, 40, 6000, -2.0)).unwrap();
    r.voice(&ids[3], &frames(0, 40, 6500, -2.0)).unwrap();
    assert_eq!(r.vote(&ids[1], &ids[0], 5, 1).unwrap_err(), CoreError::NotVoting, "en equipos no hay estrellas");
    r.song_ended(&item_id, 100);
    // Votos: también por tu equipo (no por ti), se puede omitir y la tribuna también vota.
    assert_eq!(r.team_vote(&ids[0], Some(&ids[0]), 101).unwrap_err(), CoreError::SelfVote);
    assert_eq!(r.team_vote(&ids[1], Some(&ids[2]), 101).unwrap_err(), CoreError::PlayerNotFound, "Majo no cantó");
    r.team_vote(&ids[1], Some(&ids[0]), 101).unwrap();
    r.team_vote(&ids[2], None, 101).unwrap();
    r.team_vote(&ids[3], Some(&ids[0]), 101).unwrap();
    assert_eq!(r.view(101).voted.len(), 3);
    r.team_vote(&ids[4], Some(&ids[0]), 102).unwrap();
    assert!(matches!(r.phase(), Phase::Results { votes_close, .. } if *votes_close > 102), "falta Ana");
    r.team_vote(&ids[0], Some(&ids[3]), 102).unwrap();
    // Votaron todos: se cierra antes.
    assert!(matches!(r.phase(), Phase::Results { votes_close: 102, .. }));
    r.tick(102 + 2_000);
    let g = r.teams().unwrap();
    assert_eq!(g.stage, TeamsStage::Scoreboard);
    let sc = &g.rounds[0].scores;
    assert_eq!(sc.len(), 2);
    assert!(sc[0].voice.unwrap() > sc[1].voice.unwrap_or(0), "{sc:?}");
    assert_eq!((sc[0].votes, sc[1].votes), (3, 1), "quien omitió no cuenta");
    // Siguiente ronda: el segundo de cada equipo.
    r.teams_next(host(&ids), 200, 1).unwrap();
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    assert_eq!(r.item(&item_id).unwrap().singers, vec![ids[1].clone(), ids[4].clone()]);
    r.skip(host(&ids), 201).unwrap();
    assert_eq!(r.teams().unwrap().stage, TeamsStage::Scoreboard, "saltada: nadie suma");
    // Ya no quedan rondas: ganó el que más sumó.
    let totals = r.teams().unwrap().totals();
    r.teams_next(host(&ids), 300, 1).unwrap();
    let g = r.teams().unwrap();
    if totals[0] != totals[1] {
        assert_eq!(g.stage, TeamsStage::Final);
        assert_eq!(g.winners.len(), 1);
    }
}

#[test]
fn ending_the_night_mid_game_goes_to_the_final_with_the_rounds_sung() {
    let (mut r, ids) = ready_to_sing();
    r.teams_next(host(&ids), 0, 1).unwrap();
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    // Sin ninguna ronda cantada no hay final que mostrar.
    assert_eq!(r.end_night(host(&ids), 1).unwrap_err(), CoreError::NothingSung);
    r.ready(&ids[3]).unwrap();
    r.load_reference(&item_id, RefTrack { step_ms: 100, notes: vec![Some(6000); 400] }, vec![LyricLine { t_ms: 0, text: "la la".into() }]);
    r.voice(&ids[0], &frames(0, 40, 6000, -2.0)).unwrap();
    r.song_ended(&item_id, 100);
    // En plena votación, el anfitrión termina: cuentan los votos que hay.
    r.team_vote(&ids[1], Some(&ids[0]), 101).unwrap();
    r.end_night(host(&ids), 102).unwrap();
    let g = r.teams().unwrap();
    assert_eq!(g.stage, TeamsStage::Final);
    assert_eq!(g.rounds.len(), 1, "la ronda que no se cantó no sale");
    assert_eq!(g.rounds[0].scores.iter().map(|s| s.votes).sum::<u32>(), 1);
    assert!(r.view(102).queue.is_empty());
}

#[test]
fn without_voting_a_team_round_closes_right_away() {
    let (mut r, ids) = ready_to_sing();
    let s = NightSettings { mode: GameMode::Teams, voting: false, ..NightSettings::default() };
    r.configure(host(&ids), s).unwrap();
    r.teams_next(host(&ids), 0, 1).unwrap();
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    r.ready(&ids[3]).unwrap();
    r.song_ended(&item_id, 100);
    assert!(matches!(r.phase(), Phase::Results { votes_close: 100, .. }), "{:?}", r.phase());
}

#[test]
fn a_tie_goes_to_a_voice_only_round() {
    let (mut r, ids) = ready_to_sing();
    r.teams_next(host(&ids), 0, 1).unwrap();
    r.skip(host(&ids), 1).unwrap();
    r.teams_next(host(&ids), 2, 1).unwrap();
    r.skip(host(&ids), 3).unwrap();
    // 0 a 0: desempate con los dos equipos, solo voz y sin votación.
    r.teams_next(host(&ids), 4, 1).unwrap();
    let g = r.teams().unwrap();
    let tb = g.rounds.last().unwrap();
    assert!(tb.tiebreak);
    assert_eq!(g.stage, TeamsStage::Singing);
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    let singers = r.item(&item_id).unwrap().singers.clone();
    r.ready(&singers[0]).unwrap();
    r.load_reference(&item_id, RefTrack { step_ms: 100, notes: vec![Some(6000); 400] }, vec![LyricLine { t_ms: 0, text: "la la".into() }]);
    r.voice(&singers[1], &frames(0, 40, 6000, -2.0)).unwrap();
    r.song_ended(&item_id, 10);
    assert!(matches!(r.phase(), Phase::Results { votes_close: 10, .. }), "sin votación");
    r.tick(10 + 2_000);
    r.teams_next(host(&ids), 3_000, 1).unwrap();
    let g = r.teams().unwrap();
    assert_eq!(g.stage, TeamsStage::Final);
    assert_eq!(g.winners, vec![r.teams().unwrap().team_of(&singers[1]).unwrap()]);
}

#[test]
fn the_piece_ends_at_one_thirty_and_relay_splits_lines() {
    let (mut r, ids) = ready_to_sing();
    let s = TeamsSettings { teams: 2, length: Some(SongLength::Piece), sing: SingMode::Relay, ..Default::default() };
    r.teams_setup(host(&ids), s, 1).unwrap();
    r.teams_next(host(&ids), 0, 1).unwrap();
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    r.ready(&ids[0]).unwrap();
    let lines: Vec<LyricLine> = (0..60)
        .map(|i| LyricLine { t_ms: i * 3_000, text: if i % 6 == 5 { "este es el coro".into() } else { format!("linea {i}") } })
        .collect();
    r.load_reference(&item_id, RefTrack { step_ms: 100, notes: vec![Some(6000); 2_000] }, lines.clone());
    let round = r.teams().unwrap().rounds[0].clone();
    let (a, b) = round.clip.unwrap();
    assert_eq!(a, 15_000 - 2_000);
    assert_eq!(b - a, PIECE_MS);
    assert!(round.relay);
    // A Ana no le cuentan las líneas de Luis.
    let luis_line = lines.iter().enumerate().find(|(i, l)| l.t_ms > a && round.parts[*i] == 1).unwrap().1.t_ms;
    let before = r.voice(&ids[0], &frames(luis_line, 20, 6000, -2.0)).unwrap();
    assert!(before.is_none_or(|l| l.points == 0), "{before:?}");
    r.set_position(&item_id, b, 500);
    assert!(matches!(r.phase(), Phase::Results { .. }), "terminó el pedazo");
}

#[test]
fn a_louder_neighbor_does_not_score_for_you() {
    let (mut r, ids) = ready_to_sing();
    r.teams_next(host(&ids), 0, 1).unwrap();
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    r.ready(&ids[0]).unwrap();
    r.load_reference(&item_id, RefTrack { step_ms: 100, notes: vec![Some(6000); 400] }, vec![LyricLine { t_ms: 0, text: "la la".into() }]);
    // Luis canta fuerte; el celular de Ana lo oye bajito (Ana calla).
    r.voice(&ids[3], &frames(0, 30, 6000, -1.0)).unwrap();
    r.voice(&ids[0], &frames(0, 30, 6000, -14.0)).unwrap();
    r.voice(&ids[3], &frames(3_000, 30, 6000, -1.0)).unwrap();
    r.voice(&ids[0], &frames(3_000, 30, 6000, -14.0)).unwrap();
    r.song_ended(&item_id, 10);
    r.teams_next(host(&ids), 11, 1).unwrap();
    let sc = &r.teams().unwrap().rounds[0].scores;
    let ana = sc.iter().find(|s| s.team == 0).unwrap();
    let luis = sc.iter().find(|s| s.team == 1).unwrap();
    assert!(luis.voice.unwrap() > 0);
    assert!(ana.voice.unwrap_or(0) < luis.voice.unwrap() / 10, "{sc:?}");
}

#[test]
fn after_the_final_teams_again_starts_over_and_other_modes_start_with_an_empty_queue() {
    let (mut r, ids) = ready_to_sing();
    r.teams_next(host(&ids), 0, 1).unwrap();
    r.skip(host(&ids), 1).unwrap();
    r.teams_next(host(&ids), 2, 1).unwrap();
    r.skip(host(&ids), 3).unwrap();
    r.teams.as_mut().unwrap().stage = TeamsStage::Final;
    let settings = r.view(4).settings.clone();
    // Equipos otra vez: juego nuevo con los mismos equipos y sin la cola de antes.
    r.configure(host(&ids), settings.clone()).unwrap();
    let g = r.teams().unwrap();
    assert_eq!(g.stage, TeamsStage::Forming);
    assert!(g.rounds.is_empty() && g.proposals.is_empty());
    assert_eq!(g.team_of(&ids[3]), Some(1), "los equipos se quedan");
    assert!(r.queue.is_empty());
    // Proponen otra vez y cambian a karaoke libre: la cola se vacía.
    r.teams_next(host(&ids), 5, 1).unwrap();
    r.add_item(Actor::Player(&ids[0]), song("c"), ItemStatus::Ready, None).unwrap();
    assert_eq!(r.queue.len(), 1);
    r.configure(host(&ids), NightSettings { mode: GameMode::Free, ..settings }).unwrap();
    assert!(r.queue.is_empty());
    assert!(r.teams().is_none());
    assert!(!r.view(6).started, "se vuelve a «Empezar la noche»");
}

#[test]
fn when_the_last_voter_leaves_the_team_vote_closes() {
    let (mut r, ids) = ready_to_sing();
    r.teams_next(host(&ids), 0, 1).unwrap();
    let Phase::UpNext { item_id, .. } = r.phase().clone() else { panic!() };
    r.ready(&ids[3]).unwrap();
    r.song_ended(&item_id, 100);
    for v in &ids[1..4] {
        r.team_vote(v, Some(&ids[0]), 101).unwrap();
    }
    r.team_vote(&ids[4], None, 101).unwrap();
    assert!(matches!(r.phase(), Phase::Results { votes_close, .. } if *votes_close > 101), "falta Ana");
    // Ana se fue (su celular se apagó): ya votaron todos los que quedan.
    assert!(r.leave(&ids[0], 105));
    assert!(matches!(r.phase(), Phase::Results { votes_close: 105, .. }), "{:?}", r.phase());
    // Si ya estaba cerrada, irse no cambia nada.
    assert!(!r.leave(&ids[1], 106));
}
