export const MAX_BODY_BYTES = 256 * 1024

export function webServerOf(ctx) {
  return serviceOf(ctx, 'webServer')
}

export function withWebServices(ctx, callback) {
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection', 'connection.authentication', 'webServer'], (scope) => {
      callback(scope)
    })
    return
  }
  const server = webServerOf(ctx)
  if (server !== undefined) callback(ctx)
}

export function ownerRejection(ctx, request) {
  const connection = serviceOf(ctx, 'connection')
  if (connection === undefined) return { status: 500, error: 'connection-unavailable' }
  const admission = connection.admit(request)
  if ('rejection' in admission) {
    return { status: admission.rejection, error: admission.rejection === 401 ? 'unauthorized' : 'forbidden' }
  }
  if (admission.peer.principal.kind !== 'owner') return { status: 403, error: 'forbidden' }
  return undefined
}

function serviceOf(ctx, name) {
  if (typeof ctx.get === 'function') {
    try {
      const service = ctx.get(name)
      if (service !== undefined) return service
    } catch {
    }
  }
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}

export function isJsonRequest(request) {
  const value = request.headers['content-type']
  const header = Array.isArray(value) ? value[0] : value
  return typeof header === 'string'
    && header.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

export function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      request.resume?.()
      reject(error)
    }
    request.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(new Error('body-too-large'))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (settled) return
      settled = true
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', fail)
    request.on('aborted', () => fail(new Error('request-aborted')))
    request.on('close', () => fail(new Error('request-closed')))
  })
}

export function openStream(response) {
  if (response.headersSent === true) return
  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    'x-accel-buffering': 'no',
  })
  response.flushHeaders?.()
}

export function sendEvent(response, event) {
  if (response.writableEnded || response.destroyed) return
  response.write(`data: ${JSON.stringify(event)}\n\n`)
}

export function closeStream(response) {
  if (response.writableEnded || response.destroyed || response.headersSent !== true) return
  response.end()
}

export function respondJson(response, status, payload) {
  if (response.writableEnded || response.headersSent === true || response.destroyed) return
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(payload))
}

export function watchDisconnect(response) {
  const controller = new AbortController()
  response.on('close', () => {
    if (!response.writableEnded) controller.abort(new Error('client-closed'))
  })
  return controller
}

export function joinSignals(signals) {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals)
  const controller = new AbortController()
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason)
      break
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
  }
  return controller.signal
}

export function timedSignal(signal, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const abort = () => {
    if (!controller.signal.aborted) controller.abort(signal.reason)
  }
  if (signal.aborted) abort()
  else signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    if (!controller.signal.aborted) controller.abort(new Error('timeout'))
  }, timeoutMs)
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose() {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    },
  }
}

export function describeError(error) {
  const message = error instanceof Error ? error.message : String(error)
  return message.length > 120 ? `${message.slice(0, 120)}…` : message
}

export function shortReason(text) {
  return text.length > 200 ? `${text.slice(0, 200)}…` : text
}
