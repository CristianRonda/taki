//! Modo Equipos: reglas puras (sin red, disco ni reloj). Ver `docs/MODO-EQUIPOS.md`.
//!
//! - Armar equipos (cada quien elige o al azar), quien llega tarde.
//! - Propuestas de canciones (2 por persona, 8 por equipo).
//! - Sorteo parejo de las rondas, quién canta en cada una.
//! - Relevo por frases y el pedazo de 1:30 desde el coro.
//! - Puntaje (70 % voz + 30 % público), marcador y desempate.
//! - Filtro de voces cuando cantan varios a la vez.

use crate::model::{Id, LyricLine, Song};
use rand::seq::SliceRandom;
use rand::{Rng, SeedableRng};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use ts_rs::TS;

pub const MIN_TEAMS: u8 = 2;
pub const MAX_TEAMS: u8 = 4;
/// Personas por equipo.
pub const MIN_MEMBERS: usize = 2;
pub const MAX_MEMBERS: usize = 4;
pub const MAX_ROUNDS: u8 = 8;
pub const PROPOSALS_PER_PERSON: usize = 2;
pub const PROPOSALS_PER_TEAM: usize = 8;
/// «Un pedazo»: 1:30 desde el coro.
pub const PIECE_MS: u64 = 90_000;
/// Peso de la voz y del público en cada ronda (en %).
pub const VOICE_WEIGHT: u32 = 70;
pub const PUBLIC_WEIGHT: u32 = 30;
/// Cuánto se puede votar «¿Quién lo hizo mejor?» al terminar la ronda.
pub const TEAM_VOTE_MS: u64 = 20_000;

/// Nombres y colores de cada puesto (tokens `coral`, `brand-2`, `lime`, `gold`).
pub const TEAM_NAMES: [&str; 4] = ["Rojo", "Azul", "Verde", "Dorado"];
pub const TEAM_COLORS: [&str; 4] = ["#FF7A59", "#3FD8FF", "#C6FF4A", "#FFB547"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TeamAssign {
    /// «Cada quien elige» desde su celular.
    Choose,
    /// «Mezclar solos»: al azar y parejo.
    Shuffle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SongLength {
    Full,
    /// 1:30 desde el coro.
    Piece,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SingMode {
    /// «Todos a la vez»: cada quien canta la canción completa.
    Together,
    /// «Relevo por frases»: las líneas se reparten entre los equipos.
    Relay,
}

/// Lo que elige el anfitrión.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TeamsSettings {
    pub teams: u8,
    pub assign: TeamAssign,
    /// `None`: las sugeridas.
    pub rounds: Option<u8>,
    /// `None`: completa con 2 equipos, un pedazo con 3 o 4.
    pub length: Option<SongLength>,
    pub sing: SingMode,
}

impl Default for TeamsSettings {
    fn default() -> Self {
        Self { teams: 2, assign: TeamAssign::Choose, rounds: None, length: None, sing: SingMode::Together }
    }
}

impl TeamsSettings {
    pub fn song_length(&self) -> SongLength {
        self.length.unwrap_or(if self.teams <= 2 { SongLength::Full } else { SongLength::Piece })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TeamsStage {
    /// Armando los equipos.
    Forming,
    /// Cada equipo propone canciones.
    Proposing,
    /// El sorteo animado en la TV.
    Draw,
    /// «Así va la noche»: las rondas, antes de empezar.
    Rounds,
    /// Una ronda en curso (la fase de la sala dice si suena o se vota).
    Singing,
    /// Marcador entre rondas.
    Scoreboard,
    /// ¿Quién ganó?
    Final,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Team {
    pub name: String,
    pub color: String,
    pub members: Vec<Id>,
}

/// Una canción propuesta (es un turno de la cola, así se prepara igual).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Proposal {
    pub item_id: Id,
    pub song: Song,
    /// Quiénes la propusieron.
    pub by: Vec<Id>,
    /// Equipos que la propusieron (índices). Dos si se repitió.
    pub teams: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RoundScore {
    pub team: u8,
    pub singer: Option<Id>,
    /// Puntaje de voz (0 – 10.000), si cantó con el micrófono.
    pub voice: Option<u32>,
    /// % afinado.
    pub tuning: Option<u8>,
    pub votes: u32,
    /// Puntos de la ronda (0 – 100).
    pub points: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Round {
    pub item_id: Id,
    pub song: Song,
    /// Equipos que propusieron la canción (vacío en el desempate sin canciones).
    pub proposed_by: Vec<u8>,
    /// Quién canta por cada equipo (mismo orden que `TeamGame.teams`; `None`:
    /// ese equipo no canta, p. ej. en el desempate).
    pub singers: Vec<Option<Id>>,
    pub relay: bool,
    /// Relevo: qué equipo canta cada línea de la letra (−1: todos, sin puntaje).
    pub parts: Vec<i8>,
    /// Pedazo: desde y hasta dónde suena (ms de la canción).
    #[ts(type = "[number, number] | null")]
    pub clip: Option<(u64, u64)>,
    /// Desempate: cuenta solo la voz.
    pub tiebreak: bool,
    /// Se completa al cerrar la votación.
    pub scores: Vec<RoundScore>,
}

/// Lo que ven todos del modo equipos.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TeamGame {
    pub stage: TeamsStage,
    pub settings: TeamsSettings,
    pub teams: Vec<Team>,
    pub proposals: Vec<Proposal>,
    pub rounds: Vec<Round>,
    /// Ronda en curso o la última que terminó.
    pub current: Option<u32>,
    /// Ganadores (índices) al final.
    pub winners: Vec<u8>,
    /// Semilla del sorteo (la TV la usa para la animación).
    #[ts(type = "number")]
    pub seed: u64,
    /// Equipos con menos de 2 personas conectadas (lo llena la sala al mandarlo).
    #[serde(default)]
    pub short: Vec<u8>,
}

impl TeamGame {
    pub fn new(settings: TeamsSettings) -> Self {
        let mut g = Self {
            stage: TeamsStage::Forming,
            settings: TeamsSettings::default(),
            teams: vec![],
            proposals: vec![],
            rounds: vec![],
            current: None,
            winners: vec![],
            seed: 0,
            short: vec![],
        };
        g.set_team_count(settings.teams);
        g.settings = TeamsSettings { teams: g.teams.len() as u8, ..settings };
        g
    }

    /// Cambia cuántos equipos hay. Quienes estaban en uno que desaparece quedan sin equipo.
    pub fn set_team_count(&mut self, n: u8) {
        let n = n.clamp(MIN_TEAMS, MAX_TEAMS) as usize;
        self.teams.truncate(n);
        while self.teams.len() < n {
            let i = self.teams.len();
            self.teams.push(Team { name: TEAM_NAMES[i].into(), color: TEAM_COLORS[i].into(), members: vec![] });
        }
        self.settings.teams = n as u8;
    }

    pub fn team_of(&self, player: &str) -> Option<u8> {
        self.teams.iter().position(|t| t.members.iter().any(|m| m == player)).map(|i| i as u8)
    }

    /// Mueve a alguien a un equipo (o a la tribuna con `None`).
    pub fn put(&mut self, player: &str, team: Option<u8>) -> Result<(), TeamsError> {
        if let Some(t) = team {
            let t = t as usize;
            if t >= self.teams.len() {
                return Err(TeamsError::NoSuchTeam);
            }
            if self.team_of(player) == Some(t as u8) {
                return Ok(());
            }
            if self.teams[t].members.len() >= MAX_MEMBERS {
                return Err(TeamsError::TeamFull);
            }
        }
        for tm in &mut self.teams {
            tm.members.retain(|m| m != player);
        }
        if let Some(t) = team {
            self.teams[t as usize].members.push(player.to_string());
        }
        Ok(())
    }

    /// El equipo más chico con lugar (para quien llega tarde). Empate: el primero.
    pub fn smallest_team(&self) -> Option<u8> {
        self.teams
            .iter()
            .enumerate()
            .filter(|(_, t)| t.members.len() < MAX_MEMBERS)
            .min_by_key(|(i, t)| (t.members.len(), *i))
            .map(|(i, _)| i as u8)
    }

    /// Reparte a todos al azar y parejo (los equipos difieren en uno como mucho).
    pub fn shuffle(&mut self, players: &[Id], seed: u64) {
        let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
        let mut ps: Vec<Id> = players.to_vec();
        ps.shuffle(&mut rng);
        ps.truncate(self.teams.len() * MAX_MEMBERS);
        for t in &mut self.teams {
            t.members.clear();
        }
        let n = self.teams.len();
        for (i, p) in ps.into_iter().enumerate() {
            self.teams[i % n].members.push(p);
        }
    }

    /// Rondas sugeridas: las necesarias para que todos canten al menos una vez,
    /// y como mínimo una por equipo que propuso.
    pub fn suggested_rounds(&self) -> u8 {
        let biggest = self.teams.iter().map(|t| t.members.len()).max().unwrap_or(1);
        let proposing = self.proposing_teams().len();
        (biggest.max(proposing).max(1) as u8).min(MAX_ROUNDS)
    }

    pub fn rounds_to_play(&self) -> u8 {
        let want = self.settings.rounds.unwrap_or_else(|| self.suggested_rounds()).clamp(1, MAX_ROUNDS);
        want.min(self.proposals.len() as u8)
    }

    fn proposing_teams(&self) -> Vec<u8> {
        let mut ts: Vec<u8> = self.proposals.iter().flat_map(|p| p.teams.iter().copied()).collect();
        ts.sort();
        ts.dedup();
        ts
    }

    /// ¿Puede este equipo / persona proponer otra canción?
    pub fn can_propose(&self, player: &str) -> Result<u8, TeamsError> {
        let team = self.team_of(player).ok_or(TeamsError::NotInTeam)?;
        if self.stage != TeamsStage::Proposing {
            return Err(TeamsError::WrongStage);
        }
        let mine = self.proposals.iter().filter(|p| p.by.iter().any(|b| b == player)).count();
        if mine >= PROPOSALS_PER_PERSON {
            return Err(TeamsError::TooManyMine);
        }
        if self.proposals.iter().filter(|p| p.teams.contains(&team)).count() >= PROPOSALS_PER_TEAM {
            return Err(TeamsError::TooManyTeam);
        }
        Ok(team)
    }

    /// Registra una propuesta. Si otro equipo ya propuso la misma canción, queda
    /// una sola con los dos colores. Devuelve `true` si es nueva (hay que
    /// agregar el turno a la cola).
    pub fn propose(&mut self, player: &str, item_id: &str, song: &Song) -> Result<bool, TeamsError> {
        let team = self.can_propose(player)?;
        if let Some(p) = self.proposals.iter_mut().find(|p| p.song.id == song.id) {
            if p.teams.contains(&team) {
                return Err(TeamsError::AlreadyProposed);
            }
            p.teams.push(team);
            p.by.push(player.to_string());
            return Ok(false);
        }
        self.proposals.push(Proposal { item_id: item_id.into(), song: song.clone(), by: vec![player.into()], teams: vec![team] });
        Ok(true)
    }

    /// Quita una propuesta propia (o del equipo, si la propuso alguien más del equipo).
    pub fn withdraw(&mut self, player: &str, item_id: &str) -> Result<bool, TeamsError> {
        let team = self.team_of(player).ok_or(TeamsError::NotInTeam)?;
        let pos = self.proposals.iter().position(|p| p.item_id == item_id).ok_or(TeamsError::NoSuchSong)?;
        let p = &mut self.proposals[pos];
        if !p.teams.contains(&team) {
            return Err(TeamsError::NotYours);
        }
        p.teams.retain(|t| *t != team);
        let members = &self.teams[team as usize].members;
        p.by.retain(|b| !members.contains(b));
        if p.teams.is_empty() {
            self.proposals.remove(pos);
            return Ok(true);
        }
        Ok(false)
    }

    /// Sorteo parejo. Los equipos que propusieron se turnan (en orden al azar) y
    /// a cada uno le sale al azar una de las que le quedan.
    pub fn draw(&mut self, seed: u64) {
        let order = draw(&self.proposals, self.rounds_to_play() as usize, seed);
        self.seed = seed;
        self.rounds = order
            .into_iter()
            .enumerate()
            .map(|(r, i)| {
                let p = &self.proposals[i];
                Round {
                    item_id: p.item_id.clone(),
                    song: p.song.clone(),
                    proposed_by: p.teams.clone(),
                    singers: self.singers_for(r, None),
                    relay: false,
                    parts: vec![],
                    clip: None,
                    tiebreak: false,
                    scores: vec![],
                }
            })
            .collect();
    }

    /// Quién canta por cada equipo en la ronda `r`: se turnan en orden; los
    /// equipos más chicos vuelven a empezar. `only`: solo esos equipos.
    pub fn singers_for(&self, r: usize, only: Option<&[u8]>) -> Vec<Option<Id>> {
        self.teams
            .iter()
            .enumerate()
            .map(|(i, t)| {
                if only.is_some_and(|o| !o.contains(&(i as u8))) || t.members.is_empty() {
                    return None;
                }
                Some(t.members[r % t.members.len()].clone())
            })
            .collect()
    }

    /// El anfitrión cambia el orden de las rondas antes de empezar. Quién canta
    /// sigue el puesto de la ronda, no la canción.
    pub fn reorder(&mut self, from: usize, to: usize) -> Result<(), TeamsError> {
        if self.stage != TeamsStage::Rounds && self.stage != TeamsStage::Draw {
            return Err(TeamsError::WrongStage);
        }
        if from >= self.rounds.len() || to >= self.rounds.len() {
            return Err(TeamsError::NoSuchSong);
        }
        let r = self.rounds.remove(from);
        self.rounds.insert(to, r);
        for i in 0..self.rounds.len() {
            self.rounds[i].singers = self.singers_for(i, None);
        }
        Ok(())
    }

    /// Totales por equipo (suma de las rondas, sin el desempate).
    pub fn totals(&self) -> Vec<u32> {
        let mut t = vec![0u32; self.teams.len()];
        for r in self.rounds.iter().filter(|r| !r.tiebreak) {
            for s in &r.scores {
                if let Some(x) = t.get_mut(s.team as usize) {
                    *x += s.points;
                }
            }
        }
        t
    }

    /// Equipos con el total más alto (más de uno: empate).
    pub fn leaders(&self) -> Vec<u8> {
        let t = self.totals();
        let max = t.iter().copied().max().unwrap_or(0);
        t.iter().enumerate().filter(|(_, x)| **x == max).map(|(i, _)| i as u8).collect()
    }

    /// Ganadores: los que lideran; si hubo desempate, el mejor de esa ronda.
    pub fn compute_winners(&self) -> Vec<u8> {
        let leaders = self.leaders();
        let Some(tb) = self.rounds.iter().rev().find(|r| r.tiebreak && !r.scores.is_empty()) else { return leaders };
        let best = tb.scores.iter().filter(|s| leaders.contains(&s.team)).map(|s| s.points).max().unwrap_or(0);
        let w: Vec<u8> = tb.scores.iter().filter(|s| leaders.contains(&s.team) && s.points == best).map(|s| s.team).collect();
        if w.is_empty() {
            leaders
        } else {
            w
        }
    }

    /// Equipos con menos de 2 personas conectadas (la TV avisa al anfitrión).
    pub fn short_teams(&self, connected: &dyn Fn(&str) -> bool) -> Vec<u8> {
        self.teams
            .iter()
            .enumerate()
            .filter(|(_, t)| t.members.iter().filter(|m| connected(m)).count() < MIN_MEMBERS)
            .map(|(i, _)| i as u8)
            .collect()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TeamsError {
    NoSuchTeam,
    TeamFull,
    NotInTeam,
    WrongStage,
    TooManyMine,
    TooManyTeam,
    AlreadyProposed,
    NoSuchSong,
    NotYours,
}

/// Orden del sorteo: índices de `proposals`, uno por ronda (hasta `rounds`).
pub fn draw(proposals: &[Proposal], rounds: usize, seed: u64) -> Vec<usize> {
    let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
    let mut teams: Vec<u8> = proposals.iter().flat_map(|p| p.teams.iter().copied()).collect();
    teams.sort();
    teams.dedup();
    teams.shuffle(&mut rng);
    let mut left: Vec<usize> = (0..proposals.len()).collect();
    let mut out = vec![];
    let mut turn = 0usize;
    while out.len() < rounds && !left.is_empty() {
        // Le toca al próximo equipo que todavía tenga canciones.
        let mut picked = None;
        for k in 0..teams.len() {
            let team = teams[(turn + k) % teams.len()];
            let mine: Vec<usize> = left.iter().copied().filter(|i| proposals[*i].teams.contains(&team)).collect();
            if !mine.is_empty() {
                picked = Some(mine[rng.gen_range(0..mine.len())]);
                turn = (turn + k + 1) % teams.len();
                break;
            }
        }
        let Some(i) = picked else { break };
        left.retain(|x| *x != i);
        out.push(i);
    }
    out
}

/// Puntos de cada equipo en una ronda: 70 % voz + 30 % público (0 – 100).
///
/// - `voice`: puntaje del micrófono (0 – 10.000) de quien cantó por el equipo.
/// - `votes`: votos que recibió el equipo. Sin votos en toda la ronda, o en el
///   desempate, cuenta solo la voz.
pub fn round_points(voice: Option<u32>, votes: u32, total_votes: u32, voice_only: bool) -> u32 {
    let v = voice.unwrap_or(0).min(10_000) as f32 / 100.0;
    if voice_only || total_votes == 0 {
        return v.round() as u32;
    }
    let p = votes as f32 / total_votes as f32 * 100.0;
    ((v * VOICE_WEIGHT as f32 + p * PUBLIC_WEIGHT as f32) / 100.0).round() as u32
}

fn norm(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// La línea del coro: la que más se repite (al menos 2 veces). Índices de sus apariciones.
fn chorus_lines(lines: &[LyricLine]) -> Vec<usize> {
    let mut count: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, l) in lines.iter().enumerate() {
        let n = norm(&l.text);
        if n.split(' ').count() >= 2 {
            count.entry(n).or_default().push(i);
        }
    }
    let best = count.into_values().filter(|v| v.len() >= 2).max_by_key(|v| (v.len(), usize::MAX - v[0]));
    best.unwrap_or_default()
}

/// «Un pedazo»: 1:30 que empieza un poco antes del primer coro (o a los 30 s
/// si no se reconoce). Nunca pasa del final de la canción.
pub fn piece_clip(lines: &[LyricLine], duration_ms: u64) -> (u64, u64) {
    let chorus = chorus_lines(lines);
    let start = chorus.first().map(|i| lines[*i].t_ms.saturating_sub(2_000)).unwrap_or(30_000);
    let start = if duration_ms > PIECE_MS { start.min(duration_ms - PIECE_MS) } else { 0 };
    (start, (start + PIECE_MS).min(duration_ms.max(start + 1)))
}

/// Relevo por frases: qué equipo canta cada línea (−1: todos juntos, sin puntaje).
///
/// Las líneas se turnan entre los equipos y, si a uno le tocaron más segundos,
/// cede su turno: al final todos cantan parecido. El último coro lo cantan todos.
/// Solo se reparten las líneas dentro de `clip` (si hay).
pub fn relay_parts(lines: &[LyricLine], teams: &[u8], clip: Option<(u64, u64)>, end_ms: u64) -> Vec<i8> {
    let mut parts = vec![-1i8; lines.len()];
    if teams.is_empty() {
        return parts;
    }
    let (from, to) = clip.unwrap_or((0, end_ms));
    let inside = |i: usize| lines[i].t_ms >= from && lines[i].t_ms < to && !lines[i].text.trim().is_empty();
    // El último coro (si está en el último tercio de lo que suena) va para todos.
    let chorus = chorus_lines(lines);
    let final_from = chorus
        .iter()
        .rev()
        .find(|i| inside(**i))
        .filter(|i| lines[**i].t_ms >= from + (to - from) * 2 / 3)
        .map(|i| lines[*i].t_ms)
        .unwrap_or(u64::MAX);
    let dur = |i: usize| {
        let next = lines.get(i + 1).map_or(to, |n| n.t_ms);
        next.min(lines[i].t_ms + 6_000).saturating_sub(lines[i].t_ms).max(500)
    };
    let mut sung = vec![0u64; teams.len()];
    let mut turn = 0usize;
    for i in 0..lines.len() {
        if !inside(i) || lines[i].t_ms >= final_from {
            continue;
        }
        // El próximo en la rueda, salvo que ya lleve bastante más que el que menos lleva.
        let min = *sung.iter().min().unwrap_or(&0);
        let mut k = turn;
        for step in 0..teams.len() {
            let c = (turn + step) % teams.len();
            if sung[c] <= min + 3_000 {
                k = c;
                break;
            }
        }
        parts[i] = teams[k] as i8;
        sung[k] += dur(i);
        turn = (k + 1) % teams.len();
    }
    parts
}

/// Una nota que oyó un celular, para comparar entre celulares.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Heard {
    pub t_ms: u64,
    pub cents: Option<i32>,
    /// dB relativos a la voz calibrada de ese celular (0 = como cantaste «aaa»).
    pub level: Option<f32>,
}

/// Cuánto más fuerte (relativo a su calibración) tiene que oírse en otro celular
/// para que la nota sea de ese.
pub const STEAL_DB: f32 = 8.0;
/// Por debajo de esto, una nota igual a la de la TV es la TV.
pub const TV_DB: f32 = -4.0;

/// ¿Es mía esta nota? Si otro celular oyó la misma nota (±100 cents) en el
/// mismo momento y bastante más fuerte que yo (cada uno relativo a su propia
/// calibración), la cantó otra persona. Y si suena igual que la voz guía de la
/// TV y bajito, es la TV.
pub fn is_mine(me: &Heard, others: &[Heard], tv_cents: Option<i32>) -> bool {
    let Some(c) = me.cents else { return true };
    let Some(lv) = me.level else { return true };
    let same = |a: i32, b: i32| {
        let d = (a - b).rem_euclid(1200);
        d.min(1200 - d) <= 100
    };
    if tv_cents.is_some_and(|tv| same(tv, c)) && lv < TV_DB {
        return false;
    }
    !others
        .iter()
        .any(|o| o.t_ms.abs_diff(me.t_ms) <= 60 && o.cents.is_some_and(|oc| same(oc, c)) && o.level.is_some_and(|ol| ol > lv + STEAL_DB))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(id: &str) -> Song {
        Song {
            id: id.into(),
            title: id.into(),
            artist: "A".into(),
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

    fn game(teams: u8, members: &[&[&str]]) -> TeamGame {
        let mut g = TeamGame::new(TeamsSettings { teams, ..Default::default() });
        for (t, ms) in members.iter().enumerate() {
            for m in *ms {
                g.put(m, Some(t as u8)).unwrap();
            }
        }
        g
    }

    #[test]
    fn teams_have_fixed_colors_and_a_limit() {
        let mut g = game(3, &[&["a", "b", "c", "d"], &[], &[]]);
        assert_eq!(g.teams[1].name, "Azul");
        assert_eq!(g.teams[2].color, "#C6FF4A");
        assert_eq!(g.put("e", Some(0)), Err(TeamsError::TeamFull));
        assert_eq!(g.put("e", Some(5)), Err(TeamsError::NoSuchTeam));
        g.put("a", Some(1)).unwrap();
        assert_eq!(g.team_of("a"), Some(1));
        assert_eq!(g.teams[0].members.len(), 3);
        g.put("a", None).unwrap();
        assert_eq!(g.team_of("a"), None);
        g.set_team_count(9);
        assert_eq!(g.teams.len(), 4);
        g.set_team_count(1);
        assert_eq!(g.teams.len(), 2);
    }

    #[test]
    fn shuffle_is_even_and_late_comers_go_to_the_smallest() {
        let mut g = TeamGame::new(TeamsSettings { teams: 3, ..Default::default() });
        let ps: Vec<Id> = (0..7).map(|i| format!("p{i}")).collect();
        g.shuffle(&ps, 42);
        let mut sizes: Vec<usize> = g.teams.iter().map(|t| t.members.len()).collect();
        sizes.sort();
        assert_eq!(sizes, vec![2, 2, 3]);
        let small = g.smallest_team().unwrap();
        assert_eq!(g.teams[small as usize].members.len(), 2);
        // Otra semilla, otro reparto.
        let before = g.teams.clone();
        g.shuffle(&ps, 7);
        assert_ne!(before, g.teams);
    }

    #[test]
    fn two_proposals_per_person_eight_per_team_and_duplicates_merge() {
        let mut g = game(2, &[&["a", "b", "c", "d"], &["e", "f"]]);
        assert_eq!(g.can_propose("a"), Err(TeamsError::WrongStage));
        g.stage = TeamsStage::Proposing;
        assert!(g.propose("a", "i1", &song("s1")).unwrap());
        assert!(g.propose("a", "i2", &song("s2")).unwrap());
        assert_eq!(g.propose("a", "i3", &song("s3")), Err(TeamsError::TooManyMine));
        assert_eq!(g.propose("b", "i3", &song("s1")), Err(TeamsError::AlreadyProposed));
        for (i, p) in ["b", "b", "c", "c", "d", "d"].iter().enumerate() {
            g.propose(p, &format!("x{i}"), &song(&format!("t{i}"))).unwrap();
        }
        assert_eq!(g.proposals.len(), 8);
        // El otro equipo propone la misma: queda una sola con los dos colores.
        assert!(!g.propose("e", "i9", &song("s1")).unwrap());
        assert_eq!(g.proposals.len(), 8);
        assert_eq!(g.proposals[0].teams, vec![0, 1]);
        // Ya tiene 8: no entra otra del equipo Rojo, ni siquiera de alguien nuevo.
        g.put("z", Some(0)).ok();
        assert_eq!(g.team_of("z"), None, "el equipo ya está lleno");
        assert_eq!(g.propose("x", "i0", &song("q")), Err(TeamsError::NotInTeam));
        // Quitar la repetida: sigue siendo del otro equipo.
        assert!(!g.withdraw("a", "i1").unwrap());
        assert_eq!(g.proposals[0].teams, vec![1]);
        assert_eq!(g.withdraw("a", "i1"), Err(TeamsError::NotYours));
        assert!(g.withdraw("e", "i1").unwrap());
        assert_eq!(g.proposals.len(), 7);
    }

    fn proposals(per_team: &[usize]) -> Vec<Proposal> {
        let mut v = vec![];
        for (t, n) in per_team.iter().enumerate() {
            for k in 0..*n {
                let id = format!("t{t}s{k}");
                v.push(Proposal { item_id: id.clone(), song: song(&id), by: vec![], teams: vec![t as u8] });
            }
        }
        v
    }

    #[test]
    fn the_draw_takes_turns_between_teams() {
        let ps = proposals(&[3, 3, 3]);
        for seed in 0..50 {
            let order = draw(&ps, 3, seed);
            let mut teams: Vec<u8> = order.iter().map(|i| ps[*i].teams[0]).collect();
            teams.sort();
            assert_eq!(teams, vec![0, 1, 2], "seed {seed}: una de cada equipo");
        }
        // No siempre sale la misma primero.
        let firsts: std::collections::HashSet<usize> = (0..50).map(|s| draw(&ps, 1, s)[0]).collect();
        assert!(firsts.len() > 4);
    }

    #[test]
    fn a_team_without_songs_is_skipped_and_rounds_stop_when_songs_run_out() {
        // El equipo 1 no propuso nada; el 2 solo una.
        let ps = proposals(&[3, 0, 1]);
        let order = draw(&ps, 6, 3);
        assert_eq!(order.len(), 4, "no hay más canciones que rondas");
        let teams: Vec<u8> = order.iter().map(|i| ps[*i].teams[0]).collect();
        assert!(teams[..2].contains(&2), "el equipo 2 sale en las primeras dos: {teams:?}");
        assert!(!teams.contains(&1));
    }

    #[test]
    fn suggested_rounds_let_everyone_sing() {
        let mut g = game(3, &[&["a", "b", "c"], &["d", "e"], &["f", "g"]]);
        assert_eq!(g.suggested_rounds(), 3);
        g.stage = TeamsStage::Proposing;
        g.propose("a", "1", &song("1")).unwrap();
        g.propose("d", "2", &song("2")).unwrap();
        assert_eq!(g.rounds_to_play(), 2, "solo hay 2 canciones");
        g.settings.rounds = Some(1);
        assert_eq!(g.rounds_to_play(), 1);
        g.settings.length = None;
        assert_eq!(g.settings.song_length(), SongLength::Piece);
        g.set_team_count(2);
        g.settings.teams = 2;
        assert_eq!(g.settings.song_length(), SongLength::Full);
    }

    #[test]
    fn everyone_takes_a_turn_and_small_teams_repeat() {
        let mut g = game(2, &[&["a", "b", "c"], &["d", "e"]]);
        g.stage = TeamsStage::Proposing;
        for (p, s) in [("a", "1"), ("b", "2"), ("d", "3"), ("e", "4")] {
            g.propose(p, s, &song(s)).unwrap();
        }
        g.settings.rounds = Some(3);
        g.draw(1);
        let who: Vec<Vec<Option<Id>>> = g.rounds.iter().map(|r| r.singers.clone()).collect();
        assert_eq!(who[0], vec![Some("a".into()), Some("d".into())]);
        assert_eq!(who[1], vec![Some("b".into()), Some("e".into())]);
        assert_eq!(who[2], vec![Some("c".into()), Some("d".into())]);
        // Reordenar mueve la canción; quien canta sigue el puesto.
        g.stage = TeamsStage::Rounds;
        let first = g.rounds[0].item_id.clone();
        g.reorder(0, 2).unwrap();
        assert_eq!(g.rounds[2].item_id, first);
        assert_eq!(g.rounds[0].singers, who[0]);
    }

    #[test]
    fn points_are_70_voice_30_public() {
        // 8.000 de voz y todos los votos: 0,7·80 + 0,3·100 = 86.
        assert_eq!(round_points(Some(8_000), 4, 4, false), 86);
        assert_eq!(round_points(Some(8_000), 0, 4, false), 56);
        // Sin votos en la ronda, o en el desempate: solo la voz.
        assert_eq!(round_points(Some(8_000), 0, 0, false), 80);
        assert_eq!(round_points(Some(8_000), 4, 4, true), 80);
        assert_eq!(round_points(None, 2, 4, false), 15);
    }

    fn score(team: u8, points: u32) -> RoundScore {
        RoundScore { team, singer: None, voice: None, tuning: None, votes: 0, points }
    }

    #[test]
    fn totals_leaders_and_tiebreak() {
        let mut g = game(3, &[&["a"], &["b"], &["c"]]);
        let r = |scores: Vec<RoundScore>, tiebreak: bool| Round {
            item_id: "x".into(),
            song: song("x"),
            proposed_by: vec![],
            singers: vec![],
            relay: false,
            parts: vec![],
            clip: None,
            tiebreak,
            scores,
        };
        g.rounds = vec![r(vec![score(0, 80), score(1, 70), score(2, 60)], false), r(vec![score(0, 60), score(1, 70), score(2, 90)], false)];
        assert_eq!(g.totals(), vec![140, 140, 150]);
        assert_eq!(g.compute_winners(), vec![2]);
        g.rounds[1].scores[2].points = 80;
        assert_eq!(g.leaders(), vec![0, 1, 2]);
        // Desempate: solo cuentan los empatados.
        g.rounds.push(r(vec![score(0, 75), score(1, 91)], true));
        assert_eq!(g.totals(), vec![140, 140, 140], "el desempate no suma al total");
        assert_eq!(g.compute_winners(), vec![1]);
    }

    fn line(t: u64, text: &str) -> LyricLine {
        LyricLine { t_ms: t, text: text.into() }
    }

    fn lyrics() -> Vec<LyricLine> {
        let mut v = vec![];
        let mut t = 10_000;
        for verse in 0..3 {
            for k in 0..4 {
                v.push(line(t, &format!("estrofa {verse} linea {k}")));
                t += 4_000;
            }
            for k in 0..3 {
                v.push(line(t, &format!("este es el coro numero {k}")));
                t += 3_000;
            }
        }
        v
    }

    #[test]
    fn the_piece_starts_before_the_first_chorus() {
        let l = lyrics();
        let (a, b) = piece_clip(&l, 200_000);
        assert_eq!(a, 26_000 - 2_000);
        assert_eq!(b, a + PIECE_MS);
        // Sin coro: a los 30 s. Canción corta: toda.
        let plain: Vec<LyricLine> = (0..10).map(|i| line(i * 5_000, &format!("linea distinta {i}"))).collect();
        assert_eq!(piece_clip(&plain, 200_000).0, 30_000);
        assert_eq!(piece_clip(&plain, 60_000), (0, 60_000));
    }

    #[test]
    fn relay_is_balanced_and_the_last_chorus_is_for_everyone() {
        let l = lyrics();
        let end = 88_000;
        let parts = relay_parts(&l, &[0, 1, 2], None, end);
        assert_eq!(parts.len(), l.len());
        let last_chorus = l.iter().rposition(|x| x.text.contains("numero 0")).unwrap();
        assert!(parts[last_chorus..].iter().all(|p| *p == -1), "{parts:?}");
        // Cada equipo canta parecido (en segundos).
        let mut secs = [0u64; 3];
        for (i, p) in parts.iter().enumerate() {
            if *p >= 0 {
                let next = l.get(i + 1).map_or(end, |n| n.t_ms);
                secs[*p as usize] += next - l[i].t_ms;
            }
        }
        let (mn, mx) = (secs.iter().min().unwrap(), secs.iter().max().unwrap());
        assert!(mx - mn <= 4_000, "{secs:?}");
        // Las líneas se turnan: nunca la misma persona tres seguidas.
        let assigned: Vec<i8> = parts.iter().copied().filter(|p| *p >= 0).collect();
        assert!(assigned.windows(3).all(|w| !(w[0] == w[1] && w[1] == w[2])));
        // Con un pedazo, solo se reparte lo que suena.
        let clip = Some((24_000, 60_000));
        let p2 = relay_parts(&l, &[0, 1], clip, end);
        for (i, p) in p2.iter().enumerate() {
            if l[i].t_ms < 24_000 || l[i].t_ms >= 60_000 {
                assert_eq!(*p, -1);
            }
        }
    }

    fn heard(t: u64, cents: i32, level: f32) -> Heard {
        Heard { t_ms: t, cents: Some(cents), level: Some(level) }
    }

    #[test]
    fn a_louder_phone_takes_the_note() {
        let me = heard(1000, 6000, -15.0);
        // El vecino oyó la misma nota a −2 dB de su propia voz: es suya.
        assert!(!is_mine(&me, &[heard(1020, 6000, -2.0)], None));
        // Una octava abajo cuenta como la misma nota.
        assert!(!is_mine(&me, &[heard(1020, 4800, -2.0)], None));
        // Otra nota, o no tan fuerte, o en otro momento: es mía.
        assert!(is_mine(&me, &[heard(1020, 6400, -2.0)], None));
        assert!(is_mine(&me, &[heard(1020, 6000, -10.0)], None));
        assert!(is_mine(&me, &[heard(1300, 6000, -2.0)], None));
        // Bajito e igual a la voz guía de la TV: es la TV. Fuerte: soy yo.
        assert!(!is_mine(&me, &[], Some(6050)));
        assert!(is_mine(&heard(1000, 6000, -1.0), &[], Some(6050)));
        // Celulares viejos sin volumen: no se filtra.
        assert!(is_mine(&Heard { t_ms: 0, cents: Some(6000), level: None }, &[heard(0, 6000, 0.0)], None));
    }
}
