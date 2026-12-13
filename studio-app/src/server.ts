import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { APP_URI, readAppHtml } from './server/context.js';
import { registerCheckTools } from './server/tools/check.js';
import { registerDeliverTools } from './server/tools/deliver.js';
import { registerFileTools } from './server/tools/files.js';
import { registerProjectTools } from './server/tools/projects.js';
import { registerRegistryTools } from './server/tools/registries.js';
import { registerVisualTools } from './server/tools/visuals.js';

const server = new McpServer({
  name: 'bestseller-book-studio',
  version: '0.1.0',
});

registerAppResource(
  server,
  'Bestseller Book Studio UI',
  APP_URI,
  {
    description: '非虚构畅销书创作工坊可视化面板',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: { ui: { prefersBorder: false } },
  },
  async () => {
    const html = await readAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
        },
      ],
    };
  },
);

registerProjectTools(server);
registerFileTools(server);
registerRegistryTools(server);
registerCheckTools(server);
registerVisualTools(server);
registerDeliverTools(server);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal error in bestseller-book studio server:', err);
  process.exit(1);
});
