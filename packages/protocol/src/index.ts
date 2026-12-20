// Los tipos de `generated/` salen de Rust (crates/taki-core, crates/taki-doctor)
// con `cargo test`. No editarlos a mano.
export type { ClientMsg } from "./generated/ClientMsg";
export type { ServerMsg } from "./generated/ServerMsg";
export type { RoomView } from "./generated/RoomView";
export type { Player } from "./generated/Player";
export type { QueueItem } from "./generated/QueueItem";
export type { Song } from "./generated/Song";
export type { LyricLine } from "./generated/LyricLine";
export type { Phase } from "./generated/Phase";
export type { ItemStatus } from "./generated/ItemStatus";
export type { PrepStage } from "./generated/PrepStage";
export type { ReactionKind } from "./generated/ReactionKind";
export type { ReactionCounts } from "./generated/ReactionCounts";
export type { Gender } from "./generated/Gender";
export type { Me } from "./generated/Me";
export type { ServerInfo } from "./generated/ServerInfo";
export type { ClientRole } from "./generated/ClientRole";
export type { PlayedSong } from "./generated/PlayedSong";
export type { DoctorReport } from "./generated/DoctorReport";
export type { Check } from "./generated/Check";
export type { Status as CheckStatus } from "./generated/Status";
export type { FixOutcome } from "./generated/FixOutcome";
export { TakiClient, type ClientState } from "./client";
