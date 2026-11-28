export function formatSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function formatDuration(startTime: string | null, endTime: string | null): string | null {
  if (!startTime || !endTime) return null;
  const start = new Date(startTime).getTime();
  const end = new Date(endTime).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return formatSeconds(Math.floor((end - start) / 1000));
}

export function formatCompactDate(isoDate?: string | null): string {
  if (!isoDate) return 'N/A';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return 'N/A';
  const day = d.getDate().toString().padStart(2, '0');
  const months = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  const month = months[d.getMonth()] || 'MES';
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${day} ${month} ${time}`;
}

export function isVulnerableOutput(text?: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const upper = text.toUpperCase();

  // Negative indicators: override positive matches
  if (upper.includes('NOT VULNERABLE') || upper.includes("COULDN'T FIND ANY") || upper.includes("COULD NOT FIND ANY")) {
    return false;
  }

  // Positive indicators
  if (upper.includes('STATE: VULNERABLE') || upper.includes('STATE: LIKELY VULNERABLE')) {
    return true;
  }

  // Line starting with VULNERABLE:
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmedUpper = line.trim().toUpperCase();
    if (trimmedUpper.startsWith('VULNERABLE:')) {
      return true;
    }
  }

  return false;
}
