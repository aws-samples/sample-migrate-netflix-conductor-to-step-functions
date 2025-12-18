/**
 * Security utilities for input sanitization and validation
 */

import { MediaFile } from '../types/workflow';

export const sanitizeForLogging = (input: unknown): string => {
  if (typeof input === 'string') {
    return input.replace(/[\r\n\t]/g, ' ').substring(0, 1000);
  }
  
  try {
    // Handle circular references and errors
    const stringified = JSON.stringify(input, (key, value) => {
      // Skip circular references
      if (value instanceof Error) {
        return { message: value.message, name: value.name, stack: value.stack };
      }
      // Skip functions and symbols
      if (typeof value === 'function' || typeof value === 'symbol') {
        return undefined;
      }
      return value;
    });
    return stringified.replace(/[\r\n\t]/g, ' ').substring(0, 1000);
  } catch (error) {
    // Fallback for objects that can't be stringified
    return String(input).replace(/[\r\n\t]/g, ' ').substring(0, 1000);
  }
};

export const escapeHtml = (unsafe: string): string => {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

export const safeJsonParse = <T>(jsonString: string): T | null => {
  try {
    return JSON.parse(jsonString) as T;
  } catch (error) {
    console.error('JSON parse error:', sanitizeForLogging(error));
    return null;
  }
};
export const validateMediaFile = (data: unknown): MediaFile | null => {
  if (!data || typeof data !== 'object') return null;
  
  const file = data as Record<string, unknown>;
  
  if (typeof file.bucket !== 'string' ||
      typeof file.key !== 'string') {
    return null;
  }
  
  // Set defaults for optional fields
  return {
    bucket: file.bucket as string,
    key: file.key as string,
    size: typeof file.size === 'number' ? file.size : 0,
    contentType: typeof file.contentType === 'string' ? file.contentType : 'application/octet-stream',
    etag: typeof file.etag === 'string' ? file.etag : ''
  } as MediaFile;
};