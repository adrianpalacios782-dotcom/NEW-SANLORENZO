import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(req: Request, res: Response): void {
  const body: ApiErrorBody = {
    error: {
      code: 'NOT_FOUND',
      message: `Ruta no encontrada: ${req.method} ${req.originalUrl}`,
    },
  };
  res.status(404).json(body);
}

/**
 * Manejador uniforme de errores JSON (Express 5 captura promesas rechazadas).
 * Cubre ZodError, JSON malformado, errores CORS, HttpError y fallos internos 500.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) {
    return;
  }

  if (err instanceof ZodError) {
    const body: ApiErrorBody = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Los parámetros enviados no cumplen el esquema esperado.',
        details: err.flatten(),
      },
    };
    res.status(400).json(body);
    return;
  }

  if (err instanceof HttpError) {
    const body: ApiErrorBody = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (
    err instanceof SyntaxError &&
    typeof (err as SyntaxError & { status?: number }).status === 'number' &&
    (err as SyntaxError & { status?: number }).status === 400
  ) {
    const body: ApiErrorBody = {
      error: {
        code: 'INVALID_JSON',
        message: 'El cuerpo JSON está malformado.',
      },
    };
    res.status(400).json(body);
    return;
  }

  if (err instanceof Error && err.message === 'CORS_ORIGIN_DENIED') {
    const body: ApiErrorBody = {
      error: {
        code: 'CORS_DENIED',
        message: 'Origen no autorizado por política CORS.',
      },
    };
    res.status(403).json(body);
    return;
  }

  const body: ApiErrorBody = {
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Ocurrió un error interno procesando la solicitud.',
    },
  };
  res.status(500).json(body);
}
