/**
 * LM Studio Client
 * 
 * Handles communication with LM Studio's OpenAI-compatible API.
 * Supports model listing, completions, and health checks.
 */

export interface ModelInfo {
  id: string;
  object: string;
  owned_by: string;
  context_length?: number;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionOptions {
  model: string;
  messages: ChatMessage[];
  max_tokens?: number;
  temperature?: number;
  top_p?: number;
  stop?: string[];
  stream?: boolean;
}

export interface CompletionResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string;
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export interface LMStudioClientConfig {
  baseUrl: string;
  timeout: number;
  maxRetries: number;
}

export class LMStudioClient {
  private baseUrl: string;
  private timeout: number;
  private maxRetries: number;
  private cachedModels: ModelInfo[] | null = null;
  private modelsCacheTime: number = 0;
  private readonly MODEL_CACHE_TTL = 30000; // 30 seconds

  constructor(config: LMStudioClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, ''); // Remove trailing slash
    this.timeout = config.timeout;
    this.maxRetries = config.maxRetries;
  }

  /**
   * Make an HTTP request with retry logic
   */
  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeout);

        const response = await fetch(url, {
          ...options,
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            ...options.headers,
          },
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          const errorText = await response.text().catch(() => 'Unknown error');
          throw new Error(`LM Studio API error (${response.status}): ${errorText}`);
        }

        return await response.json() as T;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        // Don't retry on client errors (4xx)
        if (lastError.message.includes('(4')) {
          throw lastError;
        }
        
        // Wait before retry (exponential backoff)
        if (attempt < this.maxRetries - 1) {
          await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 1000));
        }
      }
    }

    throw lastError || new Error('Request failed after retries');
  }

  /**
   * Check if LM Studio is running and responding
   */
  async healthCheck(): Promise<{ status: string; version?: string }> {
    try {
      // Try to list models as a health check
      const models = await this.listModels();
      return {
        status: 'ok',
        version: 'unknown', // LM Studio doesn't expose version via API
      };
    } catch (error) {
      throw new Error(`LM Studio not responding: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * List available models
   */
  async listModels(): Promise<ModelInfo[]> {
    // Return cached models if still valid
    if (this.cachedModels && Date.now() - this.modelsCacheTime < this.MODEL_CACHE_TTL) {
      return this.cachedModels;
    }

    const response = await this.request<{ data: ModelInfo[] }>('/v1/models');
    this.cachedModels = response.data || [];
    this.modelsCacheTime = Date.now();
    return this.cachedModels;
  }

  /**
   * Get a specific model's info
   */
  async getModel(modelId: string): Promise<ModelInfo | null> {
    const models = await this.listModels();
    return models.find(m => m.id === modelId) || null;
  }

  /**
   * Send a chat completion request
   */
  async complete(options: CompletionOptions): Promise<CompletionResponse> {
    // If no model specified, use first available
    if (!options.model || options.model === 'auto') {
      const models = await this.listModels();
      if (models.length === 0) {
        throw new Error('No models loaded in LM Studio');
      }
      options.model = models[0].id;
    }

    const response = await this.request<CompletionResponse>('/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: options.model,
        messages: options.messages,
        max_tokens: options.max_tokens || 2048,
        temperature: options.temperature ?? 0.7,
        top_p: options.top_p ?? 0.95,
        stop: options.stop,
        stream: false, // We don't support streaming in MCP context
      }),
    });

    return response;
  }

  /**
   * Simple completion (single prompt, no chat history)
   */
  async simpleComplete(
    prompt: string,
    options: Partial<Omit<CompletionOptions, 'messages'>> = {}
  ): Promise<string> {
    const response = await this.complete({
      model: options.model || 'auto',
      messages: [{ role: 'user', content: prompt }],
      ...options,
    });

    return response.choices[0]?.message?.content || '';
  }

  /**
   * Get embeddings (if supported by the model)
   */
  async getEmbeddings(input: string | string[], model?: string): Promise<number[][]> {
    const response = await this.request<{
      data: Array<{ embedding: number[] }>;
    }>('/v1/embeddings', {
      method: 'POST',
      body: JSON.stringify({
        model: model || 'auto',
        input: Array.isArray(input) ? input : [input],
      }),
    });

    return response.data.map(d => d.embedding);
  }

  /**
   * Invalidate the model cache
   */
  invalidateModelCache(): void {
    this.cachedModels = null;
    this.modelsCacheTime = 0;
  }
}
