import { randomBytes } from 'node:crypto'

const TOKEN = randomBytes(16).toString('hex')

export function getToken(): string {
  return TOKEN
}

export function checkToken(req: Request): boolean {
  return req.headers.get('X-Sender') === TOKEN
}
