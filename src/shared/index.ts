/** Módulos puros compartidos entre cliente y servidor. */
export const PRODUCT_NAME = "Gestión de Desincrustación";

export * from "./work-order/states.ts";
export * from "./work-order/state-machine.ts";
export * from "./work-order/overdue.ts";
export * from "./kpi/stats.ts";
export * from "./kpi/p-chart.ts";
export * from "./schemas/common.ts";
export * from "./schemas/catalog.ts";
export * from "./schemas/scheduling.ts";
export * from "./schemas/work-orders.ts";
export * from "./scheduling/holidays.ts";
export * from "./scheduling/schedule-import.ts";
export * from "./scheduling/days.ts";
export * from "./scheduling/budget.ts";
export * from "./scheduling/day-limit.ts";
export * from "./scheduling/monthly.ts";
export * from "./scheduling/rules.ts";
export * from "./legal.ts";
export * from "./export/schedule.ts";
export * from "./round/records.ts";
export * from "./round/schemas.ts";
export * from "./signature/canonical.ts";
export * from "./signature/schemas.ts";
export * from "./team.ts";
export * from "./settings/registry.ts";
export * from "./kpi/definitions.ts";
export * from "./notifications.ts";
