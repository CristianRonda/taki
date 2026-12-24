//! Modo Trivia dentro de la sala: armar, equipos, preguntas, respuestas y
//! controles del anfitrión. Las reglas puras están en `crate::trivia`.

use super::*;
use crate::trivia::*;

impl Room {
    pub fn trivia(&self) -> Option<&TriviaGame> {
        self.trivia.as_ref()
    }

    pub(super) fn trivia_view(&self) -> Option<TriviaGame> {
        self.trivia.as_ref().map(|g| g.view())
    }

    /// Al elegir o dejar la trivia en la configuración.
    pub(super) fn trivia_for_mode(&mut self) {
        if self.settings.mode == GameMode::Trivia {
            let done = self.trivia.as_ref().is_some_and(|g| g.stage == TriviaStage::Final);
            if self.trivia.is_none() || done {
                let teams = self.trivia.take().map(|g| g.roster.teams).filter(|ts| ts.iter().any(|t| !t.members.is_empty()));
                let teams = teams.or_else(|| self.night_teams.clone());
                let settings = TriviaSettings { secs: self.trivia_secs, ..Default::default() };
                self.trivia = Some(TriviaGame::new(settings, teams));
            }
        } else if let Some(g) = self.trivia.take() {
            if g.roster.teams.iter().any(|t| !t.members.is_empty()) {
                self.night_teams = Some(g.roster.teams);
            }
        }
    }

    /// Segundos por pregunta que eligió el administrador (para las partidas nuevas).
    pub fn set_trivia_secs(&mut self, secs: u8) {
        self.trivia_secs = secs.clamp(5, 60);
        if let Some(g) = &mut self.trivia {
            if g.stage == TriviaStage::Setup {
                g.settings.secs = self.trivia_secs;
            }
        }
    }

    fn trivia_mut(&mut self) -> CoreResult<&mut TriviaGame> {
        self.trivia.as_mut().ok_or(CoreError::WrongPhase)
    }

    /// «Armar la trivia» desde el celular del anfitrión.
    pub fn trivia_start(&mut self, actor: Actor, settings: TriviaSettings, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        let players: Vec<(Id, String, String)> =
            self.players.iter().filter(|p| p.connected).map(|p| (p.id.clone(), p.name.clone(), p.color.clone())).collect();
        if players.is_empty() {
            return Err(CoreError::NotJoined);
        }
        self.trivia_mut()?.start(settings, &players, now).map_err(trivia_err)?;
        // Otro juego: la cola de antes no sirve.
        self.fresh_queue();
        Ok(())
    }

    /// «Siguiente»: de armar equipos a jugar; desde el final, otra partida.
    pub fn trivia_next(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        let g = self.trivia_mut()?;
        match g.stage {
            TriviaStage::Forming => g.teams_done(now).map_err(trivia_err),
            TriviaStage::Final => {
                let teams = Some(g.roster.teams.clone());
                let settings = g.settings.clone();
                *g = TriviaGame::new(settings, teams);
                Ok(())
            }
            _ => Err(CoreError::WrongPhase),
        }
    }

    pub fn trivia_answer(&mut self, player: &str, choice: u16, now: u64) -> CoreResult<()> {
        self.trivia_mut()?.answer(player, choice, now).map_err(trivia_err)
    }

    pub fn trivia_pause(&mut self, actor: Actor, paused: bool, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        let g = self.trivia_mut()?;
        if paused {
            g.pause(now);
        } else {
            g.resume(now);
        }
        Ok(())
    }

    pub fn trivia_skip(&mut self, actor: Actor, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        self.trivia_mut()?.skip(now).map_err(trivia_err)
    }

    pub fn trivia_blame(&mut self, actor: Actor, on: bool, now: u64) -> CoreResult<()> {
        self.require_host(actor)?;
        self.trivia_mut()?.set_blame(on, now);
        Ok(())
    }

    /// Si hay que armar las preguntas: con qué ajustes.
    pub fn trivia_wants_questions(&self) -> Option<TriviaSettings> {
        self.trivia.as_ref().filter(|g| g.needs_questions()).map(|g| g.settings.clone())
    }

    /// Llegaron las preguntas que armó el servidor.
    pub fn trivia_load(&mut self, questions: Vec<Question>, wall: Vec<String>) {
        if let Some(g) = &mut self.trivia {
            if questions.is_empty() {
                g.fail("No hay canciones suficientes para ese filtro".into());
            } else {
                g.load(questions, wall);
            }
        }
    }

    /// Las preguntas de la partida que todavía no salen (vacío si no hay partida).
    pub fn trivia_upcoming_mut(&mut self) -> &mut [Question] {
        match &mut self.trivia {
            Some(g) => g.upcoming_mut(),
            None => &mut [],
        }
    }

    /// El servidor no pudo armar las preguntas.
    pub fn trivia_fail(&mut self, why: &str) {
        if let Some(g) = &mut self.trivia {
            g.fail(why.into());
        }
    }

    pub(super) fn trivia_tick(&mut self, now: u64) -> bool {
        let connected: Vec<Id> = self.players.iter().filter(|p| p.connected).map(|p| p.id.clone()).collect();
        let Some(g) = &mut self.trivia else { return false };
        g.tick(now, &|id| connected.iter().any(|c| c == id))
    }

    pub(super) fn trivia_late_joiner(&mut self, id: &str) {
        let Some(p) = self.player(id).cloned() else { return };
        if let Some(g) = &mut self.trivia {
            g.late_joiner(id, &p.name, &p.color);
        }
    }
}

fn trivia_err(e: TriviaError) -> CoreError {
    match e {
        TriviaError::WrongStage => CoreError::WrongPhase,
        TriviaError::NotPlaying => CoreError::NotInTeam,
        TriviaError::BadAnswer => CoreError::BadAnswer,
        TriviaError::AlreadyAnswered => CoreError::AlreadyAnswered,
        TriviaError::EmptyTeam => CoreError::EmptyTeam,
    }
}
