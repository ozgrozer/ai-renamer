const { readTimeLeft } = require('./format-time')

const barWidth = 24
// Clears the line the cursor is on
const clearLine = '\r\x1b[2K'

// The bar as one line, like "████████░░░░ 45% | 9/20 files | about 1m left",
// cut to the width of the terminal so it never wraps
const renderBar = ({ done, total, columns, startedAt }) => {
  const ratio = total ? Math.min(done / total, 1) : 0
  const filled = Math.round(barWidth * ratio)
  const bar = `${'█'.repeat(filled)}${'░'.repeat(barWidth - filled)}`
  const left = readTimeLeft({ done, total, startedAt })
  const parts = [
    `${bar} ${Math.floor(ratio * 100)}%`,
    `${done}/${total} files`,
    left
  ]
  return parts
    .filter(Boolean)
    .join(' | ')
    .slice(0, Math.max((columns || 80) - 1, 10))
}

/*
  A progress bar on the last line of the terminal, for runs of more than
  one file. Every console.log of the run clears it, prints above it and
  draws it again, so the rename lines, --verbose answers and warnings
  scroll above the bar. It is redrawn every second for the time left.
  Returns null when the output is not a terminal, like a pipe or a file
*/
const createProgressBar = ({ total, startedAt, stream = process.stdout }) => {
  if (!stream.isTTY || total < 2) return null

  const log = console.log
  let done = 0
  let shown = false
  let paused = false

  const clear = () => {
    if (!shown) return
    stream.write(clearLine)
    shown = false
  }
  const draw = () => {
    if (paused) return
    const line = renderBar({ done, total, startedAt, columns: stream.columns })
    stream.write(`${clearLine}${line}`)
    shown = true
  }

  console.log = (...args) => {
    clear()
    log(...args)
    draw()
  }
  const timer = setInterval(draw, 1000)
  timer.unref()
  draw()

  return {
    // One more file is done
    tick: () => {
      done += 1
      draw()
    },
    // Hidden while --confirm asks a question
    pause: () => {
      clear()
      paused = true
    },
    resume: () => {
      paused = false
      draw()
    },
    stop: () => {
      clearInterval(timer)
      clear()
      paused = true
      console.log = log
    }
  }
}

module.exports = { renderBar, createProgressBar }
