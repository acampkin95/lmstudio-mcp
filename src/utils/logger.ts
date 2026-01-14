/**
 * Simple Logger
 * 
 * Writes logs to stderr to keep stdout clean for MCP protocol communication.
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  data?: unknown;
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

class Logger {
  private minLevel: LogLevel;
  private includeTimestamp: boolean;

  constructor() {
    this.minLevel = (process.env.LOG_LEVEL as LogLevel) || 'info';
    this.includeTimestamp = process.env.LOG_TIMESTAMPS !== 'false';
  }

  private shouldLog(level: LogLevel): boolean {
    return LOG_LEVELS[level] >= LOG_LEVELS[this.minLevel];
  }

  private formatMessage(entry: LogEntry): string {
    const parts: string[] = [];
    
    if (this.includeTimestamp) {
      parts.push(`[${entry.timestamp}]`);
    }
    
    parts.push(`[${entry.level.toUpperCase()}]`);
    parts.push(entry.message);
    
    if (entry.data !== undefined) {
      try {
        const dataStr = typeof entry.data === 'object' 
          ? JSON.stringify(entry.data, null, 2)
          : String(entry.data);
        parts.push(dataStr);
      } catch {
        parts.push('[unserializable data]');
      }
    }
    
    return parts.join(' ');
  }

  private log(level: LogLevel, message: string, data?: unknown): void {
    if (!this.shouldLog(level)) {
      return;
    }

    const entry: LogEntry = {
      level,
      message,
      timestamp: new Date().toISOString(),
      data,
    };

    // Write to stderr to keep stdout clean for MCP
    console.error(this.formatMessage(entry));
  }

  debug(message: string, data?: unknown): void {
    this.log('debug', message, data);
  }

  info(message: string, data?: unknown): void {
    this.log('info', message, data);
  }

  warn(message: string, data?: unknown): void {
    this.log('warn', message, data);
  }

  error(message: string, data?: unknown): void {
    this.log('error', message, data);
  }

  setLevel(level: LogLevel): void {
    this.minLevel = level;
  }

  setTimestamps(enabled: boolean): void {
    this.includeTimestamp = enabled;
  }
}

export const logger = new Logger();
