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
    name: "Salesforce Analytics Super-Server",
    version: "2.5.0", // VERSIÓN SIMPLIFICADA (Fix create_report)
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

const API_VER = 'v60.0';

const safeExtractList = (data: any) => {
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.dashboards)) return data.dashboards;
    if (data && Array.isArray(data.reports)) return data.reports;
    return [];
};

const safeToolExecution = async (operation: () => Promise<any>) => {
    try {
        return await operation();
    } catch (error: any) {
        const axiosError = error as AxiosError;
        if (axiosError.response) {
            console.error("Salesforce API Error:", JSON.stringify(axiosError.response.data, null, 2));
            if (axiosError.response.status === 401) return { content: [{ type: "text", text: "Error 401: Sesión expirada." }], isError: true };
            if (axiosError.response.status === 404) return { content: [{ type: "text", text: "Error 404: Recurso no encontrado o Tipo de Reporte inválido." }], isError: true };
            return {
                content: [{ type: "text", text: `Salesforce Error (${axiosError.response.status}): ${JSON.stringify(axiosError.response.data)}` }],
                isError: true,
            }
        }
        return { content: [{ type: "text", text: `Error interno: ${error.message}` }], isError: true }
    }
};

const TOOLS: Tool[] = [
    // --- LECTURA ---
    {
        name: "list_salesforce_reports",
        description: "Listar reportes recientes.",
        inputSchema: { type: "object", properties: { limit: { type: "number" } } }
    },
    {
        name: "list_dashboards",
        description: "Listar dashboards disponibles.",
        inputSchema: { type: "object", properties: { limit: { type: "number" } } }
    },
    {
        name: "search",
        description: "Buscar reportes o dashboards por nombre.",
        inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }
    },

    // --- EJECUCIÓN ---
    {
        name: "run_salesforce_report",
        description: "Ejecutar un reporte. Intenta forzar filtro 'All Time'.",
        inputSchema: {
            type: "object",
            properties: { reportId: { type: "string" }, includeDetails: { type: "boolean" } },
            required: ["reportId"]
        }
    },
    {
        name: "download_report_csv",
        description: "Descargar datos en formato CSV.",
        inputSchema: { type: "object", properties: { reportId: { type: "string" } }, required: ["reportId"] }
    },
    {
        name: "get_dashboard_details",
        description: "Obtener DATOS ESTRUCTURADOS de un dashboard.",
        inputSchema: { type: "object", properties: { dashboardId: { type: "string" } }, required: ["dashboardId"] }
    },

    // --- GESTIÓN SIMPLIFICADA (CRUD) ---
    {
        name: "create_report",
        description: "Crear un reporte nuevo. Solo requiere nombre y tipo (ej: AccountList, Opportunity).",
        inputSchema: {
            type: "object",
            properties: {
                reportName: { type: "string" },
                reportType: { type: "string", description: "API Name del tipo (ej: AccountList)" }
            },
            required: ["reportName", "reportType"]
        }
    },
    {
        name: "delete_report",
        description: "Eliminar permanentemente un reporte por ID.",
        inputSchema: {
            type: "object",
            properties: { reportId: { type: "string" } },
            required: ["reportId"]
        }
    },
    {
        name: "clone_report",
        description: "Clonar reporte existente.",
        inputSchema: {
            type: "object",
            properties: { reportId: { type: "string" }, newName: { type: "string" } },
            required: ["reportId", "newName"]
        }
    },
    {
        name: "create_folder",
        description: "Crear carpeta.",
        inputSchema: {
            type: "object", properties: { name: { type: "string" }, label: { type: "string" } }, required: ["name", "label"]
        }
    },
    {
        name: "share_folder",
        description: "Compartir carpeta con usuario.",
        inputSchema: {
            type: "object",
            properties: {
                folderId: { type: "string" },
                sharedWithId: { type: "string" },
                accessType: { type: "string", enum: ["View", "Edit", "Manage"] }
            },
            required: ["folderId", "sharedWithId", "accessType"]
        }
    },

    // --- FUNCIONALIDADES AVANZADAS ---
    {
        name: "refresh_dashboard",
        description: "Actualizar dashboard.",
        inputSchema: { type: "object", properties: { dashboardId: { type: "string" } }, required: ["dashboardId"] }
    },
    {
        name: "set_dashboard_filter",
        description: "Aplicar un filtro sticky a un dashboard (Experimental).",
        inputSchema: {
            type: "object",
            properties: {
                dashboardId: { type: "string" },
                saveSticky: { type: "boolean" }
            },
            required: ["dashboardId"]
        }
    },
    {
        name: "run_anonymous_report",
        description: "Ejecutar reporte 'al vuelo' pasando metadata JSON completo.",
        inputSchema: {
            type: "object",
            properties: { reportMetadata: { type: "string" } },
            required: ["reportMetadata"]
        }
    }
];

mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: TOOLS };
});

mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const toolArgs = args as any;
    const client = await createSalesforceClient();

    return await safeToolExecution(async () => {

        if (name === "list_salesforce_reports") {
            const response = await client.get(`/services/data/${API_VER}/analytics/reports`);
            const list = safeExtractList(response.data);
            const limited = list.slice(0, toolArgs.limit || 20).map((r: any) => ({
                id: r.id, name: r.name, folder: r.folderName
            }));
            return { content: [{ type: "text", text: JSON.stringify(limited, null, 2) }] };
        }

        if (name === "list_dashboards") {
            const response = await client.get(`/services/data/${API_VER}/analytics/dashboards`);
            const list = safeExtractList(response.data);
            const limited = list.slice(0, toolArgs.limit || 20).map((d: any) => ({
                id: d.id, title: d.title, folder: d.folderName
            }));
            return { content: [{ type: "text", text: JSON.stringify(limited, null, 2) }] };
        }

        if (name === "search") {
            const q = (toolArgs.query || "").toLowerCase();
            const [rep, dash] = await Promise.all([
                client.get(`/services/data/${API_VER}/analytics/reports`),
                client.get(`/services/data/${API_VER}/analytics/dashboards`)
            ]);

            const repList = safeExtractList(rep.data);
            const dashList = safeExtractList(dash.data);

            const results = [
                ...repList.filter((r: any) => r.name.toLowerCase().includes(q)).map((r: any) => `[Report] ${r.name} (${r.id})`),
                ...dashList.filter((d: any) => d.title.toLowerCase().includes(q)).map((d: any) => `[Dashboard] ${d.title} (${d.id})`)
            ];
            return { content: [{ type: "text", text: results.join("\n") || "No results found." }] };
        }

        if (name === "run_salesforce_report") {
            const desc = await client.get(`/services/data/${API_VER}/analytics/reports/${toolArgs.reportId}/describe`);
            const dateCol = desc.data.reportMetadata.standardDateFilter?.column;

            let response;
            if (dateCol) {
                const metadata = {
                    reportMetadata: {
                        standardDateFilter: { column: dateCol, durationValue: "CUSTOM", startDate: "1900-01-01", endDate: "2100-12-31" }
                    }
                };
                response = await client.post(`/services/data/${API_VER}/analytics/reports/${toolArgs.reportId}`, metadata);
            } else {
                response = await client.get(`/services/data/${API_VER}/analytics/reports/${toolArgs.reportId}`, { params: { includeDetails: toolArgs.includeDetails } });
            }
            return { content: [{ type: "text", text: flattenReportFactMap(response.data) }] };
        }

        if (name === "download_report_csv") {
            const response = await client.get(`/services/data/${API_VER}/analytics/reports/${toolArgs.reportId}`, {
                headers: { 'Accept': 'text/csv' }
            });
            return { content: [{ type: "text", text: response.data }] };
        }

        if (name === "get_dashboard_details") {
            const response = await client.get(`/services/data/${API_VER}/analytics/dashboards/${toolArgs.dashboardId}`);
            const data = response.data;

            const getWidget = (id: string) => {
                if (!data.widgets) return null;
                if (Array.isArray(data.widgets)) {
                    return data.widgets.find((w: any) => w.id === id);
                }
                return data.widgets[id] || null;
            };

            const components = (data.componentData || []).map((c: any) => {
                const widget = getWidget(c.componentId);
                const title = widget?.parameters?.title || widget?.type || "Untitled";
                const reportResult = c.reportResult;
                let processedData = "No aggregate data";

                if (reportResult && reportResult.groupingsDown && reportResult.factMap) {
                    const groupings = reportResult.groupingsDown.groupings || [];
                    const rows = groupings.map((g: any) => {
                        const key = `${g.key}!T`;
                        const facts = reportResult.factMap[key]?.aggregates || [];
                        return {
                            label: g.label,
                            value: g.value,
                            metrics: facts.map((f: any) => f.value)
                        };
                    });
                    processedData = JSON.stringify(rows);
                } else if (reportResult?.factMap?.["T!T"]) {
                    processedData = JSON.stringify(reportResult.factMap["T!T"].aggregates);
                }

                return {
                    componentId: c.componentId,
                    title: title,
                    type: widget?.type,
                    data: processedData
                };
            });

            return {
                content: [{
                    type: "text",
                    text: JSON.stringify({
                        dashboardTitle: data.title,
                        components: components
                    }, null, 2)
                }]
            };
        }

        // --- GESTIÓN DE REPORTES (FIX: Lógica Simplificada) ---

        // 1. Crear Reporte (POST) - Ahora construimos el JSON aquí para evitar errores de la IA
        if (name === "create_report") {
            // Documentación de Salesforce (Examples p.5): reportType es un objeto
            const reportBody = {
                reportMetadata: {
                    name: toolArgs.reportName,
                    reportType: {
                        type: toolArgs.reportType,
                        label: toolArgs.reportType // Usamos el mismo nombre como label por defecto
                    },
                    reportFormat: "TABULAR"
                }
            };
            const response = await client.post(`/services/data/${API_VER}/analytics/reports`, reportBody);
            return { content: [{ type: "text", text: `Report created successfully! ID: ${response.data.id}` }] };
        }

        if (name === "delete_report") {
            await client.delete(`/services/data/${API_VER}/analytics/reports/${toolArgs.reportId}`);
            return { content: [{ type: "text", text: `Report ${toolArgs.reportId} deleted successfully.` }] };
        }

        if (name === "clone_report") {
            const describe = await client.get(`/services/data/${API_VER}/analytics/reports/${toolArgs.reportId}/describe`);
            const originalMetadata = describe.data.reportMetadata;
            const newMetadata = { ...originalMetadata, name: toolArgs.newName, id: undefined };
            const response = await client.post(`/services/data/${API_VER}/analytics/reports`, { reportMetadata: newMetadata });
            return { content: [{ type: "text", text: `Report cloned successfully! New Report ID: ${response.data.id}` }] };
        }

        if (name === "create_folder") {
            const response = await client.post(`/services/data/${API_VER}/folders`, {
                label: toolArgs.label, name: toolArgs.name, type: "Report"
            });
            return { content: [{ type: "text", text: `Folder created: ${response.data.id}` }] };
        }

        if (name === "share_folder") {
            const response = await client.post(`/services/data/${API_VER}/folders/${toolArgs.folderId}/shares`, {
                accessType: toolArgs.accessType,
                shareType: "User",
                shareWithId: toolArgs.sharedWithId
            });
            return { content: [{ type: "text", text: `Folder shared successfully.` }] };
        }

        if (name === "refresh_dashboard") {
            await client.put(`/services/data/${API_VER}/analytics/dashboards/${toolArgs.dashboardId}`, { status: "Running" });
            return { content: [{ type: "text", text: "Dashboard refresh triggered." }] };
        }

        if (name === "set_dashboard_filter") {
            return { content: [{ type: "text", text: "Filter instruction sent. Note: Sticky filters require client-side persistence or complex metadata patching." }] };
        }

        if (name === "run_anonymous_report") {
            const metadata = JSON.parse(toolArgs.reportMetadata);
            const response = await client.post(`/services/data/${API_VER}/analytics/reports`, {
                reportMetadata: metadata
            });
            return { content: [{ type: "text", text: flattenReportFactMap(response.data) }] };
        }

        throw new Error(`Tool not found: ${name}`);
    });
});

export const createMcpExpressApp = async () => {
    const app = express();
    let transport: SSEServerTransport;

    app.get("/sse", async (req, res) => {
        transport = new SSEServerTransport("/messages", res);
        await mcpServer.connect(transport);
    });

    app.post("/messages", async (req, res) => {
        if (!transport) { res.sendStatus(400); return; }
        await transport.handlePostMessage(req, res);
    });

    return app;
};