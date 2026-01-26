import express from 'express';
import { createMcpExpressApp } from './mcp/server.js';
import { login } from './salesforce/auth.js';
import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
    PORT: z.string().default('3000'),
});
const env = envSchema.parse(process.env);
const port = parseInt(env.PORT, 10);

const startServer = async () => {
    const app = express();

    // Initialize Salesforce Login
    await login();

    const mcpApp = await createMcpExpressApp();
    app.use(mcpApp);

    app.get('/', (req, res) => {
        res.status(200).send('Salesforce MCP Server Running');
    });

    app.get('/health', (req, res) => {
        res.status(200).send('OK');
    });

    app.listen(port, '0.0.0.0', () => {
        console.log(`Salesforce MCP Remote Server running on port ${port}`);
        console.log(`Endpoint for ChatGPT: <ngrok_url>/sse`);
    });
};

startServer().catch(console.error);
