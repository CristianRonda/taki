// «Ver en la TV»: la pregunta del banco tal cual se ve en la TV, con las mismas
// pantallas de la partida (la pregunta y la respuesta), su música y dos equipos
// de ejemplo.
import type { Question, RoomView, TeamResult, TriviaGame } from "@taki/protocol";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_SECS, YEAR_EXTRA } from "../lib/trivia";
import type { Taki } from "../lib/useTaki";
import { BoardFrame } from "../tv/teams/Board";
import { useTriviaAudio } from "../tv/trivia/audio";
import { TvAnswer, TvQuestion } from "../tv/trivia/TvQuestion";
import "../tv/teams/teams.css";
import "../tv/trivia/trivia.css";

type Stage = "question" | "answer";

const PEOPLE = [
  { id: "ana", name: "Ana" },
  { id: "majo", name: "Majo" },
  { id: "diego", name: "Diego" },
  { id: "luis", name: "Luis" },
];
const ROOM = { players: PEOPLE, hostId: "ana" } as unknown as RoomView;
const T = { clockOffset: 0 } as unknown as Taki;

/** Lo que se ve mientras se responde (sin la respuesta), como lo manda el servidor. */
function hidden(q: Question): Question {
  const song = q.kind === "year" || q.kind === "lyric" || q.kind === "trueFalse" || q.kind === "fact" ? q.song : null;
  return { ...q, answer: null, after: null, playing: null, fact: null, song };
}

/** Dos equipos de ejemplo: Rojo acierta rápido, Azul se equivoca (o se aleja en el año). */
function results(q: Question): TeamResult[] {
  const vote = (player: string, choice: number, ms: number) => ({ player, choice, ms, tag: null });
  if (q.kind === "year") {
    const a = q.answer ?? 2000;
    return [
      { team: 0, choice: a - 2, ms: 4200, correct: false, points: 640, votes: [vote("ana", a - 3, 3900), vote("majo", a - 1, 4500)] },
      { team: 1, choice: a + 6, ms: 7100, correct: false, points: 180, votes: [vote("diego", a + 4, 6800), vote("luis", a + 8, 7400)] },
    ];
  }
  const right = q.answer ?? 0;
  const wrong = (right + 1) % Math.max(2, q.options.length);
  return [
    { team: 0, choice: right, ms: 3100, correct: true, points: 870, votes: [vote("ana", right, 2900), vote("majo", right, 3300)] },
    { team: 1, choice: wrong, ms: 5200, correct: false, points: 0, votes: [vote("diego", wrong, 4800), vote("luis", wrong, 5600)] },
  ];
}

function fakeGame(q: Question, stage: Stage, start: number, secs: number): TriviaGame {
  const limit = (secs + (q.kind === "year" ? YEAR_EXTRA : 0)) * 1000;
  return {
    stage,
    settings: { versus: false, filter: { by: "all", value: "" }, length: 12, secs, blame: true },
    roster: {} as TriviaGame["roster"],
    teams: [
      { name: "Rojo", color: "", members: ["ana", "majo"] },
      { name: "Azul", color: "", members: ["diego", "luis"] },
    ],
    questions: [stage === "question" ? hidden(q) : q],
    total: 12,
    current: 0,
    results: stage === "answer" ? [results(q)] : [],
    answered: stage === "question" ? ["ana"] : PEOPLE.map((p) => p.id),
    startedAt: start,
    deadline: start + limit,
    until: start + limit + 8000,
    pausedAt: null,
    winners: [],
    lineup: [],
    wall: [],
    problem: null,
  };
}

function Music({ game }: { game: TriviaGame }) {
  useTriviaAudio(game);
  return null;
}

export function TriviaPreview({ q, secs, onClose }: { q: Question; secs?: number; onClose: () => void }) {
  const [stage, setStage] = useState<Stage>("question");
  const [start, setStart] = useState(() => Date.now());
  const [replay, setReplay] = useState(0);
  const [width, setWidth] = useState(() => Math.min(1040, innerWidth - 96));
  const game = useMemo(() => fakeGame(q, stage, start, secs ?? DEFAULT_SECS), [q, stage, start, secs]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onResize = () => setWidth(Math.min(1040, innerWidth - 96));
    addEventListener("keydown", onKey);
    addEventListener("resize", onResize);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("resize", onResize);
    };
  }, [onClose]);
  const show = (s: Stage) => {
    setStage(s);
    setStart(Date.now());
  };
  // Con portal: también se abre desde ventanas de vidrio (el editor de la canción).
  return createPortal(
    <div className="tv-preview-back" onClick={onClose}>
      <section
        className="tv-preview"
        role="dialog"
        aria-modal="true"
        aria-label="Cómo se ve en la TV"
        onClick={(e) => e.stopPropagation()}
        style={{ width: width + 32 }}
        data-testid="trivia-preview"
      >
        <header className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <b style={{ fontSize: 16, marginRight: "auto" }}>Así se ve en la TV</b>
          <div className="tv-preview-tabs" role="group" aria-label="Qué pantalla">
            <button type="button" aria-pressed={stage === "question"} onClick={() => show("question")}>
              La pregunta
            </button>
            <button type="button" aria-pressed={stage === "answer"} onClick={() => show("answer")}>
              La respuesta
            </button>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setStart(Date.now());
              setReplay((r) => r + 1);
            }}
          >
            Otra vez
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
            Cerrar
          </button>
        </header>
        <BoardFrame.Provider value={width}>
          <div key={`${stage}-${start}`}>
            {stage === "question" ? <TvQuestion t={T} room={ROOM} g={game} /> : <TvAnswer room={ROOM} g={game} />}
          </div>
        </BoardFrame.Provider>
        <Music key={replay} game={game} />
        <span className="faint" style={{ fontSize: 13 }}>
          Con dos equipos de ejemplo. {q.clip || q.after ? "Suena el mismo pedazo que en la partida." : ""}
        </span>
      </section>
    </div>,
    document.body,
  );
}
