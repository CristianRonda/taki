//! Modo Equipos dentro de la sala: armar equipos, proponer, sorteo, rondas,
//! voto «¿Quién lo hizo mejor?», marcador y final. Las reglas puras están en
//! `crate::teams`; aquí se conectan con la cola, las fases y el micrófono.

use super::*;
use crate::score::PitchFrame;
use crate::teams::*;

/// Cuánto espera una nota a que lleguen las de los otros celulares.
const FILTER_LAG_MS: u64 = 600;
/// Cuánto se guarda de lo que oyó cada celular.
const HEARD_KEEP_MS: u64 = 4_000;
/// Al terminar la votación, cuánto queda la TV antes del marcador.
const AFTER_VOTE_MS: u64 = 1_500;

impl Room {
    pub fn teams(&self) -> Option<&TeamGame> {
        self.teams.as_ref()
    }

    pub(super) fn teams_view(&self) -> Option<TeamGame> {
        let mut g = self.teams.clone()?;
        g.short = g.short_teams(&|id| self.player(id).is_some_and(|p| p.connected));
        Some(g)
    }

    /// Al elegir o dejar el modo equipos en la configuración.
    pub(super) fn teams_for_mode(&mut self) {
        if self.settings.mode == GameMode::Teams {
            if self.teams.is_none() {
                self.teams = Some(TeamGame::new(TeamsSettings::default()));
            }
        } else if let Some(g) = self.teams.take() {
            // Los equipos quedan para la trivia de la misma noche.
            self.night_teams = Some(g.teams);
        }
    }

    /// Otro juego: se vacía la cola (menos lo que está sonando) y la noche vuelve
    /// a «Empezar la noche».
    pub(super) fn fresh_queue(&mut self) {
        let keep = match &self.phase {
            Phase::UpNext { item_id, .. } | Phase::Playing { item_id, .. } => Some(item_id.clone()),
            _ => None,
        };
        self.queue.retain(|q| Some(&q.id) == keep.as_ref());
        if keep.is_none() {
            self.started = false;
            if matches!(self.phase, Phase::Results { .. } | Phase::Reveal { .. }) {
                self.phase = Phase::Lobby;
            }
        }
    }

    /// Quien llega cuando los equipos ya están armados (o se mezclan solos)
    /// entra al equipo más chico.
    pub(super) fn late_joiner(&mut self, id: &str) {
        self.trivia_late_joiner(id);
        let Some(g) = &mut self.teams else { return };
        let choosing = g.stage == TeamsStage::Forming && g.settings.assign == TeamAssign::Choose;
        if choosing || g.stage == TeamsStage::Final || g.team_of(id).is_some() {
            return;
        }
        if let Some(t) = g.smallest_team() {
            let _ = g.put(id, Some(t));
        }
    }

    fn game(&self) -> CoreResult<&TeamGame> {
        self.teams.as_ref().ok_or(CoreError::WrongPhase)
    }

    fn game_mut(&mut self) -> CoreResult<&mut TeamGame> {
        self.teams.as_mut().ok_or(CoreError::WrongPhase)
    }

    /// Los equipos que se están armando: los de Equipos o los de la trivia.
    fn roster_mut(&mut self) -> CoreResult<&mut TeamGame> {
        if self.teams.is_some() {
            return self.game_mut();
        }
        match &mut self.trivia {
            Some(t) if matches!(t.stage, crate::trivia::TriviaStage::Setup | crate::trivia::TriviaStage::Forming) => Ok(&mut t.roster),
            _ => Err(CoreError::WrongPhase),
        }
    }

    pub(super) fn connected_ids(&self) -> Vec<Id> {
        self.players.iter().filter(|p| p.connected).map(|p| p.id.clone()).collect()
    }

    /// El anfitrión cambia cuántos equipos, cómo se arman, rondas, largo y modo.
    /// Cuántos equipos y cómo se arman solo mientras se arman.
    pub fn teams_setup(&mut self, actor: Actor, settings: TeamsSettings, seed: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        let players = self.connected_ids();
        let g = self.roster_mut()?;
        match g.stage {
            TeamsStage::Forming => {
                let reshuffle = settings.assign == TeamAssign::Shuffle
                    && (g.settings.assign != TeamAssign::Shuffle || g.settings.teams != settings.teams);
                g.set_team_count(settings.teams);
                g.settings = TeamsSettings { teams: g.teams.len() as u8, ..settings };
                if reshuffle {
                    g.shuffle(&players, seed);
                }
            }
            TeamsStage::Singing | TeamsStage::Scoreboard | TeamsStage::Final => return Err(CoreError::WrongPhase),
            _ => {
                g.settings.rounds = settings.rounds;
                g.settings.length = settings.length;
                g.settings.sing = settings.sing;
            }
        }
        Ok(())
    }

    /// «Elige tu equipo» desde el celular (`None`: a la tribuna).
    pub fn team_join(&mut self, player: &str, team: Option<u8>) -> CoreResult<()> {
        if self.player(player).is_none() {
            return Err(CoreError::NotJoined);
        }
        let g = self.roster_mut()?;
        if g.stage != TeamsStage::Forming || g.settings.assign != TeamAssign::Choose {
            return Err(CoreError::WrongPhase);
        }
        Ok(g.put(player, team)?)
    }

    /// El anfitrión mueve a alguien de equipo (hasta antes del final).
    pub fn team_move(&mut self, actor: Actor, player: &str, team: Option<u8>) -> CoreResult<()> {
        self.require_host(actor)?;
        if self.player(player).is_none() {
            return Err(CoreError::PlayerNotFound);
        }
        let g = self.roster_mut()?;
        if g.stage == TeamsStage::Final {
            return Err(CoreError::WrongPhase);
        }
        Ok(g.put(player, team)?)
    }

    /// «Mezclar otra vez».
    pub fn teams_shuffle(&mut self, actor: Actor, seed: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        let players = self.connected_ids();
        let g = self.roster_mut()?;
        if g.stage != TeamsStage::Forming {
            return Err(CoreError::WrongPhase);
        }
        g.shuffle(&players, seed);
        Ok(())
    }

    pub fn team_rename(&mut self, actor: Actor, team: u8, name: &str) -> CoreResult<()> {
        self.require_host(actor)?;
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 16 {
            return Err(CoreError::BadName);
        }
        let g = self.roster_mut()?;
        let t = g.teams.get_mut(team as usize).ok_or(CoreError::NoSuchTeam)?;
        t.name = name.to_string();
        Ok(())
    }

    /// El anfitrión cambia el orden de las rondas antes de empezar.
    pub fn teams_reorder(&mut self, actor: Actor, from: usize, to: usize) -> CoreResult<()> {
        self.require_host(actor)?;
        Ok(self.game_mut()?.reorder(from, to)?)
    }

    pub(super) fn withdraw_proposal(&mut self, actor: Actor, item_id: &str) -> CoreResult<()> {
        let host = self.is_host(actor);
        let g = self.game_mut()?;
        if g.stage != TeamsStage::Proposing {
            return Err(CoreError::WrongPhase);
        }
        // Si es de su equipo, la retira su equipo; si no, el anfitrión la quita del todo.
        let own = match actor {
            Actor::Player(p) => {
                let t = g.team_of(p);
                g.proposals.iter().any(|x| x.item_id == item_id && t.is_some_and(|t| x.teams.contains(&t)))
            }
            Actor::Tv => false,
        };
        let gone = match actor {
            _ if host && !own => {
                let before = g.proposals.len();
                g.proposals.retain(|p| p.item_id != item_id);
                if g.proposals.len() == before {
                    return Err(CoreError::ItemNotFound);
                }
                true
            }
            Actor::Player(p) => g.withdraw(p, item_id)?,
            Actor::Tv => return Err(CoreError::NotAllowed),
        };
        if gone {
            self.queue.retain(|i| i.id != item_id);
        }
        Ok(())
    }

    /// «Siguiente» del anfitrión: avanza a la próxima etapa.
    pub fn teams_next(&mut self, actor: Actor, now: u64, seed: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        let stage = self.game()?.stage;
        match stage {
            TeamsStage::Forming => {
                let g = self.game_mut()?;
                if g.teams.iter().any(|t| t.members.is_empty()) {
                    return Err(CoreError::EmptyTeam);
                }
                g.stage = TeamsStage::Proposing;
            }
            TeamsStage::Proposing => {
                let g = self.game_mut()?;
                if g.proposals.is_empty() {
                    return Err(CoreError::NoProposals);
                }
                g.draw(seed);
                g.stage = TeamsStage::Draw;
            }
            TeamsStage::Draw => self.game_mut()?.stage = TeamsStage::Rounds,
            TeamsStage::Rounds => self.start_round(0, now)?,
            TeamsStage::Singing => {
                // Saltar la votación: los votos que llegaron cuentan.
                if !matches!(self.phase, Phase::Results { .. }) {
                    return Err(CoreError::WrongPhase);
                }
                self.close_votes();
                self.phase = Phase::Lobby;
                self.round_over_if_done();
            }
            TeamsStage::Scoreboard => {
                let g = self.game()?;
                let next = g.current.map_or(0, |c| c as usize + 1);
                let played_tiebreak = g.rounds.iter().any(|r| r.tiebreak);
                if next < g.rounds.len() {
                    self.start_round(next, now)?;
                } else if !played_tiebreak && g.leaders().len() > 1 {
                    self.add_tiebreak();
                    let last = self.game()?.rounds.len() - 1;
                    self.start_round(last, now)?;
                } else {
                    let g = self.game_mut()?;
                    g.winners = g.compute_winners();
                    g.stage = TeamsStage::Final;
                }
            }
            TeamsStage::Final => return Err(CoreError::WrongPhase),
        }
        Ok(())
    }

    /// «Terminar la noche» en Equipos: la partida acaba con los puntos que hay.
    pub(super) fn end_team_game(&mut self) -> CoreResult<()> {
        if !self.game()?.rounds.iter().any(|r| !r.scores.is_empty()) {
            return Err(CoreError::NothingSung);
        }
        let g = self.game_mut()?;
        // Las rondas que no se cantaron no salen en el final.
        g.rounds.retain(|r| !r.scores.is_empty());
        g.current = g.rounds.len().checked_sub(1).map(|c| c as u32);
        g.winners = g.compute_winners();
        g.stage = TeamsStage::Final;
        Ok(())
    }

    /// Desempate entre los que empataron: una canción que no salió en el
    /// sorteo o, si no queda ninguna, la primera de la noche. Solo la voz.
    fn add_tiebreak(&mut self) {
        let Some(g) = &self.teams else { return };
        let leaders = g.leaders();
        let used: Vec<&str> = g.rounds.iter().map(|r| r.item_id.as_str()).collect();
        let unused = g.proposals.iter().find(|p| !used.contains(&p.item_id.as_str()) && self.item(&p.item_id).is_some());
        let (item_id, song, proposed_by) = match unused {
            Some(p) => (p.item_id.clone(), p.song.clone(), p.teams.clone()),
            None => {
                let first = &g.rounds[0];
                let id = new_id();
                let it = QueueItem {
                    id: id.clone(),
                    song: first.song.clone(),
                    singers: vec![],
                    added_by: first.singers.iter().flatten().next().cloned().unwrap_or_default(),
                    status: ItemStatus::Ready,
                    bumped: false,
                    battle: false,
                    roles: vec![],
                    lyrics_doubt: false,
                };
                self.queue.push(it);
                (id, first.song.clone(), first.proposed_by.clone())
            }
        };
        let Some(g) = &mut self.teams else { return };
        let r = g.rounds.len();
        let singers = g.singers_for(r, Some(&leaders));
        g.rounds.push(Round {
            item_id,
            song,
            proposed_by,
            singers,
            relay: false,
            parts: vec![],
            clip: None,
            tiebreak: true,
            scores: vec![],
        });
    }

    /// Llama a cantar a una persona de cada equipo.
    fn start_round(&mut self, i: usize, now: u64) -> CoreResult<()> {
        let g = self.game()?;
        let round = g.rounds.get(i).ok_or(CoreError::ItemNotFound)?;
        let item_id = round.item_id.clone();
        let pos = self.queue.iter().position(|q| q.id == item_id).ok_or(CoreError::ItemNotFound)?;
        if self.queue[pos].status != ItemStatus::Ready {
            return Err(CoreError::SongNotReady);
        }
        // Si a quien le tocaba no está conectado, canta el siguiente de su equipo.
        let connected = |id: &str| self.player(id).is_some_and(|p| p.connected);
        let singers: Vec<Option<Id>> = round
            .singers
            .iter()
            .enumerate()
            .map(|(t, s)| {
                let s = s.as_ref()?;
                let ms = &g.teams[t].members;
                let start = ms.iter().position(|m| m == s).unwrap_or(0);
                (0..ms.len()).map(|k| &ms[(start + k) % ms.len()]).find(|m| connected(m)).cloned().or(Some(s.clone()))
            })
            .collect();
        let relay = g.settings.sing == SingMode::Relay && round.song.synced_lyrics && !round.tiebreak;
        let flat: Vec<Id> = singers.iter().flatten().cloned().collect();
        let it = &mut self.queue[pos];
        it.singers = flat.clone();
        it.roles = (0..flat.len() as u8).collect();
        it.battle = false;
        it.bumped = false;
        let it = self.queue.remove(pos);
        self.queue.insert(0, it);
        let g = self.game_mut()?;
        g.rounds[i].singers = singers;
        g.rounds[i].relay = relay;
        g.rounds[i].scores.clear();
        g.current = Some(i as u32);
        g.stage = TeamsStage::Singing;
        self.started = true;
        self.heard.clear();
        self.pending_frames.clear();
        self.reference = None;
        self.phase = Phase::UpNext { item_id, deadline: now + READY_TIMEOUT_MS };
        Ok(())
    }

    /// La ronda en curso, si suena o se vota.
    pub(super) fn current_round(&self) -> Option<&Round> {
        let g = self.teams.as_ref()?;
        if g.stage != TeamsStage::Singing {
            return None;
        }
        g.rounds.get(g.current? as usize)
    }

    /// Con la letra a mano: el pedazo de 1:30 y el reparto del relevo.
    pub(super) fn team_round_reference(&mut self, item_id: &str, lines: &[LyricLine]) {
        let Some(g) = &mut self.teams else { return };
        if g.stage != TeamsStage::Singing {
            return;
        }
        let length = g.settings.song_length();
        let Some(r) = g.current.and_then(|c| g.rounds.get_mut(c as usize)) else { return };
        if r.item_id != item_id {
            return;
        }
        let dur = r.song.duration_s as u64 * 1000;
        r.clip = (length == SongLength::Piece && !r.tiebreak).then(|| piece_clip(lines, dur));
        if r.relay {
            let teams: Vec<u8> = r.singers.iter().enumerate().filter(|(_, s)| s.is_some()).map(|(i, _)| i as u8).collect();
            r.parts = relay_parts(lines, &teams, r.clip, dur);
        }
    }

    /// Hasta dónde suena la ronda (si es un pedazo).
    pub(super) fn round_clip_end(&self) -> Option<u64> {
        self.current_round().and_then(|r| r.clip).map(|c| c.1)
    }

    /// Notas de un celular en una ronda, ya filtradas: fuera del pedazo, las
    /// frases que no le tocan (relevo) y las que en realidad oyó de otro celular.
    pub(super) fn team_frames(&mut self, player: &str, frames: &[PitchFrame]) -> Vec<PitchFrame> {
        let Some(round) = self.current_round() else { return frames.to_vec() };
        let my_team = self.teams.as_ref().and_then(|g| g.team_of(player));
        let others: Vec<Id> = round.singers.iter().flatten().filter(|s| *s != player).cloned().collect();
        let clip = round.clip;
        let parts = round.parts.clone();
        let relay = round.relay;
        let lines: Vec<u64> = self.reference.as_ref().map(|(_, _, l)| l.iter().map(|x| x.t_ms).collect()).unwrap_or_default();
        let tv_on = self.guide != GuideVoice::Off;

        // Lo que oyó este celular, para que los otros se comparen.
        let mine = self.heard.entry(player.to_string()).or_default();
        for f in frames {
            mine.push_back(Heard { t_ms: f.t_ms, cents: f.cents, level: f.level });
        }
        let newest = mine.back().map_or(0, |h| h.t_ms);
        while mine.front().is_some_and(|h| h.t_ms + HEARD_KEEP_MS < newest) {
            mine.pop_front();
        }

        // Con más celulares, cada nota espera un poco a que lleguen las de los demás.
        let ready: Vec<PitchFrame> = if others.is_empty() {
            frames.to_vec()
        } else {
            let pend = self.pending_frames.entry(player.to_string()).or_default();
            pend.extend_from_slice(frames);
            let latest = pend.iter().map(|f| f.t_ms).max().unwrap_or(0);
            let (go, wait): (Vec<PitchFrame>, Vec<PitchFrame>) = pend.iter().partition(|f| f.t_ms + FILTER_LAG_MS <= latest);
            *pend = wait;
            go
        };

        let track = self.reference.as_ref().map(|(_, t, _)| t);
        ready
            .into_iter()
            .filter(|f| clip.is_none_or(|(a, b)| f.t_ms >= a && f.t_ms < b))
            .filter(|f| {
                if !relay {
                    return true;
                }
                let Some(i) = lines.iter().rposition(|t| *t <= f.t_ms) else { return false };
                my_team.is_some_and(|t| parts.get(i) == Some(&(t as i8)))
            })
            .map(|mut f| {
                let near: Vec<Heard> = others
                    .iter()
                    .filter_map(|o| self.heard.get(o))
                    .flat_map(|h| h.iter().filter(|x| x.t_ms.abs_diff(f.t_ms) <= 60).copied())
                    .collect();
                let tv = if tv_on { track.and_then(|t| t.at(f.t_ms)) } else { None };
                if !is_mine(&Heard { t_ms: f.t_ms, cents: f.cents, level: f.level }, &near, tv) {
                    f.cents = None;
                }
                f
            })
            .collect()
    }

    /// «¿Quién lo hizo mejor?»: un voto secreto por una persona que cantó (también
    /// de tu equipo, pero no por ti). `None` es «Omitir»: cuenta para cerrar antes,
    /// no para los puntos. Si ya votaron todos, se cierra antes.
    pub fn team_vote(&mut self, voter: &str, singer: Option<&str>, now: u64) -> CoreResult<()> {
        if self.player(voter).is_none() {
            return Err(CoreError::NotJoined);
        }
        let Phase::Results { played_id, votes_close, .. } = &self.phase else { return Err(CoreError::NotVoting) };
        if now >= *votes_close {
            return Err(CoreError::NotVoting);
        }
        let played_id = played_id.clone();
        let round = self.current_round().ok_or(CoreError::NotVoting)?;
        if round.item_id != played_id || round.tiebreak {
            return Err(CoreError::NotVoting);
        }
        if let Some(singer) = singer {
            if !round.singers.iter().flatten().any(|s| s == singer) {
                return Err(CoreError::PlayerNotFound);
            }
            if voter == singer {
                return Err(CoreError::SelfVote);
            }
        }
        self.team_votes.entry(played_id.clone()).or_default().insert(voter.to_string(), singer.map(str::to_string));
        self.team_close_if_all(&played_id, now);
        Ok(())
    }

    /// Si ya votaron (u omitieron) todos los que siguen conectados, no se espera
    /// al reloj. `true` si cerró.
    pub(super) fn team_close_if_all(&mut self, played_id: &str, now: u64) -> bool {
        let votes = self.team_votes.get(played_id);
        let all = self.connected_ids().iter().all(|id| votes.is_some_and(|m| m.contains_key(id)));
        if !all {
            return false;
        }
        match &mut self.phase {
            Phase::Results { votes_close, deadline, .. } if now < *votes_close => {
                *votes_close = now;
                *deadline = now + AFTER_VOTE_MS;
                true
            }
            _ => false,
        }
    }

    /// Al terminar una ronda: votar (salvo el desempate, que es solo voz).
    pub(super) fn team_results_times(&self, now: u64) -> Option<(u64, u64)> {
        let r = self.current_round()?;
        let wait = if r.tiebreak || !self.settings.voting || self.connected_ids().is_empty() { 0 } else { TEAM_VOTE_MS };
        Some((now + wait, now + wait + AFTER_VOTE_MS))
    }

    /// Puntos de la ronda que terminó (al cerrar la votación).
    pub(super) fn team_round_scores(&mut self, played_id: &str) {
        let Some(round) = self.current_round() else { return };
        if round.item_id != played_id || !round.scores.is_empty() {
            return;
        }
        let tiebreak = round.tiebreak;
        let singers = round.singers.clone();
        let votes = self.team_votes.get(played_id);
        let total = votes.map_or(0, |m| m.values().flatten().count() as u32);
        let scores: Vec<RoundScore> = singers
            .iter()
            .enumerate()
            .filter_map(|(t, s)| {
                let s = s.as_ref()?;
                let result = self.voice.get(s).and_then(|v| v.result());
                let got = votes.map_or(0, |m| m.values().flatten().filter(|x| *x == s).count() as u32);
                Some(RoundScore {
                    team: t as u8,
                    singer: Some(s.clone()),
                    voice: result.map(|r| r.points),
                    tuning: result.map(|r| r.tuning),
                    votes: got,
                    points: round_points(result.map(|r| r.points), got, total, tiebreak),
                })
            })
            .collect();
        if let Some(g) = &mut self.teams {
            if let Some(r) = g.current.and_then(|c| g.rounds.get_mut(c as usize)) {
                r.scores = scores;
            }
        }
    }

    /// La ronda terminó (votación cerrada o se saltó): al marcador.
    pub(super) fn round_over_if_done(&mut self) {
        if !matches!(self.phase, Phase::Lobby) {
            return;
        }
        let Some(g) = &mut self.teams else { return };
        if g.stage != TeamsStage::Singing {
            return;
        }
        if let Some(r) = g.current.and_then(|c| g.rounds.get_mut(c as usize)) {
            if r.scores.is_empty() {
                // Se saltó antes de cantar: nadie suma.
                r.scores = r
                    .singers
                    .iter()
                    .enumerate()
                    .filter_map(|(t, s)| {
                        s.as_ref().map(|s| RoundScore {
                            team: t as u8,
                            singer: Some(s.clone()),
                            voice: None,
                            tuning: None,
                            votes: 0,
                            points: 0,
                        })
                    })
                    .collect();
            }
        }
        g.stage = TeamsStage::Scoreboard;
    }

    pub(super) fn team_voted(&self) -> Option<Vec<Id>> {
        let Phase::Results { played_id, .. } = &self.phase else { return None };
        self.teams.as_ref()?;
        Some(self.team_votes.get(played_id).map(|m| m.keys().cloned().collect()).unwrap_or_default())
    }
}
