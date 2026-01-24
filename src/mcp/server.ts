import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import {
    CallToolRequestSchema,
    ListToolsRequestSchema,
    Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { createSalesforceClient } from "../salesforce/api.js";
import { flattenReportFactMap } from "../salesforce/reports-util.js";
import express from "express";
import { AxiosError } from "axios";

export const mcpServer = new Server({
    name: "Salesforce Reports & Dashboards MCP",
    version: "1.0.0",
}, {
    capabilities: {
        tools: {},
        experimental: {
            auth: {
                type: "oauth2",
                authorizationUrl: "https://login.salesforce.com/services/oauth2/authorize",
                tokenUrl: "https://login.salesforce.com/services/oauth2/token"
            }
        }
    },
});

// Helper to wrap tool execution with error handling
const safeToolExecution = async (operation: () => Promise<any>) => {
    try {
        return await operation();
    } catch (error: any) {
        const axiosError = error as AxiosError;
        if (axiosError.response) {
            // Salesforce API error
            if (axiosError.response.status === 401) {
                return {
                    content: [{ type: "text", text: "Error: 401 Unauthorized. Your Salesforce session has expired or is invalid. Please sign in again via ChatGPT." }],
                    isError: true
                }
            }
            return {
                content: [{
                    type: "text",
                    text: `Error executing tool: Salesforce API returned ${axiosError.response.status} ${axiosError.response.statusText}. \nDetails: ${JSON.stringify(axiosError.response.data)}`
                }],
                isError: true,
            }
        }
        // Generic
        return {
            content: [{ type: "text", text: `Error executing tool: ${error.message}` }],
            isError: true,
        }
    }
};

const TOOLS: Tool[] = [
    {
        name: "list_salesforce_reports",
        description: "Limit the number of reports returned. Default 20.",
        inputSchema: {
            type: "object",
            properties: {
                limit: {
                    type: "number",
                    description: "Limit the number of reports returned. Default 20.",
                },
            },
        },
    },
    {
        name: "get_report_metadata",
        description: "Get metadata for a report",
        inputSchema: {
            type: "object",
            properties: {
                reportId: { type: "string", description: "The ID of the Salesforce report (starts with 00O)" }
            },
            required: ["reportId"]
        }
    },
    {
        name: "run_salesforce_report",
        description: "Run a Salesforce report and get data",
        inputSchema: {
            type: "object",
            properties: {
                reportId: { type: "string", description: "The ID of the Salesforce report to run" },
                includeDetails: { type: "boolean", description: "Whether to include row-level details" }
            },
            required: ["reportId"]
        }
    },
    {
        name: "list_dashboards",
        description: "List dashboards",
        inputSchema: {
            type: "object",
            properties: {
                limit: { type: "number", description: "Limit number of dashboards" }
            }
        }
    },
    {
        name: "search",
        description: "Search for reports and dashboards by name",
        inputSchema: {
            type: "object",
            properties: {
                query: { type: "string", description: "Search query" }
            },
            required: ["query"]
        }
    },
    {
        name: "fetch",
        description: "Fetch content of a report or dashboard by ID",
        inputSchema: {
            type: "object",
            properties: {
                id: { type: "string", description: "Salesforce ID (Report or Dashboard)" }
            },
            required: ["id"]
        }
    }
];

mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: TOOLS,
    };
});

mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const toolArgs = args as any; // Cast args to any to allow access properties without strict typing issues for now

    if (name === "list_salesforce_reports") {
        return await safeToolExecution(async () => {
            const limit = toolArgs?.limit;
            const client = await createSalesforceClient();
            const response = await client.get('/services/data/v66.0/analytics/reports');

            const reports = response.data.map((r: any) => ({
                id: r.id,
                name: r.name,
                folderName: r.folderName || "Unfiled"
            }));

            const limitedReports = reports.slice(0, limit || 20);

            return {
                content: [{ type: "text", text: JSON.stringify(limitedReports, null, 2) }]
            };
        });
    }

    if (name === "get_report_metadata") {
        return await safeToolExecution(async () => {
            const reportId = toolArgs.reportId;
            const client = await createSalesforceClient();
            const response = await client.get(`/services/data/v66.0/analytics/reports/${reportId}/describe`);

            const metadata = {
                name: response.data.reportMetadata.name,
                columns: response.data.reportMetadata.detailColumns,
                filters: response.data.reportMetadata.reportFilters
            };

            return {
                content: [{ type: "text", text: JSON.stringify(metadata, null, 2) }]
            };
        });
    }

    if (name === "run_salesforce_report") {
        return await safeToolExecution(async () => {
            const { reportId, includeDetails } = toolArgs;
            const client = await createSalesforceClient();
            const response = await client.get(`/services/data/v66.0/analytics/reports/${reportId}`, {
                params: { includeDetails }
            });

            const markdown = flattenReportFactMap(response.data);

            return {
                content: [{ type: "text", text: markdown }]
            };
        });
    }

    if (name === "list_dashboards") {
        return await safeToolExecution(async () => {
            const limit = toolArgs?.limit;
            const client = await createSalesforceClient();
            const response = await client.get(`/services/data/v66.0/analytics/dashboards`);

            const dashboards = response.data.map((d: any) => ({
                id: d.id,
                name: d.name,
                url: d.url
            }));

            return {
                content: [{ type: "text", text: JSON.stringify(dashboards.slice(0, limit), null, 2) }]
            };
        });
    }




    if (name === "search") {
        return await safeToolExecution(async () => {
            const query = (toolArgs.query || "").toLowerCase();
            const client = await createSalesforceClient();

            // Parallel fetch
            const [reportsRes, dashboardsRes] = await Promise.all([
                client.get('/services/data/v66.0/analytics/reports'),
                client.get('/services/data/v66.0/analytics/dashboards')
            ]);

            const results = [];

            // Filter Reports
            if (reportsRes.data && Array.isArray(reportsRes.data)) {
                const matched = reportsRes.data
                    .filter((r: any) => r.name.toLowerCase().includes(query))
                    .map((r: any) => ({
                        id: r.id,
                        title: `[Report] ${r.name}`,
                        url: `/services/data/v66.0/analytics/reports/${r.id}`
                    }));
                results.push(...matched);
            }

            // Filter Dashboards
            // The API endpoint might return an array or an object with a property. 
            // We safely check and cast.
            const dashboardData = dashboardsRes.data as any;
            let dashboardList: any[] = [];

            if (Array.isArray(dashboardData)) {
                dashboardList = dashboardData;
            } else if (dashboardData && Array.isArray(dashboardData.dashboards)) {
                dashboardList = dashboardData.dashboards;
            }

            const matchedDashboards = dashboardList
                .filter((d: any) => d.name.toLowerCase().includes(query))
                .map((d: any) => ({
                    id: d.id,
                    title: `[Dashboard] ${d.name}`,
                    url: `/services/data/v66.0/analytics/dashboards/${d.id}`
                }));
            results.push(...matchedDashboards);

            return {
                content: [{ type: "text", text: JSON.stringify({ results }, null, 2) }]
            };
        });
    }

    if (name === "fetch") {
        return await safeToolExecution(async () => {
            const id = toolArgs.id;
            const client = await createSalesforceClient();

            // Detect type by ID prefix
            // 00O = Report
            // 01Z = Dashboard

            if (id.startsWith("00O")) {
                // It is a report, run it
                const response = await client.get(`/services/data/v66.0/analytics/reports/${id}`, {
                    params: { includeDetails: true }
                });
                const markdown = flattenReportFactMap(response.data);
                return {
                    content: [{ type: "text", text: markdown }]
                };
            } else if (id.startsWith("01Z")) {
                // It is a dashboard, get details
                const response = await client.get(`/services/data/v66.0/analytics/dashboards/${id}`);
                return {
                    content: [{ type: "text", text: JSON.stringify(response.data, null, 2) }]
                };
            } else {
                return {
                    content: [{ type: "text", text: "Unknown ID type. Please provide a valid Report (00O...) or Dashboard (01Z...) ID." }],
                    isError: true
                };
            }
        });

    }

    throw new Error(`Tool not found: ${name}`);
});


export const createMcpExpressApp = async () => {
    const app = express();
    let transport: SSEServerTransport;

    app.get("/sse", async (req, res) => {
        // We might want to capture token here if query params were used, but standard is Header
        transport = new SSEServerTransport("/messages", res);
        await mcpServer.connect(transport);
    });

    app.post("/messages", async (req, res) => {
        if (!transport) {
            res.sendStatus(400);
            return;
        }

        // Ensure the context is active during message handling
        // logic is handled in top-level middleware, so we just call handlePostMessage
        await transport.handlePostMessage(req, res);
    });

    return app;
};
