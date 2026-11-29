// Runs the CLI in a child process with its own home folder, so the saved
// settings and logs of the tests never touch the real ones
const os = require('os')
const path = require('path')
const fs = require('fs').promises
const { spawn } = require('child_process')

const cliPath = path.join(__dirname, '..', '..', 'src', 'index.js')

const makeTempFolder = ({ name }) =>
  fs.mkdtemp(path.join(os.tmpdir(), `ai-renamer-${name}-`))

// Only what the CLI needs, so the tests never read the real settings. The
// coverage folder of node --experimental-test-coverage is passed on, so the
// runs of the CLI count too
const readBaseEnv = ({ home }) => ({
  HOME: home,
  USERPROFILE: home,
  PATH: process.env.PATH,
  ...(process.env.NODE_V8_COVERAGE && {
    NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE
  })
})

// nodeArgs go to node before the CLI, like -r to load a file first
const runCli = ({ args, home, cwd, input, env = {}, nodeArgs = [] }) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, cliPath, ...args], {
      cwd: cwd || home,
      env: { ...readBaseEnv({ home }), ...env }
    })

    let output = ''
    child.stdout.on('data', chunk => (output += chunk))
    child.stderr.on('data', chunk => (output += chunk))
    child.on('error', reject)
    child.on('close', code => resolve({ code, output }))

    if (input !== undefined) child.stdin.write(input)
    child.stdin.end()
  })

/*
  Starts the CLI and keeps it running, for --watch and --confirm. waitFor
  resolves when the output matches, write types into the CLI, stop sends
  Ctrl+C and done waits for the CLI to end. Both resolve with the exit
  code and the output
*/
const startCli = ({ args, home, cwd, env = {} }) => {
  const child = spawn(process.execPath, [cliPath, ...args], {
    cwd: cwd || home,
    env: { ...readBaseEnv({ home }), ...env }
  })
  let output = ''
  const listeners = new Set()
  const onData = chunk => {
    output += chunk
    listeners.forEach(listener => listener())
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  const closed = new Promise(resolve =>
    child.on('close', code => resolve({ code, output }))
  )

  const waitFor = ({ pattern, timeout = 20000 }) =>
    new Promise((resolve, reject) => {
      const check = () => {
        if (!pattern.test(output)) return
        listeners.delete(check)
        clearTimeout(timer)
        resolve(output)
      }
      const timer = setTimeout(() => {
        listeners.delete(check)
        reject(
          new Error(`Timed out waiting for ${pattern}, output:\n${output}`)
        )
      }, timeout)
      listeners.add(check)
      check()
    })

  const stop = () => {
    child.kill('SIGINT')
    return closed
  }

  const write = ({ text }) => child.stdin.write(text)

  return {
    stop,
    write,
    waitFor,
    done: () => closed,
    getOutput: () => output
  }
}

module.exports = { runCli, startCli, makeTempFolder }
