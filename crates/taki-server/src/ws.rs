//! Una conexión WebSocket = una TV o un celular.

use crate::state::{now_ms, AppState, Audience};
use axum::extract::ws::{Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use std::net::SocketAddr;
use std::sync::Arc;
use taki_core::protocol::{ClientMsg, ClientRole, LibraryMatch, Me, ServerMsg};
use taki_core::room::{Actor, RevealMode};
use taki_core::{CoreError, ItemStatus, PrepStage};
use tokio::sync::mpsc;

struct Conn {
    id: u64,
    addr: SocketAddr,
    role: Option<ClientRole>,
    player: Option<String>,
    out: mpsc::UnboundedSender<String>,
}

impl Conn {
    fn send(&self, m: &ServerMsg) {
        if let Ok(s) = serde_json::to_string(m) {
            let _ = self.out.send(s);
        }
    }
    fn error(&self, code: &str, message: impl Into<String>) {
        let message = message.into();
        tracing::debug!(conn = self.id, code, %message, "error para el cliente");
        self.send(&ServerMsg::Error { code: code.into(), message });
    }
    fn core_err(&self, e: CoreError) {
        self.error(e.code(), e.to_string());
    }
    fn actor(&self) -> Option<Actor<'_>> {
        match (self.role, &self.player) {
            (Some(ClientRole::Tv), _) => Some(Actor::Tv),
            (_, Some(p)) => Some(Actor::Player(p)),
            _ => None,
        }
    }
}

/// Cuánto se espera a que alguien vuelva antes de dejar de contarlo.
const LEAVE_GRACE: std::time::Duration = std::time::Duration::from_secs(10);

/// Sin mensajes en este tiempo, la conexión se da por cerrada (el cliente late cada 10 s).
const IDLE: std::time::Duration = std::time::Duration::from_secs(25);

static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

pub async fn handle(socket: WebSocket, st: Arc<AppState>, addr: SocketAddr) {
    let (mut sink, mut stream) = socket.split();
    let (out, mut rx) = mpsc::unbounded_channel::<String>();
    let mut conn = Conn { id: NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed), addr, role: None, player: None, out };
    tracing::info!(conn = conn.id, %addr, "conexión nueva");

    let writer = tokio::spawn(async move {
        while let Some(s) = rx.recv().await {
            if sink.send(Message::Text(s.into())).await.is_err() {
                break;
            }
        }
    });
    let mut bus = st.tx.subscribe();
    // Un celular bloqueado puede dejar el socket abierto sin cerrarlo nunca: si
    // pasa `IDLE` sin mandar nada (el cliente late cada 10 s), se da por ido.
    let idle = tokio::time::sleep(IDLE);
    tokio::pin!(idle);

    loop {
        tokio::select! {
            () = &mut idle => {
                tracing::info!(conn = conn.id, player = ?conn.player, "conexión callada: se da por cerrada");
                break;
            }
            msg = stream.next() => {
                let Some(Ok(msg)) = msg else { break };
                idle.as_mut().reset(tokio::time::Instant::now() + IDLE);
                match msg {
                    Message::Text(t) => match serde_json::from_str::<ClientMsg>(&t) {
                        Ok(m) => on_message(&st, &mut conn, m).await,
                        Err(e) => {
                            tracing::warn!(conn = conn.id, error = %e, raw = %t.chars().take(200).collect::<String>(), "mensaje inválido");
                            conn.error("bad_message", "Mensaje no válido");
                        }
                    },
                    Message::Close(_) => break,
                    _ => {}
                }
            }
            ev = bus.recv() => match ev {
                Ok(o) => {
                    if let Audience::Kick(id) = &o.to {
                        if conn.player.as_ref() == Some(id) {
                            let _ = conn.out.send(o.json.to_string());
                            tracing::info!(conn = conn.id, player = %id, "lo sacaron de la sala");
                            st.unlink(id);
                            conn.player = None;
                        }
                        continue;
                    }
                    let wants = matches!(o.to, Audience::All) || conn.role == Some(ClientRole::Tv);
                    if wants && conn.role.is_some() {
                        let _ = conn.out.send(o.json.to_string());
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                    tracing::warn!(conn = conn.id, lost = n, "la conexión se atrasó; se reenvía la sala");
                    conn.send(&ServerMsg::Room { room: st.room().view(now_ms()) });
                }
                Err(_) => break,
            }
        }
    }

    // Solo si era su última conexión, y tras un margen: un corte corto (cambiar
    // de WiFi, recargar) no la saca de las votaciones. Si vuelve antes, sigue.
    if let Some(p) = conn.player.clone() {
        if st.unlink(&p) {
            let st = st.clone();
            tokio::spawn(async move {
                tokio::time::sleep(LEAVE_GRACE).await;
                if st.linked(&p) {
                    return;
                }
                let closed = st.room().leave(&p, now_ms());
                tracing::info!(player = %p, closed, "se fue de la sala (no volvió a conectarse)");
                st.broadcast_room();
            });
        }
    }
    tracing::info!(conn = conn.id, addr = %conn.addr, player = ?conn.player, "conexión cerrada");
    writer.abort();
}

fn welcome(st: &AppState, conn: &Conn, token: Option<String>) {
    // `info()` también toma la sala: pedirlo antes de bloquearla.
    let info = st.info();
    let room = st.room();
    let me = conn.player.clone().zip(token).map(|(player_id, token)| Me { player_id, token });
    let host_token = (conn.role == Some(ClientRole::Tv)).then(|| room.host_token().to_string());
    conn.send(&ServerMsg::Welcome { me, room: room.view(now_ms()), info, host_token });
}

async fn on_message(st: &Arc<AppState>, conn: &mut Conn, m: ClientMsg) {
    let kind = format!("{m:?}");
    let kind = kind.split([' ', '{', '(']).next().unwrap_or("?").to_string();
    if !matches!(m, ClientMsg::Ping) {
        tracing::debug!(conn = conn.id, player = ?conn.player, msg = %kind, "mensaje");
    }
    if conn.role.is_none() && !matches!(m, ClientMsg::Hello { .. }) {
        return conn.error("no_hello", "Primero hay que saludar");
    }
    let now = now_ms();
    match m {
        ClientMsg::Hello { role, token } => {
            conn.role = Some(role);
            let mut tok = None;
            if let (ClientRole::Phone, Some(t)) = (role, token) {
                if let Some(p) = st.room().rejoin(&t) {
                    tracing::info!(conn = conn.id, player = %p.name, "volvió a entrar");
                    st.link(&p.id);
                    conn.player = Some(p.id);
                    tok = Some(t);
                }
            }
            welcome(st, conn, tok);
            if conn.player.is_some() {
                st.broadcast_room();
            }
        }
        ClientMsg::Join { name, color, character } => {
            let res = st.room().join(&name, &color, character.unwrap_or_default(), now);
            match res {
                Ok((p, token)) => {
                    tracing::info!(conn = conn.id, player = %p.name, color = %p.color, "entró a la sala");
                    let players = st.room().players().iter().filter(|x| !x.removed).count();
                    st.telemetry.capture("player_joined", serde_json::json!({ "players": players }));
                    if let Err(e) = st.library.remember_player(&p.name, &p.color, p.character) {
                        tracing::warn!(error = %e, "no se pudo guardar el jugador");
                    }
                    st.link(&p.id);
                    conn.player = Some(p.id);
                    welcome(st, conn, Some(token));
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::SetLook { color, character } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let res = st.room().set_look(&p, &color, character);
            match res {
                Ok(p) => {
                    tracing::info!(player = %p.name, color = %p.color, "cambió su avatar");
                    if let Err(e) = st.library.update_player_look(&p.name, &p.color, p.character) {
                        tracing::warn!(error = %format!("{e:#}"), "no se pudo guardar el avatar");
                    }
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::ClaimHost { host_token } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let res = st.room().claim_host(&p, &host_token);
            match res {
                Ok(()) => {
                    tracing::info!(player = %p, "ahora es anfitrión");
                    let t = st.room().host_token().to_string();
                    st.send(Audience::Tv, &ServerMsg::HostToken { host_token: t });
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::AddSong { url, partner, force } => add_song(st, conn, &url, partner, force.unwrap_or(false)).await,
        ClientMsg::AddFromLibrary { song_id, partner, force } => {
            let Some(Actor::Player(_)) = conn.actor() else { return conn.core_err(CoreError::NotJoined) };
            if !force.unwrap_or(false) && dup_in_queue(st, conn, &song_id, "") {
                return;
            }
            match st.library.song(&song_id) {
                Ok(Some(s)) => {
                    let title = s.song.title.clone();
                    let res = st.room().add_item(conn.actor().unwrap(), s.song, ItemStatus::Ready, partner.as_deref());
                    match res {
                        Ok(item_id) => {
                            st.telemetry.capture("song_added", serde_json::json!({ "source": "library", "duet": partner.is_some() }));
                            st.room().advance(now);
                            conn.send(&ServerMsg::Added { item_id, title });
                            crate::admin::refresh_room(st, &song_id);
                        }
                        Err(e) => conn.core_err(e),
                    }
                }
                Ok(None) => conn.error("not_found", "Esa canción ya no está en la biblioteca"),
                Err(e) => {
                    tracing::error!(error = %format!("{e:#}"), "error leyendo la biblioteca");
                    conn.error("internal", "No se pudo leer la biblioteca");
                }
            }
        }
        ClientMsg::JoinDuo { item_id, role } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.join_duo(&p, &item_id, role));
        }
        ClientMsg::SetRole { item_id, role } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.set_role(&p, &item_id, role));
        }
        ClientMsg::RemoveItem { item_id } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.remove_item(a.as_actor(), &item_id, now));
        }
        ClientMsg::MoveItem { item_id, to } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.move_item(a.as_actor(), &item_id, to as usize));
        }
        ClientMsg::StartNight => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.start_night(a.as_actor(), now));
        }
        ClientMsg::Ready => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.ready(&p));
        }
        ClientMsg::Pause | ClientMsg::Resume => {
            let paused = matches!(m, ClientMsg::Pause);
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.set_paused(a.as_actor(), paused));
        }
        ClientMsg::Skip => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.skip(a.as_actor(), now));
        }
        ClientMsg::Restart => {
            let Some(a) = owned_actor(conn) else { return };
            let res = st.room().restart(a.as_actor(), now);
            match res {
                Ok(item_id) => {
                    tracing::info!(item = %item_id, "canción reiniciada");
                    st.send(Audience::All, &ServerMsg::Restarted { item_id });
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::NudgeLyrics { delta_ms } => {
            let Some(a) = owned_actor(conn) else { return };
            let song_id = match st.room().lyrics_nudge_target(a.as_actor()) {
                Ok(id) => id,
                Err(e) => return conn.core_err(e),
            };
            let Ok(Some(stored)) = st.library.song(&song_id) else { return conn.error("no_song", "La canción no está lista") };
            // Primero el desfase actual (si nunca se calculó, lo calcula), después el ajuste.
            let _ = st.lyrics_for(&stored).await;
            let cur = st.library.lyrics_offset(&song_id).ok().flatten().unwrap_or(0);
            let ms = taki_core::sync::nudge(cur, delta_ms as i64);
            if let Err(e) = st.library.set_lyrics_offset(&song_id, ms) {
                tracing::error!(error = %format!("{e:#}"), song = %song_id, "no se pudo guardar el desfase de la letra");
                return conn.error("lyrics_offset", "No se pudo mover la letra");
            }
            tracing::info!(song = %song_id, offset_ms = ms, delta_ms, "letra movida a mano");
            let lines = taki_core::sync::shift(&stored.lyrics, ms);
            st.room().reload_lyrics(&song_id, lines);
            st.send(Audience::All, &ServerMsg::LyricsShifted { song_id, offset_ms: ms as i32 });
        }
        ClientMsg::SongEnded { item_id } => {
            if conn.role != Some(ClientRole::Tv) {
                return conn.core_err(CoreError::NotAllowed);
            }
            st.room().song_ended(&item_id, now);
            st.broadcast_room();
        }
        ClientMsg::React { kind } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let res = st.room().react(&p, kind, now);
            match res {
                Ok(to) => {
                    tracing::debug!(from = %p, ?kind, "reacción");
                    st.send(Audience::All, &ServerMsg::Reaction { kind, to });
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::TakeHost => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let res = st.room().take_host(&p);
            match res {
                Ok(()) => {
                    tracing::info!(player = %p, "tomó el control (no había anfitrión)");
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::AskHost => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let res = st.room().ask_host(&p);
            match res {
                Ok(host) => {
                    tracing::info!(player = %p, host = %host, "pide el control");
                    st.send(Audience::All, &ServerMsg::HostRequest { from: p, to: host });
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::DeclineHost { to } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let name = {
                let room = st.room();
                if room.host_id() != Some(p.as_str()) {
                    return conn.core_err(CoreError::NotHost);
                }
                room.players().iter().find(|x| x.id == p).map(|x| x.name.clone()).unwrap_or_default()
            };
            tracing::info!(host = %p, to = %to, "no pasó el control");
            st.send(Audience::All, &ServerMsg::HostDeclined { to, host_name: name });
        }
        ClientMsg::TransferHost { to } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.transfer_host(a.as_actor(), &to));
        }
        ClientMsg::Postpone => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.postpone(&p, now));
        }
        ClientMsg::PassTurn => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.pass_turn(&p, now));
        }
        ClientMsg::Configure { settings } => {
            let Some(a) = owned_actor(conn) else { return };
            tracing::info!(mode = ?settings.mode, categories = ?settings.categories, scoring = ?settings.scoring, "noche configurada");
            room_op(st, conn, |r| r.configure(a.as_actor(), settings));
        }
        ClientMsg::OpenRoom => {
            let Some(a) = owned_actor(conn) else { return };
            if !st.terms.ok() {
                tracing::warn!("intentaron abrir la sala sin aceptar los términos");
                return conn.error("terms", crate::terms::NOT_ACCEPTED);
            }
            room_op(st, conn, |r| r.open_room(a.as_actor()));
        }
        ClientMsg::Vote { singer, stars } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.vote(&p, &singer, stars, now));
        }
        ClientMsg::Reveal { mode } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let res = {
                let mut room = st.room();
                let title = match room.phase() {
                    taki_core::Phase::Awards { category, .. } => category.label().to_string(),
                    _ => room.history().last().map(|h| h.song.title.clone()).unwrap_or_default(),
                };
                room.reveal(&p, mode, now).map(|v| (title, v))
            };
            match res {
                Ok((title, votes)) => {
                    tracing::info!(player = %p, ?mode, votes = votes.len(), "revela sus votos");
                    if mode == RevealMode::Me {
                        conn.send(&ServerMsg::MyVotes { title, votes });
                    }
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::StartAwards => {
            let Some(a) = owned_actor(conn) else { return };
            tracing::info!("empiezan Los Premios");
            room_op(st, conn, |r| r.start_awards(a.as_actor(), now));
        }
        ClientMsg::AwardVote { nominee } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.award_vote(&p, &nominee, now));
        }
        ClientMsg::CloseAwards => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.close_awards(a.as_actor(), now));
        }
        ClientMsg::AwardSkip => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.award_skip(&p, now));
        }
        ClientMsg::SkipAward => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.skip_award(a.as_actor(), now));
        }
        ClientMsg::ReportSong { song_id, reason, skip } => {
            let Some(a) = owned_actor(conn) else { return };
            let by = conn.player.as_ref().and_then(|p| st.room().player(p).map(|x| x.name.clone())).unwrap_or_else(|| "La TV".into());
            if let Err(e) = report_song(st, &song_id, reason, &by) {
                tracing::error!(error = %format!("{e:#}"), song = %song_id, "no se pudo guardar el informe de la canción");
                return conn.error("report_failed", "No pudimos marcar la canción. Inténtalo otra vez.");
            }
            tracing::info!(song = %song_id, reason = reason.as_str(), by = %by, skip, "informaron un problema con la canción");
            st.telemetry.capture("song_reported", serde_json::json!({ "reason": reason.as_str(), "skip": skip }));
            // Sus otros turnos en la cola quedan «letra por revisar».
            crate::admin::refresh_room(st, &song_id);
            // Si es la que suena y se pidió, se salta ya.
            if skip {
                let playing = {
                    let room = st.room();
                    room.current_item_id().and_then(|id| room.item(id)).is_some_and(|i| i.song.id == song_id)
                };
                if playing {
                    room_op(st, conn, |r| r.skip(a.as_actor(), now));
                }
            }
        }
        ClientMsg::KickPlayer { player } => {
            let Some(a) = owned_actor(conn) else { return };
            let res = st.room().host_kick(a.as_actor(), &player);
            match res {
                Ok(p) => {
                    tracing::info!(player = %p.name, "el anfitrión sacó a alguien de la sala");
                    st.send(Audience::Kick(player), &ServerMsg::Kicked);
                    st.broadcast_room();
                }
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::EndNight => {
            let Some(a) = owned_actor(conn) else { return };
            tracing::info!("el anfitrión terminó la noche");
            let props = {
                let room = st.room();
                serde_json::json!({
                    "songs": room.history().iter().filter(|h| !h.skipped).count(),
                    "skipped": room.history().iter().filter(|h| h.skipped).count(),
                    "players": room.players().iter().filter(|p| !p.removed).count(),
                    "mode": room.settings().mode,
                })
            };
            st.telemetry.capture("night_ended", props);
            room_op(st, conn, |r| r.end_night(a.as_actor(), now));
        }
        ClientMsg::SetStage { view } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.set_stage(a.as_actor(), view));
        }
        ClientMsg::SetCamera { camera } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.set_camera(a.as_actor(), camera));
        }
        ClientMsg::SetGuide { level } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.set_guide(a.as_actor(), level));
        }
        ClientMsg::Position { item_id, pos_ms } => {
            if conn.role != Some(ClientRole::Tv) {
                return conn.core_err(CoreError::NotAllowed);
            }
            st.room().set_position(&item_id, pos_ms, now);
            st.broadcast_room();
        }
        ClientMsg::Voice { frames } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            let res = st.room().voice(&p, &frames);
            match res {
                Ok(Some(live)) => st.send(Audience::All, &ServerMsg::Voice { player: p, live }),
                Ok(None) => {}
                // El micrófono sigue mandando un momento después de terminar: no es un error para mostrar.
                Err(CoreError::NotPlaying) => {}
                Err(e) => conn.core_err(e),
            }
        }
        ClientMsg::SetGenre { song_id, genre } => {
            let Some(a) = owned_actor(conn) else { return };
            if let Err(e) = st.room().can_set_genre(a.as_actor(), &song_id) {
                return conn.core_err(e);
            }
            if genre.as_deref().is_some_and(|g| !taki_core::genre::THEMES.contains(&g)) {
                return conn.error("bad_genre", "Ese género no existe");
            }
            match st.library.set_genre(&song_id, genre.as_deref()) {
                Ok(_) => {
                    tracing::info!(song = %song_id, ?genre, "género corregido a mano");
                    if let Ok(Some(s)) = st.library.song(&song_id) {
                        st.room().update_song(&s.song);
                    }
                    st.broadcast_room();
                }
                Err(e) => {
                    tracing::error!(error = %format!("{e:#}"), "no se pudo guardar el género");
                    conn.error("internal", "No se pudo guardar el género");
                }
            }
        }
        ClientMsg::TeamsSetup { settings } => {
            let Some(a) = owned_actor(conn) else { return };
            tracing::info!(?settings, "equipos configurados");
            room_op(st, conn, |r| r.teams_setup(a.as_actor(), settings, seed()));
        }
        ClientMsg::TeamJoin { team } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.team_join(&p, team));
        }
        ClientMsg::TeamMove { player, team } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.team_move(a.as_actor(), &player, team));
        }
        ClientMsg::TeamsShuffle => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.teams_shuffle(a.as_actor(), seed()));
        }
        ClientMsg::TeamRename { team, name } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.team_rename(a.as_actor(), team, &name));
        }
        ClientMsg::TeamsReorder { from, to } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.teams_reorder(a.as_actor(), from as usize, to as usize));
        }
        ClientMsg::TeamsNext => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.teams_next(a.as_actor(), now, seed()));
            let stage = st.room().teams().map(|g| g.stage);
            tracing::info!(?stage, "equipos: siguiente etapa");
        }
        ClientMsg::TeamVote { singer } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.team_vote(&p, singer.as_deref(), now));
        }
        ClientMsg::TriviaStart { settings } => {
            let Some(a) = owned_actor(conn) else { return };
            tracing::info!(?settings, "trivia: armar");
            st.telemetry.capture(
                "trivia_started",
                serde_json::json!({ "versus": settings.versus, "questions": settings.length, "secs": settings.secs, "filter": settings.filter }),
            );
            room_op(st, conn, |r| r.trivia_start(a.as_actor(), settings, now));
            crate::trivia::spawn_build_if_needed(st);
        }
        ClientMsg::TriviaNext => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.trivia_next(a.as_actor(), now));
            let stage = st.room().trivia().map(|g| g.stage);
            tracing::info!(?stage, "trivia: siguiente");
            crate::trivia::spawn_build_if_needed(st);
        }
        ClientMsg::TriviaAnswer { choice } => {
            let Some(p) = conn.player.clone() else { return conn.core_err(CoreError::NotJoined) };
            room_op(st, conn, |r| r.trivia_answer(&p, choice, now));
        }
        ClientMsg::TriviaPause { paused } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.trivia_pause(a.as_actor(), paused, now));
        }
        ClientMsg::TriviaSkip => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.trivia_skip(a.as_actor(), now));
        }
        ClientMsg::TriviaBlame { on } => {
            let Some(a) = owned_actor(conn) else { return };
            room_op(st, conn, |r| r.trivia_blame(a.as_actor(), on, now));
        }
        ClientMsg::Ping => conn.send(&ServerMsg::Pong),
    }
}

/// Copia de `Actor` sin préstamos, para usar dentro de los cierres.
enum OwnedActor {
    Tv,
    Player(String),
}
impl OwnedActor {
    fn as_actor(&self) -> Actor<'_> {
        match self {
            OwnedActor::Tv => Actor::Tv,
            OwnedActor::Player(p) => Actor::Player(p),
        }
    }
}
fn owned_actor(conn: &Conn) -> Option<OwnedActor> {
    let a = match conn.actor() {
        Some(Actor::Tv) => Some(OwnedActor::Tv),
        Some(Actor::Player(p)) => Some(OwnedActor::Player(p.to_string())),
        None => None,
    };
    if a.is_none() {
        conn.core_err(CoreError::NotJoined);
    }
    a
}

fn room_op(st: &AppState, conn: &Conn, f: impl FnOnce(&mut taki_core::Room) -> Result<(), CoreError>) {
    let res = f(&mut st.room());
    match res {
        Ok(()) => st.broadcast_room(),
        Err(e) => conn.core_err(e),
    }
}

/// Si la canción ya está en la cola, avisa con las opciones y devuelve `true`.
fn dup_in_queue(st: &AppState, conn: &Conn, song_id: &str, url: &str) -> bool {
    let msg = {
        let room = st.room();
        // En equipos, la misma canción de otro equipo se junta sola (dos colores).
        if room.teams().is_some() {
            return false;
        }
        let Some(it) = room.find_in_queue(song_id) else { return false };
        duplicate_msg(&room, it, url, None)
    };
    conn.send(&msg);
    true
}

fn duplicate_msg(room: &taki_core::Room, it: &taki_core::QueueItem, url: &str, library: Option<LibraryMatch>) -> ServerMsg {
    let singers = it.singers.iter().filter_map(|s| room.player(s)).map(|p| p.name.clone()).collect();
    let position = room.queue().iter().position(|q| q.id == it.id).map(|p| p as u32 + 1);
    ServerMsg::Duplicate {
        title: it.song.title.clone(),
        artist: it.song.artist.clone(),
        url: Some(url.to_string()).filter(|u| !u.is_empty()),
        item_id: Some(it.id.clone()),
        singers,
        position,
        library,
    }
}

/// La misma canción con otro link: en la cola o ya bajada en la biblioteca.
fn similar(st: &AppState, conn: &Conn, song: &taki_core::Song, url: &str) -> bool {
    let teams = st.room().teams().is_some();
    if teams {
        return false;
    }
    let lib = st.library.find_same(&song.artist, &song.title, &song.id).unwrap_or_else(|e| {
        tracing::warn!(error = %format!("{e:#}"), "no se pudo buscar duplicados en la biblioteca");
        None
    });
    let msg = {
        let room = st.room();
        match room.find_similar(song) {
            Some(it) => Some(duplicate_msg(&room, it, url, lib.clone())),
            None => lib.map(|m| ServerMsg::Duplicate {
                title: song.title.clone(),
                artist: song.artist.clone(),
                url: Some(url.to_string()).filter(|u| !u.is_empty()),
                item_id: None,
                singers: vec![],
                position: None,
                library: Some(m),
            }),
        }
    };
    match msg {
        Some(m) => {
            tracing::info!(song = %song.id, title = %song.title, "parece repetida; se pregunta qué hacer");
            conn.send(&m);
            true
        }
        None => false,
    }
}

async fn add_song(st: &Arc<AppState>, conn: &Conn, url: &str, partner: Option<String>, force: bool) {
    if conn.player.is_none() {
        return conn.core_err(CoreError::NotJoined);
    }
    let Some(id) = taki_core::youtube::video_id(url) else {
        tracing::info!(url, "link no reconocido");
        return conn.error("bad_link", "Ese link no parece de YouTube. Copia el link desde «Compartir».");
    };
    if !force && dup_in_queue(st, conn, &id, url) {
        return;
    }
    let (song, cached) = match st.pipeline.lookup(&id).await {
        Ok(x) => x,
        Err(e) => {
            tracing::error!(video = %id, error = %format!("{e:#}"), "no se pudieron leer los datos del video");
            let msg = format!("{e:#}");
            let msg =
                if msg.contains("yt-dlp") && msg.contains("Doctor") { msg } else { "No pude leer ese video. ¿El link está bien?".into() };
            return conn.error("lookup_failed", msg);
        }
    };
    // Mientras buscábamos los datos alguien pudo agregar la misma (o es la misma con otro link).
    if !force && (dup_in_queue(st, conn, &id, url) || similar(st, conn, &song, url)) {
        return;
    }
    // Si ya se está bajando para otro turno, se comparte esa preparación.
    let already = if cached { None } else { st.room().preparing(&id) };
    let status = match (&already, cached) {
        (_, true) => ItemStatus::Ready,
        (Some(s), _) => s.clone(),
        _ => ItemStatus::Preparing { stage: PrepStage::Download, pct: 0 },
    };
    let title = song.title.clone();
    let res = st.room().add_item(conn.actor().unwrap(), song.clone(), status, partner.as_deref());
    match res {
        Ok(item_id) => {
            tracing::info!(video = %id, %title, cached, duo = partner.is_some(), "canción agregada a la cola");
            st.telemetry.capture("song_added", serde_json::json!({ "source": "youtube", "cached": cached, "duet": partner.is_some() }));
            conn.send(&ServerMsg::Added { item_id: item_id.clone(), title });
            let song_id = song.id.clone();
            if cached {
                st.room().advance(now_ms());
            } else if already.is_none() {
                st.spawn_prepare(item_id, song);
            }
            if cached {
                crate::admin::refresh_room(st, &song_id);
            } else {
                st.broadcast_room();
            }
        }
        Err(e) => conn.core_err(e),
    }
}

/// Semilla para sorteos y mezclas (las reglas no usan azar propio).
fn seed() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u64(now_ms());
    h.finish()
}

/// Guarda «esta canción tiene un problema» con la huella de la letra de hoy.
fn report_song(st: &AppState, song_id: &str, reason: taki_core::model::ReportReason, by: &str) -> anyhow::Result<()> {
    let Some(s) = st.library.song(song_id)? else { anyhow::bail!("la canción {song_id} no está en la biblioteca") };
    let offset = st.library.lyrics_offset(song_id)?.unwrap_or(0);
    let fp = taki_media::review::fingerprint(&s.lyrics, offset);
    st.library.report_song(song_id, reason, by, &fp)
}
