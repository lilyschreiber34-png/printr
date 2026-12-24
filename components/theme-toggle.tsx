'use client';

import { Moon, Sun } from 'lucide-react';

const STORAGE_KEY = 'printr-theme';

export function ThemeToggle({ className = '', onDark = false }: { className?: string; onDark?: boolean }) {
  function toggle() {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? 'dark' : 'light');
    } catch {
      /* private mode: the choice just won't persist */
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Switch between light and dark mode"
      title="Light / dark mode"
      className={`icon-btn ${onDark ? 'text-paper/80 hover:text-paper' : ''} ${className}`}
    >
      <Sun className="hidden h-5 w-5 dark:block" />
      <Moon className="block h-5 w-5 dark:hidden" />
    </button>
  );
}
