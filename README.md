# Opening Repertoire

A personal chess opening trainer. Build your White and Black repertoires on a board, then drill them: the app plays your opponent's moves, and you have to find yours.

## Run it

```sh
cd ~/chess-repertoire
npm run dev
```

Then open http://localhost:5173.

## Using it

There is no home page: the app opens where you left off. A thin bar on the left (a top bar and tab bar on phones) holds everything else.

- **Repertoires:** the circle at the top left (white or black, for your side) lists your repertoires with what's due, and lets you add, rename, delete or import into one. The first time, the Build page asks you to name your first repertoire.
- **Build:** play moves on the board (click or drag) to add them. The column shows the current line, then your move or their replies at this position. Click a move to go there; hover it to make it the main line (★) or delete it.
  - Type a note under the board's last move. It saves itself.
  - The ⋯ next to the note sets a mark (?!, ?, ??), the arrow colour, the main line, or deletes the move and everything after it.
  - Deleting never asks first. An **Undo** message appears instead.
- **Tools** at the foot of the column, one at a time:
  - **Explorer** (X): how often each move was played and how those games ended, plus the opening name, which becomes the page title. Click a row to add that move. *Masters* works with no setup; *Lichess* needs a free personal token from your Lichess account (no permissions needed). The token is stored only in this browser.
  - **Engine** (E): Stockfish, running in your browser. Shows the 3 best lines, an evaluation line beside the board and an arrow for the best move. Click **+ move** to add it.
  - **Positions** (P): folders of saved positions (e.g. Caro-Kann → Advance). Jump to them, or train just that part.
- **Import PGN:** ⌘K → Import PGN, or from the repertoire menu. A Lichess study export works well. Side lines and comments come along; comments never overwrite your own notes. Importing the same file twice is harmless.
- **Train:** a dark, full-screen focus mode.
  - **Review** (spaced repetition) is the main way to study. Lines are played from the start, and the opponent is steered towards your moves that are due. New moves are shown with an arrow the first time, up to 10 per session.
  - **H** outlines the piece to move (the move then comes back a little sooner); **Space** shows the answer (it comes back soon, like a wrong move).
  - **Practice** plays random lines and doesn't change your schedule.
  - The menu next to Start picks what to train: all lines, a folder, one saved position, or the position you were looking at (press **D** on Build).
  - Scheduling uses FSRS, the algorithm in modern Anki.
- **Search and commands:** ⌘K (Ctrl+K on Windows) or / finds saved positions, notes and repertoires across everything, and runs any command. **?** lists the keyboard shortcuts.
- **Backup:** data lives in this browser only. The gear menu exports and restores backups (with your review history) and shows an amber dot when it's been over a week. It can also ask the browser to keep your data permanently.

## Development

The Stockfish files are copied from `node_modules/stockfish` into `public/engine/` automatically before `npm run dev` and `npm run build` (see `scripts/copy-engine.mjs`). Stockfish is GPL-3.0 licensed: fine for personal use, but keep that in mind if you ever publish the code.


- `npm test`: unit tests (Vitest)
- `npm run build`: type-check and production build
- Core logic is in `src/lib/` (`chess.ts`, `tree.ts`, `drill.ts`, `review.ts`, `srs.ts`, `pgn.ts`, `db.ts`); pages (`Builder.tsx`, `Train.tsx`) are in `src/pages/`, and the app shell (routes, ⌘K, dialogs) is in `src/App.tsx`.
