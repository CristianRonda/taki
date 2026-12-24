use super::*;
use crate::trivia::*;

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

/// Sala con 4 personas (Ana es la anfitriona).
fn room(mode: GameMode) -> (Room, Vec<Id>) {
    let mut r = Room::new("LUNA");
    let mut ids = vec![];
    for (i, n) in ["Ana", "Diego", "Majo", "Luis"].iter().enumerate() {
        ids.push(r.join(n, crate::PALETTE[i], Character::Oso, 1).unwrap().0.id);
    }
    let t = r.host_token().to_string();
    r.claim_host(&ids[0], &t).unwrap();
    r.configure(Actor::Player(&ids[0]), NightSettings { mode, ..NightSettings::default() }).unwrap();
    (r, ids)
}

fn question(i: usize) -> Question {
    Question {
        id: format!("intro:s{i}"),
        kind: QuestionKind::Intro,
        prompt: "¿Quién la canta?".into(),
        line: None,
        options: vec!["A".into(), "B".into(), "C".into(), "D".into()],
        answer: Some(2),
        clip: None,
        bed: None,
        after: None,
        picture: None,
        song: None,
        playing: None,
        fact: None,
    }
}

#[test]
fn starting_the_trivia_clears_the_queue() {
    let (mut r, ids) = room(GameMode::Free);
    r.add_item(Actor::Player(&ids[1]), song("x"), ItemStatus::Ready, None).unwrap();
    r.configure(Actor::Player(&ids[0]), NightSettings { mode: GameMode::Trivia, ..NightSettings::default() }).unwrap();
    assert_eq!(r.trivia().unwrap().stage, TriviaStage::Setup);
    assert_eq!(r.queue().len(), 1, "elegir el modo todavía no borra nada");
    let s = TriviaSettings { versus: true, ..Default::default() };
    assert_eq!(r.trivia_start(Actor::Player(&ids[1]), s.clone(), 10), Err(CoreError::NotHost));
    r.trivia_start(Actor::Player(&ids[0]), s, 10).unwrap();
    assert!(r.queue().is_empty());
    assert_eq!(r.trivia().unwrap().teams.len(), 4);
    assert!(r.trivia_wants_questions().is_some());
}

#[test]
fn a_versus_round_through_the_room() {
    let (mut r, ids) = room(GameMode::Trivia);
    r.trivia_start(Actor::Player(&ids[0]), TriviaSettings { versus: true, ..Default::default() }, 0).unwrap();
    r.trivia_load(vec![question(0), question(1)], vec![]);
    assert!(r.trivia_wants_questions().is_none());
    let lms = r.trivia().unwrap().until;
    assert!(r.tick(lms));
    let v = r.view(lms);
    let g = v.trivia.unwrap();
    assert_eq!(g.stage, TriviaStage::Question);
    assert!(g.questions[0].answer.is_none());
    r.trivia_answer(&ids[1], 2, lms + 1000).unwrap();
    assert_eq!(r.trivia_answer(&ids[1], 2, lms + 1000), Err(CoreError::AlreadyAnswered));
    assert_eq!(r.trivia_answer(&ids[2], 9, lms + 1000), Err(CoreError::BadAnswer));
    r.trivia_pause(Actor::Player(&ids[0]), true, lms + 2000).unwrap();
    assert!(!r.tick(lms + 60_000));
    r.trivia_pause(Actor::Player(&ids[0]), false, lms + 3000).unwrap();
    r.trivia_skip(Actor::Player(&ids[0]), lms + 3000).unwrap();
    let g = r.trivia().unwrap();
    assert_eq!(g.stage, TriviaStage::Answer);
    assert_eq!(g.totals()[1], speed_points(1000, 15_000));
    // La sala no llama a nadie a cantar mientras hay trivia.
    assert_eq!(*r.phase(), Phase::Lobby);
}

#[test]
fn trivia_reuses_the_teams_of_the_night() {
    let (mut r, ids) = room(GameMode::Teams);
    for (i, p) in ids.iter().enumerate() {
        r.team_join(p, Some((i % 2) as u8)).unwrap();
    }
    r.configure(Actor::Player(&ids[0]), NightSettings { mode: GameMode::Trivia, ..NightSettings::default() }).unwrap();
    assert!(r.teams().is_none());
    r.trivia_start(Actor::Player(&ids[0]), TriviaSettings::default(), 0).unwrap();
    let g = r.trivia().unwrap();
    assert_eq!(g.stage, TriviaStage::Loading, "ya había equipos: no se arman otra vez");
    assert_eq!(g.teams[0].members, vec![ids[0].clone(), ids[2].clone()]);
}

#[test]
fn without_teams_they_are_formed_with_the_same_screen() {
    let (mut r, ids) = room(GameMode::Trivia);
    r.trivia_start(Actor::Player(&ids[0]), TriviaSettings::default(), 0).unwrap();
    assert_eq!(r.trivia().unwrap().stage, TriviaStage::Forming);
    for (i, p) in ids.iter().enumerate() {
        r.team_join(p, Some((i / 2) as u8)).unwrap();
    }
    r.team_rename(Actor::Player(&ids[0]), 1, "Los Duros").unwrap();
    r.trivia_next(Actor::Player(&ids[0]), 0).unwrap();
    let g = r.trivia().unwrap();
    assert_eq!(g.stage, TriviaStage::Loading);
    assert_eq!(g.teams[1].name, "Los Duros");
    // Quien llega tarde entra al equipo más chico.
    let late = r.join("Vale", crate::PALETTE[5], Character::Oso, 5).unwrap().0.id;
    assert!(r.trivia().unwrap().teams.iter().any(|t| t.members.contains(&late)));
}

#[test]
fn another_game_keeps_the_teams() {
    let (mut r, ids) = room(GameMode::Trivia);
    r.trivia_start(Actor::Player(&ids[0]), TriviaSettings::default(), 0).unwrap();
    for (i, p) in ids.iter().enumerate() {
        r.team_join(p, Some((i / 2) as u8)).unwrap();
    }
    r.trivia_next(Actor::Player(&ids[0]), 0).unwrap();
    r.trivia_load(vec![question(0)], vec![]);
    let lms = r.trivia().unwrap().until;
    r.tick(lms);
    r.trivia_skip(Actor::Player(&ids[0]), lms).unwrap();
    r.trivia_skip(Actor::Player(&ids[0]), lms).unwrap();
    r.trivia_skip(Actor::Player(&ids[0]), lms).unwrap();
    assert_eq!(r.trivia().unwrap().stage, TriviaStage::Final);
    r.trivia_next(Actor::Player(&ids[0]), lms).unwrap();
    assert_eq!(r.trivia().unwrap().stage, TriviaStage::Setup);
    r.trivia_start(Actor::Player(&ids[0]), TriviaSettings::default(), lms).unwrap();
    assert_eq!(r.trivia().unwrap().stage, TriviaStage::Loading);
}

#[test]
fn failed_build_goes_back_to_setup() {
    let (mut r, ids) = room(GameMode::Trivia);
    r.trivia_start(Actor::Player(&ids[0]), TriviaSettings { versus: true, ..Default::default() }, 0).unwrap();
    r.trivia_load(vec![], vec![]);
    let g = r.trivia().unwrap();
    assert_eq!(g.stage, TriviaStage::Setup);
    assert!(g.problem.is_some());
}
