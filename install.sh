#!/bin/bash
# LM Studio MCP Server - Installation Script

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_MCP_CONFIG="$HOME/.mcp.json"

echo "🚀 Installing LM Studio MCP Server..."

# Navigate to project directory
cd "$SCRIPT_DIR"

# Install dependencies
echo "📦 Installing dependencies..."
npm install

# Build TypeScript
echo "🔨 Building TypeScript..."
npm run build

# Check if build succeeded
if [ ! -f "dist/index.js" ]; then
    echo "❌ Build failed - dist/index.js not found"
    exit 1
fi

echo "✅ Build successful!"

# Ask about Claude Code integration
echo ""
echo "Would you like to add this MCP server to your Claude Code configuration?"
echo "This will modify: $CLAUDE_MCP_CONFIG"
read -p "Add to Claude Code? (y/n): " -n 1 -r
echo ""

if [[ $REPLY =~ ^[Yy]$ ]]; then
    # Create or update MCP config
    if [ -f "$CLAUDE_MCP_CONFIG" ]; then
        # Backup existing config
        cp "$CLAUDE_MCP_CONFIG" "$CLAUDE_MCP_CONFIG.backup"
        echo "📋 Backed up existing config to $CLAUDE_MCP_CONFIG.backup"
        
        # Use node to merge configs
        node -e "
const fs = require('fs');
const existing = JSON.parse(fs.readFileSync('$CLAUDE_MCP_CONFIG', 'utf8'));
existing.mcpServers = existing.mcpServers || {};
existing.mcpServers.lmstudio = {
    command: 'node',
    args: ['$SCRIPT_DIR/dist/index.js'],
    env: {
        LMSTUDIO_BASE_URL: 'http://127.0.0.1:1234',
        PREFERRED_MODELS: 'deepseek-coder,qwen-coder',
        LOG_LEVEL: 'info'
    }
};
fs.writeFileSync('$CLAUDE_MCP_CONFIG', JSON.stringify(existing, null, 2));
console.log('✅ Added lmstudio to existing config');
"
    else
        # Create new config
        cat > "$CLAUDE_MCP_CONFIG" << EOF
{
  "mcpServers": {
    "lmstudio": {
      "command": "node",
      "args": ["$SCRIPT_DIR/dist/index.js"],
      "env": {
        "LMSTUDIO_BASE_URL": "http://127.0.0.1:1234",
        "PREFERRED_MODELS": "deepseek-coder,qwen-coder",
        "LOG_LEVEL": "info"
      }
    }
  }
}
EOF
        echo "✅ Created new config at $CLAUDE_MCP_CONFIG"
    fi
fi

echo ""
echo "🎉 Installation complete!"
echo ""
echo "Next steps:"
echo "1. Start LM Studio and load a model"
echo "2. Enable the Local Server in LM Studio (port 1234)"
echo "3. Restart Claude Code to pick up the new MCP server"
echo ""
echo "Available tools in Claude Code:"
echo "  - list_models: See available models"
echo "  - complete: General completions"
echo "  - generate_code: Code generation"
echo "  - summarize: Text summarization"
echo "  - generate_docs: Documentation generation"
echo "  - review_code: Basic code review"
echo "  - health_check: Check connection status"
