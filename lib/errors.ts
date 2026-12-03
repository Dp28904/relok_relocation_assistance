// lib/errors.ts
// Typed application errors. Throw these from actions, services and
// repositories; lib/server/action.ts turns them into { success: false, error, code }.

export type ErrorCode =
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL'

export class AppError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode = 'INTERNAL',
    public readonly statusCode = 500
  ) {
    super(message)
    this.name = new.target.name
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 'VALIDATION', 400)
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Please sign in to continue.') {
    super(message, 'UNAUTHORIZED', 401)
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You don't have permission to do that.") {
    super(message, 'FORBIDDEN', 403)
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found.') {
    super(message, 'NOT_FOUND', 404)
  }
}

export class ConflictError extends AppError {
  constructor(message = 'This already exists.') {
    super(message, 'CONFLICT', 409)
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many attempts. Please try again later.', public readonly retryAfterSeconds = 60) {
    super(message, 'RATE_LIMITED', 429)
  }
}
