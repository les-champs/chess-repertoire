/** What ⌘Z takes back, newest last. Each step can also be taken back on its own (the Undo in a message). */
interface Step {
  run: () => unknown
}

const MAX_STEPS = 100
let steps: Step[] = []

/** Remember how to take something back. Returns a function that does it now. */
export function pushUndo(run: () => unknown): () => Promise<void> {
  const step: Step = { run }
  steps = [...steps, step].slice(-MAX_STEPS)
  return async () => {
    if (!steps.includes(step)) return
    steps = steps.filter((s) => s !== step)
    await step.run()
  }
}

export async function undoLast(): Promise<boolean> {
  const step = steps.at(-1)
  if (!step) return false
  steps = steps.slice(0, -1)
  await step.run()
  return true
}

/** After restoring a backup nothing before it can be taken back. */
export function clearUndo() {
  steps = []
}
