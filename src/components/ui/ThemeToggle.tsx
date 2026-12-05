import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/core/theme/ThemeContext';
import { Button } from './Button';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const label = theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему';
  return (
    <Button variant="ghost" size="sm" className="shrink-0 px-2.5" onClick={toggleTheme}
      aria-label={label} aria-pressed={theme === 'dark'} title={label}>
      {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </Button>
  );
}
