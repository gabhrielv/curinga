/** Room tokens are 32 random bytes in base64url (43 characters), exactly as the server makes them. */
const ROOM_TOKEN = /^[A-Za-z0-9_-]{43}$/

/** Anything else in /r/:token (e.g. "..") is refused before it reaches the socket. */
export const isRoomToken = (value: string): boolean => ROOM_TOKEN.test(value)
