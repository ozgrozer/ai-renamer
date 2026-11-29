const renameOne = require('./rename-one')
const { readTimeLeft } = require('./format-time')
const { createProgressBar } = require('./progress-bar')
const { printSummary, createSession } = require('./create-session')

/*
  Renames the files one by one and shows each one with its number and the
  time it took. In a terminal a progress bar under them shows how many are
  done and the time left, else each line shows the time left. Every rename
  goes into the log of the run so --undo can put the old names back
*/
const renameFiles = async ({ run, files, naming, settings, canReadImages }) => {
  const session = createSession({ run, naming, settings, canReadImages })
  const total = files.length
  const { startedAt } = session
  session.progress = createProgressBar({ total, startedAt })

  try {
    for (const [index, file] of files.entries()) {
      const { quit, fatal } = await renameOne({
        file,
        session,
        step: `[${index + 1}/${total}]`,
        timeLeft: session.progress
          ? null
          : () => readTimeLeft({ total, startedAt, done: index + 1 })
      })
      session.progress?.tick()

      if (quit) break
      if (fatal) {
        console.log('🔴 Stopped, the other files would fail the same way')
        break
      }
    }
  } finally {
    session.progress?.stop()
    session.confirm?.close()
  }

  printSummary({ session })
  if (session.counts.failed) process.exitCode = 1
}

module.exports = renameFiles
