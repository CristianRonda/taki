//! Modo Trivia: reglas puras (sin red, disco ni reloj). Ver `docs/MODO-TRIVIA.md`.
//!
//! - Preguntas de plantilla armadas con los datos de la biblioteca (intro, solo
//!   voz, completa la letra, ¿de qué año?, portada borrosa, verdadero o falso).
//! - Puntaje por rapidez (1000 → 500) y por cercanía en el año.
//! - Voto del equipo: la opción más votada; empate → la dicha más rápido.
//! - «¿Quién tuvo la culpa?»: etiquetas por persona.
//! - Elegir preguntas sin repetir (las nunca vistas primero).

use crate::model::{Id, LyricLine};
use crate::teams::{Team, TeamGame, TEAM_COLORS};
use rand::seq::SliceRandom;
use rand::{Rng, SeedableRng};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use ts_rs::TS;

/// Largos de partida que ofrece el anfitrión.
pub const LENGTHS: [u8; 3] = [8, 12, 20];
/// Segundos por pregunta si el administrador no cambió nada.
pub const DEFAULT_SECS: u8 = 15;
/// La de «¿De qué año?» tiene más tiempo.
pub const YEAR_EXTRA_SECS: u8 = 5;
pub const MAX_POINTS: u32 = 1000;
pub const MIN_POINTS: u32 = 500;
/// Una canción no repite el mismo tipo de pregunta en estas últimas partidas.
pub const RECENT_GAMES: usize = 5;
/// Con menos preguntas nuevas que esto en el filtro, se arman otras.
pub const MIN_FRESH: usize = 30;
/// Un filtro con menos canciones no se puede elegir.
pub const MIN_FILTER_SONGS: usize = 15;
/// Años que se pueden responder.
pub const MIN_YEAR: u16 = 1900;
pub const MAX_YEAR: u16 = 2100;

/// Cuánto dura cada etapa en la TV (ms).
pub const LOADING_MS: u64 = 6_000;
pub const ANSWER_MS: u64 = 8_000;
pub const BLAME_LEAD_MS: u64 = 600;
pub const BLAME_TEAM_MS: u64 = 3_400;
pub const BLAME_TAIL_MS: u64 = 1_200;
pub const STANDINGS_MS: u64 = 7_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum QuestionKind {
    /// Suena el comienzo: ¿quién la canta?
    Intro,
    /// Solo la voz (separada con IA): ¿quién la canta?
    Vocals,
    /// Una línea de la letra: ¿qué sigue?
    Lyric,
    /// ¿De qué año es?
    Year,
    /// La portada borrosa: ¿qué canción es?
    Cover,
    /// Una frase sobre la canción: ¿verdadero o falso?
    TrueFalse,
    /// El título en emojis (IA): ¿qué canción es?
    Emoji,
    /// Una línea de la letra contada con otras palabras (IA): ¿qué canción es?
    Retold,
    /// Un dato curioso de Wikipedia (resumido por IA): ¿verdadero o falso?
    Fact,
}

impl QuestionKind {
    pub const ALL: [QuestionKind; 9] =
        [Self::Intro, Self::Vocals, Self::Lyric, Self::Year, Self::Cover, Self::TrueFalse, Self::Emoji, Self::Retold, Self::Fact];
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Intro => "intro",
            Self::Vocals => "vocals",
            Self::Lyric => "lyric",
            Self::Year => "year",
            Self::Cover => "cover",
            Self::TrueFalse => "trueFalse",
            Self::Emoji => "emoji",
            Self::Retold => "retold",
            Self::Fact => "fact",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.as_str() == s)
    }
    pub fn label(self) -> &'static str {
        match self {
            Self::Intro => "Intro",
            Self::Vocals => "Solo voz",
            Self::Lyric => "Completa la letra",
            Self::Year => "¿De qué año?",
            Self::Cover => "Portada borrosa",
            Self::TrueFalse => "Verdadero o falso",
            Self::Emoji => "Emojis",
            Self::Retold => "Letra contada raro",
            Self::Fact => "Dato curioso",
        }
    }
}

/// Qué audio suena: la canción, solo la voz o solo la música (la del karaoke).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Track {
    Original,
    Vocals,
    Instrumental,
}

/// Un pedazo de audio para la TV. `url` la pone el servidor.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Clip {
    pub song_id: String,
    pub track: Track,
    #[ts(type = "number")]
    pub start_ms: u64,
    /// Dónde se corta (para no cantar la respuesta de «Completa la letra»).
    #[ts(type = "number | null")]
    pub end_ms: Option<u64>,
    #[serde(default)]
    pub url: String,
}

/// La canción de la pregunta (o la que suena después), para mostrarla.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SongRef {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub year: Option<u16>,
    pub cover: Option<String>,
}

/// Una pregunta del banco, lista para jugar.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Question {
    /// Id en el banco de preguntas.
    pub id: String,
    pub kind: QuestionKind,
    pub prompt: String,
    /// La línea de la letra o la frase de «verdadero o falso».
    pub line: Option<String>,
    /// Vacío en «¿De qué año?».
    pub options: Vec<String>,
    /// Índice de la opción correcta, o el año. `None` mientras se responde.
    pub answer: Option<u16>,
    /// Lo que suena mientras se responde.
    pub clip: Option<Clip>,
    /// Lo que sigue sonando cuando `clip` se corta, hasta revelar («Solo voz»:
    /// se quita la voz y queda la música).
    #[serde(default)]
    pub bed: Option<Clip>,
    /// Lo que suena al revelar (sigue donde iba si es la misma canción).
    pub after: Option<Clip>,
    /// La portada para «Portada borrosa».
    pub picture: Option<String>,
    /// La canción de la pregunta (`None` mientras se responde).
    pub song: Option<SongRef>,
    /// La que suena al revelar, si es otra (V o F: otra del mismo artista).
    pub playing: Option<SongRef>,
    /// Un dato curioso de la canción para mostrar al revelar.
    #[serde(default)]
    pub fact: Option<FactNote>,
}

/// Un dato curioso para la TV al revelar.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FactNote {
    pub text: String,
    /// «Wikipedia».
    pub source: String,
    /// Revisado en el admin. Si no, sale con «según Wikipedia».
    pub approved: bool,
}

impl Question {
    pub fn secs(&self, base: u8) -> u8 {
        if self.kind == QuestionKind::Year {
            base + YEAR_EXTRA_SECS
        } else {
            base
        }
    }
    /// Sin la respuesta ni la canción (lo que ven los celulares mientras se responde).
    pub fn hidden(&self) -> Question {
        // La canción se ve si no es la respuesta (año, letra, verdadero o falso).
        let song = matches!(self.kind, QuestionKind::Year | QuestionKind::Lyric | QuestionKind::TrueFalse | QuestionKind::Fact)
            .then(|| self.song.clone())
            .flatten();
        Question { answer: None, after: None, song, playing: None, fact: None, ..self.clone() }
    }
}

// ---------- puntaje ----------

/// Respuesta correcta: 1000 si es al instante, 500 si es justo al final.
pub fn speed_points(ms: u32, limit_ms: u32) -> u32 {
    let limit = limit_ms.max(1);
    let ms = ms.min(limit);
    MAX_POINTS - (MAX_POINTS - MIN_POINTS) * ms / limit
}

/// Año: 1000 − 100 por cada año de diferencia, y también baja con el tiempo.
pub fn year_points(guess: u16, answer: u16, ms: u32, limit_ms: u32) -> u32 {
    let off = (guess as i32 - answer as i32).unsigned_abs();
    let base = MAX_POINTS.saturating_sub(100 * off);
    base * speed_points(ms, limit_ms) / MAX_POINTS
}

/// Un voto: qué eligió (índice o año) y en cuánto (ms desde que salió la pregunta).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Vote {
    pub player: Id,
    pub choice: u16,
    pub ms: u32,
    /// «¿Quién tuvo la culpa?».
    pub tag: Option<BlameTag>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum BlameTag {
    /// Votó lo que eligió el equipo y estaba mal (alguien tenía razón).
    Blame,
    /// Votó lo correcto pero el equipo se fue con otra.
    Right,
    /// Votó mal, pero el equipo acertó.
    Saved,
    /// Año: el más cerca del equipo.
    Near,
    /// Año: el más lejos del equipo.
    Far,
}

/// Lo que eligió el equipo: la opción más votada; empate → la dicha más rápido
/// en promedio. El tiempo es el promedio de quienes la votaron.
pub fn team_pick(votes: &[(u16, u32)]) -> Option<(u16, u32)> {
    let mut by: HashMap<u16, (u32, u64)> = HashMap::new();
    for (c, ms) in votes {
        let e = by.entry(*c).or_default();
        e.0 += 1;
        e.1 += *ms as u64;
    }
    by.into_iter()
        .map(|(c, (n, sum))| (c, n, (sum / n as u64) as u32))
        .max_by(|a, b| a.1.cmp(&b.1).then(b.2.cmp(&a.2)).then(b.0.cmp(&a.0)))
        .map(|(c, _, ms)| (c, ms))
}

/// Año del equipo: el del medio (con dos, el promedio redondeado). El tiempo:
/// el promedio de todos.
pub fn team_year(votes: &[(u16, u32)]) -> Option<(u16, u32)> {
    if votes.is_empty() {
        return None;
    }
    let mut ys: Vec<u16> = votes.iter().map(|v| v.0).collect();
    ys.sort();
    let n = ys.len();
    let y = if n % 2 == 1 { ys[n / 2] } else { (ys[n / 2 - 1] as u32 + ys[n / 2] as u32).div_ceil(2) as u16 };
    let ms = (votes.iter().map(|v| v.1 as u64).sum::<u64>() / n as u64) as u32;
    Some((y, ms))
}

/// Cómo le fue a un equipo en una pregunta.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TeamResult {
    pub team: u8,
    /// Lo que eligió el equipo (`None`: nadie respondió).
    pub choice: Option<u16>,
    pub ms: Option<u32>,
    pub correct: bool,
    pub points: u32,
    /// De la más rápida a la más lenta.
    pub votes: Vec<Vote>,
}

/// Resuelve la pregunta para un equipo con los votos de sus integrantes.
pub fn score_team(team: u8, q_kind: QuestionKind, answer: u16, limit_ms: u32, mut votes: Vec<Vote>) -> TeamResult {
    votes.sort_by_key(|v| v.ms);
    let raw: Vec<(u16, u32)> = votes.iter().map(|v| (v.choice, v.ms)).collect();
    let year = q_kind == QuestionKind::Year;
    let pick = if year { team_year(&raw) } else { team_pick(&raw) };
    let (choice, ms, correct, points) = match pick {
        None => (None, None, false, 0),
        Some((c, ms)) if year => (Some(c), Some(ms), c == answer, year_points(c, answer, ms, limit_ms)),
        Some((c, ms)) => {
            let ok = c == answer;
            (Some(c), Some(ms), ok, if ok { speed_points(ms, limit_ms) } else { 0 })
        }
    };
    if let Some(c) = choice {
        tag_votes(&mut votes, year, c, answer);
    }
    TeamResult { team, choice, ms, correct, points, votes }
}

/// Etiquetas de «¿Quién tuvo la culpa?».
fn tag_votes(votes: &mut [Vote], year: bool, chosen: u16, answer: u16) {
    if year {
        if votes.len() < 2 {
            return;
        }
        let off = |v: &Vote| (v.choice as i32 - answer as i32).unsigned_abs();
        let near = votes.iter().map(off).min().unwrap_or(0);
        let far = votes.iter().map(off).max().unwrap_or(0);
        if near == far {
            return;
        }
        // Si hay empate en la punta, se lo lleva el más rápido (ya están ordenados).
        if let Some(v) = votes.iter_mut().find(|v| off(v) == near) {
            v.tag = Some(BlameTag::Near);
        }
        if let Some(v) = votes.iter_mut().rev().find(|v| off(v) == far) {
            v.tag = Some(BlameTag::Far);
        }
        return;
    }
    let someone_right = votes.iter().any(|v| v.choice == answer);
    if chosen == answer {
        for v in votes.iter_mut().filter(|v| v.choice != answer) {
            v.tag = Some(BlameTag::Saved);
        }
    } else if someone_right {
        for v in votes.iter_mut() {
            v.tag = if v.choice == answer {
                Some(BlameTag::Right)
            } else if v.choice == chosen {
                Some(BlameTag::Blame)
            } else {
                None
            };
        }
    }
}

// ---------- elegir preguntas sin repetir ----------

/// Una pregunta del banco que se podría usar.
#[derive(Debug, Clone, PartialEq)]
pub struct Candidate {
    pub id: String,
    pub song_id: String,
    pub kind: QuestionKind,
    /// Cuántas veces salió.
    pub asked: u32,
    /// Esa canción ya tuvo este tipo de pregunta en las últimas partidas.
    pub recent: bool,
}

/// Las nunca vistas que se pueden usar ya.
pub fn fresh_count(cands: &[Candidate]) -> usize {
    cands.iter().filter(|c| c.asked == 0 && !c.recent).count()
}

/// Elige `n` preguntas: primero las nunca vistas, nunca dos de la misma canción,
/// los tipos bien mezclados y sin dos seguidas del mismo tipo si se puede.
/// Devuelve índices de `cands`.
pub fn pick_questions(cands: &[Candidate], n: usize, seed: u64) -> Vec<usize> {
    let mut rng = rand::rngs::StdRng::seed_from_u64(seed);
    let mut order: Vec<(u8, u32, u32, usize)> =
        cands.iter().enumerate().map(|(i, c)| (c.recent as u8, c.asked.min(1), c.asked, i)).collect();
    // Al azar dentro de cada grupo.
    order.shuffle(&mut rng);
    order.sort_by_key(|o| (o.0, o.1, o.2));
    let kinds: HashSet<QuestionKind> = cands.iter().map(|c| c.kind).collect();
    let per_kind = n.div_ceil(kinds.len().max(1)) + 1;
    let mut used_songs: HashSet<&str> = HashSet::new();
    let mut count: HashMap<QuestionKind, usize> = HashMap::new();
    let mut out: Vec<usize> = vec![];
    // Primera pasada con tope por tipo; la segunda llena lo que falte.
    for capped in [true, false] {
        for &(_, _, _, i) in &order {
            if out.len() >= n {
                break;
            }
            let c = &cands[i];
            if out.contains(&i) || used_songs.contains(c.song_id.as_str()) {
                continue;
            }
            let k = count.entry(c.kind).or_default();
            if capped && *k >= per_kind {
                continue;
            }
            *k += 1;
            used_songs.insert(&c.song_id);
            out.push(i);
        }
    }
    out.shuffle(&mut rng);
    spread_kinds(&mut out, |i| cands[i].kind);
    out
}

/// Reordena para que no salgan dos del mismo tipo seguidas (cuando se puede).
fn spread_kinds<T: Copy>(xs: &mut [T], kind: impl Fn(T) -> QuestionKind) {
    for i in 1..xs.len() {
        if kind(xs[i]) != kind(xs[i - 1]) {
            continue;
        }
        let next = kind(xs.get(i + 1).copied().unwrap_or(xs[i]));
        if let Some(j) = (i + 1..xs.len()).find(|&j| kind(xs[j]) != kind(xs[i - 1]) && (j + 1 >= xs.len() || kind(xs[j]) != next)) {
            xs.swap(i, j);
        } else if let Some(j) = (i + 1..xs.len()).find(|&j| kind(xs[j]) != kind(xs[i - 1])) {
            xs.swap(i, j);
        }
    }
}

// ---------- plantillas ----------

/// Lo que se sabe de una canción de la biblioteca para armar preguntas.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct SongFacts {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub year: Option<u16>,
    pub album: Option<String>,
    pub cover: Option<String>,
    pub style: Option<String>,
    pub duration_ms: u64,
    pub lyrics: Vec<LyricLine>,
    /// Tiene la voz separada (para «Solo voz»).
    pub has_vocals: bool,
    /// Tiene la música sin voz (la del karaoke).
    pub has_instrumental: bool,
    /// Lo que armó la IA para esta canción (puede no haber nada).
    pub emojis: Option<String>,
    /// Títulos que la IA eligió como parecidos a esos emojis (las opciones falsas).
    pub emoji_lookalikes: Vec<String>,
    pub retold: Option<Retold>,
    pub facts: Vec<FactRef>,
    /// Datos curiosos del artista (de su página), para cuando la canción no tiene.
    pub artist_facts: Vec<FactRef>,
}

/// Una línea de la letra contada raro por la IA.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Retold {
    /// La línea original (para que al revelar suene desde ahí).
    pub line: String,
    pub text: String,
}

/// Un dato curioso guardado (sin los descartados).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct FactRef {
    pub id: i64,
    pub text: String,
    /// La misma frase con un detalle cambiado (para «falso»; los datos de antes).
    pub falso: String,
    pub approved: bool,
    /// La pregunta con cuatro opciones. Si está, se juega esa y no «¿verdadero o falso?».
    pub quiz: Option<FactQuiz>,
}

/// La pregunta corta de un dato curioso, con su respuesta y tres opciones falsas.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct FactQuiz {
    pub question: String,
    pub answer: String,
    pub wrong: Vec<String>,
}

impl FactRef {
    pub fn note(&self) -> FactNote {
        FactNote { text: self.text.clone(), source: "Wikipedia".into(), approved: self.approved }
    }
}

impl SongFacts {
    pub fn song_ref(&self) -> SongRef {
        SongRef { id: self.id.clone(), title: self.title.clone(), artist: self.artist.clone(), year: self.year, cover: self.cover.clone() }
    }
}

/// Discos que son recopilaciones: no sirven para «¿de qué disco?».
pub fn is_compilation(album: &str) -> bool {
    let a = crate::genre::fold(album);
    const WORDS: [&str; 17] = [
        "gold",
        "grandes",
        "greatest",
        "hits",
        "exitos",
        "singles",
        "best of",
        "lo mejor",
        "coleccion",
        "collection",
        "antologia",
        "essential",
        "esencial",
        "las mas",
        "los mas",
        "remaster",
        "deluxe",
    ];
    WORDS.iter().any(|w| a.contains(w)) || a.trim().is_empty()
}

/// Dónde empieza el coro: la línea que más se repite (su primera vez). Sin
/// repetidas, un tercio de la letra. Sin letra, 30 s.
pub fn chorus_ms(lines: &[LyricLine]) -> u64 {
    let norm = |s: &str| crate::genre::fold(s).chars().filter(|c| c.is_alphanumeric() || *c == ' ').collect::<String>();
    let mut count: HashMap<String, (usize, usize)> = HashMap::new();
    for (i, l) in lines.iter().enumerate() {
        let k = norm(&l.text);
        if k.trim().len() < 8 {
            continue;
        }
        count.entry(k).or_insert((0, i)).0 += 1;
    }
    if let Some((_, (_, first))) = count.iter().filter(|(_, v)| v.0 >= 2).max_by_key(|(_, v)| (v.0, usize::MAX - v.1)) {
        return lines[*first].t_ms;
    }
    if lines.is_empty() {
        30_000
    } else {
        lines[lines.len() / 3].t_ms
    }
}

/// «Completa la letra»: el pedazo arranca un pelín antes de la línea que se
/// pregunta (para que no empiece de golpe) y se calla justo antes de la que sigue.
const LYRIC_LEAD_MS: u64 = 1_200;
/// Se calla un poco antes de la respuesta (la letra sincronizada no es exacta al milisegundo).
const LYRIC_CUT_MS: u64 = 250;

fn clip(song: &SongFacts, track: Track, start_ms: u64, end_ms: Option<u64>) -> Clip {
    Clip { song_id: song.id.clone(), track, start_ms, end_ms, url: String::new() }
}

/// «Solo voz»: cuánto suena la voz sola antes de que entre la música.
const VOICE_MS: u64 = 6_000;

/// «Solo voz»: la voz sola un rato (hasta donde empieza una frase, cerca de
/// `VOICE_MS`) y luego la música sin la voz, hasta revelar. Sin la pista de
/// karaoke, la voz sigue sola.
fn voice_then_music(song: &SongFacts, start: u64) -> (Clip, Option<Clip>) {
    if !song.has_instrumental {
        return (clip(song, Track::Vocals, start, None), None);
    }
    let end = song
        .lyrics
        .iter()
        .map(|l| l.t_ms)
        .find(|&t| t >= start + VOICE_MS - 1_500 && t <= start + VOICE_MS + 3_000)
        .map(|t| t.saturating_sub(200))
        .unwrap_or(start + VOICE_MS);
    (clip(song, Track::Vocals, start, Some(end)), Some(clip(song, Track::Instrumental, end, None)))
}

/// Lo que suena en «Completa la letra» con la línea `i`: (la canción hasta antes
/// de la respuesta, la música sin voz que sigue desde ahí mientras responden, al revelar).
/// Sin pista sin voz no hay música de fondo: ahí entra el tic-tac.
fn lyric_clips(song: &SongFacts, i: usize) -> Option<(Clip, Option<Clip>, Clip)> {
    let (line, next) = (song.lyrics.get(i)?, song.lyrics.get(i + 1)?);
    let cut = next.t_ms.saturating_sub(LYRIC_CUT_MS).max(line.t_ms + 500);
    let bed = song.has_instrumental.then(|| clip(song, Track::Instrumental, cut, None));
    Some((clip(song, Track::Original, line.t_ms.saturating_sub(LYRIC_LEAD_MS), Some(cut)), bed, clip(song, Track::Original, cut, None)))
}

/// El pedazo de una canción desde un poco antes del coro (lo que suena en «Año»,
/// «Dato curioso», al revelar…).
fn at_chorus(song: &SongFacts) -> Clip {
    clip(song, Track::Original, chorus_ms(&song.lyrics).saturating_sub(2_000), None)
}

/// ¿Esa línea está en la letra? (sin fijarse en mayúsculas, tildes ni espacios).
pub fn has_line(lyrics: &[LyricLine], line: &str) -> bool {
    let key = crate::genre::fold(line.trim());
    !key.is_empty() && lyrics.iter().any(|l| crate::genre::fold(l.text.trim()) == key)
}

/// Pone al día lo que suena en la pregunta con la letra de hoy (se corrió la
/// sincronización, se editó a mano, se eligió otra versión…): el pedazo de
/// «Completa la letra», el coro de «Solo voz», «Año», «Dato curioso», etc.
/// `other` es la canción que suena al revelar en «Verdadero o falso» (`playing`).
///
/// Devuelve `false` si la pregunta depende de una línea que ya no está en la
/// letra («Completa la letra» o «Letra contada raro»): ahí lo que suena se deja
/// como estaba y hay que volver a armarla o descartarla.
pub fn retime(q: &mut Question, song: &SongFacts, other: Option<&SongFacts>) -> bool {
    match q.kind {
        QuestionKind::Intro => true,
        QuestionKind::Vocals => {
            // La voz sola sale desde el coro, que pudo moverse.
            if q.clip.as_ref().is_some_and(|c| c.track == Track::Vocals) {
                let start = chorus_ms(&song.lyrics).saturating_sub(1_000);
                let (voice, bed) = voice_then_music(song, start);
                q.clip = Some(voice);
                q.bed = bed;
                q.after = Some(clip(song, Track::Original, start, None));
            }
            true
        }
        QuestionKind::Year | QuestionKind::Fact => {
            let c = at_chorus(song);
            q.clip = Some(c.clone());
            q.after = Some(c);
            true
        }
        QuestionKind::Cover | QuestionKind::Emoji => {
            q.after = Some(at_chorus(song));
            true
        }
        QuestionKind::TrueFalse => {
            // Mientras se responde suena su canción; al revelar, otra del artista (si hay).
            q.clip = Some(at_chorus(song));
            match (&q.playing, other) {
                (None, _) => q.after = Some(at_chorus(song)),
                (Some(p), Some(o)) if p.id == o.id => q.after = Some(at_chorus(o)),
                _ => {}
            }
            true
        }
        QuestionKind::Retold => {
            // Al revelar suena desde la línea original (si sigue en la letra).
            let Some(r) = song.retold.as_ref() else { return true };
            let key = crate::genre::fold(r.line.trim());
            match song.lyrics.iter().find(|l| !key.is_empty() && crate::genre::fold(l.text.trim()) == key) {
                Some(l) => {
                    q.after = Some(clip(song, Track::Original, l.t_ms.saturating_sub(LYRIC_LEAD_MS), None));
                    true
                }
                None => {
                    q.after = Some(at_chorus(song));
                    false
                }
            }
        }
        QuestionKind::Lyric => retime_lyric(q, song),
    }
}

/// «Completa la letra»: busca la línea de la pregunta (seguida de su respuesta)
/// en la letra de hoy y recalcula el pedazo. `false` si ya no está.
fn retime_lyric(q: &mut Question, song: &SongFacts) -> bool {
    let Some(line) = q.line.as_deref() else { return true };
    let fold = |t: &str| crate::genre::fold(t.trim());
    let key = fold(line);
    // La línea puede repetirse (el coro): vale la que va seguida de la respuesta y,
    // entre esas, la más cerca de donde estaba.
    let answer = q.answer.and_then(|a| q.options.get(a as usize)).map(|t| fold(t));
    let was = q.clip.as_ref().and_then(|c| c.end_ms).unwrap_or(0);
    let lines = &song.lyrics;
    let Some(i) = (0..lines.len().saturating_sub(1))
        .filter(|&i| fold(&lines[i].text) == key && answer.as_ref().is_none_or(|a| fold(&lines[i + 1].text) == *a))
        .min_by_key(|&i| lines[i + 1].t_ms.abs_diff(was))
    else {
        return false;
    };
    match lyric_clips(song, i) {
        Some((c, bed, a)) => {
            q.clip = Some(c);
            q.bed = bed;
            q.after = Some(a);
            true
        }
        None => false,
    }
}

/// La línea para «Letra contada raro»: cantada, de 5 a 14 palabras, sin el
/// título y de las que más se repiten (las que la gente reconoce).
pub fn retold_line(title: &str, lyrics: &[LyricLine]) -> Option<String> {
    let title = crate::genre::fold(title.trim());
    let mut count: HashMap<String, (usize, &str)> = HashMap::new();
    for l in lyrics {
        let t = l.text.trim();
        let words = t.split_whitespace().count();
        if !(5..=14).contains(&words) || t.contains('♪') || t.contains('(') || t.contains('[') || crate::genre::fold(t).contains(&title) {
            continue;
        }
        count.entry(crate::genre::fold(t)).or_insert((0, t)).0 += 1;
    }
    let mut lines: Vec<(usize, &str)> = count.into_values().collect();
    lines.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(b.1)));
    lines.first().map(|(_, t)| t.to_string())
}

/// Cambió la letra: ¿hay que olvidar la «Letra contada raro» de la IA para que
/// la vuelva a pedir? `line` es la línea que se le pasó a la IA (`None` si no
/// había ninguna buena) y `told`, si la IA la contó.
/// - Si la línea sigue en la letra, se conserva (no se gasta otra consulta).
/// - Si ya no está, se olvida.
/// - Si no había línea buena y ahora sí la hay, se olvida (para pedirla).
/// - Contada sin la línea guardada (de antes de guardarla): no se sabe, se conserva.
/// - Sin letra no se decide nada (puede estar cargando).
pub fn retold_is_stale(line: Option<&str>, told: bool, title: &str, lyrics: &[LyricLine]) -> bool {
    if lyrics.is_empty() {
        return false;
    }
    match line.map(str::trim).filter(|l| !l.is_empty()) {
        Some(l) => !has_line(lyrics, l),
        None if told => false,
        None => retold_line(title, lyrics).is_some(),
    }
}

/// Opciones: la correcta y tres más, en orden al azar. Devuelve (opciones, índice).
fn with_distractors(right: &str, pool: &[String], rng: &mut impl Rng) -> Option<(Vec<String>, u16)> {
    let key = |s: &str| crate::genre::fold(s);
    let mut seen: HashSet<String> = HashSet::from([key(right)]);
    let mut others: Vec<&String> = pool.iter().filter(|p| seen.insert(key(p))).collect();
    if others.len() < 3 {
        return None;
    }
    others.shuffle(rng);
    let mut opts: Vec<String> = others.into_iter().take(3).cloned().collect();
    let at = rng.gen_range(0..=3usize);
    opts.insert(at, right.to_string());
    Some((opts, at as u16))
}

/// Como `with_distractors`, pero toma las opciones en el orden dado (las mejores primero).
fn with_ordered_distractors(right: &str, pool: &[String], rng: &mut impl Rng) -> Option<(Vec<String>, u16)> {
    let key = |s: &str| crate::genre::fold(s);
    let mut seen: HashSet<String> = HashSet::from([key(right)]);
    let mut opts: Vec<String> = pool.iter().filter(|p| seen.insert(key(p))).take(3).cloned().collect();
    if opts.len() < 3 {
        return None;
    }
    let at = rng.gen_range(0..=3usize);
    opts.insert(at, right.to_string());
    Some((opts, at as u16))
}

/// Artistas parecidos primero (mismo género o década), después cualquiera.
fn similar<'a>(song: &SongFacts, all: &'a [SongFacts], rng: &mut impl Rng) -> Vec<&'a SongFacts> {
    let decade = |s: &SongFacts| s.year.map(|y| y / 10);
    let mut close: Vec<&SongFacts> =
        all.iter().filter(|s| s.id != song.id && (s.style == song.style && s.style.is_some() || decade(s) == decade(song))).collect();
    let mut rest: Vec<&SongFacts> = all.iter().filter(|s| s.id != song.id && !close.iter().any(|c| c.id == s.id)).collect();
    close.shuffle(rng);
    rest.shuffle(rng);
    close.extend(rest);
    close
}

/// ¿Es una línea que se canta? (no «♪ (instrumental) ♪», «(coro)» ni «[Intro]»).
fn sung(t: &str) -> bool {
    let t = t.trim();
    !t.contains('♪')
        && !(t.starts_with('(') && t.ends_with(')'))
        && !(t.starts_with('[') && t.ends_with(']'))
        && t.chars().any(char::is_alphabetic)
}

/// Arma la pregunta de ese tipo para esa canción (si se puede). `variant`
/// cambia las opciones y la línea elegida (para volver a armarla).
pub fn template(kind: QuestionKind, song: &SongFacts, all: &[SongFacts], variant: u32) -> Option<Question> {
    let mut rng = rand::rngs::StdRng::seed_from_u64(seed_of(&song.id, kind, variant));
    let sim = similar(song, all, &mut rng);
    let chorus = chorus_ms(&song.lyrics);
    let artists: Vec<String> =
        sim.iter().filter(|s| crate::genre::fold(&s.artist) != crate::genre::fold(&song.artist)).map(|s| s.artist.clone()).collect();
    let base = Question {
        id: format!("{}:{}", kind.as_str(), song.id),
        kind,
        prompt: String::new(),
        line: None,
        options: vec![],
        answer: None,
        clip: None,
        bed: None,
        after: Some(clip(song, Track::Original, chorus.saturating_sub(2_000), None)),
        picture: None,
        song: Some(song.song_ref()),
        playing: None,
        fact: None,
    };
    let titles = || sim.iter().map(|s| s.title.clone()).collect::<Vec<String>>();
    match kind {
        QuestionKind::Intro => {
            let (options, at) = with_distractors(&song.artist, &artists, &mut rng)?;
            let c = clip(song, Track::Original, 0, None);
            Some(Question { prompt: "¿Quién la canta?".into(), options, answer: Some(at), after: Some(c.clone()), clip: Some(c), ..base })
        }
        QuestionKind::Vocals => {
            if !song.has_vocals {
                return None;
            }
            let (options, at) = with_distractors(&song.artist, &artists, &mut rng)?;
            let start = chorus.saturating_sub(1_000);
            let (voice, bed) = voice_then_music(song, start);
            Some(Question {
                prompt: "¿Quién la canta?".into(),
                options,
                answer: Some(at),
                clip: Some(voice),
                bed,
                after: Some(clip(song, Track::Original, start, None)),
                ..base
            })
        }
        QuestionKind::Lyric => {
            let lines = &song.lyrics;
            // Si la línea se repite con otro final, habría dos respuestas buenas.
            let one_way = |i: usize| {
                let (a, b) = (crate::genre::fold(&lines[i].text), crate::genre::fold(&lines[i + 1].text));
                (0..lines.len() - 1).all(|j| crate::genre::fold(&lines[j].text) != a || crate::genre::fold(&lines[j + 1].text) == b)
            };
            let ok = |i: usize| {
                let (a, b) = (&lines[i].text, &lines[i + 1].text);
                sung(a)
                    && sung(b)
                    && a.chars().count() >= 12
                    && b.chars().count() >= 10
                    && b.chars().count() <= 60
                    && crate::genre::fold(a) != crate::genre::fold(b)
                    && lines[i + 1].t_ms > lines[i].t_ms
                    && one_way(i)
            };
            let good: Vec<usize> = (0..lines.len().saturating_sub(1)).filter(|&i| ok(i)).collect();
            if good.is_empty() {
                return None;
            }
            // Cerca del coro primero (lo que la gente se sabe).
            let mut near: Vec<usize> = good.iter().copied().filter(|&i| lines[i].t_ms + 1 >= chorus).take(4).collect();
            if near.is_empty() {
                near = good.clone();
            }
            let i = near[(variant as usize) % near.len()];
            let right = lines[i + 1].text.trim().to_string();
            let clips = lyric_clips(song, i)?;
            let pool: Vec<String> = sim
                .iter()
                .flat_map(|s| s.lyrics.iter().map(|l| l.text.trim().to_string()))
                .filter(|t| {
                    let n = t.chars().count();
                    sung(t) && (10..=60).contains(&n)
                })
                .take(200)
                .collect();
            let (options, at) = with_distractors(&right, &pool, &mut rng)?;
            Some(Question {
                prompt: "¿Qué sigue?".into(),
                line: Some(lines[i].text.trim().to_string()),
                options,
                answer: Some(at),
                clip: Some(clips.0),
                bed: clips.1,
                after: Some(clips.2),
                ..base
            })
        }
        QuestionKind::Year => {
            let y = song.year.filter(|y| (MIN_YEAR..=MAX_YEAR).contains(y))?;
            let c = clip(song, Track::Original, chorus.saturating_sub(2_000), None);
            Some(Question { prompt: "¿De qué año es?".into(), answer: Some(y), clip: Some(c.clone()), after: Some(c), ..base })
        }
        QuestionKind::Cover => {
            let cover = song.cover.clone()?;
            let titles: Vec<String> = sim.iter().map(|s| s.title.clone()).collect();
            let (options, at) = with_distractors(&song.title, &titles, &mut rng)?;
            Some(Question { prompt: "¿Qué canción es?".into(), options, answer: Some(at), picture: Some(cover), ..base })
        }
        QuestionKind::TrueFalse => true_false(song, all, &sim, &artists, &mut rng, base),
        QuestionKind::Emoji => {
            let e = song.emojis.clone()?;
            // Primero las parecidas que eligió la IA (si siguen en la biblioteca):
            // así la respuesta no salta a la vista.
            let have: HashMap<String, &String> = all.iter().map(|s| (crate::genre::fold(&s.title), &s.title)).collect();
            let mut near: Vec<String> =
                song.emoji_lookalikes.iter().filter_map(|t| have.get(&crate::genre::fold(t)).map(|t| (*t).clone())).collect();
            near.shuffle(&mut rng);
            let mut rest = titles();
            rest.shuffle(&mut rng);
            near.extend(rest);
            let (options, at) = with_ordered_distractors(&song.title, &near, &mut rng)?;
            Some(Question { prompt: "¿Qué canción es?".into(), line: Some(e), options, answer: Some(at), ..base })
        }
        QuestionKind::Retold => {
            let r = song.retold.as_ref()?;
            let (options, at) = with_distractors(&song.title, &titles(), &mut rng)?;
            // Al revelar suena desde la línea original.
            let key = crate::genre::fold(r.line.trim());
            let after = song
                .lyrics
                .iter()
                .find(|l| crate::genre::fold(l.text.trim()) == key)
                .map(|l| clip(song, Track::Original, l.t_ms.saturating_sub(LYRIC_LEAD_MS), None))
                .or(base.after.clone());
            Some(Question { prompt: "¿Qué canción es?".into(), line: Some(r.text.clone()), options, answer: Some(at), after, ..base })
        }
        // Uno por dato: `fact_question`.
        QuestionKind::Fact => None,
    }
}

/// «Dato curioso»: la pregunta corta con cuatro opciones (los datos nuevos) o,
/// en los de antes, la frase tal cual (verdadero) o con un detalle cambiado
/// (falso). Mientras se responde suena la canción; al revelar se cuenta el dato.
pub fn fact_question(song: &SongFacts, fact: &FactRef, variant: u32) -> Option<Question> {
    if fact.text.trim().is_empty() {
        return None;
    }
    let mut rng = rand::rngs::StdRng::seed_from_u64(seed_of(&format!("{}:{}", song.id, fact.id), QuestionKind::Fact, variant));
    let c = clip(song, Track::Original, chorus_ms(&song.lyrics).saturating_sub(2_000), None);
    let (prompt, line, options, answer) = match fact.quiz.as_ref().filter(|q| q.wrong.len() >= 3) {
        Some(q) => {
            let mut options: Vec<String> = q.wrong.iter().take(3).cloned().chain([q.answer.clone()]).collect();
            options.shuffle(&mut rng);
            let at = options.iter().position(|o| *o == q.answer).unwrap_or(0);
            ("¿Te la sabes?".to_string(), q.question.clone(), options, at as u16)
        }
        None => {
            if fact.falso.trim().is_empty() {
                return None;
            }
            let truth = rng.gen_bool(0.5);
            let line = if truth { fact.text.clone() } else { fact.falso.clone() };
            ("¿Verdadero o falso?".to_string(), line, vec!["Verdadero".into(), "Falso".into()], if truth { 0 } else { 1 })
        }
    };
    Some(Question {
        id: fact_id(fact.id),
        kind: QuestionKind::Fact,
        prompt,
        line: Some(line),
        options,
        answer: Some(answer),
        clip: Some(c.clone()),
        bed: None,
        after: Some(c),
        picture: None,
        song: Some(song.song_ref()),
        playing: None,
        fact: Some(fact.note()),
    })
}

/// Id en el banco de la pregunta de un dato.
pub fn fact_id(fact: i64) -> String {
    format!("fact:{fact}")
}

/// «Verdadero o falso»: del artista, de la década o del disco. Al revelar suena
/// otra canción del mismo artista (si hay) desde el coro.
fn true_false(
    song: &SongFacts,
    all: &[SongFacts],
    sim: &[&SongFacts],
    artists: &[String],
    rng: &mut impl Rng,
    base: Question,
) -> Option<Question> {
    let truth = rng.gen_bool(0.5);
    let mut facts: Vec<String> = vec![];
    // Del artista.
    if truth {
        facts.push(format!("«{}» es de {}", song.title, song.artist));
    } else if let Some(a) = artists.first() {
        facts.push(format!("«{}» es de {}", song.title, a));
    }
    // De la década.
    if let Some(y) = song.year {
        let d = y / 10 * 10;
        let shown = if truth {
            d
        } else {
            let choices: Vec<u16> = [d.saturating_sub(10), d + 10].into_iter().filter(|x| *x >= 1950 && *x <= 2020).collect();
            *choices.choose(rng)?
        };
        facts.push(format!("«{}» salió en {}", song.title, decade_name(shown)));
    }
    // Del disco (sin recopilaciones).
    if let Some(album) = song.album.as_deref().filter(|a| !is_compilation(a) && crate::genre::fold(a) != crate::genre::fold(&song.title)) {
        let other = sim
            .iter()
            .filter_map(|s| s.album.as_deref())
            .find(|a| !is_compilation(a) && crate::genre::fold(a) != crate::genre::fold(album))
            .map(String::from);
        if truth {
            facts.push(format!("«{}» es del disco «{}»", song.title, album));
        } else if let Some(o) = other {
            facts.push(format!("«{}» es del disco «{}»", song.title, o));
        }
    }
    let line = facts.choose(rng)?.clone();
    let other = all
        .iter()
        .filter(|s| s.id != song.id && crate::genre::fold(&s.artist) == crate::genre::fold(&song.artist))
        .collect::<Vec<_>>()
        .choose(rng)
        .copied();
    let (after, playing) = match other {
        Some(o) => (Some(clip(o, Track::Original, chorus_ms(&o.lyrics).saturating_sub(2_000), None)), Some(o.song_ref())),
        None => (base.after.clone(), None),
    };
    Some(Question {
        prompt: "¿Verdadero o falso?".into(),
        // Mientras se responde suena la canción de la frase (no da la respuesta).
        clip: base.after.clone(),
        line: Some(line),
        options: vec!["Verdadero".into(), "Falso".into()],
        answer: Some(if truth { 0 } else { 1 }),
        after,
        playing,
        ..base
    })
}

pub fn decade_name(d: u16) -> String {
    if d >= 2000 {
        format!("los {d}")
    } else {
        format!("los {}", d % 100)
    }
}

fn seed_of(id: &str, kind: QuestionKind, variant: u32) -> u64 {
    // FNV-1a: estable entre versiones (a diferencia de `DefaultHasher`).
    let mut h: u64 = 0xcbf29ce484222325;
    for b in id.bytes().chain(kind.as_str().bytes()).chain(variant.to_le_bytes()) {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Todas las preguntas de plantilla que salen de una canción.
pub fn templates_for(song: &SongFacts, all: &[SongFacts], variant: u32) -> Vec<Question> {
    QuestionKind::ALL
        .into_iter()
        .filter_map(|k| template(k, song, all, variant))
        .chain(song.facts.iter().filter_map(|f| fact_question(song, f, variant)))
        .collect()
}

// ---------- la partida ----------

/// Lo que dura «Armando la trivia» con `n` preguntas (como la animación de la
/// TV: cada carta cae un poco más rápido que la anterior).
pub fn loading_ms(n: usize) -> u64 {
    let mut land = 2.9f64;
    for k in 1..n {
        land += (0.55 - 0.025 * k as f64).max(0.3);
    }
    ((land + 0.6 + 2.3) * 1000.0).round() as u64
}

/// Filtro de canciones elegido por el anfitrión.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum FilterBy {
    /// Todo un poco.
    All,
    /// `value`: la década (`1990`).
    Decade,
    /// `value`: el id del género de la biblioteca.
    Genre,
    /// `value`: el artista.
    Artist,
    /// Las que se cantaron alguna vez (`value`: `all` o `best`, con récord).
    Sung,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TriviaFilter {
    pub by: FilterBy,
    pub value: String,
}

impl Default for TriviaFilter {
    fn default() -> Self {
        Self { by: FilterBy::All, value: String::new() }
    }
}

/// Lo que elige el anfitrión en «Arma la trivia».
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TriviaSettings {
    /// Cada uno por su cuenta (un equipo de una persona).
    pub versus: bool,
    pub filter: TriviaFilter,
    /// 8, 12 o 20.
    pub length: u8,
    /// Segundos por pregunta (la del año tiene 5 más).
    pub secs: u8,
    /// Mostrar «¿Quién tuvo la culpa?» (solo con equipos).
    pub blame: bool,
}

impl Default for TriviaSettings {
    fn default() -> Self {
        Self { versus: false, filter: TriviaFilter::default(), length: 12, secs: DEFAULT_SECS, blame: true }
    }
}

impl TriviaSettings {
    pub fn clamped(mut self) -> Self {
        if !LENGTHS.contains(&self.length) {
            self.length = 12;
        }
        self.secs = self.secs.clamp(5, 60);
        self
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TriviaStage {
    /// El anfitrión arma la trivia en su celular.
    Setup,
    /// Armando los equipos (la misma pantalla de Equipos).
    Forming,
    /// «Armando la trivia»: la animación de la TV mientras se eligen las preguntas.
    Loading,
    /// Se está respondiendo.
    Question,
    /// La respuesta.
    Answer,
    /// «¿Quién tuvo la culpa?», equipo por equipo.
    Blame,
    /// «Así van».
    Standings,
    /// ¿Quién ganó?
    Final,
}

/// La partida de trivia.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TriviaGame {
    pub stage: TriviaStage,
    pub settings: TriviaSettings,
    /// Los equipos mientras se arman (como en Equipos).
    pub roster: TeamGame,
    /// Los que juegan (en versus, uno por persona).
    pub teams: Vec<Team>,
    /// Las preguntas hasta la actual (la actual sin respuesta mientras se responde).
    pub questions: Vec<Question>,
    /// Cuántas preguntas tiene la partida.
    pub total: u32,
    /// Índice de la pregunta actual.
    pub current: u32,
    /// Resultados de cada pregunta ya respondida.
    pub results: Vec<Vec<TeamResult>>,
    /// Quiénes ya respondieron la actual.
    pub answered: Vec<Id>,
    /// Cuándo salió la pregunta y cuándo se cierra.
    #[ts(type = "number")]
    pub started_at: u64,
    #[ts(type = "number")]
    pub deadline: u64,
    /// Cuándo pasa sola a la siguiente etapa (0: la pasa el anfitrión).
    #[ts(type = "number")]
    pub until: u64,
    /// En pausa desde (ms).
    #[ts(type = "number | null")]
    pub paused_at: Option<u64>,
    pub winners: Vec<u8>,
    /// Portadas y tipos para la animación de «Armando la trivia».
    pub lineup: Vec<LineupCard>,
    /// Portadas de las canciones del filtro (la pared de esa animación).
    pub wall: Vec<String>,
    /// Algo salió mal armando (no hay canciones…).
    pub problem: Option<String>,
    /// Respuestas de la pregunta actual (secretas hasta revelar).
    #[serde(skip)]
    #[ts(skip)]
    pub votes: HashMap<Id, (u16, u32)>,
    /// Todas las preguntas (con respuesta).
    #[serde(skip)]
    #[ts(skip)]
    pub all: Vec<Question>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LineupCard {
    pub kind: QuestionKind,
    pub cover: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TriviaError {
    WrongStage,
    NotPlaying,
    BadAnswer,
    AlreadyAnswered,
    EmptyTeam,
}

impl TriviaGame {
    /// Una partida nueva. Si ya había equipos en la noche, se usan.
    pub fn new(settings: TriviaSettings, teams: Option<Vec<Team>>) -> Self {
        let mut roster = TeamGame::new(Default::default());
        if let Some(ts) = teams.filter(|ts| ts.len() >= 2) {
            roster.set_team_count(ts.len() as u8);
            for (i, t) in ts.into_iter().enumerate() {
                roster.teams[i].name = t.name;
                for m in t.members {
                    let _ = roster.put(&m, Some(i as u8));
                }
            }
        }
        Self {
            stage: TriviaStage::Setup,
            settings: settings.clamped(),
            roster,
            teams: vec![],
            questions: vec![],
            total: 0,
            current: 0,
            results: vec![],
            answered: vec![],
            started_at: 0,
            deadline: 0,
            until: 0,
            paused_at: None,
            winners: vec![],
            lineup: vec![],
            wall: vec![],
            problem: None,
            votes: HashMap::new(),
            all: vec![],
        }
    }

    /// ¿Los equipos de la noche ya están listos (todos con alguien)?
    pub fn roster_ready(&self, players: &[Id]) -> bool {
        let placed = players.iter().all(|p| self.roster.team_of(p).is_some());
        placed && self.roster.teams.iter().all(|t| !t.members.is_empty())
    }

    /// «Armar la trivia»: con equipos sin armar se arman primero; si no, a cargar.
    pub fn start(&mut self, settings: TriviaSettings, players: &[(Id, String, String)], now: u64) -> Result<(), TriviaError> {
        if !matches!(self.stage, TriviaStage::Setup | TriviaStage::Final) {
            return Err(TriviaError::WrongStage);
        }
        self.settings = settings.clamped();
        self.reset_play();
        let ids: Vec<Id> = players.iter().map(|p| p.0.clone()).collect();
        if self.settings.versus {
            self.teams = players
                .iter()
                .map(|(id, name, color)| Team { name: name.clone(), color: color.clone(), members: vec![id.clone()] })
                .collect();
            self.begin_loading(now);
        } else if self.roster_ready(&ids) {
            self.lock_teams();
            self.begin_loading(now);
        } else {
            self.stage = TriviaStage::Forming;
        }
        Ok(())
    }

    fn reset_play(&mut self) {
        self.questions.clear();
        self.all.clear();
        self.results.clear();
        self.answered.clear();
        self.votes.clear();
        self.current = 0;
        self.total = 0;
        self.winners.clear();
        self.lineup.clear();
        self.wall.clear();
        self.problem = None;
        self.paused_at = None;
    }

    fn lock_teams(&mut self) {
        self.teams = self.roster.teams.clone();
        for (i, t) in self.teams.iter_mut().enumerate() {
            t.color = TEAM_COLORS[i % TEAM_COLORS.len()].into();
        }
    }

    /// De armar equipos a cargar.
    pub fn teams_done(&mut self, now: u64) -> Result<(), TriviaError> {
        if self.stage != TriviaStage::Forming {
            return Err(TriviaError::WrongStage);
        }
        if self.roster.teams.iter().any(|t| t.members.is_empty()) {
            return Err(TriviaError::EmptyTeam);
        }
        self.lock_teams();
        self.begin_loading(now);
        Ok(())
    }

    fn begin_loading(&mut self, now: u64) {
        self.stage = TriviaStage::Loading;
        self.started_at = now;
        self.until = now + LOADING_MS;
    }

    /// ¿Falta pedirle las preguntas al servidor?
    pub fn needs_questions(&self) -> bool {
        self.stage == TriviaStage::Loading && self.all.is_empty() && self.problem.is_none()
    }

    /// Llegan las preguntas (con respuesta) y las portadas para la pared.
    pub fn load(&mut self, questions: Vec<Question>, wall: Vec<String>) {
        if self.stage != TriviaStage::Loading {
            return;
        }
        self.lineup = questions
            .iter()
            .map(|q| LineupCard {
                kind: q.kind,
                // La portada de «Portada borrosa» no se adelanta.
                cover: if q.kind == QuestionKind::Cover { None } else { q.song.as_ref().and_then(|s| s.cover.clone()) },
            })
            .collect();
        self.total = questions.len() as u32;
        self.wall = wall;
        // La animación dura según cuántas cartas caen.
        self.until = self.until.max(self.started_at + loading_ms(questions.len()));
        self.all = questions;
    }

    /// Las preguntas que todavía no salen en esta partida (para ponerlas al día
    /// si cambia la letra de una canción). La que está en pantalla ya no se toca.
    pub fn upcoming_mut(&mut self) -> &mut [Question] {
        let from = self.questions.len().min(self.all.len());
        &mut self.all[from..]
    }

    /// No se pudo armar: vuelve a «Arma la trivia» con el motivo.
    pub fn fail(&mut self, why: String) {
        self.stage = TriviaStage::Setup;
        self.problem = Some(why);
    }

    fn limit_ms(&self) -> u32 {
        self.all.get(self.current as usize).map(|q| q.secs(self.settings.secs)).unwrap_or(self.settings.secs) as u32 * 1000
    }

    fn ask(&mut self, i: usize, now: u64) {
        self.current = i as u32;
        self.votes.clear();
        self.answered.clear();
        self.questions.truncate(i);
        self.questions.push(self.all[i].hidden());
        self.stage = TriviaStage::Question;
        self.started_at = now;
        self.deadline = now + self.limit_ms() as u64;
        self.until = self.deadline;
    }

    /// Alguien responde (índice de la opción o el año).
    pub fn answer(&mut self, player: &str, choice: u16, now: u64) -> Result<(), TriviaError> {
        if self.stage != TriviaStage::Question || self.paused_at.is_some() {
            return Err(TriviaError::WrongStage);
        }
        if !self.teams.iter().any(|t| t.members.iter().any(|m| m == player)) {
            return Err(TriviaError::NotPlaying);
        }
        if self.votes.contains_key(player) {
            return Err(TriviaError::AlreadyAnswered);
        }
        let q = &self.all[self.current as usize];
        let ok = if q.kind == QuestionKind::Year { (MIN_YEAR..=MAX_YEAR).contains(&choice) } else { (choice as usize) < q.options.len() };
        if !ok {
            return Err(TriviaError::BadAnswer);
        }
        let ms = now.saturating_sub(self.started_at).min(self.limit_ms() as u64) as u32;
        self.votes.insert(player.to_string(), (choice, ms));
        self.answered.push(player.to_string());
        Ok(())
    }

    /// Cierra la pregunta: puntos por equipo y la respuesta a la vista.
    fn reveal(&mut self, now: u64) {
        let i = self.current as usize;
        let q = self.all[i].clone();
        let answer = q.answer.unwrap_or(0);
        let limit = self.limit_ms();
        let res: Vec<TeamResult> = self
            .teams
            .iter()
            .enumerate()
            .map(|(k, t)| {
                let votes = t
                    .members
                    .iter()
                    .filter_map(|m| self.votes.get(m).map(|(c, ms)| Vote { player: m.clone(), choice: *c, ms: *ms, tag: None }))
                    .collect();
                score_team(k as u8, q.kind, answer, limit, votes)
            })
            .collect();
        self.results.truncate(i);
        self.results.push(res);
        self.questions.truncate(i);
        self.questions.push(q);
        self.stage = TriviaStage::Answer;
        self.until = now + ANSWER_MS;
    }

    /// Equipos que votaron en la última pregunta (los que salen en «¿Quién tuvo la culpa?»).
    pub fn blame_teams(&self) -> usize {
        self.results.last().map(|r| r.iter().filter(|t| !t.votes.is_empty()).count()).unwrap_or(0)
    }

    fn show_blame(&self) -> bool {
        self.settings.blame && !self.settings.versus && self.blame_teams() > 0
    }

    /// Siguiente etapa (sola al vencer el plazo o con «Saltar»).
    fn step(&mut self, now: u64) {
        match self.stage {
            TriviaStage::Loading => {
                if !self.all.is_empty() {
                    self.ask(0, now);
                }
            }
            TriviaStage::Question => self.reveal(now),
            TriviaStage::Answer if self.show_blame() => {
                self.stage = TriviaStage::Blame;
                self.until = now + BLAME_LEAD_MS + BLAME_TEAM_MS * self.blame_teams() as u64 + BLAME_TAIL_MS;
            }
            TriviaStage::Answer | TriviaStage::Blame => {
                self.stage = TriviaStage::Standings;
                self.until = now + STANDINGS_MS;
            }
            TriviaStage::Standings => {
                let next = self.current as usize + 1;
                if next < self.all.len() {
                    self.ask(next, now);
                } else {
                    self.winners = self.compute_winners();
                    self.stage = TriviaStage::Final;
                    self.until = 0;
                }
            }
            TriviaStage::Setup | TriviaStage::Forming | TriviaStage::Final => {}
        }
    }

    /// El reloj: pasa de etapa cuando vence el plazo, o cuando ya respondieron
    /// todos los que están conectados. Devuelve si cambió algo.
    pub fn tick(&mut self, now: u64, connected: &dyn Fn(&str) -> bool) -> bool {
        if self.paused_at.is_some() || self.until == 0 {
            return false;
        }
        let everyone = self.stage == TriviaStage::Question && {
            let playing: Vec<&Id> = self.teams.iter().flat_map(|t| &t.members).filter(|m| connected(m)).collect();
            !playing.is_empty() && playing.iter().all(|m| self.votes.contains_key(*m))
        };
        if now < self.until && !everyone {
            return false;
        }
        if self.stage == TriviaStage::Loading && self.all.is_empty() {
            return false;
        }
        self.step(now);
        true
    }

    /// «Saltar» del anfitrión: a la siguiente etapa ya.
    pub fn skip(&mut self, now: u64) -> Result<(), TriviaError> {
        if !matches!(
            self.stage,
            TriviaStage::Question | TriviaStage::Answer | TriviaStage::Blame | TriviaStage::Standings | TriviaStage::Loading
        ) {
            return Err(TriviaError::WrongStage);
        }
        if self.stage == TriviaStage::Loading && self.all.is_empty() {
            return Err(TriviaError::WrongStage);
        }
        self.resume(now);
        self.step(now);
        Ok(())
    }

    pub fn pause(&mut self, now: u64) {
        if self.paused_at.is_none() && self.until > 0 {
            self.paused_at = Some(now);
        }
    }

    /// Sigue: los plazos se corren lo que duró la pausa.
    pub fn resume(&mut self, now: u64) {
        if let Some(at) = self.paused_at.take() {
            let d = now.saturating_sub(at);
            self.started_at += d;
            self.deadline += d;
            if self.until > 0 {
                self.until += d;
            }
        }
    }

    /// Prender o apagar «¿Quién tuvo la culpa?» a mitad de partida.
    pub fn set_blame(&mut self, on: bool, now: u64) {
        self.settings.blame = on;
        if !on && self.stage == TriviaStage::Blame {
            self.step(now);
        }
    }

    /// Puntos de cada equipo hasta la pregunta `upto` (sin incluirla).
    pub fn totals_until(&self, upto: usize) -> Vec<u32> {
        let mut t = vec![0u32; self.teams.len()];
        for q in self.results.iter().take(upto) {
            for r in q {
                if let Some(x) = t.get_mut(r.team as usize) {
                    *x += r.points;
                }
            }
        }
        t
    }

    pub fn totals(&self) -> Vec<u32> {
        self.totals_until(self.results.len())
    }

    /// Los de más puntos (más de uno: empate).
    pub fn compute_winners(&self) -> Vec<u8> {
        let t = self.totals();
        let max = t.iter().copied().max().unwrap_or(0);
        t.iter().enumerate().filter(|(_, x)| **x == max).map(|(i, _)| i as u8).collect()
    }

    /// Quien llega con la partida empezada: en versus juega solo; con equipos, al más chico.
    pub fn late_joiner(&mut self, id: &str, name: &str, color: &str) {
        if self.teams.iter().any(|t| t.members.iter().any(|m| m == id)) {
            return;
        }
        if self.stage == TriviaStage::Final || self.stage == TriviaStage::Setup || self.stage == TriviaStage::Forming {
            return;
        }
        if self.settings.versus {
            self.teams.push(Team { name: name.into(), color: color.into(), members: vec![id.into()] });
            for r in &mut self.results {
                r.push(TeamResult { team: (self.teams.len() - 1) as u8, choice: None, ms: None, correct: false, points: 0, votes: vec![] });
            }
        } else if let Some((k, _)) = self.teams.iter().enumerate().min_by_key(|(i, t)| (t.members.len(), *i)) {
            self.teams[k].members.push(id.into());
            let _ = self.roster.put(id, Some(k as u8));
        }
    }

    /// Lo que ve todo el mundo (sin las respuestas que faltan).
    pub fn view(&self) -> TriviaGame {
        TriviaGame { votes: HashMap::new(), all: vec![], ..self.clone() }
    }
}

#[cfg(test)]
#[path = "trivia_tests.rs"]
mod tests;
