/**
 * Canonical privacy-safe error class and mapper for V3 Cross-Launch Search endpoints.
 *
 * Security invariant: Error messages and `details` MUST NEVER reflect raw user query text,
 * attribute keys/values, tokens, cursors, or raw upstream ReportPortal error bodies.
 */
import type {
  ConsistencyStatus,
  SearchErrorCode,
  SearchErrorResponseDto,
} from '../../../prototype/src/domain/searchTypes';
import { RpUpstreamError } from '../rpClient';

export interface SearchErrorOptions {
  fields?: string[];
  retryable?: boolean;
  retryAfterSeconds?: number;
  consistencyStatus?: ConsistencyStatus;
  details?: Record<string, string | number | boolean | null>;
  canOptInBoundedFallback?: boolean;
  boundedFallbackMaxLaunches?: 18;
}

export class SearchHttpError extends Error {
  public readonly errorCode: SearchErrorCode;
  public readonly httpStatus: number;
  public readonly fields: string[];
  public readonly retryable: boolean;
  public readonly retryAfterSeconds?: number;
  public readonly consistencyStatus?: ConsistencyStatus;
  public readonly details?: Record<string, string | number | boolean | null>;
  public readonly canOptInBoundedFallback?: boolean;
  public readonly boundedFallbackMaxLaunches?: 18;

  constructor(
    httpStatus: number,
    errorCode: SearchErrorCode,
    message: string,
    opts: SearchErrorOptions = {},
  ) {
    super(message);
    this.name = 'SearchHttpError';
    this.httpStatus = httpStatus;
    this.errorCode = errorCode;
    this.fields = opts.fields ?? [];
    this.retryable = opts.retryable ?? false;
    this.retryAfterSeconds = opts.retryAfterSeconds;
    this.consistencyStatus = opts.consistencyStatus;
    this.details = opts.details;
    this.canOptInBoundedFallback = opts.canOptInBoundedFallback;
    this.boundedFallbackMaxLaunches = opts.boundedFallbackMaxLaunches;
  }
}

export function searchError(
  httpStatus: number,
  errorCode: SearchErrorCode,
  message: string,
  opts: SearchErrorOptions = {},
): SearchHttpError {
  return new SearchHttpError(httpStatus, errorCode, message, opts);
}

export function toSearchErrorBody(err: SearchHttpError): SearchErrorResponseDto {
  const body: SearchErrorResponseDto = {
    schemaVersion: '3.0',
    error: err.errorCode,
    httpStatus: err.httpStatus,
    message: err.message,
    fields: err.fields,
    retryable: err.retryable,
  };
  if (err.retryAfterSeconds !== undefined) body.retryAfterSeconds = err.retryAfterSeconds;
  if (err.consistencyStatus !== undefined) body.consistencyStatus = err.consistencyStatus;
  if (err.details !== undefined) body.details = err.details;
  if (err.canOptInBoundedFallback !== undefined) {
    body.canOptInBoundedFallback = err.canOptInBoundedFallback;
  }
  if (err.boundedFallbackMaxLaunches !== undefined) {
    body.boundedFallbackMaxLaunches = err.boundedFallbackMaxLaunches;
  }
  return body;
}

export function isAbortedError(err: unknown): boolean {
  return err instanceof RpUpstreamError && err.code === 'aborted';
}

export function mapUpstreamErrorToSearchError(
  err: unknown,
  deadlineMs: number,
  forbiddenCode: 'project_forbidden' | 'item_forbidden' | 'forbidden' = 'forbidden',
): SearchHttpError {
  if (err instanceof SearchHttpError) return err;
  if (err instanceof RpUpstreamError) {
    if (err.code === 'unauthorized') {
      return searchError(401, 'unauthorized', 'Valid ReportPortal session token required.');
    }
    if (err.code === 'forbidden') {
      if (forbiddenCode === 'project_forbidden') {
        return searchError(403, 'project_forbidden', 'Viewer is not authorized to access this project.', {
          fields: ['project'],
        });
      }
      if (forbiddenCode === 'item_forbidden') {
        return searchError(403, 'item_forbidden', 'You do not have permission to view evidence for this execution.', {
          fields: ['itemId', 'launchId'],
        });
      }
      return searchError(403, 'forbidden', 'ReportPortal denied access to this resource.');
    }
    if (err.code === 'timeout') {
      return searchError(
        504,
        'upstream_timeout',
        'The search exceeded the time limit. Narrow the date window, launch tags, or scenario text and try again.',
        { retryable: true, details: { deadlineMs } },
      );
    }
    if (err.code === 'http' && err.httpStatus === 400) {
      return searchError(
        502,
        'upstream_unavailable',
        'ReportPortal upstream service rejected the query. Please narrow your criteria or try again shortly.',
        { retryable: false },
      );
    }
    return searchError(
      502,
      'upstream_unavailable',
      'ReportPortal upstream service could not complete the request. Please try again shortly.',
      { retryable: true },
    );
  }
  return searchError(500, 'internal_error', 'Cross-launch search service error.');
}
