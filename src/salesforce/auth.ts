import axios from 'axios';
import 'dotenv/config';

interface AuthState {
    accessToken: string;
    instanceUrl: string;
}

let authState: AuthState | null = null;

export async function login(): Promise<AuthState> {
    const clean = (val: string | undefined) => val?.trim().replace(/^["'](.+)["']$/, '$1');

    const username = clean(process.env.SF_USERNAME);
    const password = clean(process.env.SF_PASSWORD);
    const securityToken = clean(process.env.SF_SECURITY_TOKEN) || '';
    const clientId = clean(process.env.SF_CLIENT_ID);
    const clientSecret = clean(process.env.SF_CLIENT_SECRET);
    const loginUrl = clean(process.env.SF_LOGIN_URL) || 'https://login.salesforce.com';

    if (!username || !password || !clientId || !clientSecret) {
        throw new Error('Missing Salesforce credentials in environment variables.');
    }

    const params = new URLSearchParams({
        grant_type: 'password',
        client_id: clientId,
        client_secret: clientSecret,
        username: username,
        password: `${password}${securityToken}`,
    });

    const toHex = (str: string) => Array.from(str).map(c => c.charCodeAt(0).toString(16)).join(' ');

    try {
        console.log('--- Salesforce Login Debug ---');
        console.log('username length:', username?.length || 0);
        console.log('username hex:', username ? toHex(username) : 'N/A');
        console.log('password length:', password?.length || 0);
        console.log('securityToken length:', securityToken?.length || 0);
        console.log('clientId length:', clientId?.length || 0);
        console.log('clientSecret length:', clientSecret?.length || 0);
        console.log('loginUrl:', loginUrl);
        console.log('------------------------------');

        const response = await axios.post(`${loginUrl}/services/oauth2/token`, params.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });

        authState = {
            accessToken: response.data.access_token,
            instanceUrl: response.data.instance_url,
        };

        console.log('Salesforce login successful.');
        console.log('Instance URL:', authState?.instanceUrl);

        return authState!;
    } catch (error: any) {
        const data = error.response?.data;
        console.error('Salesforce login failed:', data || error.message);

        let helpMessage = '';
        if (data?.error === 'invalid_grant') {
            helpMessage = '\n--- SUGGESTION ---\n' +
                '1. Ensure SF_SECURITY_TOKEN is correct.\n' +
                '2. Check if your Org requires using your Custom Domain (e.g., https://your-domain.my.salesforce.com) instead of login.salesforce.com.\n' +
                '3. Check Salesforce Login History for the specific error status.\n' +
                '------------------';
        }

        throw new Error(`Failed to authenticate with Salesforce: ${JSON.stringify(data || error.message)}${helpMessage}`);
    }
}

export function getAuth(): AuthState {
    if (!authState) {
        throw new Error('Not authenticated. Call login() first.');
    }
    return authState;
}
