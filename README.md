# Opening Repertoire

A personal chess opening trainer. Build your White and Black repertoires on a board, then drill them: the app plays your opponent's moves, and you have to find yours.

## Run it

```sh
cd ~/chess-repertoire
npm run dev
```

Then open http://localhost:5173.

## Using it

One page, three places: your openings on the left, the board in the middle, the lines and the moves you could play on the right. It opens where you left off.

- **Try, then add.** Play a move on the board (click or drag), or click one in the table. It's *in hand*: drawn dashed, not saved. Press **↵** or the orange key to put it in; the key always says what it will add. **Esc** puts it back. **R** swaps your own move for the one in hand.
- **Openings** (left): under each repertoire (white or black dot), with how many moves are due. Click one to see only its lines; click the repertoire to see everything. *New opening* starts one from the position on the board or from the start, makes a new repertoire, or imports a PGN. The ⋯ on the open one changes where it starts, or removes it (its moves stay in the repertoire). Click the title above the board to rename.
- **Lines** (right): every line of the opening, side lines under their main line. Click a move to go there. Type a name in front of a line, or press **S** on any move to start a named line there. Type a note under the current move. Both save themselves.
- **The keys under the board** act on the current move: a mark (?!, ?, ??), its arrow colour, a name, the main line. **⌫** deletes it and everything after it.
- **Undo:** **⌘Z** takes back anything (until you close the page). Deleting never asks first.
- **The moves table:** how often each move was played, how those games ended (white, draw, black), how many games, and the engine's score. A green dot is your main move, a blue one a side line, an orange ring a common reply you have nothing against yet. *Masters* works with no setup; *Lichess* needs a free personal token from your Lichess account (no permissions needed), stored only in this browser. The engine is Stockfish, running in your browser.
- **Train** (T) happens on the same page.
  - **Review** (spaced repetition) is the main way to study. The opponent is steered towards your moves that are due. New moves are shown with an arrow the first time, up to 10 per session.
  - **H** outlines the piece to move (the move then comes back a little sooner); **Space** shows the answer (it comes back soon, like a wrong move).
  - **Practice** plays random lines and doesn't change your schedule.
  - It trains the open opening; click another to train that. **D** trains from the position on the board.
  - Scheduling uses FSRS, the algorithm in modern Anki.
- **Import a PGN:** a Lichess study export works well. Side lines and comments come along; comments never overwrite your own notes. Importing the same file twice is harmless.
- **Search:** ⌘K (Ctrl+K on Windows) or / finds openings, lines, notes and repertoires, and runs any command.
- **Settings** (the gear): dark or light, and backups. Data lives in this browser only; an amber dot shows when the last backup is over a week old. It can also ask the browser to keep your data permanently.

### Keys

| Key | Does |
| --- | --- |
| ↵ / R / Esc | Add, replace with, or put back the moves in hand |
| ← → | Back and forward |
| ↑ ↓ | Line above, line below |
| Home / End | Start of the opening, end of the line |
| 1 – 8 | Try a move from the table |
| N / S / M / L | Note, name the line, mark, main line |
| ⌫ / ⌘Z | Delete, undo |
| F / E / G | Flip the board, engine, Masters or Lichess games |
| T / D | Train the opening, train from this position |
| H / Space / ↵ / Esc | Training: hint, show, next line, stop |
| ⌘K or / , ? | Search, all the keys |

## Development

The Stockfish files are copied from `node_modules/stockfish` into `public/engine/` automatically before `npm run dev` and `npm run build` (see `scripts/copy-engine.mjs`). Stockfish is GPL-3.0 licensed: fine for personal use, but keep that in mind if you ever publish the code.


- `npm test`: unit tests (Vitest)
- `npm run build`: type-check and production build
- `src/pages/Workspace.tsx` is the page: what's on the board, what's in hand, and every key. Its parts are in `src/components/` (`Openings`, `Board`, `Sheet`, `MovesTable`, `SettingsMenu`, `CommandPalette`); routes and dialogs are in `src/App.tsx`.
- Logic is in `src/lib/`: `lines.ts` (an opening as lines, moves in hand), `table.ts` (games and engine in one table), `undo.ts`, `useTrainer.ts` (training), `review.ts` and `srs.ts` (what's due), `pgn.ts`, `db.ts` (saving).
- Saved positions from before the one-page version (`Folder.shortcuts`) show as line names. New names are kept on the move itself (`MoveEdge.name`). Both are in backups.
- Colours are named once per mode at the top of `src/index.css`. Orange means "this puts it in" or "this is where it goes".
