export class ApiError extends Error {
  constructor(status, code, message, field, options) {
    super(message, options);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}
