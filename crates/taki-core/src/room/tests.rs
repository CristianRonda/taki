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
    }
}

/// Sala con Ana (anfitriona), Diego y Majo.
fn room() -> (Room, String, String, String) {
    let mut r = Room::new("LUNA");
    let (a, _) = r.join("Ana", "#FF4FA3", Gender::F, 1).unwrap();
    let (d, _) = r.join("Diego", "#3FD8FF", Gender::M, 2).unwrap();
    let (m, _) = r.join("Majo", "#C6FF4A", Gender::F, 3).unwrap();
    let t = r.host_token().to_string();
    r.claim_host(&a.id, &t).unwrap();
    (r, a.id, d.id, m.id)
}

#[test]
fn join_validates_name_color_and_capacity() {
    let mut r = Room::new("LUNA");
    assert_eq!(r.join("  ", "#FF4FA3", Gender::F, 0).unwrap_err(), CoreError::BadName);
    assert_eq!(r.join("Ana", "#123456", Gender::F, 0).unwrap_err(), CoreError::BadColor);
    r.join("Ana", "#ff4fa3", Gender::F, 0).unwrap();
    assert_eq!(r.join("ana", "#3FD8FF", Gender::F, 0).unwrap_err(), CoreError::NameTaken);
    assert_eq!(r.join("Vale", "#FF4FA3", Gender::F, 0).unwrap_err(), CoreError::ColorTaken);
    for (i, n) in ["B", "C", "D", "E"].iter().enumerate() {
        r.join(n, crate::PALETTE[i + 1], Gender::M, 0).unwrap();
    }
    assert_eq!(r.players().len(), 5);
}

#[test]
fn rejoin_with_token_and_recover_by_name() {
    let mut r = Room::new("LUNA");
    let (p, tok) = r.join("Vale", "#B892FF", Gender::F, 0).unwrap();
    r.set_connected(&p.id, false);
    assert_eq!(r.rejoin(&tok).unwrap().id, p.id);
    r.set_connected(&p.id, false);
    // Perdió el token: entra con el mismo nombre y recupera su lugar.
    let (again, tok2) = r.join("vale", "#FF7A59", Gender::F, 5).unwrap();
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
    let id = r.add_item(Actor::Player(&a), song("x1"), ItemStatus::Ready).unwrap();
    assert_eq!(r.find_in_queue("x1").unwrap().id, id);
    r.join_duo(&d, &id).unwrap();
    assert_eq!(r.join_duo(&d, &id).unwrap_err(), CoreError::AlreadySinging);
    assert_eq!(r.join_duo(&m, &id).unwrap_err(), CoreError::DuoFull);
    assert_eq!(r.item(&id).unwrap().singers, vec![a, d]);
}

#[test]
fn turn_flow_ready_play_end() {
    let (mut r, a, d, _) = room();
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready).unwrap();
    let i2 = r.add_item(Actor::Player(&d), song("b"), ItemStatus::Ready).unwrap();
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
    assert!(matches!(r.phase(), Phase::UpNext { item_id, .. } if *item_id == i2));
    assert_eq!(r.view(0).history.len(), 1);
}

#[test]
fn not_ready_in_time_bumps_one_place_once() {
    let (mut r, a, d, _) = room();
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready).unwrap();
    let i2 = r.add_item(Actor::Player(&d), song("b"), ItemStatus::Ready).unwrap();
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
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Preparing { stage: PrepStage::Download, pct: 10 }).unwrap();
    r.start_night(Actor::Tv, 0).unwrap();
    assert_eq!(r.phase(), &Phase::Lobby);
    r.set_status(&i1, ItemStatus::Ready, 5);
    assert!(matches!(r.phase(), Phase::UpNext { .. }));
}

#[test]
fn pause_permissions() {
    let (mut r, a, d, m) = room();
    let i1 = r.add_item(Actor::Player(&d), song("a"), ItemStatus::Ready).unwrap();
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
    let i1 = r.add_item(Actor::Player(&d), song("a"), ItemStatus::Ready).unwrap();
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
    let i1 = r.add_item(Actor::Player(&a), song("a"), ItemStatus::Ready).unwrap();
    let i2 = r.add_item(Actor::Player(&d), song("b"), ItemStatus::Ready).unwrap();
    let i3 = r.add_item(Actor::Player(&m), song("c"), ItemStatus::Ready).unwrap();
    assert_eq!(r.remove_item(Actor::Player(&m), &i2, 0).unwrap_err(), CoreError::NotAllowed);
    assert_eq!(r.move_item(Actor::Player(&d), &i3, 0).unwrap_err(), CoreError::NotHost);
    r.move_item(Actor::Player(&a), &i3, 0).unwrap();
    assert_eq!(r.queue()[0].id, i3);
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
