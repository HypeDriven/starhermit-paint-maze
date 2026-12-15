// Typed facade over the browser build's pure modules (src/rules.js,
// src/storage.js), which the engine client imports unchanged and
// the Node tests and tools/generate-levels.mjs share.
import * as rulesJs from "../src/rules.js";
import * as storageJs from "../src/storage.js";

export type Dir = "U" | "D" | "L" | "R";
export interface Level { id: string; world: string; w: number; h: number; rows: string[]; start: [number, number]; par: number; solution: string; moveLimit?: number; timeLimitMs?: number }
export interface Board { w: number; h: number; floor: Int16Array; cells: number[]; start: number; crushers: number[]; moveLimit: number; timeLimitMs: number }
export interface State { pos: number; painted: Uint8Array; remaining: number; moves: number; crushersLeft: number[] }
export interface RollResult { state: State; path: number[]; newly: number[]; struck: number | null }
export type Outcome = "complete" | "out-of-moves" | "time-up" | "missed-crusher";
export interface Challenge {
  kind: "moves" | "time" | "crusher";
  source: string;
  moveLimit?: number;
  timeLimitMs?: number;
  crushers?: [number, number][];
}
export const CHALLENGES: Challenge[] = [
  { kind: "moves", source: "gallery-3", moveLimit: 6 },
  { kind: "time", source: "gallery-8", timeLimitMs: 25000 },
  { kind: "crusher", source: "gallery-1", crushers: [[4, 1]] },
];
export interface Profile {
  v: 2;
  progress: Record<string, { best: number; stars: number }>;
  current: null | { id: string; dirs: string };
  tutorialSeen: Record<string, unknown>;
}

export const rules = rulesJs as unknown as {
  DIRS: Record<Dir, [number, number]>;
  DIR_KEYS: Dir[];
  parseLevel(level: Level): Board;
  createState(board: Board): State;
  rollPath(board: Board, pos: number, dir: Dir): number[];
  legalDirs(board: Board, state: State): Dir[];
  roll(board: Board, state: State, dir: Dir): RollResult | null;
  isComplete(state: State): boolean;
  outcome(board: Board, state: State, elapsedMs?: number): Outcome | null;
  starsFor(moves: number, par: number): number;
  solve(board: Board, state: State, cap?: number): string | null;
};

export const storage = storageJs as unknown as {
  emptyProfile(): Profile;
  recordResult(profile: Profile, id: string, moves: number, stars: number): boolean;
  cloudDoc(profile: Profile): Profile;
  readDoc(doc: unknown): Profile;
  readForeign(text: string | null): Profile | null;
  mergeDocs(local: unknown, remote: unknown): Profile;
  sameDoc(a: unknown, b: unknown): boolean;
};
