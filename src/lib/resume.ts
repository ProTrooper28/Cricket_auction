const KEY = 'caa_resume_code_v1';

export function rememberRoom(code: string): void {
  try {
    window.sessionStorage.setItem(KEY, code.toUpperCase());
  } catch {
    // ignore storage failures
  }
}

export function getResumeRoom(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearResumeRoom(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
