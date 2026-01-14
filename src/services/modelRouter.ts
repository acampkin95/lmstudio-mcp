/**
 * Model Router
 * 
 * Intelligently routes tasks to the most appropriate model based on:
 * - Task type (code, documentation, summarization, etc.)
 * - Model capabilities
 * - User preferences
 */

import type { LMStudioClient, ModelInfo } from './lmstudioClient.js';

export type TaskType = 'completion' | 'code' | 'documentation' | 'summarization' | 'review' | 'chat';

export type RoutingStrategy = 'first-available' | 'best-match' | 'round-robin' | 'random';

export interface ModelRouterConfig {
  client: LMStudioClient;
  defaultModel: string;
  preferredModels: string[];
  strategy?: RoutingStrategy;
}

interface ModelScore {
  model: ModelInfo;
  score: number;
  reasons: string[];
}

export class ModelRouter {
  private client: LMStudioClient;
  private defaultModel: string;
  private preferredModels: string[];
  private strategy: RoutingStrategy;
  private roundRobinIndex: number = 0;

  constructor(config: ModelRouterConfig) {
    this.client = config.client;
    this.defaultModel = config.defaultModel;
    this.preferredModels = config.preferredModels;
    this.strategy = config.strategy || 'best-match';
  }

  /**
   * Select the best model for a given task type
   */
  async selectModel(taskType: TaskType): Promise<string> {
    const models = await this.client.listModels();
    
    if (models.length === 0) {
      throw new Error('No models available in LM Studio');
    }

    // If only one model, use it
    if (models.length === 1) {
      return models[0].id;
    }

    // If default model is specified and available, use it
    if (this.defaultModel && this.defaultModel !== 'auto') {
      const defaultAvailable = models.find(m => m.id === this.defaultModel);
      if (defaultAvailable) {
        return defaultAvailable.id;
      }
    }

    // Apply routing strategy
    switch (this.strategy) {
      case 'first-available':
        return models[0].id;
      
      case 'round-robin':
        const index = this.roundRobinIndex % models.length;
        this.roundRobinIndex++;
        return models[index].id;
      
      case 'random':
        return models[Math.floor(Math.random() * models.length)].id;
      
      case 'best-match':
      default:
        return this.findBestMatch(models, taskType);
    }
  }

  /**
   * Find the best matching model for a task type
   */
  private findBestMatch(models: ModelInfo[], taskType: TaskType): string {
    const scores: ModelScore[] = models.map(model => this.scoreModel(model, taskType));
    
    // Sort by score descending
    scores.sort((a, b) => b.score - a.score);
    
    return scores[0].model.id;
  }

  /**
   * Score a model for a specific task type
   */
  private scoreModel(model: ModelInfo, taskType: TaskType): ModelScore {
    let score = 0;
    const reasons: string[] = [];
    const modelId = model.id.toLowerCase();

    // Preferred models get a bonus
    if (this.preferredModels.some(p => modelId.includes(p.toLowerCase()))) {
      score += 50;
      reasons.push('preferred model');
    }

    // Task-specific scoring
    switch (taskType) {
      case 'code':
        if (modelId.includes('code') || modelId.includes('coder')) {
          score += 40;
          reasons.push('code-specialized');
        }
        if (modelId.includes('deepseek')) {
          score += 30;
          reasons.push('deepseek-coder');
        }
        if (modelId.includes('qwen') && modelId.includes('coder')) {
          score += 35;
          reasons.push('qwen-coder');
        }
        if (modelId.includes('starcoder')) {
          score += 30;
          reasons.push('starcoder');
        }
        break;

      case 'documentation':
        if (modelId.includes('instruct')) {
          score += 20;
          reasons.push('instruction-tuned');
        }
        if (modelId.includes('chat')) {
          score += 15;
          reasons.push('chat-tuned');
        }
        break;

      case 'summarization':
        if (modelId.includes('llama')) {
          score += 20;
          reasons.push('llama-family');
        }
        if (modelId.includes('mistral')) {
          score += 20;
          reasons.push('mistral-family');
        }
        if (modelId.includes('qwen')) {
          score += 20;
          reasons.push('qwen-family');
        }
        break;

      case 'review':
        if (modelId.includes('code')) {
          score += 30;
          reasons.push('code-aware');
        }
        if (modelId.includes('instruct')) {
          score += 15;
          reasons.push('instruction-following');
        }
        break;

      case 'chat':
      case 'completion':
      default:
        if (modelId.includes('chat')) {
          score += 20;
          reasons.push('chat-optimized');
        }
        if (modelId.includes('instruct')) {
          score += 15;
          reasons.push('instruction-tuned');
        }
        break;
    }

    // Context length bonus (if available)
    if (model.context_length) {
      if (model.context_length >= 32000) {
        score += 15;
        reasons.push('large-context');
      } else if (model.context_length >= 8000) {
        score += 10;
        reasons.push('medium-context');
      }
    }

    // Quality indicators
    if (modelId.includes('70b') || modelId.includes('72b')) {
      score += 25;
      reasons.push('large-model');
    } else if (modelId.includes('34b') || modelId.includes('33b')) {
      score += 20;
      reasons.push('medium-large-model');
    } else if (modelId.includes('7b') || modelId.includes('8b')) {
      score += 10;
      reasons.push('efficient-model');
    }

    return { model, score, reasons };
  }

  /**
   * Get routing recommendations for a task
   */
  async getRecommendations(taskType: TaskType): Promise<Array<{
    model: string;
    score: number;
    reasons: string[];
  }>> {
    const models = await this.client.listModels();
    const scores = models.map(model => this.scoreModel(model, taskType));
    
    return scores
      .sort((a, b) => b.score - a.score)
      .map(s => ({
        model: s.model.id,
        score: s.score,
        reasons: s.reasons,
      }));
  }

  /**
   * Update preferred models list
   */
  setPreferredModels(models: string[]): void {
    this.preferredModels = models;
  }

  /**
   * Update routing strategy
   */
  setStrategy(strategy: RoutingStrategy): void {
    this.strategy = strategy;
  }
}
