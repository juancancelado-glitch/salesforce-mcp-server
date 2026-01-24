/**
 * Flattens the Salesforce Report Fact Map into a readable table format.
 * Reference: Section "Decode the Fact Map" in Salesforce Analytics API Guide.
 */

export function flattenReportFactMap(reportResult: any): string {
    if (!reportResult || !reportResult.factMap) {
        return "No data returned from report.";
    }

    const { reportMetadata, factMap } = reportResult;
    const detailColumns = reportMetadata.detailColumns || [];

    // Header row
    const headers = detailColumns.join(" | ");
    const separator = detailColumns.map(() => "---").join(" | ");

    let markdownTable = `| ${headers} |\n| ${separator} |\n`;
    let rowCount = 0;

    // Iterate through all keys in the Fact Map
    // T!T is the total for tabular reports.
    // 0!T, 1!T, etc. are for summary reports.
    for (const key in factMap) {
        const section = factMap[key];

        // We are looking for detailed rows ("rows" property)
        if (section.rows && section.rows.length > 0) {
            for (const row of section.rows) {
                const cells = row.dataCells;
                const rowString = cells.map((cell: any) => {
                    // cell.label is the formatted value
                    return escapeMarkdown(cell.label);
                }).join(" | ");

                markdownTable += `| ${rowString} |\n`;
                rowCount++;
            }
        }
    }

    if (rowCount === 0) {
        return "Report executed successfully but returned no detailed rows (possibly a summary-only report or no matches).";
    }

    return markdownTable;
}

function escapeMarkdown(text: string): string {
    if (text === null || text === undefined) return "";
    return text.toString().replace(/\|/g, "\\|"); // Escape pipes to prevent breaking the table
}

// Types for better clarity (Simplified)
interface ReportResult {
    reportMetadata: {
        detailColumns: string[];
    };
    factMap: {
        [key: string]: {
            rows: Array<{
                dataCells: Array<{ label: string; value: any }>;
            }>;
            aggregates?: any[];
        };
    };
}
