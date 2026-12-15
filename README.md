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
- **Review (spaced repetition):** the main way to study. Lines are played from the start, and the app steers the opponent towards your moves that are due.
  - New moves are shown with an arrow the first time, up to 10 new per session.
  - Right on the first try schedules a move further out. A wrong move, or "Show answer", brings it back soon.
  - Scheduling uses FSRS, the algorithm in modern Anki. The home page shows how many moves are due in each repertoire.
- **Practice:** random lines with no effect on the schedule. Good for a quick warm-up. Miss twice and the answer is drawn as an arrow.
- **Backup:** data lives in this browser only. Use **Export backup** on the home page now and then. Backups include your review history.

## Development

- `npm test`: unit tests (Vitest)
- `npm run build`: type-check and production build
- Core logic is in `src/lib/` (`chess.ts`, `tree.ts`, `drill.ts`, `review.ts`, `srs.ts`, `pgn.ts`, `db.ts`); pages are in `src/pages/`.
