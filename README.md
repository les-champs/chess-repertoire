# Opening Repertoire

A personal chess opening trainer. Build your White and Black repertoires on a board, then drill them: the app plays your opponent's moves, and you have to find yours.

## Run it

```sh
cd ~/chess-repertoire
npm run dev
```

Then open http://localhost:5173.

## Using it

- **Build:** play moves on the board (click or drag) to add them. Click a move in the tree to jump there. Keys: ← back, → forward, Home goes to the start. Write notes on any move.
- **Import PGN:** in the builder, paste a PGN or pick a .pgn file (a Lichess study export works well). Side lines and comments come along. Comments become notes, but never overwrite notes you've written. Importing the same file twice is harmless.
- **Engine:** in the builder, **Engine** turns on Stockfish (it runs in your browser).
  - Shows an evaluation bar, the 3 best lines, and a blue arrow for the best move.
  - Click **+ move** to add the engine's move to your repertoire. ✓ means it's already there.
- **Explorer:** in the builder, **Explorer** shows how often each move was played and how those games ended, plus the opening name. Click a row to add that move.
  - *Masters* (strong players' games) works with no setup.
  - *Lichess* (games played on Lichess) needs a free personal token from your Lichess account (no permissions needed). The panel walks you through it. The token is stored only in this browser.
- **Review (spaced repetition):** the main way to study. Lines are played from the start, and the app steers the opponent towards your moves that are due.
  - New moves are shown with an arrow the first time, up to 10 new per session.
  - Right on the first try schedules a move further out. A wrong move, or "Show answer", brings it back soon.
  - Scheduling uses FSRS, the algorithm in modern Anki. The home page shows how many moves are due in each repertoire.
- **Practice:** random lines with no effect on the schedule. Good for a quick warm-up. Miss twice and the answer is drawn as an arrow.
- **Backup:** data lives in this browser only. Use **Export backup** on the home page now and then. Backups include your review history.

## Development

The Stockfish files are copied from `node_modules/stockfish` into `public/engine/` automatically before `npm run dev` and `npm run build` (see `scripts/copy-engine.mjs`). Stockfish is GPL-3.0 licensed: fine for personal use, but keep that in mind if you ever publish the code.


- `npm test`: unit tests (Vitest)
- `npm run build`: type-check and production build
- Core logic is in `src/lib/` (`chess.ts`, `tree.ts`, `drill.ts`, `review.ts`, `srs.ts`, `pgn.ts`, `db.ts`); pages are in `src/pages/`.
