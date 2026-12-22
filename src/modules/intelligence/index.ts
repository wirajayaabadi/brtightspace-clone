/**
 * Intelligence module: geospatial enrichment, location intelligence, the enhanced Best Use reading,
 * analysis parameters, category weights and commercial matching.
 * Other modules and `src/app` import from this file only.
 */
export * from "./domain/geodesy.ts";
export * from "./domain/categories.ts";
export { COVERAGE_STATES, type Coverage, type GroupCount, overlapShare, shown, type Shown } from "./domain/catchment.ts";
export { ARCHETYPES, type Archetype, type CategoryGap, type FormatBand, type MarketParameters, type MarketQuadrant, QUADRANTS as MARKET_QUADRANTS } from "./domain/market.ts";
export { DEMO_WEIGHTS, ELIGIBILITIES, type Breakdown, type Eligibility, INDICATORS, type Indicator, type Reason, type Rule, STAGES as MATCHING_STAGES, type Weights } from "./domain/matching.ts";
export * from "./application/parameters.ts";
export * from "./application/enrichment.ts";
export * from "./application/fixture.ts";
export * from "./application/location.ts";
export * from "./application/map.ts";
export * from "./application/workspace.ts";
export * from "./application/matching.ts";
export * from "./application/directory.ts";
