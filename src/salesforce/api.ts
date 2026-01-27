import axios, { AxiosInstance } from 'axios';
import { getAccessToken } from '../utils/context.js';

// Simple in-memory cache for instance URLs: Map<AccessTokenHash, InstanceUrl>
// In a production serverless env, this might need an external cache (Redis), 
// but for a long-running process like this MCP server, memory is fine.
const instanceUrlCache = new Map<string, string>();

// Helper to get a simple hash/key from the token (using last 15 chars is decent enough for this cache)
const getTokenKey = (token: string) => token.slice(-15);

import { getAuth } from './auth.js';

export const createSalesforceClient = async (): Promise<AxiosInstance> => {
    const { accessToken, instanceUrl } = getAuth();
    console.log('🔍 DEBUG - Conectando a Instance URL:', `"${instanceUrl}"`);
    const client = axios.create({
        baseURL: instanceUrl,
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
        },
    });

    // We can add retry/refresh logic here later if needed
    return client;
};
