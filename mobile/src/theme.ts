export const colors = {
  bg: '#0B0B0C',
  surface: '#15161A',
  surfaceRaised: '#1C1E23',
  line: 'rgba(255,255,255,0.08)',
  text: '#F4F6F5',
  textMuted: '#8A8F98',
  accent: '#C9F53C',
  accentInk: '#0A0C02',
  lyricSung: '#FFE14D',
  lyricRest: '#FFFFFF',
  danger: '#FF6B6B',
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function greeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 5) return 'Still awake?';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
