/** Módulos puros compartidos entre cliente y servidor. */
export const PRODUCT_NAME = "Gestión de Desincrustación";

export * from "./work-order/states.ts";
export * from "./work-order/state-machine.ts";
export * from "./work-order/overdue.ts";
export * from "./bands/evaluate.ts";
export * from "./kpi/stats.ts";
export * from "./kpi/p-chart.ts";
export * from "./schemas/reading.ts";
export * from "./schemas/common.ts";
export * from "./schemas/catalog.ts";
export * from "./schemas/scheduling.ts";
export * from "./schemas/work-orders.ts";
export * from "./schemas/requests.ts";
export * from "./scheduling/holidays.ts";
export * from "./scheduling/recurrence.ts";
export * from "./scheduling/plan.ts";
export * from "./scheduling/schedule-import.ts";
export * from "./scheduling/calendar.ts";
export * from "./export/schedule.ts";
export * from "./field/settings.ts";
export * from "./field/records.ts";
export * from "./field/schemas.ts";
export * from "./field/optimistic.ts";
