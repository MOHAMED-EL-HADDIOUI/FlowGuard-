/**
 * Pagination utilities for cursor-based pagination
 */

export interface PaginationParams {
  cursor?: string;
  limit?: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
    limit: number;
  };
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

/**
 * Parse pagination parameters from query string
 */
export function parsePaginationParams(query: any): { cursor: string | null; limit: number } {
  const limit = Math.min(
    Math.max(1, parseInt(query.limit) || DEFAULT_PAGE_SIZE),
    MAX_PAGE_SIZE
  );

  const cursor = query.cursor || null;

  return { cursor, limit };
}

/**
 * Encode cursor for pagination (base64 encoded timestamp + id)
 */
export function encodeCursor(timestamp: Date, id: string): string {
  const data = JSON.stringify({ t: timestamp.toISOString(), id });
  return Buffer.from(data).toString('base64url');
}

/**
 * Decode cursor from pagination
 */
export function decodeCursor(cursor: string): { timestamp: Date; id: string } | null {
  try {
    const data = Buffer.from(cursor, 'base64url').toString('utf-8');
    const parsed = JSON.parse(data);
    return {
      timestamp: new Date(parsed.t),
      id: parsed.id,
    };
  } catch {
    return null;
  }
}

/**
 * Build paginated response
 */
export function buildPaginatedResponse<T extends { id: string; created_at?: Date; last_seen_at?: Date }>(
  items: T[],
  limit: number,
  timestampField: 'created_at' | 'last_seen_at' = 'created_at'
): PaginatedResponse<T> {
  const hasMore = items.length > limit;
  const data = hasMore ? items.slice(0, limit) : items;

  let nextCursor: string | null = null;
  if (hasMore && data.length > 0) {
    const lastItem = data[data.length - 1];
    const timestamp = lastItem[timestampField];
    if (timestamp) {
      nextCursor = encodeCursor(timestamp, lastItem.id);
    }
  }

  return {
    data,
    pagination: {
      nextCursor,
      hasMore,
      limit,
    },
  };
}
