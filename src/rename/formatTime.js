// A time like 45s, 3m 20s or 2h 5m
const formatDuration = ({ ms }) => {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`

  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

// How long one file took, like 2.4s
const formatSeconds = ({ ms }) => `${(ms / 1000).toFixed(1)}s`

// The time the files left will take, from the average time of the files done
const readTimeLeft = ({ done, total, startedAt }) => {
  const left = total - done
  if (!done || !left) return ''
  const ms = ((Date.now() - startedAt) / done) * left
  return ms < 1000 ? '' : `about ${formatDuration({ ms })} left`
}

module.exports = { readTimeLeft, formatSeconds, formatDuration }
