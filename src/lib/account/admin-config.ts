export const ADMIN_SPECIAL_IDENTIFIER = "admin";
const DEFAULT_ADMIN_EMAIL = "admin@learning-center.local";
const DEFAULT_ADMIN_PASSWORD = "admin12345678";
const DEFAULT_ADMIN_OWNER_EMAIL = "dwfwxc@gmail.com";

export function getAdminEmail(): string {
  return (process.env.LEARNING_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL)
    .trim()
    .toLowerCase();
}

export function hasConfiguredAdminPassword(): boolean {
  const configured = process.env.LEARNING_ADMIN_PASSWORD?.trim();
  return Boolean(configured && configured.length >= 12);
}

export function getAdminInitialPassword(): string {
  const configured = process.env.LEARNING_ADMIN_PASSWORD?.trim();
  if (configured && configured.length >= 12) return configured;
  return DEFAULT_ADMIN_PASSWORD;
}

export function getAdminPersonalOwnerEmail(): string {
  return (process.env.LEARNING_ADMIN_OWNER_EMAIL || DEFAULT_ADMIN_OWNER_EMAIL)
    .trim()
    .toLowerCase();
}

export function isAdminIdentifier(raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  return normalized === ADMIN_SPECIAL_IDENTIFIER || normalized === getAdminEmail();
}

export function resolveLoginIdentifier(raw: string): {
  isAdminIdentifier: boolean;
  email: string;
} {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase() === ADMIN_SPECIAL_IDENTIFIER) {
    return { isAdminIdentifier: true, email: getAdminEmail() };
  }
  return {
    isAdminIdentifier: trimmed.toLowerCase() === getAdminEmail(),
    email: trimmed.toLowerCase(),
  };
}

export function isAdminUser(
  user: { email?: string | null } | null | undefined,
): boolean {
  if (!user?.email) return false;
  return user.email.trim().toLowerCase() === getAdminEmail();
}

export function displayIdentifierForUser(user: { email: string }): string {
  return isAdminUser(user) ? ADMIN_SPECIAL_IDENTIFIER : user.email;
}
