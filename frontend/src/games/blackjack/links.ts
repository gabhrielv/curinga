/** Room tokens are 32 random bytes in base64url (43 characters), exactly as the server makes them. */
const ROOM_TOKEN = /^[A-Za-z0-9_-]{43}$/
const REPLAY_PATH = /^\/replay\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Anything else in /r/:token (e.g. "..") is refused before it reaches the socket. */
export const isRoomToken = (value: string): boolean => ROOM_TOKEN.test(value)

/** The client navigates only to replay paths of this site, whatever the server sent. */
export const isReplayPath = (value: string): boolean => REPLAY_PATH.test(value)
