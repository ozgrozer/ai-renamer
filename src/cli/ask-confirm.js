const readline = require('readline')

const answers = {
  n: 'no',
  y: 'yes',
  a: 'all',
  no: 'no',
  '': 'yes',
  q: 'quit',
  yes: 'yes',
  all: 'all',
  quit: 'quit'
}

/*
  Asks before each rename for --confirm: yes (the default), no, all (yes
  to this and every rename after it) or quit. Lines that come before a
  question are kept, so answers can be piped in. Ctrl+C stops the run.
  The tests give their own input and output
*/
const createConfirm = ({
  input = process.stdin,
  output = process.stdout
} = {}) => {
  const rl = readline.createInterface({
    input,
    output,
    terminal: Boolean(input.isTTY)
  })
  const lines = []
  let waiting = null
  let closed = false

  rl.on('line', line => {
    if (!waiting) return lines.push(line)
    const resolve = waiting
    waiting = null
    resolve(line)
  })
  rl.on('close', () => {
    closed = true
    waiting?.(null)
    waiting = null
  })
  // Watch mode stops on its own SIGINT handler, a run stops here
  rl.on('SIGINT', () => {
    if (process.listenerCount('SIGINT')) return process.emit('SIGINT')
    rl.close()
    process.exit(130)
  })

  // The next line, or null when the input is closed
  const readLine = () => {
    if (lines.length) return Promise.resolve(lines.shift())
    if (closed) return Promise.resolve(null)
    return new Promise(resolve => (waiting = resolve))
  }

  const ask = async ({ question }) => {
    while (true) {
      output.write(`${question} [Y]es, [n]o, [a]ll, [q]uit: `)
      const reply = await readLine()
      if (reply === null) {
        output.write('\n')
        return 'quit'
      }
      if (!input.isTTY) output.write(`${reply}\n`)

      const answer = answers[reply.trim().toLowerCase()]
      if (answer) return answer
    }
  }

  return { ask, close: () => rl.close() }
}

module.exports = createConfirm
