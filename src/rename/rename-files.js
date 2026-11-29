const renameOne = require('./rename-one')
const { readTimeLeft } = require('./format-time')
const { printSummary, createSession } = require('./create-session')

/*
  Renames the files one by one and shows each one with its number, the
  time it took and the time left. Every rename goes into the log of the
  run so --undo can put the old names back
*/
const renameFiles = async ({ run, files, naming, settings, canReadImages }) => {
  const session = createSession({ run, naming, settings, canReadImages })
  const total = files.length

  try {
    for (const [index, file] of files.entries()) {
      const { quit, fatal } = await renameOne({
        file,
        session,
        step: `[${index + 1}/${total}]`,
        timeLeft: () =>
          readTimeLeft({ total, done: index + 1, startedAt: session.startedAt })
      })

      if (quit) break
      if (fatal) {
        console.log('🔴 Stopped, the other files would fail the same way')
        break
      }
    }
  } finally {
    session.confirm?.close()
  }

  printSummary({ session })
  if (session.counts.failed) process.exitCode = 1
}

module.exports = renameFiles
