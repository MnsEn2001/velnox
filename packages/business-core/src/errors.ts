/** รหัสข้อผิดพลาดกลางของ Velnox ใช้ร่วมกันทั้ง API, gateway และ Worker */
export type ErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "IDEMPOTENCY_MISMATCH"
  | "RATE_LIMITED"
  | "DEPENDENCY_UNAVAILABLE"
  | "INVALID_TRANSITION"
  | "INSUFFICIENT_STOCK"
  | "QUOTE_EXPIRED"
  | "UNBALANCED_JOURNAL"
  | "INVARIANT_VIOLATION";

const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_MISMATCH: 409,
  RATE_LIMITED: 429,
  DEPENDENCY_UNAVAILABLE: 503,
  INVALID_TRANSITION: 409,
  INSUFFICIENT_STOCK: 409,
  QUOTE_EXPIRED: 409,
  UNBALANCED_JOURNAL: 500,
  INVARIANT_VIOLATION: 500,
};

export class VelnoxError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly fieldErrors: ReadonlyArray<{ field: string; message: string }>;

  constructor(
    code: ErrorCode,
    message: string,
    fieldErrors: ReadonlyArray<{ field: string; message: string }> = [],
  ) {
    super(message);
    this.name = "VelnoxError";
    this.code = code;
    this.httpStatus = HTTP_STATUS[code];
    this.fieldErrors = fieldErrors;
  }
}

export function httpStatusFor(code: ErrorCode): number {
  return HTTP_STATUS[code];
}
