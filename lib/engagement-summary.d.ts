export declare function summarizeEngagement(snapshot?: unknown, retainer?: unknown): {
  values: Record<string,string>
  warnings: string[]
}
export declare function eligibleExtras(lines: readonly unknown[], services: readonly unknown[]): {
  serviceId: string
  name: string
  group: string
}[]
export declare function templateWarnings(text?: string): string[]
