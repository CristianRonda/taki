use super::*;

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

/// Sala con Ana (anfitriona), Diego y Majo.
fn room() -> (Room, String, String, String) {
    let mut r = Room::new("LUNA");
    let (a, _) = r.join("Ana", "#FF4FA3", Character::Oso, 1).unwrap();
    let (d, _) = r.join("Diego", "#3FD8FF", Character::Zorro, 2).unwrap();
    let (m, _) = r.join("Majo", "#C6FF4A", Character::Oso, 3).unwrap();
    let t = r.host_token().to_string();
    r.claim_host(&a.id, &t).unwrap();
    (r, a.id, d.id, m.id)
}

#[test]
fn join_validates_name_color_and_capacity() {
    let mut r = Room::new("LUNA");
    assert_eq!(r.join("  ", "#FF4FA3", Character::Oso, 0).unwrap_err(), CoreError::BadName);
    assert_eq!(r.join("Ana", "#123456", Character::Oso, 0).unwrap_err(), CoreError::BadColor);
    r.join("Ana", "#ff4fa3", Character::Oso, 0).unwrap();
    assert_eq!(r.join("ana", "#3FD8FF", Character::Oso, 0).unwrap_err(), CoreError::NameTaken);
    assert_eq!(r.join("Vale", "#FF4FA3", Character::Oso, 0).unwrap_err(), CoreError::ColorTaken);
    for (i, n) in ["B", "C", "D", "E"].iter().enumerate() {
        r.join(n, crate::PALETTE[i + 1], Character::Zorro, 0).unwrap();
    }
    assert_eq!(r.players().len(), 5);
}

#[test]
fn rejoin_with_token_and_recover_by_name() {
    let mut r = Room::new("LUNA");
    let (p, tok) = r.join("Vale", "#B892FF", Character::Oso, 0).unwrap();
    r.set_connected(&p.id, false);
    assert_eq!(r.rejoin(&tok).unwrap().id, p.id);
    r.set_connected(&p.id, false);
    // Perdió el token: entra con el mismo nombre y recupera su lugar.
    let (again, tok2) = r.join("vale", "#FF7A59", Character::Oso, 5).unwrap();
    assert_eq!(again.id, p.id);
    assert_eq!(again.color, "#FF7A59");
    assert!(r.rejoin(&tok).is_none(), "el token viejo deja de servir");
    assert!(r.rejoin(&tok2).is_some());
}

#[test]
fn host_qr_is_single_use_and_host_can_transfer() {
    let (mut r, a, d, _) = room();
    assert_eq!(r.host_id(), Some(a.as_str()));
    assert_eq!(r.claim_host(&d, "viejo").unwrap_err(), CoreError::BadHostToken);
    assert_eq!(r.transfer_host(Actor::Player(&d), &d).unwrap_err(), CoreError::NotHost);
    r.transfer_host(Actor::Player(&a), &d).unwrap();
    assert_eq!(r.host_id(), Some(d.as_str()));
}

#[test]
fn host_passes_to_oldest_connected_when_gone() {
    let (mut r, a, d, _) = room();
    assert_eq!(r.reassign_host_if_gone(), None);
    r.set_connected(&a, false);
    assert_eq!(r.reassign_host_if_gone(), Some(d.clone()));
}

#[test]
fn duplicate_detection_and_duo() {
    let (mut r, a, d, m) = room();
    let id = r.add_item(Actor::Player(&a), song("x1"), ItemStatus::Ready, None).unwrap();
    assert_eq!(r.find_in_queue("x1").unwrap().id, id);
    r.join_duo(&d, &id, None).unwrap();
    assert_eq!(r.join_duo(&d, &id, None).unwrap_err(), CoreError::AlreadySinging);
    assert_eq!(r.join_duo(&m, &id, None).unwrap_err(), CoreError::DuoFull);
    assert_eq!(r.item(&id).unwrap().singers, vec![a, d]);
}

#[test]
fn turn_flow_ready_play_end() {
    let (mut r, a, d, _) = room();
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready, None).unwrap();
    let i2 = r.add_item(Actor::Player(&d), song("b"), ItemStatus::Ready, None).unwrap();
    assert_eq!(r.phase(), &Phase::Lobby, "no arranca hasta que el anfitrión empiece");
    assert_eq!(r.start_night(Actor::Player(&d), 10).unwrap_err(), CoreError::NotHost);
    r.start_night(Actor::Player(&a), 10).unwrap();
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i1));
    assert_eq!(r.ready(&d).unwrap_err(), CoreError::NotYourTurn);
    r.ready(&a).unwrap();
    assert_eq!(r.phase(), &Phase::Playing { item_id: i1.clone(), paused: false });
    r.song_ended("otro", 20);
    assert!(matches!(r.phase(), Phase::Playing { .. }), "ignora avisos de otra canción");
    r.song_ended(&i1, 20);
    // Primero los resultados (con votación) y después la siguiente.
    assert!(matches!(r.phase(), Phase::Results { played_id, .. } if *played_id == i1));
    assert_eq!(r.view(0).history.len(), 1);
    r.tick(20 + crate::VOTE_GRACE_MS + crate::RESULTS_MS);
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2));
}

#[test]
fn not_ready_in_time_bumps_one_place_once() {
    let (mut r, a, d, _) = room();
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready, None).unwrap();
    let i2 = r.add_item(Actor::Player(&d), song("b"), ItemStatus::Ready, None).unwrap();
    r.start_night(Actor::Tv, 0).unwrap();
    assert!(!r.tick(READY_TIMEOUT_MS - 1));
    assert!(r.tick(READY_TIMEOUT_MS));
    // Ana bajó un puesto: ahora le toca a Diego.
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2));
    assert_eq!(r.queue()[1].id, i1);
    assert!(r.queue()[1].bumped);
    // Diego tampoco responde: baja él y vuelve Ana.
    r.tick(2 * READY_TIMEOUT_MS);
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i1));
    // Ana ya bajó una vez: ahora arranca igual.
    r.tick(3 * READY_TIMEOUT_MS);
    assert_eq!(r.phase(), &Phase::Playing { item_id: i1, paused: false });
}

#[test]
fn waits_for_songs_that_are_still_preparing() {
    let (mut r, a, _, _) = room();
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Preparing { stage: PrepStage::Download, pct: 10 }, None).unwrap();
    r.start_night(Actor::Tv, 0).unwrap();
    assert_eq!(r.phase(), &Phase::Lobby);
    r.set_status(&i1, ItemStatus::Ready, 5);
    assert!(matches!(r.phase(), Phase::UpNext { .. }));
}

#[test]
fn pause_permissions() {
    let (mut r, a, d, m) = room();
    let i1 = r.add_item(Actor::Player(&d), song("a"), ItemStatus::Ready, None).unwrap();
    r.start_night(Actor::Tv, 0).unwrap();
    r.ready(&d).unwrap();
    assert_eq!(r.set_paused(Actor::Player(&m), true).unwrap_err(), CoreError::NotAllowed);
    r.set_paused(Actor::Player(&d), true).unwrap(); // quien canta
    r.set_paused(Actor::Player(&a), false).unwrap(); // anfitriona
    r.set_paused(Actor::Tv, true).unwrap(); // la compu
    assert_eq!(r.phase(), &Phase::Playing { item_id: i1, paused: true });
}

#[test]
fn reactions_are_rate_limited_and_counted() {
    let (mut r, a, d, m) = room();
    let i1 = r.add_item(Actor::Player(&d), song("a"), ItemStatus::Ready, None).unwrap();
    assert_eq!(r.react(&a, ReactionKind::Fire, 0).unwrap_err(), CoreError::NotPlaying);
    r.start_night(Actor::Tv, 0).unwrap();
    r.ready(&d).unwrap();
    assert_eq!(r.react(&d, ReactionKind::Fire, 0).unwrap_err(), CoreError::SelfReaction);
    assert_eq!(r.react(&a, ReactionKind::Boo, 1000).unwrap(), vec![d.clone()]);
    assert_eq!(r.react(&a, ReactionKind::Boo, 1500).unwrap_err(), CoreError::TooFast);
    r.react(&a, ReactionKind::Boo, 2000).unwrap();
    r.react(&m, ReactionKind::Fire, 2000).unwrap();
    assert_eq!(r.view(0).reactions, ReactionCounts { fire: 1, clap: 0, dale: 0, boo: 2 });
    r.song_ended(&i1, 3000);
    let aw = r.crowd_awards();
    assert_eq!(aw.most_boo_sent, Some((a.clone(), 2)));
    assert_eq!(aw.most_fire_sent, Some((m, 1)));
    assert_eq!(aw.most_boo_received, Some((d.clone(), 2)));
    assert_eq!(aw.top_boo_pair, Some((a, d, 2)));
    assert_eq!(r.view(0).history[0].reactions.boo, 2);
    assert_eq!(r.view(0).reactions.total(), 0, "se reinicia para la siguiente");
}

#[test]
fn remove_and_move_items() {
    let (mut r, a, d, m) = room();
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready, None).unwrap();
    let i2 = r.add_item(Actor::Player(&d), song("b"), ItemStatus::Ready, None).unwrap();
    let i3 = r.add_item(Actor::Player(&m), song("c"), ItemStatus::Ready, None).unwrap();
    assert_eq!(r.remove_item(Actor::Player(&m), &i2, 0).unwrap_err(), CoreError::NotAllowed);
    // Cualquiera ordena la cola, no solo el anfitrión.
    r.move_item(Actor::Player(&d), &i3, 0).unwrap();
    assert_eq!(r.queue()[0].id, i3);
    assert_eq!(r.move_item(Actor::Player("nadie"), &i1, 0).unwrap_err(), CoreError::NotJoined);
    r.remove_item(Actor::Player(&d), &i2, 0).unwrap(); // la suya
    assert_eq!(r.queue().iter().map(|i| i.id.as_str()).collect::<Vec<_>>(), vec![i3.as_str(), i1.as_str()]);
}

#[test]
fn view_serializes_to_camel_case_json() {
    let (r, ..) = room();
    let v = serde_json::to_value(r.view(42)).unwrap();
    assert_eq!(v["serverNow"], 42);
    assert_eq!(v["phase"]["phase"], "lobby");
    assert!(v["players"][0]["joinedAt"].is_number());
}

// ---------- la noche: turnos, votos, resultados, premios ----------

use crate::score::{PitchFrame, RefTrack};
use crate::{AWARD_VOTE_MS, AWARD_WINNER_MS, RESULTS_MS, REVEAL_STEP_MS, VOTE_GRACE_MS};

/// Ana canta «a» y Diego «b»; la noche ya empezó y a Ana le toca.
fn night() -> (Room, String, String, String, String, String) {
    let (mut r, a, d, m) = room();
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready, None).unwrap();
    let i2 = r.add_item(Actor::Player(&d), song("b"), ItemStatus::Ready, None).unwrap();
    r.start_night(Actor::Player(&a), 0).unwrap();
    (r, a, d, m, i1, i2)
}

#[test]
fn postpone_lets_the_next_one_go_once() {
    let (mut r, a, d, _, i1, i2) = night();
    assert_eq!(r.postpone(&d, 1).unwrap_err(), CoreError::NotYourTurn);
    r.postpone(&a, 1).unwrap();
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2));
    assert_eq!(r.queue()[1].id, i1, "Ana no pierde su turno: queda segunda");
    // Diego también pide un momento, pero no hay otra lista: le dan 20 s más.
    r.ready(&a).unwrap_err();
    r.queue.retain(|i| i.id != i1);
    r.postpone(&d, 5).unwrap();
    assert!(matches!(r.phase(), Phase::UpNext { deadline, .. } if *deadline == 5 + READY_TIMEOUT_MS));
    assert_eq!(r.postpone(&d, 6).unwrap_err(), CoreError::AlreadyPostponed);
}

#[test]
fn pass_turn_sends_the_song_to_the_end() {
    let (mut r, a, _, _, i1, i2) = night();
    r.pass_turn(&a, 1).unwrap();
    assert_eq!(r.queue().iter().map(|i| i.id.clone()).collect::<Vec<_>>(), vec![i2.clone(), i1]);
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2));
}

#[test]
fn add_with_partner_and_battle_mode() {
    let (mut r, a, d, _) = room();
    let id = r.add_item(Actor::Player(&a), song("x"), ItemStatus::Ready, Some(&d)).unwrap();
    assert_eq!(r.item(&id).unwrap().singers, vec![a.clone(), d.clone()]);
    assert!(!r.item(&id).unwrap().battle);
    assert_eq!(r.add_item(Actor::Player(&a), song("y"), ItemStatus::Ready, Some(&a)).unwrap_err(), CoreError::AlreadySinging);
    assert_eq!(r.add_item(Actor::Player(&a), song("y"), ItemStatus::Ready, Some("nadie")).unwrap_err(), CoreError::PlayerNotFound);

    let battle =
        NightSettings { mode: GameMode::Battle, categories: vec!["c90".into(), "regg".into()], scoring: ScoreMode::Voice, voting: true };
    assert_eq!(r.configure(Actor::Player(&d), battle.clone()).unwrap_err(), CoreError::NotHost);
    let bad = NightSettings { categories: vec!["polka".into()], ..battle.clone() };
    assert_eq!(r.configure(Actor::Player(&a), bad).unwrap_err(), CoreError::BadCategory);
    r.configure(Actor::Player(&a), battle).unwrap();
    let id = r.add_item(Actor::Player(&d), song("z"), ItemStatus::Ready, Some(&a)).unwrap();
    assert!(r.item(&id).unwrap().battle);
    assert!(!r.view(0).open);
    r.open_room(Actor::Player(&a)).unwrap();
    assert!(r.view(0).open);
}

#[test]
fn same_song_from_another_video_is_a_duplicate() {
    let (mut r, a, _, _) = room();
    let mut s = song("video1");
    s.title = "Bohemian Rhapsody".into();
    s.artist = "Queen".into();
    r.add_item(Actor::Player(&a), s, ItemStatus::Ready, None).unwrap();
    let mut other = song("video2");
    other.title = "Bohemian Rhapsody (Lyrics)".into();
    other.artist = "QUEEN".into();
    assert!(r.find_similar(&other).is_some());
    other.title = "Under Pressure".into();
    assert!(r.find_similar(&other).is_none());
}

#[test]
fn votes_are_secret_and_close_ten_seconds_after_the_song() {
    let (mut r, a, d, m, i1, _) = night();
    r.ready(&a).unwrap();
    assert_eq!(r.vote(&a, &a, 5, 1).unwrap_err(), CoreError::SelfVote);
    assert_eq!(r.vote(&d, &a, 6, 1).unwrap_err(), CoreError::BadStars);
    assert_eq!(r.vote(&d, &m, 3, 1).unwrap_err(), CoreError::PlayerNotFound);
    r.vote(&d, &a, 1, 1).unwrap();
    r.vote(&d, &a, 2, 2).unwrap(); // cambia su voto
    assert_eq!(r.view(2).voted, vec![d.clone()], "se sabe quién votó, no qué");
    r.song_ended(&i1, 100);
    r.vote(&m, &a, 5, 100 + VOTE_GRACE_MS - 1).unwrap();
    assert_eq!(r.vote(&m, &a, 4, 100 + VOTE_GRACE_MS).unwrap_err(), CoreError::NotVoting);
    assert!(r.tick(100 + VOTE_GRACE_MS));
    let sc = &r.history()[0].scores[0];
    assert_eq!((sc.public, sc.votes), (Some(3.5), 2));
    assert_eq!(sc.voice, None, "no cantó con el micrófono");
    assert!(r.history()[0].scores[0].best_moment.is_none());
    r.tick(100 + VOTE_GRACE_MS + RESULTS_MS);
    assert!(matches!(r.phase(), Phase::UpNext { .. }));
}

#[test]
fn voice_only_scoring_skips_the_vote() {
    let (mut r, a, d, _, i1, _) = night();
    let s = NightSettings { scoring: ScoreMode::Voice, ..NightSettings::default() };
    r.configure(Actor::Player(&a), s).unwrap();
    r.ready(&a).unwrap();
    assert_eq!(r.vote(&d, &a, 3, 1).unwrap_err(), CoreError::NotVoting);
    r.song_ended(&i1, 50);
    assert!(matches!(r.phase(), Phase::Results { votes_close: 50, deadline, .. } if *deadline == 50 + RESULTS_MS));
    assert_eq!(r.history()[0].scores.len(), 1, "puntajes listos al instante");
}

#[test]
fn microphone_frames_become_a_voice_score() {
    let (mut r, a, d, _, i1, _) = night();
    r.ready(&a).unwrap();
    assert_eq!(r.needs_reference().map(|x| x.0), Some(i1.clone()));
    let lines = vec![LyricLine { t_ms: 0, text: "la la la".into() }];
    r.load_reference(&i1, RefTrack { step_ms: 100, notes: vec![Some(6000); 60] }, lines);
    assert!(r.needs_reference().is_none());
    let frames: Vec<PitchFrame> = (0..50).map(|i| PitchFrame { t_ms: i * 100, cents: Some(4800), level: None }).collect();
    assert_eq!(r.voice(&d, &frames).unwrap_err(), CoreError::NotYourTurn);
    let live = r.voice(&a, &frames).unwrap().unwrap();
    assert_eq!(live.combo, 5);
    r.song_ended(&i1, 10);
    r.tick(10 + VOTE_GRACE_MS);
    let v = r.history()[0].scores[0].voice.unwrap();
    assert_eq!((v.tuning, v.rhythm), (100, 100));
}

#[test]
fn reveal_on_tv_shows_lowest_votes_first_then_continues() {
    let (mut r, a, d, m, i1, i2) = night();
    r.ready(&a).unwrap();
    r.vote(&d, &a, 1, 1).unwrap();
    r.vote(&m, &a, 4, 1).unwrap();
    r.song_ended(&i1, 10);
    assert_eq!(r.reveal(&a, RevealMode::Tv, 11).unwrap_err(), CoreError::WrongPhase, "espera a que cierre la votación");
    let t = 10 + VOTE_GRACE_MS;
    r.tick(t);
    assert_eq!(r.reveal(&d, RevealMode::Tv, t).unwrap_err(), CoreError::NotYourVotes);
    // «Ver solo yo»: no cambia la TV.
    let mine = r.reveal(&a, RevealMode::Me, t).unwrap();
    assert_eq!(mine.iter().map(|v| v.stars).collect::<Vec<_>>(), vec![1, 4]);
    assert!(matches!(r.phase(), Phase::Results { .. }));
    r.reveal(&a, RevealMode::Tv, t).unwrap();
    let Phase::Reveal { reveal, .. } = r.phase() else { panic!("debería revelar") };
    assert_eq!((reveal.remaining, reveal.summary.as_str()), (2, "Promedio del público: 2,5 estrellas"));
    r.tick(t + REVEAL_STEP_MS);
    let Phase::Reveal { reveal, .. } = r.phase() else { panic!() };
    assert_eq!(reveal.shown, vec![RevealedVote { voter: d.clone(), stars: 1 }]);
    r.tick(t + 2 * REVEAL_STEP_MS);
    r.tick(t + 3 * REVEAL_STEP_MS);
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2));
}

#[test]
fn skipping_during_results_moves_on() {
    let (mut r, a, _, _, i1, i2) = night();
    r.ready(&a).unwrap();
    r.skip(Actor::Player(&a), 5).unwrap();
    assert!(r.history()[0].skipped);
    assert!(matches!(r.phase(), Phase::Results { played_id, .. } if *played_id == i1));
    r.skip(Actor::Tv, 6).unwrap();
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2));
}

#[test]
fn anyone_can_skip_the_results_but_not_the_song() {
    // Ana es la anfitriona y canta; Majo no es ninguna de las dos.
    let (mut r, a, _, m, i1, i2) = night();
    r.ready(&a).unwrap();
    assert_eq!(r.skip(Actor::Player(&m), 2).unwrap_err(), CoreError::NotAllowed, "mientras suena, no");
    r.song_ended(&i1, 3);
    assert!(matches!(r.phase(), Phase::Results { .. }));
    r.skip(Actor::Player(&m), 4).unwrap();
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2), "en los resultados, cualquiera");
    assert_eq!(r.skip(Actor::Player("nadie"), 5).unwrap_err(), CoreError::NotAllowed);
}

/// Ana y Diego cantan a dúo; Majo sola.
fn sung_night() -> (Room, String, String, String) {
    let (mut r, a, d, m) = room();
    let duo = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready, Some(&d)).unwrap();
    let solo = r.add_item(Actor::Player(&m), song("b"), ItemStatus::Ready, None).unwrap();
    r.start_night(Actor::Player(&a), 0).unwrap();
    r.ready(&a).unwrap();
    r.song_ended(&duo, 1);
    r.skip(Actor::Tv, 2).unwrap();
    r.ready(&m).unwrap();
    r.song_ended(&solo, 3);
    r.skip(Actor::Tv, 4).unwrap();
    (r, a, d, m)
}

#[test]
fn awards_vote_each_category_and_end_in_the_tribune() {
    let (mut r, a, d, m) = room();
    assert_eq!(r.start_awards(Actor::Player(&a), 0).unwrap_err(), CoreError::NothingSung);
    let (mut r2, a2, d2, m2) = sung_night();
    let _ = (&mut r, &d, &m);
    assert_eq!(r2.start_awards(Actor::Player(&d2), 10).unwrap_err(), CoreError::NotHost);
    r2.start_awards(Actor::Player(&a2), 10).unwrap();
    let Phase::Awards { category, index, total, nominees, .. } = r2.phase().clone() else { panic!() };
    assert_eq!((category, index, total), (AwardCategory::AngelVoice, 1, 5));
    assert_eq!(nominees.len(), 3);
    assert_eq!(r2.award_vote(&m2, &m2, 11).unwrap_err(), CoreError::SelfVote);
    r2.award_vote(&a2, &m2, 11).unwrap();
    r2.award_vote(&d2, &m2, 11).unwrap();
    assert_eq!(r2.view(11).voted.len(), 2);
    r2.award_vote(&m2, &a2, 12).unwrap();
    // Votaron todos los conectados: se anuncia sin esperar el plazo.
    let Phase::Awards { stage, given, nominees, .. } = r2.phase().clone() else { panic!() };
    assert_eq!(stage, AwardStage::Winner);
    assert_eq!(given[0].winner.as_ref().map(|w| (w.key.clone(), w.votes)), Some((m2.clone(), 2)));
    assert_eq!(nominees[0].key, m2, "el ganador va primero");
    // Majo revela quién votó por ella y después sigue el próximo premio.
    r2.reveal(&m2, RevealMode::Tv, 13).unwrap();
    for k in 1..=3 {
        r2.tick(13 + k * REVEAL_STEP_MS);
    }
    let Phase::Awards { category, nominees, .. } = r2.phase().clone() else { panic!("vuelve a los premios") };
    assert_eq!(category, AwardCategory::BestDuo);
    let mut pair = vec![a2.clone(), d2.clone()];
    pair.sort();
    assert_eq!(nominees.iter().map(|n| n.players.clone()).collect::<Vec<_>>(), vec![pair]);
    // Nadie vota: pasa el plazo, no hay ganador y siguen las demás.
    let mut t = 100_000;
    for _ in 0..4 {
        t += AWARD_VOTE_MS;
        r2.tick(t);
        t += AWARD_WINNER_MS;
        r2.tick(t);
    }
    assert_eq!(r2.phase(), &Phase::Tribune);
    assert_eq!(r2.awards_given().len(), 5);
    assert!(r2.awards_given()[1].winner.is_none());
    r2.close_awards(Actor::Player(&a2), t).unwrap();
    assert_eq!(r2.phase(), &Phase::Lobby);
}

#[test]
fn awards_can_be_skipped_by_voters_and_by_the_host() {
    let (mut r, a, d, m) = sung_night();
    r.start_awards(Actor::Player(&a), 10).unwrap();
    // «No votar» cuenta para cerrar antes, no para nadie.
    r.award_vote(&a, &m, 11).unwrap();
    r.award_skip(&d, 11).unwrap();
    assert_eq!(r.view(11).voted.len(), 2);
    r.award_skip(&m, 12).unwrap();
    let Phase::Awards { stage, given, .. } = r.phase().clone() else { panic!() };
    assert_eq!(stage, AwardStage::Winner, "votaron o se abstuvieron todos: no se espera");
    assert_eq!(given[0].winner.as_ref().map(|w| (w.key.clone(), w.votes)), Some((m.clone(), 1)));
    // El anfitrión salta la votación de la categoría siguiente.
    r.tick(12 + AWARD_WINNER_MS);
    assert!(matches!(r.phase(), Phase::Awards { stage: AwardStage::Voting, .. }));
    assert_eq!(r.skip_award(Actor::Player(&d), 30_000).unwrap_err(), CoreError::NotHost);
    r.skip_award(Actor::Player(&a), 30_000).unwrap();
    assert!(matches!(r.phase(), Phase::Awards { stage: AwardStage::Winner, .. }));
    assert_eq!(r.skip_award(Actor::Player(&a), 30_001).unwrap_err(), CoreError::NotVoting);
}

#[test]
fn end_night_empties_the_queue_and_goes_to_the_tribune() {
    let (mut r, a, d, m) = sung_night();
    r.add_item(Actor::Player(&m), song("c"), ItemStatus::Ready, None).unwrap();
    assert_eq!(r.end_night(Actor::Player(&d), 10).unwrap_err(), CoreError::NotHost);
    r.end_night(Actor::Player(&a), 10).unwrap();
    assert_eq!(r.phase(), &Phase::Tribune);
    assert!(r.view(10).queue.is_empty(), "la cola se vacía");
    // Sin haber cantado nada, no hay resultados que mostrar.
    let (mut empty, host, _, _) = room();
    assert_eq!(empty.end_night(Actor::Player(&host), 0).unwrap_err(), CoreError::NothingSung);
}

#[test]
fn without_voting_there_are_no_stars_and_awards_go_straight_to_the_tribune() {
    let (mut r, a, d, m) = room();
    r.configure(Actor::Player(&a), NightSettings { voting: false, ..NightSettings::default() }).unwrap();
    let it = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready, None).unwrap();
    r.start_night(Actor::Player(&a), 0).unwrap();
    r.ready(&a).unwrap();
    assert_eq!(r.vote(&d, &a, 5, 1).unwrap_err(), CoreError::NotVoting);
    r.song_ended(&it, 2);
    r.skip(Actor::Tv, 3).unwrap();
    let _ = &m;
    r.start_awards(Actor::Player(&a), 4).unwrap();
    assert_eq!(r.phase(), &Phase::Tribune);
}

#[test]
fn stage_and_camera_belong_to_the_host() {
    let (mut r, a, d, _) = room();
    assert_eq!(r.set_stage(Actor::Player(&d), StageView::Stage3d).unwrap_err(), CoreError::NotHost);
    r.set_stage(Actor::Player(&a), StageView::Stage3d).unwrap();
    let cam = Camera { preset: CameraPreset::Free, yaw: 999.0, pitch: -5.0, zoom: f32::NAN };
    r.set_camera(Actor::Tv, cam).unwrap();
    let v = r.view(0);
    assert_eq!(v.stage, StageView::Stage3d);
    assert_eq!((v.camera.yaw, v.camera.pitch, v.camera.zoom), (180.0, 0.0, 1.0));
}

#[test]
fn same_song_twice_shares_preparation() {
    let mut r = Room::new("TEST");
    let (a, _) = r.join("Ana", "#FF4FA3", Character::Oso, 0).unwrap();
    let (b, _) = r.join("Leo", "#3FD8FF", Character::Zorro, 0).unwrap();
    let prep = ItemStatus::Preparing { stage: PrepStage::Download, pct: 0 };
    let s = song("dup");
    r.add_item(Actor::Player(&a.id), s.clone(), prep.clone(), None).unwrap();
    assert_eq!(r.preparing("dup"), Some(prep.clone()));
    r.add_item(Actor::Player(&b.id), s, prep, None).unwrap();
    r.set_status_for_song("dup", ItemStatus::Ready, 1);
    assert!(r.queue().iter().all(|i| i.status == ItemStatus::Ready));
    assert_eq!(r.preparing("dup"), None);
}

#[test]
fn lyrics_can_be_nudged_by_the_singer_or_the_tv_while_playing() {
    let (mut r, a, d, _, _, _) = night();
    assert_eq!(r.lyrics_nudge_target(Actor::Tv).unwrap_err(), CoreError::NotPlaying);
    r.ready(&a).unwrap();
    let song_id = r.lyrics_nudge_target(Actor::Player(&a)).unwrap();
    assert_eq!(r.lyrics_nudge_target(Actor::Tv).unwrap(), song_id);
    assert_eq!(r.lyrics_nudge_target(Actor::Player(&d)).unwrap_err(), CoreError::NotAllowed);
}

#[test]
fn genre_can_be_fixed_by_the_host_or_whoever_sings_it() {
    let (r, a, d, m, _, _) = night();
    let song_of_diego = r.queue().iter().find(|i| i.singers.contains(&d)).unwrap().song.id.clone();
    assert!(r.can_set_genre(Actor::Player(&a), &song_of_diego).is_ok(), "anfitriona");
    assert!(r.can_set_genre(Actor::Player(&d), &song_of_diego).is_ok(), "la canta");
    assert!(r.can_set_genre(Actor::Tv, &song_of_diego).is_ok());
    assert_eq!(r.can_set_genre(Actor::Player(&m), &song_of_diego).unwrap_err(), CoreError::NotAllowed);
}

#[test]
fn what_is_playing_cannot_be_moved() {
    let (mut r, a, d, _, i1, i2) = night();
    r.ready(&a).unwrap();
    assert_eq!(r.move_item(Actor::Player(&d), &i1, 1).unwrap_err(), CoreError::NotAllowed);
    r.move_item(Actor::Player(&d), &i2, 0).unwrap();
    assert_eq!(r.queue()[0].id, i1, "lo que suena sigue primero");
}

#[test]
fn restarting_goes_back_to_zero_and_resets_the_voice() {
    let (mut r, a, d, _, i1, _) = night();
    assert_eq!(r.restart(Actor::Tv, 1).unwrap_err(), CoreError::NotPlaying);
    r.ready(&a).unwrap();
    r.set_paused(Actor::Player(&a), true).unwrap();
    assert_eq!(r.restart(Actor::Player(&d), 2).unwrap_err(), CoreError::NotAllowed);
    assert_eq!(r.restart(Actor::Player(&a), 3).unwrap(), i1);
    assert!(matches!(r.phase(), Phase::Playing { paused: false, .. }), "vuelve a sonar");
    assert_eq!(r.view(3).position.map(|p| p.pos_ms), Some(0));
}

#[test]
fn anyone_takes_control_when_nobody_leads() {
    let (mut r, a, d, m) = room();
    // Ana es anfitriona y está conectada: hay que pedírselo.
    assert_eq!(r.take_host(&d).unwrap_err(), CoreError::HostPresent);
    assert_eq!(r.ask_host(&d).unwrap(), a);
    assert_eq!(r.ask_host(&a).unwrap_err(), CoreError::AlreadyHost);
    // Ana se desconecta: cualquiera puede tomar el control sin QR.
    r.set_connected(&a, false);
    assert_eq!(r.ask_host(&d).unwrap_err(), CoreError::WrongPhase, "no hay a quién pedirle");
    r.take_host(&d).unwrap();
    assert_eq!(r.host_id(), Some(d.as_str()));
    assert_eq!(r.take_host(&m).unwrap_err(), CoreError::HostPresent);
    assert_eq!(r.take_host("nadie").unwrap_err(), CoreError::NotJoined);
}

#[test]
fn each_singer_picks_a_voice_of_the_song() {
    let (mut r, a, d, m) = room();
    let mut s = song("ella");
    s.voices = vec!["Romeo".into(), "Don Omar".into(), "Coro".into()];
    let id = r.add_item(Actor::Player(&a), s, ItemStatus::Ready, None).unwrap();
    // Ana tiene la voz 0; Diego pide la 1; la 1 ya no está para Majo.
    r.join_duo(&d, &id, Some(1)).unwrap();
    assert_eq!(r.join_duo(&m, &id, Some(1)).unwrap_err(), CoreError::VoiceTaken);
    assert_eq!(r.join_duo(&m, &id, Some(7)).unwrap_err(), CoreError::NoSuchVoice);
    // Tres voces: entra una tercera persona, con la libre.
    r.join_duo(&m, &id, None).unwrap();
    let it = r.queue().iter().find(|i| i.id == id).unwrap();
    assert_eq!(it.roles, vec![0, 1, 2]);
    // Ana quiere ser Don Omar: se cambia con Diego.
    r.set_role(&a, &id, 1).unwrap();
    let it = r.queue().iter().find(|i| i.id == id).unwrap();
    assert_eq!(it.roles, vec![1, 0, 2]);
    assert_eq!(r.set_role("nadie", &id, 0).unwrap_err(), CoreError::NotAllowed);
}

#[test]
fn up_to_twelve_people_with_their_own_colors() {
    let mut r = Room::new("LUNA");
    for (i, c) in crate::PALETTE.iter().enumerate() {
        r.join(&format!("P{i}"), c, Character::Oso, 0).unwrap();
    }
    assert_eq!(r.players().len(), crate::MAX_PLAYERS);
    assert_eq!(r.join("Otra", "#7FFFD4", Character::Oso, 0).unwrap_err(), CoreError::RoomFull);
    // Un color propio (fuera de la paleta) también sirve, si se ve en lo oscuro.
    let mut r = Room::new("SOL");
    assert!(r.join("Vale", "#7fffd4", Character::Oso, 0).is_ok());
    assert_eq!(r.join("Leo", "#7FFFD4", Character::Oso, 0).unwrap_err(), CoreError::ColorTaken);
    assert_eq!(r.join("Leo", "#1A1A40", Character::Oso, 0).unwrap_err(), CoreError::BadColor);
    assert_eq!(r.join("Leo", "rojo", Character::Oso, 0).unwrap_err(), CoreError::BadColor);
}

#[test]
fn change_color_and_character_in_the_room() {
    let (mut r, ana, diego, _) = room();
    let p = r.set_look(&ana, "#5c8cff", Character::Zorro).unwrap();
    assert_eq!((p.color.as_str(), p.character), ("#5C8CFF", Character::Zorro));
    // El color de Diego está tomado; uno oscuro no vale.
    assert_eq!(r.set_look(&ana, "#3FD8FF", Character::Oso).unwrap_err(), CoreError::ColorTaken);
    assert_eq!(r.set_look(&ana, "#000000", Character::Oso).unwrap_err(), CoreError::BadColor);
    // Mantener el mismo color mientras cambio de personaje.
    assert!(r.set_look(&diego, "#3FD8FF", Character::Alpaca).is_ok());
    assert_eq!(r.set_look("nadie", "#FFE45C", Character::Oso).unwrap_err(), CoreError::NotJoined);
}

#[test]
fn kick_frees_the_place_and_drops_pending_songs() {
    let (mut r, ana, diego, majo) = room();
    r.add_item(Actor::Player(&majo), song("m1"), ItemStatus::Ready, None).unwrap();
    r.add_item(Actor::Player(&diego), song("d1"), ItemStatus::Ready, None).unwrap();
    let tok = r.tokens.iter().find(|(_, id)| **id == majo).map(|(t, _)| t.clone()).unwrap();
    r.kick(&majo).unwrap();
    // Majo no dejó rastro: su lugar se libera, su canción sale y su token ya no sirve.
    assert!(r.player(&majo).is_none());
    assert!(r.queue.iter().all(|i| i.song.id != "m1"));
    assert!(r.rejoin(&tok).is_none());
    // Sacar a la anfitriona deja la noche sin anfitrión.
    r.kick(&ana).unwrap();
    assert!(r.host_id.is_none());
    assert_eq!(r.kick("nadie").unwrap_err(), CoreError::NotJoined);
}

#[test]
fn kicking_someone_who_sang_hides_them_but_keeps_their_results() {
    let (mut r, a, d, m) = sung_night();
    // Majo cantó: no se borra (sus resultados quedan), pero sale de la sala.
    r.kick(&m).unwrap();
    let p = r.player(&m).unwrap();
    assert!(p.removed && !p.connected);
    assert!(r.history.iter().any(|h| h.singers.contains(&m)));
    // No cuenta para las votaciones: con Ana y Diego basta.
    r.start_awards(Actor::Player(&a), 10).unwrap();
    r.award_skip(&a, 11).unwrap();
    r.award_skip(&d, 11).unwrap();
    assert!(matches!(r.phase(), Phase::Awards { stage: AwardStage::Winner, .. }));
    // Si vuelve a entrar con su nombre, recupera su lugar.
    let (back, _) = r.join("majo", "#7CFF6B", Character::Oso, 20).unwrap();
    assert_eq!(back.id, m);
    assert!(!back.removed);
}

#[test]
fn when_the_last_voter_leaves_the_award_is_announced() {
    let (mut r, a, d, m) = sung_night();
    r.start_awards(Actor::Player(&a), 10).unwrap();
    r.award_vote(&a, &m, 11).unwrap();
    r.award_skip(&d, 11).unwrap();
    assert!(matches!(r.phase(), Phase::Awards { stage: AwardStage::Voting, .. }), "falta Majo");
    // Un voto de alguien que ya se fue no cuenta para cerrar, pero sí suma.
    assert!(r.leave(&m, 12));
    let Phase::Awards { stage, given, .. } = r.phase().clone() else { panic!() };
    assert_eq!(stage, AwardStage::Winner);
    assert_eq!(given[0].winner.as_ref().map(|w| w.votes), Some(1));
    // Vuelve a entrar: cuenta otra vez para la categoría siguiente.
    r.set_connected(&m, true);
    r.tick(12 + AWARD_WINNER_MS);
    r.award_skip(&a, 30_000).unwrap();
    r.award_skip(&d, 30_000).unwrap();
    assert!(matches!(r.phase(), Phase::Awards { stage: AwardStage::Voting, .. }), "Majo volvió: se la espera");
}

#[test]
fn lyrics_doubt_marks_every_turn_of_that_song() {
    let mut r = Room::new("TACO");
    let (a, _) = r.join("Ana", "#FF5CA8", Character::default(), 1).unwrap();
    let one = r.add_item(Actor::Player(&a.id), song("s1"), ItemStatus::Ready, None).unwrap();
    let other = r.add_item(Actor::Player(&a.id), song("s2"), ItemStatus::Ready, None).unwrap();
    assert!(!r.item(&one).unwrap().lyrics_doubt, "empieza sin marca");
    r.set_lyrics_doubt("s1", true);
    assert!(r.item(&one).unwrap().lyrics_doubt);
    assert!(!r.item(&other).unwrap().lyrics_doubt);
    r.set_lyrics_doubt("s1", false);
    assert!(!r.item(&one).unwrap().lyrics_doubt, "arreglada en la biblioteca: se quita");
}
