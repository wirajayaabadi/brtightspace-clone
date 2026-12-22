/**
 * Strategy module: Portfolio Optimization (rubrics, assessments) and expansion planning.
 * Other modules and `src/app` import from this file only.
 */
export { AXES, type Axis, type Quadrant, QUADRANTS as PORTFOLIO_QUADRANTS, type SensitivityRow, VIABILITY_LEVELS } from "./domain/ahp.ts";
export { type Conflict, type FeeScenario, type PartialSum, partialSum, type ScenarioDiff, type ScenarioTotals, simulatedFee, yearsOf } from "./domain/portfolio.ts";
export * from "./application/assessments.ts";
export * from "./application/plans.ts";
export * from "./application/configuration.ts";
