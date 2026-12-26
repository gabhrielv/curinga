import { server } from '../net/server'
import { localFetch, localSocket } from './transport'

/** From here on the server is the one in the worker. */
server.fetch = localFetch
server.socket = localSocket
