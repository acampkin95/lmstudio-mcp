#!/usr/bin/env node
/**
 * LM Studio MCP Server
 * 
 * Provides tools for Claude Code to delegate tasks to locally-running
 * LM Studio models via the OpenAI-compatible API.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { LMStudioClient } from './services/lmstudioClient.js';
import { ModelRouter } from './services/modelRouter.js';
import { ResponseCache } from './services/responseCache.js';
import { logger } from './utils/logger.js';

const instructions = `You are the LM Studio MCP - Local Model Integration for Claude Code.

## Core Capabilities:
- **Model Discovery**: List and query available models loaded in LM Studio
- **Task Delegation**: Route specific tasks to local models for cost-effective processing
- **Code Generation**: Delegate boilerplate, scaffolding, and repetitive code generation
- **Documentation**: Generate documentation, comments, and README files locally
- **Code Review**: Basic linting, style checking, and simple review tasks
- **Summarization**: Summarize documents, code files, and conversations

## Routing Strategy:
- Use local models for: boilerplate, documentation, summaries, simple transformations
- Keep in Claude: architecture decisions, security analysis, complex reasoning

## Best Practices:
- Local models are best for well-defined, bounded tasks
- Provide clear, specific prompts for better local model performance
- Use system prompts to guide local model behavior
`;

// Configuration from environment
const config = {
  lmstudio: {
    baseUrl: process.env.LMSTUDIO_BASE_URL || 'http://127.0.0.1:1234',
    timeout: parseInt(process.env.LMSTUDIO_TIMEOUT || '120000', 10),
    maxRetries: parseInt(process.env.LMSTUDIO_MAX_RETRIES || '3', 10),
  },
  cache: {
    enabled: process.env.CACHE_ENABLED !== 'false',
    maxSize: parseInt(process.env.CACHE_MAX_SIZE || '100', 10),
    ttlMs: parseInt(process.env.CACHE_TTL_MS || '3600000', 10), // 1 hour
  },
  routing: {
    defaultModel: process.env.DEFAULT_MODEL || 'auto',
    preferredModels: (process.env.PREFERRED_MODELS || '').split(',').filter(Boolean),
  },
};

async function main(): Promise<void> {
  logger.info('Starting LM Studio MCP Server', { config: { ...config, lmstudio: { ...config.lmstudio } } });

  // Initialize services
  const client = new LMStudioClient({
    baseUrl: config.lmstudio.baseUrl,
    timeout: config.lmstudio.timeout,
    maxRetries: config.lmstudio.maxRetries,
  });

  const router = new ModelRouter({
    client,
    defaultModel: config.routing.defaultModel,
    preferredModels: config.routing.preferredModels,
  });

  const cache = new ResponseCache({
    enabled: config.cache.enabled,
    maxSize: config.cache.maxSize,
    ttlMs: config.cache.ttlMs,
  });

  // Verify LM Studio connection
  try {
    const health = await client.healthCheck();
    logger.info('LM Studio connection established', health);
  } catch (error) {
    logger.warn('LM Studio not available at startup - will retry on tool calls', { error });
  }

  // Create MCP server
  const mcpServer = new McpServer({
    name: 'lmstudio-mcp',
    version: '1.0.0',
  });

  // ============================================================
  // TOOL: list_models
  // ============================================================
  mcpServer.tool(
    'list_models',
    'List all models currently loaded in LM Studio with their capabilities',
    {},
    async () => {
      try {
        const models = await client.listModels();
        const modelDetails = models.map(m => ({
          id: m.id,
          name: m.id.split('/').pop() || m.id,
          contextLength: m.context_length || 'unknown',
          capabilities: inferCapabilities(m.id),
        }));

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'success',
              modelCount: models.length,
              models: modelDetails,
              recommendation: models.length > 0 
                ? `Use '${modelDetails[0].id}' for general tasks`
                : 'No models loaded - please load a model in LM Studio',
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'error',
              error: error instanceof Error ? error.message : 'Failed to list models',
              suggestion: 'Ensure LM Studio is running with a model loaded on port 1234',
            }, null, 2),
          }],
          isError: true,
        };
      }
    }
  );

  // ============================================================
  // TOOL: complete
  // ============================================================
  mcpServer.tool(
    'complete',
    'Send a completion request to LM Studio. Use for code generation, documentation, summaries, and other bounded tasks.',
    {
      prompt: z.string().describe('The prompt to send to the local model'),
      systemPrompt: z.string().optional().describe('Optional system prompt to guide model behavior'),
      model: z.string().optional().describe('Specific model to use (defaults to first available)'),
      maxTokens: z.number().optional().default(2048).describe('Maximum tokens to generate'),
      temperature: z.number().optional().default(0.7).describe('Sampling temperature (0-2)'),
      useCache: z.boolean().optional().default(true).describe('Whether to use response caching'),
    },
    async ({ prompt, systemPrompt, model, maxTokens, temperature, useCache }) => {
      try {
        // Check cache first
        const cacheKey = cache.generateKey({ prompt, systemPrompt, model, maxTokens, temperature });
        if (useCache) {
          const cached = cache.get(cacheKey);
          if (cached) {
            logger.debug('Cache hit', { cacheKey });
            return {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  status: 'success',
                  source: 'cache',
                  response: cached.response,
                  model: cached.model,
                  cachedAt: cached.timestamp,
                }, null, 2),
              }],
            };
          }
        }

        // Route to appropriate model
        const selectedModel = model || await router.selectModel('completion');
        
        const startTime = Date.now();
        const response = await client.complete({
          model: selectedModel,
          messages: [
            ...(systemPrompt ? [{ role: 'system' as const, content: systemPrompt }] : []),
            { role: 'user' as const, content: prompt },
          ],
          max_tokens: maxTokens,
          temperature,
        });
        const duration = Date.now() - startTime;

        // Cache the response
        if (useCache && response.choices[0]?.message?.content) {
          cache.set(cacheKey, {
            response: response.choices[0].message.content,
            model: selectedModel,
            timestamp: new Date().toISOString(),
          });
        }

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'success',
              source: 'lmstudio',
              response: response.choices[0]?.message?.content || '',
              model: selectedModel,
              usage: response.usage,
              durationMs: duration,
            }, null, 2),
          }],
        };
      } catch (error) {
        logger.error('Completion failed', { error });
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'error',
              error: error instanceof Error ? error.message : 'Completion failed',
              suggestion: 'Check if LM Studio is running and a model is loaded',
            }, null, 2),
          }],
          isError: true,
        };
      }
    }
  );

  // ============================================================
  // TOOL: generate_code
  // ============================================================
  mcpServer.tool(
    'generate_code',
    'Generate code using a local model. Best for boilerplate, scaffolding, and repetitive patterns.',
    {
      description: z.string().describe('Description of the code to generate'),
      language: z.string().describe('Programming language (e.g., typescript, python, rust)'),
      context: z.string().optional().describe('Additional context like existing code patterns or requirements'),
      style: z.enum(['minimal', 'documented', 'verbose']).optional().default('documented'),
    },
    async ({ description, language, context, style }) => {
      try {
        const selectedModel = await router.selectModel('code');
        
        const systemPrompt = `You are an expert ${language} developer. Generate clean, idiomatic code.
Style preference: ${style}
${style === 'documented' ? 'Include JSDoc/docstrings and inline comments for complex logic.' : ''}
${style === 'minimal' ? 'Write concise code with minimal comments.' : ''}
${style === 'verbose' ? 'Include extensive documentation, examples, and edge case handling.' : ''}

Output ONLY the code, no explanations before or after.`;

        const prompt = context 
          ? `Context:\n${context}\n\nGenerate ${language} code for: ${description}`
          : `Generate ${language} code for: ${description}`;

        const startTime = Date.now();
        const response = await client.complete({
          model: selectedModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
          ],
          max_tokens: 4096,
          temperature: 0.3, // Lower temperature for code
        });
        const duration = Date.now() - startTime;

        const code = response.choices[0]?.message?.content || '';
        
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'success',
              language,
              code: extractCodeBlock(code, language),
              model: selectedModel,
              durationMs: duration,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'error',
              error: error instanceof Error ? error.message : 'Code generation failed',
            }, null, 2),
          }],
          isError: true,
        };
      }
    }
  );

  // ============================================================
  // TOOL: summarize
  // ============================================================
  mcpServer.tool(
    'summarize',
    'Summarize text content using a local model. Good for documents, code files, or conversation history.',
    {
      content: z.string().describe('The content to summarize'),
      style: z.enum(['brief', 'detailed', 'bullets']).optional().default('brief'),
      maxLength: z.number().optional().default(500).describe('Approximate maximum length of summary'),
    },
    async ({ content, style, maxLength }) => {
      try {
        const selectedModel = await router.selectModel('summarization');
        
        const styleInstructions = {
          brief: 'Provide a concise 2-3 sentence summary.',
          detailed: 'Provide a comprehensive summary covering all key points.',
          bullets: 'Provide a bullet-point summary of the main points.',
        };

        const response = await client.complete({
          model: selectedModel,
          messages: [
            { 
              role: 'system', 
              content: `You are a summarization expert. ${styleInstructions[style]} Keep the summary under ${maxLength} characters.` 
            },
            { role: 'user', content: `Summarize the following:\n\n${content}` },
          ],
          max_tokens: Math.ceil(maxLength / 3), // Rough token estimate
          temperature: 0.5,
        });

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'success',
              summary: response.choices[0]?.message?.content || '',
              style,
              model: selectedModel,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'error',
              error: error instanceof Error ? error.message : 'Summarization failed',
            }, null, 2),
          }],
          isError: true,
        };
      }
    }
  );

  // ============================================================
  // TOOL: generate_docs
  // ============================================================
  mcpServer.tool(
    'generate_docs',
    'Generate documentation for code. Creates JSDoc, docstrings, or README content.',
    {
      code: z.string().describe('The code to document'),
      language: z.string().describe('Programming language'),
      docType: z.enum(['inline', 'readme', 'api']).default('inline'),
    },
    async ({ code, language, docType }) => {
      try {
        const selectedModel = await router.selectModel('documentation');
        
        const prompts = {
          inline: `Add comprehensive ${language} documentation comments (JSDoc/docstrings) to this code. Output the fully documented code:`,
          readme: `Generate a README.md for this ${language} code. Include: description, installation, usage examples, and API reference.`,
          api: `Generate API documentation for this ${language} code. Document all public functions, classes, and their parameters.`,
        };

        const response = await client.complete({
          model: selectedModel,
          messages: [
            { 
              role: 'system', 
              content: `You are a technical documentation expert specializing in ${language}.` 
            },
            { role: 'user', content: `${prompts[docType]}\n\n\`\`\`${language}\n${code}\n\`\`\`` },
          ],
          max_tokens: 4096,
          temperature: 0.4,
        });

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'success',
              documentation: response.choices[0]?.message?.content || '',
              docType,
              model: selectedModel,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'error',
              error: error instanceof Error ? error.message : 'Documentation generation failed',
            }, null, 2),
          }],
          isError: true,
        };
      }
    }
  );

  // ============================================================
  // TOOL: review_code
  // ============================================================
  mcpServer.tool(
    'review_code',
    'Basic code review using local model. Checks for common issues, style, and suggests improvements.',
    {
      code: z.string().describe('The code to review'),
      language: z.string().describe('Programming language'),
      focus: z.array(z.enum(['bugs', 'style', 'performance', 'security', 'all'])).default(['all']),
    },
    async ({ code, language, focus }) => {
      try {
        const selectedModel = await router.selectModel('review');
        
        const focusAreas = focus.includes('all') 
          ? ['potential bugs', 'code style', 'performance issues', 'security concerns']
          : focus.map(f => {
              switch(f) {
                case 'bugs': return 'potential bugs and logic errors';
                case 'style': return 'code style and readability';
                case 'performance': return 'performance optimizations';
                case 'security': return 'security vulnerabilities';
                default: return f;
              }
            });

        const response = await client.complete({
          model: selectedModel,
          messages: [
            { 
              role: 'system', 
              content: `You are a senior ${language} developer performing code review. Focus on: ${focusAreas.join(', ')}. Be constructive and specific.` 
            },
            { 
              role: 'user', 
              content: `Review this ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\`\n\nProvide specific, actionable feedback.` 
            },
          ],
          max_tokens: 2048,
          temperature: 0.5,
        });

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'success',
              review: response.choices[0]?.message?.content || '',
              focus: focusAreas,
              model: selectedModel,
              note: 'This is a basic review from a local model. For security-critical code, use Claude directly.',
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'error',
              error: error instanceof Error ? error.message : 'Code review failed',
            }, null, 2),
          }],
          isError: true,
        };
      }
    }
  );

  // ============================================================
  // TOOL: health_check
  // ============================================================
  mcpServer.tool(
    'health_check',
    'Check LM Studio connection status and loaded models',
    {},
    async () => {
      try {
        const health = await client.healthCheck();
        const models = await client.listModels();
        const cacheStats = cache.getStats();

        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'healthy',
              lmstudio: {
                connected: true,
                baseUrl: config.lmstudio.baseUrl,
                ...health,
              },
              models: {
                count: models.length,
                loaded: models.map(m => m.id),
              },
              cache: cacheStats,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              status: 'unhealthy',
              error: error instanceof Error ? error.message : 'Health check failed',
              suggestion: 'Start LM Studio and load a model',
              expectedUrl: config.lmstudio.baseUrl,
            }, null, 2),
          }],
          isError: true,
        };
      }
    }
  );

  // ============================================================
  // TOOL: clear_cache
  // ============================================================
  mcpServer.tool(
    'clear_cache',
    'Clear the response cache',
    {},
    async () => {
      const statsBefore = cache.getStats();
      cache.clear();
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            status: 'success',
            cleared: statsBefore.size,
            message: 'Response cache cleared',
          }, null, 2),
        }],
      };
    }
  );

  // Connect via stdio
  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  
  logger.info('LM Studio MCP Server connected via stdio');
}

// Helper functions
function inferCapabilities(modelId: string): string[] {
  const id = modelId.toLowerCase();
  const capabilities: string[] = ['completion'];
  
  if (id.includes('code') || id.includes('coder') || id.includes('deepseek')) {
    capabilities.push('code-generation', 'code-review');
  }
  if (id.includes('instruct') || id.includes('chat')) {
    capabilities.push('instruction-following', 'conversation');
  }
  if (id.includes('qwen') || id.includes('llama') || id.includes('mistral')) {
    capabilities.push('general-purpose', 'summarization');
  }
  
  return capabilities;
}

function extractCodeBlock(text: string, language: string): string {
  // Try to extract code from markdown code blocks
  const codeBlockRegex = new RegExp(`\`\`\`(?:${language})?\\n?([\\s\\S]*?)\`\`\``, 'i');
  const match = text.match(codeBlockRegex);
  if (match) {
    return match[1].trim();
  }
  
  // If no code block, return the text as-is (might already be just code)
  return text.trim();
}

main().catch((error) => {
  logger.error('LM Studio MCP failed to start', { error });
  process.exitCode = 1;
});
