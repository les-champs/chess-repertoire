// Copies the Stockfish engine (lite, single-threaded build) from node_modules into
// public/engine so the app can load it as a Web Worker. Runs automatically before
// `npm run dev` and `npm run build`.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const bin = join('node_modules', 'stockfish', 'bin')
const js = readdirSync(bin).find((f) => /^stockfish-[\d.]+-lite-single\.js$/.test(f))
if (!js) throw new Error(`No lite single-threaded Stockfish build found in ${bin}`)

const out = join('public', 'engine')
mkdirSync(out, { recursive: true })
// The script looks for a .wasm file with its own name, so keep the names paired.
copyFileSync(join(bin, js), join(out, 'stockfish.js'))
copyFileSync(join(bin, js.replace(/\.js$/, '.wasm')), join(out, 'stockfish.wasm'))
console.log(`Copied ${js} to ${out}/stockfish.js (+ .wasm)`)
