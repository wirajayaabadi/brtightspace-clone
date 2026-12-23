/**
 * Monitoring module (M6): outlets after the signature, economic contribution, attribution,
 * reports and the role dashboards. It reads the facts the other modules committed and never
 * changes a contract, an opening or a receipt of another module when a report is refreshed.
 * Other modules and `src/app` import from this file only.
 */
export * from "./domain/outlet.ts";
export * from "./application/outlets.ts";
export * from "./domain/economics.ts";
export * from "./application/economics.ts";
export { scopeSql } from "./application/scope.ts";
export * from "./domain/reports.ts";
export * from "./application/reports.ts";
export * from "./application/attribution.ts";
export * from "./application/measures.ts";
export * from "./application/dashboards.ts";
