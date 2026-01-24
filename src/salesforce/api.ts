import axios, { AxiosInstance } from 'axios';
import { getAccessToken } from '../utils/context.js';

// Simple in-memory cache for instance URLs: Map<AccessTokenHash, InstanceUrl>
// In a production serverless env, this might need an external cache (Redis), 
// but for a long-running process like this MCP server, memory is fine.
const instanceUrlCache = new Map<string, string>();

// Helper to get a simple hash/key from the token (using last 15 chars is decent enough for this cache)
const getTokenKey = (token: string) => token.slice(-15);

/**
 * Resolves the Salesforce Instance URL using the UserInfo endpoint.
 * This is required because the OAuth flow only gives us the token, not the instance URL in some flows.
 */
async function resolveInstanceUrl(accessToken: string): Promise<string> {
    const key = getTokenKey(accessToken);
    if (instanceUrlCache.has(key)) {
        return instanceUrlCache.get(key)!;
    }

    try {
        console.log("Resolving Salesforce Instance URL...");
        // UserInfo endpoint is standard across all Salesforce instances
        // We use the generic login URL or try to guess. 
        // Actually, the Identity URL is usually part of the token response from a handshake, 
        // but here we just have a raw bearer token. 
        // Best bet: Call a known standard endpoint if possible, or assume we receive instance_url in headers? 
        // NO, the user prompt said: "Call https://login.salesforce.com/services/oauth2/userinfo"

        const response = await axios.get('https://login.salesforce.com/services/oauth2/userinfo', {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });

        // The response contains 'urls' object with 'rest', 'query', etc. 
        // or top level 'instance_url' isn't always there in standard OpenID Connect profile.
        // Salesforce userinfo usually returns 'photos', 'urls', etc.
        // Let's look for 'urls.rest' or construct it from 'profile' or similar.
        // Actually, standard Salesforce UserInfo response usually has `urls` block.
        // Example: "urls": { "rest": "{instance_url}/services/data/v{version}/" }

        const restUrl = response.data?.urls?.rest;
        if (restUrl) {
            // restUrl looks like: https://yourDomain.my.salesforce.com/services/data/v{version}/
            // We want the base: https://yourDomain.my.salesforce.com
            const url = new URL(restUrl);
            const instanceUrl = `${url.protocol}//${url.hostname}`;

            instanceUrlCache.set(key, instanceUrl);
            console.log(`Resolved Instance URL: ${instanceUrl}`);
            return instanceUrl;
        }

        throw new Error("Could not find 'urls.rest' in UserInfo response.");

    } catch (error: any) {
        console.error("Failed to resolve Salesforce Instance URL", error.response?.data || error.message);
        throw new Error("Failed to resolve Salesforce Instance URL. Ensure the Token is valid.");
    }
}

export const createSalesforceClient = async (): Promise<AxiosInstance> => {
    const accessToken = getAccessToken();
    const instanceUrl = await resolveInstanceUrl(accessToken);

    const client = axios.create({
        baseURL: instanceUrl,
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
        },
    });

    // We do NOT handle 401 refresh here because we are stateless.
    // We rely on the client (ChatGPT) to have a valid token. 
    // If it fails, we throw 401, and ChatGPT should hopefully prompt user or refresh itself.

    return client;
};
