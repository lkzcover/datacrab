const { randomUUID } = require('node:crypto')
const { driver } = require('./drivers')

const key = 'datacrab.profiles.v1'

async function load(secrets) {
  return JSON.parse(await secrets.get(key) || '[]')
}

function publicProfile({ id, name, driver, host, port, database, user, tls }) {
  return { id, name, driver, host, port, database, user, tls }
}

function parse(input, previous) {
  driver(input.driver)
  const field = (key, optional = false) => {
    const value = optional && input[key] === undefined ? '' : input[key]
    if (typeof value !== 'string' || (!optional && !value.trim()) || /[\x00-\x1f]/.test(value)) {
      throw new Error('Enter a valid ' + key + '.')
    }
    return value.trim()
  }
  const port = Number(input.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a port between 1 and 65535.')
  if (!['verify', 'trust', 'off'].includes(input.tls)) throw new Error('Choose a TLS mode.')
  const profile = {
    id: previous?.id || randomUUID(), driver: input.driver, name: field('name'),
    host: field('host'), port, database: field('database', true),
    user: field('user'), tls: input.tls
  }
  if (/[\s/@\\]/.test(profile.host)) throw new Error('Enter a host name or IP address without a URL or path.')
  if (typeof input.password !== 'string') throw new Error('Invalid password.')
  if (!input.password && previous?.password && !input.clearPassword) {
    if (['host', 'port', 'user', 'database', 'driver', 'tls'].some(k => previous[k] !== profile[k])) {
      throw new Error('Connection details changed. Re-enter the password or select “No password”.')
    }
    profile.password = previous.password
  } else profile.password = input.clearPassword ? '' : input.password
  return profile
}

async function store(secrets, profile, previous) {
  const list = await load(secrets)
  if (previous && list.find(p => p.id === previous.id)?.revision !== previous.revision) {
    throw new Error('This connection changed in another window. Refresh and try again.')
  }
  if (profile) {
    profile.revision = randomUUID()
    if (previous) list[list.findIndex(p => p.id === previous.id)] = profile
    else list.push(profile)
  } else list.splice(list.findIndex(p => p.id === previous.id), 1)
  await secrets.store(key, JSON.stringify(list))
}

module.exports = { load, publicProfile, parse, store }
