//! La noche más allá de la cola: configuración, votos, resultados,
//! revelación de votos, Los Premios, la tribuna, el micrófono y el escenario.

use super::*;
use crate::score::{line_active, PitchFrame, VoiceLive};
use crate::teams::{TeamGame, TeamsStage};
use crate::{AWARD_VOTE_MS, AWARD_WINNER_MS, RESULTS_MS, REVEAL_STEP_MS, VOTE_GRACE_MS};

/// Qué hacer cuando termina una revelación de votos.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RevealReturn {
    /// Volver a la cola (votos de una canción).
    Lobby,
    /// Seguir con la próxima categoría de Los Premios.
    Awards,
}

/// Qué eligió quien cantó al ver sus votos.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RevealMode {
    /// Mostrar en la TV, voto por voto.
    Tv,
    /// Solo en su celular.
    Me,
}

impl Room {
    // ---------- configurar la noche ----------

    /// El anfitrión elige modo, categorías y puntaje (antes o durante la noche).
    pub fn configure(&mut self, actor: Actor, settings: NightSettings) -> CoreResult<()> {
        self.require_host(actor)?;
        if !settings.mode.playable() {
            return Err(CoreError::ModeNotReady);
        }
        if settings.categories.is_empty() || !settings.categories.iter().all(|c| crate::genre::is_category(c)) {
            return Err(CoreError::BadCategory);
        }
        let before = self.settings.mode;
        self.settings = settings;
        // Una noche por equipos que ya terminó: elegir Equipos otra vez empieza otra
        // (con los mismos equipos y ajustes), no vuelve al marcador de antes.
        let finished = self.teams.as_ref().is_some_and(|g| g.stage == TeamsStage::Final);
        if finished && self.settings.mode == GameMode::Teams {
            let old = self.teams.take().expect("hay juego");
            let mut g = TeamGame::new(old.settings.clone());
            for (t, tm) in old.teams.iter().enumerate() {
                for m in &tm.members {
                    let _ = g.put(m, Some(t as u8));
                }
            }
            self.teams = Some(g);
            self.fresh_queue();
        } else if before != self.settings.mode && (before == GameMode::Teams || self.settings.mode == GameMode::Teams) {
            // Entrar o salir de Equipos es otro juego: la cola de antes no sirve.
            self.fresh_queue();
        }
        self.teams_for_mode();
        self.trivia_for_mode();
        Ok(())
    }

    /// «Abrir la sala para todos»: la TV pasa de la configuración a la sala.
    pub fn open_room(&mut self, actor: Actor) -> CoreResult<()> {
        self.require_host(actor)?;
        self.open = true;
        Ok(())
    }

    pub fn is_open(&self) -> bool {
        self.open
    }

    // ---------- escenario ----------

    pub fn set_stage(&mut self, actor: Actor, view: StageView) -> CoreResult<()> {
        self.require_host(actor)?;
        self.stage = view;
        Ok(())
    }

    pub fn set_camera(&mut self, actor: Actor, cam: Camera) -> CoreResult<()> {
        self.require_host(actor)?;
        self.camera = Camera {
            preset: cam.preset,
            yaw: if cam.yaw.is_finite() { cam.yaw.clamp(-180.0, 180.0) } else { 0.0 },
            pitch: if cam.pitch.is_finite() { cam.pitch.clamp(0.0, 60.0) } else { 12.0 },
            zoom: if cam.zoom.is_finite() { cam.zoom.clamp(0.5, 2.0) } else { 1.0 },
        };
        Ok(())
    }

    /// Volumen de la voz original: lo cambia quien canta o el anfitrión.
    pub fn set_guide(&mut self, actor: Actor, level: GuideVoice) -> CoreResult<()> {
        if !self.can_control_playback(actor) {
            return Err(CoreError::NotAllowed);
        }
        self.guide = level;
        Ok(())
    }

    /// La TV informa por dónde va el audio.
    pub fn set_position(&mut self, item_id: &str, pos_ms: u64, now: u64) {
        if matches!(&self.phase, Phase::Playing { item_id: cur, .. } if cur == item_id) {
            self.position = Some(PlaybackPos { pos_ms, at: now });
            // Equipos con «un pedazo»: se acaba al 1:30.
            if self.round_clip_end().is_some_and(|end| pos_ms >= end) {
                self.finish(item_id, now, false);
            }
        }
    }

    // ---------- micrófono ----------

    /// El servidor carga la melodía y la letra de la canción que va a sonar.
    pub fn load_reference(&mut self, item_id: &str, track: RefTrack, lines: Vec<LyricLine>) {
        self.team_round_reference(item_id, &lines);
        self.reference = Some((item_id.to_string(), track, lines));
    }

    /// Volver a empezar la canción que suena (desde el menú del anfitrión o quien
    /// canta). El puntaje de voz arranca de cero. Devuelve el turno que se reinicia.
    pub fn restart(&mut self, actor: Actor, now: u64) -> CoreResult<Id> {
        if !self.can_control_playback(actor) {
            return Err(CoreError::NotAllowed);
        }
        let Phase::Playing { item_id, .. } = &self.phase else { return Err(CoreError::NotPlaying) };
        let item_id = item_id.clone();
        self.phase = Phase::Playing { item_id: item_id.clone(), paused: false };
        self.voice.clear();
        self.position = Some(PlaybackPos { pos_ms: 0, at: now });
        Ok(item_id)
    }

    /// Para corregir el desfase de la letra de lo que suena: la canción, si se puede.
    pub fn lyrics_nudge_target(&self, actor: Actor) -> CoreResult<String> {
        if !self.can_control_playback(actor) {
            return Err(CoreError::NotAllowed);
        }
        let Phase::Playing { item_id, .. } = &self.phase else { return Err(CoreError::NotPlaying) };
        self.item(item_id).map(|i| i.song.id.clone()).ok_or(CoreError::ItemNotFound)
    }

    /// La letra se movió: el puntaje sigue la letra nueva.
    pub fn reload_lyrics(&mut self, song_id: &str, lines: Vec<LyricLine>) {
        let current = self.current_item_id().and_then(|id| self.item(id)).map(|i| i.song.id.clone());
        if current.as_deref() == Some(song_id) {
            if let Some((_, _, l)) = &mut self.reference {
                *l = lines;
            }
        }
    }

    /// ¿Hace falta cargar la melodía de esta canción?
    pub fn needs_reference(&self) -> Option<(Id, String)> {
        let id = self.current_item_id()?;
        if self.reference.as_ref().is_some_and(|(r, ..)| r == id) {
            return None;
        }
        self.item(id).map(|i| (i.id.clone(), i.song.id.clone()))
    }

    /// Notas que oyó el celular de quien canta. Devuelve la respuesta en vivo.
    pub fn voice(&mut self, player: &str, frames: &[PitchFrame]) -> CoreResult<Option<VoiceLive>> {
        let Phase::Playing { item_id, paused } = &self.phase else { return Err(CoreError::NotPlaying) };
        if *paused {
            return Ok(None);
        }
        let item_id = item_id.clone();
        let it = self.item(&item_id).ok_or(CoreError::ItemNotFound)?;
        if !it.singers.iter().any(|s| s == player) {
            return Err(CoreError::NotYourTurn);
        }
        let frames = if self.teams.is_some() { self.team_frames(player, frames) } else { frames.to_vec() };
        let empty = (RefTrack::default(), vec![]);
        let (track, lines) = match &self.reference {
            Some((id, t, l)) if *id == item_id => (t, l),
            _ => (&empty.0, &empty.1),
        };
        let tracker = self.voice.entry(player.to_string()).or_default();
        let mut last = None;
        for f in frames.iter().take(50) {
            last = Some(tracker.feed(*f, track, line_active(lines, f.t_ms)));
        }
        Ok(last)
    }

    // ---------- fin de canción, votos y resultados ----------

    pub(super) fn finish(&mut self, item_id: &str, now: u64, skipped: bool) {
        if let Some(pos) = self.queue.iter().position(|i| i.id == item_id) {
            let it = self.queue.remove(pos);
            self.history.push(PlayedSong {
                id: it.id.clone(),
                song: it.song,
                singers: it.singers,
                reactions: std::mem::take(&mut self.current_reactions),
                battle: it.battle,
                scores: vec![],
                skipped,
            });
            // Sin nadie más conectado o con puntaje solo de voz no hay a quién esperar.
            let voters = self.eligible_voters(&it.id);
            let wait = if self.settings.scoring == ScoreMode::Voice || voters == 0 { 0 } else { VOTE_GRACE_MS };
            let (close, deadline) = self.team_results_times(now).unwrap_or((now + wait, now + wait + RESULTS_MS));
            self.phase = Phase::Results { played_id: it.id, votes_close: close, deadline };
            if close <= now {
                self.close_votes();
            }
        } else {
            self.phase = Phase::Lobby;
            self.advance(now);
        }
        self.position = None;
    }

    /// Cuántos conectados pueden votar en esa canción (todos menos quienes cantan).
    fn eligible_voters(&self, played_or_item: &str) -> usize {
        let singers = self
            .history
            .iter()
            .find(|h| h.id == played_or_item)
            .map(|h| h.singers.clone())
            .or_else(|| self.item(played_or_item).map(|i| i.singers.clone()))
            .unwrap_or_default();
        self.players.iter().filter(|p| p.connected && !singers.contains(&p.id)).count()
    }

    /// La canción por la que se vota ahora: la que suena o la que acaba de terminar.
    fn voting_song(&self, now: u64) -> Option<(Id, Vec<Id>)> {
        match &self.phase {
            Phase::Playing { item_id, .. } => self.item(item_id).map(|i| (i.id.clone(), i.singers.clone())),
            Phase::Results { played_id, votes_close, .. } if now < *votes_close => {
                self.history.iter().find(|h| &h.id == played_id).map(|h| (h.id.clone(), h.singers.clone()))
            }
            _ => None,
        }
    }

    /// Voto secreto de 1 a 5 estrellas para alguien que canta. Se puede cambiar
    /// hasta 10 s después de que termina la canción.
    pub fn vote(&mut self, voter: &str, singer: &str, stars: u8, now: u64) -> CoreResult<()> {
        if self.player(voter).is_none() {
            return Err(CoreError::NotJoined);
        }
        if self.settings.scoring == ScoreMode::Voice || !self.settings.voting || self.teams.is_some() {
            return Err(CoreError::NotVoting);
        }
        let (song, singers) = self.voting_song(now).ok_or(CoreError::NotVoting)?;
        if singers.iter().any(|s| s == voter) {
            return Err(CoreError::SelfVote);
        }
        if !singers.iter().any(|s| s == singer) {
            return Err(CoreError::PlayerNotFound);
        }
        if !(1..=5).contains(&stars) {
            return Err(CoreError::BadStars);
        }
        self.song_votes.entry(song).or_default().entry(voter.to_string()).or_default().insert(singer.to_string(), stars);
        Ok(())
    }

    /// Calcula los puntajes de la última canción (una sola vez).
    pub(super) fn close_votes(&mut self) {
        let Some(h) = self.history.last() else { return };
        if !h.scores.is_empty() {
            return;
        }
        let votes = self.song_votes.get(&h.id);
        let scores: Vec<SingerScore> = h
            .singers
            .iter()
            .map(|s| {
                let stars: Vec<u8> = votes.map(|v| v.values().filter_map(|m| m.get(s).copied()).collect()).unwrap_or_default();
                let tracker = self.voice.get(s);
                SingerScore {
                    player: s.clone(),
                    voice: tracker.and_then(|t| t.result()),
                    public: (!stars.is_empty()).then(|| stars.iter().map(|x| *x as f32).sum::<f32>() / stars.len() as f32),
                    votes: stars.len() as u32,
                    best_moment: tracker
                        .and_then(|t| t.best_moment())
                        .map(|(t, pct)| format!("a los {}:{:02}, {pct}% afinado", t / 60_000, (t / 1000) % 60)),
                }
            })
            .collect();
        let played = h.id.clone();
        if let Some(h) = self.history.last_mut() {
            h.scores = scores;
        }
        self.team_round_scores(&played);
    }

    /// Votos que recibió `singer` en una canción (para revelarlos).
    pub fn votes_for(&self, played_id: &str, singer: &str) -> Vec<RevealedVote> {
        let mut v: Vec<RevealedVote> = self
            .song_votes
            .get(played_id)
            .map(|m| m.iter().filter_map(|(voter, by)| by.get(singer).map(|s| RevealedVote { voter: voter.clone(), stars: *s })).collect())
            .unwrap_or_default();
        // Primero los más bajos: el drama va al principio.
        v.sort_by(|a, b| a.stars.cmp(&b.stars).then(a.voter.cmp(&b.voter)));
        v
    }

    /// Quien cantó decide ver sus votos: en la TV (voto por voto) o solo en su
    /// celular (lo resuelve el servidor con `votes_for`).
    pub fn reveal(&mut self, owner: &str, mode: RevealMode, now: u64) -> CoreResult<Vec<RevealedVote>> {
        match self.phase.clone() {
            Phase::Results { played_id, votes_close, .. } => {
                if now < votes_close {
                    return Err(CoreError::WrongPhase);
                }
                let h = self.history.iter().find(|h| h.id == played_id).ok_or(CoreError::ItemNotFound)?;
                if !h.singers.iter().any(|s| s == owner) {
                    return Err(CoreError::NotYourVotes);
                }
                let votes = self.votes_for(&played_id, owner);
                if mode == RevealMode::Tv && !votes.is_empty() {
                    let avg = votes.iter().map(|v| v.stars as f32).sum::<f32>() / votes.len() as f32;
                    let summary = format!("Promedio del público: {} estrellas", format_decimal(avg));
                    self.start_reveal(owner, h.song.title.clone(), summary, votes.clone(), RevealReturn::Lobby, now);
                }
                Ok(votes)
            }
            Phase::Awards { category, stage: AwardStage::Winner, given, .. } => {
                let winner = given.last().and_then(|g| g.winner.clone()).ok_or(CoreError::NotYourVotes)?;
                if !winner.players.iter().any(|p| p == owner) {
                    return Err(CoreError::NotYourVotes);
                }
                let votes: Vec<RevealedVote> = self
                    .award_votes
                    .get(&category)
                    .map(|m| {
                        m.iter().filter(|(_, k)| **k == winner.key).map(|(v, _)| RevealedVote { voter: v.clone(), stars: 0 }).collect()
                    })
                    .unwrap_or_default();
                if mode == RevealMode::Tv && !votes.is_empty() {
                    let summary = format!("{} votos para «{}»", votes.len(), category.label());
                    self.start_reveal(owner, category.label().to_string(), summary, votes.clone(), RevealReturn::Awards, now);
                }
                Ok(votes)
            }
            _ => Err(CoreError::WrongPhase),
        }
    }

    fn start_reveal(&mut self, owner: &str, title: String, summary: String, votes: Vec<RevealedVote>, ret: RevealReturn, now: u64) {
        self.reveal_return = ret;
        self.reveal_pending = votes;
        let remaining = self.reveal_pending.len() as u32;
        self.phase = Phase::Reveal {
            reveal: RevealView { owner: owner.to_string(), title, shown: vec![], remaining, summary },
            next_at: now + REVEAL_STEP_MS,
        };
    }

    // ---------- Los Premios ----------

    /// El anfitrión empieza Los Premios: una categoría a la vez, votada por todos.
    pub fn start_awards(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        if !matches!(self.phase, Phase::Lobby | Phase::Results { .. } | Phase::Tribune) {
            return Err(CoreError::WrongPhase);
        }
        if self.history.iter().all(|h| h.skipped) {
            return Err(CoreError::NothingSung);
        }
        self.close_votes();
        self.award_votes.clear();
        self.awards_given.clear();
        if !self.settings.voting {
            // «Sin votación»: directo a los resultados de la noche.
            self.award_queue.clear();
            self.phase = Phase::Tribune;
            return Ok(());
        }
        self.award_queue = AwardCategory::ALL.iter().rev().copied().collect();
        self.next_award(now);
        Ok(())
    }

    /// «Terminar la noche» (anfitrión): sin más votación, la cola se vacía y se va
    /// directo a los resultados de la noche (la tribuna). En Equipos, al final de
    /// la partida con los puntos que hay.
    pub fn end_night(&mut self, actor: Actor, _now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        if self.teams.is_some() {
            if matches!(self.phase, Phase::Results { .. }) {
                // Cuentan los votos que llegaron.
                self.close_votes();
            }
            self.end_team_game()?;
            self.queue.clear();
            self.phase = Phase::Lobby;
            return Ok(());
        }
        if self.history.iter().all(|h| h.skipped) {
            return Err(CoreError::NothingSung);
        }
        if matches!(self.phase, Phase::Results { .. }) {
            self.close_votes();
        }
        self.queue.clear();
        self.award_queue.clear();
        self.phase = Phase::Tribune;
        Ok(())
    }

    /// Nominados de una categoría, según lo que se cantó esta noche.
    pub fn nominees(&self, cat: AwardCategory) -> Vec<Nominee> {
        let sung = self.history.iter().filter(|h| !h.skipped);
        let mut out: Vec<Nominee> = vec![];
        let mut push = |players: Vec<Id>| {
            let key = players.join("+");
            if !out.iter().any(|n| n.key == key) {
                out.push(Nominee { key, players, votes: 0 });
            }
        };
        for h in sung {
            if cat == AwardCategory::BestDuo {
                if h.singers.len() == 2 {
                    let mut pair = h.singers.clone();
                    pair.sort();
                    push(pair);
                }
            } else {
                for s in &h.singers {
                    push(vec![s.clone()]);
                }
            }
        }
        out
    }

    fn next_award(&mut self, now: u64) {
        let total = AwardCategory::ALL.len() as u32;
        while let Some(cat) = self.award_queue.pop() {
            let nominees = self.nominees(cat);
            if nominees.is_empty() {
                continue;
            }
            self.phase = Phase::Awards {
                category: cat,
                index: total - self.award_queue.len() as u32,
                total,
                nominees,
                stage: AwardStage::Voting,
                deadline: now + AWARD_VOTE_MS,
                given: self.awards_given.clone(),
            };
            return;
        }
        self.phase = Phase::Tribune;
    }

    /// Voto secreto en la categoría en curso.
    pub fn award_vote(&mut self, voter: &str, nominee: &str, now: u64) -> CoreResult<()> {
        if self.player(voter).is_none() {
            return Err(CoreError::NotJoined);
        }
        let Phase::Awards { category, nominees, stage: AwardStage::Voting, .. } = &self.phase else {
            return Err(CoreError::NotVoting);
        };
        let n = nominees.iter().find(|n| n.key == nominee).ok_or(CoreError::PlayerNotFound)?;
        if n.players.iter().any(|p| p == voter) {
            return Err(CoreError::SelfVote);
        }
        let cat = *category;
        self.award_votes.entry(cat).or_default().insert(voter.to_string(), nominee.to_string());
        self.award_close_if_all(cat, now);
        Ok(())
    }

    /// «No votar» en la categoría en curso: cuenta para cerrar antes, no para nadie.
    pub fn award_skip(&mut self, voter: &str, now: u64) -> CoreResult<()> {
        if self.player(voter).is_none() {
            return Err(CoreError::NotJoined);
        }
        let Phase::Awards { category, stage: AwardStage::Voting, .. } = &self.phase else {
            return Err(CoreError::NotVoting);
        };
        let cat = *category;
        self.award_votes.entry(cat).or_default().insert(voter.to_string(), String::new());
        self.award_close_if_all(cat, now);
        Ok(())
    }

    /// «Saltar votación» (anfitrión): cierra ya la categoría con los votos que hay.
    pub fn skip_award(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        if !matches!(self.phase, Phase::Awards { stage: AwardStage::Voting, .. }) {
            return Err(CoreError::NotVoting);
        }
        self.announce_winner(now);
        Ok(())
    }

    /// Si ya votaron (o dijeron «No votar») todos los que juegan, no se espera.
    fn award_close_if_all(&mut self, cat: AwardCategory, now: u64) {
        let votes = self.award_votes.get(&cat);
        if self.connected_ids().iter().all(|id| votes.is_some_and(|m| m.contains_key(id))) {
            self.announce_winner(now);
        }
    }

    /// Alguien dejó de contar (se fue): si con eso ya votaron todos los que
    /// quedan, la votación en curso se cierra sin esperar al reloj.
    pub(super) fn close_if_all_voted(&mut self, now: u64) -> bool {
        match self.phase.clone() {
            Phase::Awards { category, stage: AwardStage::Voting, .. } => {
                self.award_close_if_all(category, now);
                !matches!(self.phase, Phase::Awards { stage: AwardStage::Voting, .. })
            }
            Phase::Results { played_id, .. } if self.teams.is_some() => self.team_close_if_all(&played_id, now),
            _ => false,
        }
    }

    fn announce_winner(&mut self, now: u64) {
        let Phase::Awards { category, index, total, nominees, .. } = self.phase.clone() else { return };
        let votes = self.award_votes.get(&category);
        let mut counted: Vec<Nominee> = nominees
            .iter()
            .map(|n| Nominee { votes: votes.map_or(0, |m| m.values().filter(|k| **k == n.key).count() as u32), ..n.clone() })
            .collect();
        // Más votos primero; si empatan, quien fue nominado antes.
        let mut order: Vec<usize> = (0..counted.len()).collect();
        order.sort_by(|a, b| counted[*b].votes.cmp(&counted[*a].votes).then(a.cmp(b)));
        let winner = order.first().map(|i| counted[*i].clone()).filter(|w| w.votes > 0);
        counted = order.into_iter().map(|i| counted[i].clone()).collect();
        self.awards_given.push(AwardGiven { category, winner });
        self.phase = Phase::Awards {
            category,
            index,
            total,
            nominees: counted,
            stage: AwardStage::Winner,
            deadline: now + AWARD_WINNER_MS,
            given: self.awards_given.clone(),
        };
    }

    /// Cierra la tribuna y vuelve a la cola para seguir cantando.
    pub fn close_awards(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        if !matches!(self.phase, Phase::Tribune | Phase::Awards { .. }) {
            return Err(CoreError::WrongPhase);
        }
        self.award_queue.clear();
        self.phase = Phase::Lobby;
        self.advance(now);
        Ok(())
    }

    pub fn awards_given(&self) -> &[AwardGiven] {
        &self.awards_given
    }

    // ---------- plazos ----------

    /// Plazos de resultados, revelaciones y premios. `true` si algo cambió.
    pub(super) fn tick_night(&mut self, now: u64) -> bool {
        match self.phase.clone() {
            Phase::Results { votes_close, deadline, .. } => {
                let closing = now >= votes_close && self.history.last().is_some_and(|h| h.scores.is_empty());
                if closing {
                    self.close_votes();
                }
                if now >= deadline {
                    self.phase = Phase::Lobby;
                    self.advance(now);
                    return true;
                }
                closing
            }
            Phase::Reveal { mut reveal, next_at } => {
                if now < next_at {
                    return false;
                }
                if self.reveal_pending.is_empty() {
                    match self.reveal_return {
                        RevealReturn::Lobby => {
                            self.phase = Phase::Lobby;
                            self.advance(now);
                        }
                        RevealReturn::Awards => self.next_award(now),
                    }
                } else {
                    reveal.shown.push(self.reveal_pending.remove(0));
                    reveal.remaining = self.reveal_pending.len() as u32;
                    self.phase = Phase::Reveal { reveal, next_at: now + REVEAL_STEP_MS };
                }
                true
            }
            Phase::Awards { stage, deadline, .. } if now >= deadline => {
                match stage {
                    AwardStage::Voting => self.announce_winner(now),
                    AwardStage::Winner => self.next_award(now),
                }
                true
            }
            _ => false,
        }
    }

    /// Quién ya votó (sin decir por quién) en lo que se vota ahora.
    pub(super) fn voted(&self) -> Vec<Id> {
        if let Some(mut v) = self.team_voted() {
            v.sort();
            return v;
        }
        let ids: Option<Vec<Id>> = match &self.phase {
            Phase::Playing { item_id, .. } => self.song_votes.get(item_id).map(|m| m.keys().cloned().collect()),
            Phase::Results { played_id, .. } => self.song_votes.get(played_id).map(|m| m.keys().cloned().collect()),
            Phase::Awards { category, .. } => self.award_votes.get(category).map(|m| m.keys().cloned().collect()),
            _ => None,
        };
        let mut ids = ids.unwrap_or_default();
        ids.sort();
        ids
    }
}

/// 3.5 → «3,5»; 4.0 → «4».
pub fn format_decimal(x: f32) -> String {
    let r = (x * 10.0).round() / 10.0;
    if r.fract() == 0.0 {
        format!("{}", r as i64)
    } else {
        format!("{r:.1}").replace('.', ",")
    }
}
