import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { GeminiError } from '../gemini/gemini.service';
import { RuntimeError } from './agent-runtime.service';

/** Maps runtime and Gemini errors to safe JSON responses. */
@Catch(RuntimeError, GeminiError)
export class RuntimeErrorFilter implements ExceptionFilter {
  catch(exception: RuntimeError | GeminiError, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;
    const status = exception instanceof RuntimeError ? exception.status : exception.status && exception.status < 500 ? 502 : 503;
    res.status(status).json({ statusCode: status, code: exception.code, message: exception.message });
  }
}
