# Salesforce MCP Remote Server (Stateless)

This server acts as a bridge between the Model Context Protocol (MCP) and Salesforce. It is designed to be **stateless**, meaning it relies on the MCP Client (like ChatGPT) to handle the OAuth 2.0 authentication flow and pass the Access Token with each request.

## 1. Setup

1.  **Install Dependencies**:
    ```bash
    npm install
    ```

2.  **Environment**:
    Copy `.env.example` (only needs PORT=3000):
    ```bash
    cp .env.example .env
    ```

3.  **Start Server**:
    ```bash
    npm run dev
    ```

4.  **Expose via Ngrok**:
    ```bash
    ngrok http 3000
    ```
    Copy your public URL: e.g., `https://antigravity-mcp.ngrok-free.app`

## 2. ChatGPT (or MCP Client) Configuration

In your Custom GPT or MCP Client configuration, select **OAuth** authentication mechanism.

### Connection Details
- **OpenAPI / SSE URL**: `https://antigravity-mcp.ngrok-free.app/sse`

### Authentication Settings (OAuth 2.0)
- **Client ID**: (From your Salesforce Connected App)
- **Client Secret**: (From your Salesforce Connected App)
- **Authorization URL**: `https://login.salesforce.com/services/oauth2/authorize`
- **Token URL**: `https://login.salesforce.com/services/oauth2/token`
- **Scope**: `api refresh_token offline_access`
- **Token Exchange Method**: `POST` (Default)

### Important: Salesforce Connected App Setup
You must configure the **Callback URL** in your Salesforce Connected App exactly as follows:

- **Callback URL**: `https://chatgpt.com/connector_platform_oauth_redirect`

Copy and paste this URL into your Salesforce Connected App settings. This is a static URL used by ChatGPT for all OAuth connectors.

## 3. Architecture

- **Stateless**: The server does not store tokens.
- **Dynamic Instance Resolution**: When the server receives a request with an `Authorization: Bearer <token>` header, it calls Salesforce's `UserInfo` endpoint to determine which Salesforce instance (e.g., `na1.salesforce.com`) to query.
- **Tools**:
    - `list_salesforce_reports`
    - `get_report_metadata`
    - `run_salesforce_report` (Returns clean Markdown tables)
    - `list_dashboards`
