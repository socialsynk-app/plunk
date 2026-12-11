import type {infer as ZodInfer, ZodSchema} from 'zod';

import {API_URI} from './constants';

interface Json {
  [x: string]: string | number | boolean | Date | Json | JsonArray;
}

type JsonArray = (string | number | boolean | Date | Json | JsonArray)[];

interface TypedSchema extends ZodSchema {
  _type: unknown;
}

interface ApiErrorObject {
  message?: string;
  code?: string;
  [key: string]: unknown;
}

interface ApiResponse {
  message?: string;
  error?: string | ApiErrorObject;

  [key: string]: unknown;
}

function isEmailVerificationRequired(res: ApiResponse): boolean {
  return typeof res.error === 'object' && res.error !== null && res.error.code === 'EMAIL_VERIFICATION_REQUIRED';
}

function apiErrorCode(res: ApiResponse): string | undefined {
  return typeof res.error === 'object' && res.error !== null ? res.error.code : undefined;
}

function apiErrorMessage(res: ApiResponse): string {
  if (typeof res.error === 'string' && res.error.trim().length > 0) {
    return res.error;
  }
  if (typeof res.error === 'object' && res.error !== null && typeof res.error.message === 'string') {
    const message = res.error.message.trim();
    if (message.length > 0) {
      return message;
    }
  }
  if (typeof res.message === 'string' && res.message.trim().length > 0) {
    return res.message;
  }
  return 'Something went wrong!';
}

/** A failed API call. `code` is the API's error code (e.g. STEP_UP_REQUIRED), when it sent one. */
export class ApiError extends Error {
  public constructor(
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class network {
  public static async fetch<T, Schema extends TypedSchema | void = void>(
    method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'PATCH',
    path: string,
    body?: Schema extends TypedSchema ? ZodInfer<Schema> : never,
  ): Promise<T> {
    const url = path.startsWith('http') ? path : API_URI + path;

    const activeProjectId = typeof window !== 'undefined' ? localStorage.getItem('activeProjectId') : null;

    const headers: Record<string, string> = {};
    if (body) {
      headers['Content-Type'] = 'application/json';
    }
    if (activeProjectId) {
      headers['X-Project-Id'] = activeProjectId;
    }

    const response = await fetch(url, {
      method,
      body: body && JSON.stringify(body),
      headers,
      credentials: 'include',
    });

    // Handle 204 No Content responses (no body to parse)
    if (response.status === 204) {
      return {} as T;
    }

    const res = (await response.json()) as ApiResponse;

    if (response.status >= 400) {
      if (isEmailVerificationRequired(res)) {
        if (typeof window !== 'undefined' && !window.location.href.includes('/auth/verify-email')) {
          window.location.href = '/auth/verify-email';
        }
        const message =
          typeof res.error === 'object' && res.error !== null && res.error.message
            ? res.error.message
            : 'Please verify your email address to continue';
        throw new Error(message);
      }

      throw new ApiError(apiErrorMessage(res), apiErrorCode(res));
    }

    return res as T;
  }

  /**
   * Upload file using FormData (multipart/form-data)
   * Used for file uploads where Content-Type must be set by browser
   */
  public static async upload<T>(method: 'POST' | 'PUT' | 'PATCH', path: string, formData: FormData): Promise<T> {
    const url = path.startsWith('http') ? path : API_URI + path;

    const activeProjectId = typeof window !== 'undefined' ? localStorage.getItem('activeProjectId') : null;

    const headers: Record<string, string> = {};
    // DO NOT set Content-Type - browser will set it automatically with boundary
    if (activeProjectId) {
      headers['X-Project-Id'] = activeProjectId;
    }

    const response = await fetch(url, {
      method,
      body: formData,
      headers,
      credentials: 'include',
    });

    const res = (await response.json()) as ApiResponse;

    if (response.status >= 400) {
      if (isEmailVerificationRequired(res)) {
        if (typeof window !== 'undefined') {
          window.location.href = '/auth/verify-email';
        }
        const message =
          typeof res.error === 'object' && res.error !== null && res.error.message
            ? res.error.message
            : 'Please verify your email address to continue';
        throw new Error(message);
      }

      throw new ApiError(apiErrorMessage(res), apiErrorCode(res));
    }

    return res as T;
  }
}
