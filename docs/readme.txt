# LM Studio MCP Server

An MCP (Model Context Protocol) server that enables Claude Code to delegate tasks to locally-running models in LM Studio.

## Features

• **Model Discovery**: Automatically detects loaded models in LM Studio
• **Smart Routing**: Routes tasks to appropriate models based on capabilities
• **Task-Specific Tools**:
  - `complete` - General completions
  - `generate_code` - Code generation with language-specific optimizations
  - `summarize` - Document and code summarization
  - `generate_docs` - Documentation generation (inline, README, API)
  - `review_code` - Basic code review
• **Response Caching**: Reduces redundant API calls
• **Health Monitoring**: Connection status and model availability

## Installation

```bash
cd /Users/alex/Projects/Dev/Projects/Modules/lmstudio-mcp
npm install
npm run build
```

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `LMSTUDIO_BASE_URL` | `http://127.0.0.1:1234` | LM Studio API endpoint |
| `LMSTUDIO_TIMEOUT` | `120000` | Request timeout in ms |
| `LMSTUDIO_MAX_RETRIES` | `3` | Max retry attempts |
| `CACHE_ENABLED` | `true` | Enable response caching |
| `CACHE_MAX_SIZE` | `100` | Max cached responses |
| `CACHE_TTL_MS` | `3600000` | Cache TTL (1 hour) |
| `DEFAULT_MODEL` | `auto` | Default model selection |
| `PREFERRED_MODELS` | `` | Comma-separated model preferences |
| `LOG_LEVEL` | `info` | Logging level (debug, info, warn, error) |

### Claude Code Integration

Add to your `~/.claude/mcp.json` or project `.mcp.json`:

```json
{
  "mcpServers": {
    "lmstudio": {
      "command": "node",
      "args": "/Users/alex/Projects/Dev/Projects/Modules/lmstudio-mcp/dist/index.js"],
      "env": {
        "LMSTUDIO_BASE_URL": "http://127.0.0.1:1234",
        "PREFERRED_MODELS": "deepseek-coder,qwen-coder",
        "LOG_LEVEL": "info"
      }
    }
  }
}
```

Or use npx after publishing:

```json
{
  "mcpServers": {
    "lmstudio": {
      "command": "npx",
      "args": "-y", "@acdev/lmstudio-mcp"]
    }
  }
}
```

## LM Studio Setup

1. Download and install LM Studio
2. Load a model (recommended for coding tasks):
   - DeepSeek Coder V2
   - Qwen 2.5 Coder
   - CodeLlama
3. Start the local server:
   - Go to "Local Server" tab
   - Click "Start Server"
   - Default port: 1234

## Usage Examples

### In Claude Code

Once configured, Claude Code can use these tools:

```
# Check available models
Use the list_models tool to see what's loaded

# Generate boilerplate code
Use generate_code to create a TypeScript Express server with CORS support

# Document existing code
Use generate_docs on my utils.ts file to add JSDoc comments

# Summarize a long file
Use summarize to create a brief overview of this 500-line module
```

### Routing Recommendations

| Task | Route To | Why |
|------|----------|-----|
| Boilerplate generation | LM Studio | Cost-effective, well-defined task |
| Documentation | LM Studio | Template-based, bounded output |
| Simple summaries | LM Studio | Straightforward transformation |
| Code scaffolding | LM Studio | Pattern-based generation |
| Architecture decisions | Keep in Claude | Requires complex reasoning |
| Security analysis | Keep in Claude | Critical accuracy needed |
| Complex debugging | Keep in Claude | Multi-step reasoning |

## Development

```bash
# Development mode with hot reload
npm run dev

# Build for production
npm run build

# Run tests
npm test

# Lint
npm run lint
```

## Tools Reference

### `list_models`
Lists all models currently loaded in LM Studio.

### `complete`
Send a completion request with customizable parameters.

Parameters:
• `prompt` (required): The prompt to send
• `systemPrompt`: Optional system prompt
• `model`: Specific model to use
• `maxTokens`: Max tokens to generate (default: 2048)
• `temperature`: Sampling temperature (default: 0.7)
• `useCache`: Whether to cache response (default: true)

### `generate_code`
Generate code with language-specific optimizations.

Parameters:
• `description` (required): What code to generate
• `language` (required): Programming language
• `context`: Additional context
• `style`: minimal | documented | verbose

### `summarize`
Summarize text content.

Parameters:
• `content` (required): Content to summarize
• `style`: brief | detailed | bullets
• `maxLength`: Approximate max length

### `generate_docs`
Generate documentation for code.

Parameters:
• `code` (required): Code to document
• `language` (required): Programming language
• `docType`: inline | readme | api

### `review_code`
Basic code review.

Parameters:
• `code` (required): Code to review
• `language` (required): Programming language
• `focus`: Array of focus areas (bugs, style, performance, security, all)

### `health_check`
Check LM Studio connection and model status.

### `clear_cache`
Clear the response cache.

## Architecture

```
lmstudio-mcp/
├── src/
│   ├── index.ts           # MCP server entry point
│   ├── services/
│   │   ├── lmstudioClient.ts   # LM Studio API client
│   │   ├── modelRouter.ts      # Model selection logic
│   │   └── responseCache.ts    # Response caching
│   └── utils/
│       └── logger.ts           # Logging utility
├── package.json
├── tsconfig.json
└── README.md
```

## License

MIT
