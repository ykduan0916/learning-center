// Pure error type: importing validation/content code must not initialize a DB pool.
export class ProfileError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
