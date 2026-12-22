/** Erreur applicative avec code HTTP et code stable (renvoyé au format { error: { code, message } }). */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string): HttpError => new HttpError(404, 'not_found', `${what} introuvable`);
export const badRequest = (message: string): HttpError => new HttpError(400, 'bad_request', message);
