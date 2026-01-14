/**
 * Response Cache
 * 
 * Simple in-memory cache for LM Studio responses.
 * Helps reduce redundant requests for identical prompts.
 */

import { createHash } from 'node:crypto';

export interface CacheEntry {
  response: string;
  model: string;
  timestamp: string;
}

export interface CacheConfig {
  enabled: boolean;
  maxSize: number;
  ttlMs: number;
}

interface InternalCacheEntry extends CacheEntry {
  expiresAt: number;
  accessCount: number;
  lastAccessed: number;
}

export class ResponseCache {
  private cache: Map<string, InternalCacheEntry>;
  private enabled: boolean;
  private maxSize: number;
  private ttlMs: number;
  private hits: number = 0;
  private misses: number = 0;

  constructor(config: CacheConfig) {
    this.cache = new Map();
    this.enabled = config.enabled;
    this.maxSize = config.maxSize;
    this.ttlMs = config.ttlMs;
  }

  /**
   * Generate a cache key from request parameters
   */
  generateKey(params: {
    prompt: string;
    systemPrompt?: string;
    model?: string;
    maxTokens?: number;
    temperature?: number;
  }): string {
    const normalized = JSON.stringify({
      p: params.prompt,
      s: params.systemPrompt || '',
      m: params.model || 'auto',
      t: params.maxTokens || 2048,
      temp: params.temperature || 0.7,
    });

    return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
  }

  /**
   * Get a cached response
   */
  get(key: string): CacheEntry | null {
    if (!this.enabled) {
      return null;
    }

    const entry = this.cache.get(key);
    
    if (!entry) {
      this.misses++;
      return null;
    }

    // Check if expired
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      this.misses++;
      return null;
    }

    // Update access metadata
    entry.accessCount++;
    entry.lastAccessed = Date.now();
    this.hits++;

    return {
      response: entry.response,
      model: entry.model,
      timestamp: entry.timestamp,
    };
  }

  /**
   * Store a response in the cache
   */
  set(key: string, entry: CacheEntry): void {
    if (!this.enabled) {
      return;
    }

    // Evict if at capacity
    if (this.cache.size >= this.maxSize) {
      this.evict();
    }

    this.cache.set(key, {
      ...entry,
      expiresAt: Date.now() + this.ttlMs,
      accessCount: 1,
      lastAccessed: Date.now(),
    });
  }

  /**
   * Check if a key exists in the cache
   */
  has(key: string): boolean {
    if (!this.enabled) {
      return false;
    }

    const entry = this.cache.get(key);
    if (!entry) {
      return false;
    }

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return false;
    }

    return true;
  }

  /**
   * Remove a specific entry
   */
  delete(key: string): boolean {
    return this.cache.delete(key);
  }

  /**
   * Clear all cached entries
   */
  clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }

  /**
   * Get cache statistics
   */
  getStats(): {
    enabled: boolean;
    size: number;
    maxSize: number;
    hits: number;
    misses: number;
    hitRate: number;
  } {
    const total = this.hits + this.misses;
    return {
      enabled: this.enabled,
      size: this.cache.size,
      maxSize: this.maxSize,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? this.hits / total : 0,
    };
  }

  /**
   * Evict entries to make room for new ones
   * Uses LRU (Least Recently Used) strategy
   */
  private evict(): void {
    // Remove expired entries first
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
      }
    }

    // If still at capacity, remove LRU entries
    if (this.cache.size >= this.maxSize) {
      const entries = Array.from(this.cache.entries())
        .sort((a, b) => a[1].lastAccessed - b[1].lastAccessed);
      
      // Remove oldest 25%
      const toRemove = Math.ceil(this.maxSize * 0.25);
      for (let i = 0; i < toRemove && i < entries.length; i++) {
        this.cache.delete(entries[i][0]);
      }
    }
  }

  /**
   * Prune expired entries (can be called periodically)
   */
  prune(): number {
    const now = Date.now();
    let pruned = 0;
    
    for (const [key, entry] of this.cache) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
        pruned++;
      }
    }
    
    return pruned;
  }

  /**
   * Enable or disable caching
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clear();
    }
  }

  /**
   * Update TTL for new entries
   */
  setTtl(ttlMs: number): void {
    this.ttlMs = ttlMs;
  }
}
