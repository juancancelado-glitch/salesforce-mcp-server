import axios from 'axios';
import 'dotenv/config';

interface AuthState {
    accessToken: string;
    instanceUrl: string;
}

let authState: AuthState | null = null;

export async function login(): Promise<AuthState> {
    const clean = (val: string | undefined) => val?.trim().replace(/^["'](.+)["']$/, '$1');

    // 1. Solo leemos Client ID y Secret (Ya no hace falta User/Pass)
    const clientId = clean(process.env.SF_CLIENT_ID);
    const clientSecret = clean(process.env.SF_CLIENT_SECRET);
    const loginUrl = clean(process.env.SF_LOGIN_URL) || 'https://login.salesforce.com';

    if (!clientId || !clientSecret) {
        throw new Error('Missing Salesforce Client ID or Secret in environment variables.');
    }

    // 2. Preparamos los datos para el flujo Client Credentials
    // Nota: Salesforce a veces requiere las credenciales en Header (Basic Auth)
    // Vamos a usar ese método que es el más robusto para External Apps.

    const tokenEndpoint = `${loginUrl}/services/oauth2/token`;
    const authString = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    try {
        console.log('--- Salesforce ECA Login (Client Credentials) ---');
        console.log('Target URL:', tokenEndpoint);

        // 3. Petición POST
        const response = await axios.post(tokenEndpoint,
            'grant_type=client_credentials', // Cuerpo del mensaje
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Authorization': `Basic ${authString}` // Credenciales en Header
                },
            }
        );

        authState = {
            accessToken: response.data.access_token,
            instanceUrl: response.data.instance_url,
        };

        console.log('✅ Login Successful via External Client App!');
        console.log('Instance URL:', authState?.instanceUrl);

        return authState!;
    } catch (error: any) {
        const data = error.response?.data;
        console.error('❌ Login Failed:', JSON.stringify(data || error.message, null, 2));

        // Mensaje de ayuda específico si falla
        let help = '';
        if (data?.error === 'invalid_client') help = ' (Check your Client ID/Secret)';
        if (data?.error === 'unauthorized_client_credentials_flow') help = ' (Enable "Client Credentials Flow" in Setup > External Client App > Policies)';
        if (data?.error === 'unknown_error') help = ' (Check if "Run As User" is set in Setup)';

        throw new Error(`Failed to authenticate: ${data?.error_description || error.message}${help}`);
    }
}

export function getAuth(): AuthState {
    if (!authState) {
        throw new Error('Not authenticated. Call login() first.');
    }
    return authState;
}