import express from 'express';
import { createMcpExpressApp } from './mcp/server.js';
import { requestContext } from './utils/context.js';
import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
    PORT: z.string().default('3000'),
});
const env = envSchema.parse(process.env);
const port = parseInt(env.PORT, 10);

const startServer = async () => {
    const app = express();

    // Middleware to extract Authorization Header and set Context
    app.use((req, res, next) => {
        const authHeader = req.headers.authorization;
        if (authHeader) {
            const token = authHeader.replace('Bearer ', '').trim();
            requestContext.run({ accessToken: token }, () => {
                next();
            });
        } else {
            // If no token, we still proceed but tools will fail if they try to access it.
            // For /sse handshake, auth might not be needed immediately if the client sends it on POST.
            next();
        }
    });

    const mcpApp = await createMcpExpressApp();
    app.use(mcpApp);

    app.get('/health', (req, res) => {
        res.status(200).send('OK');
    });

    app.listen(port, () => {
        console.log(`Salesforce MCP Remote Server running on port ${port}`);
        console.log(`Endpoint for ChatGPT: <ngrok_url>/sse`);
    });
};

startServer().catch(console.error);
